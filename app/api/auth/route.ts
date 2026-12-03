import { registrationGroup,selectedGroup } from "@/lib/groups-server";
import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq, inArray } from "drizzle-orm";
import {tickLearnGoogleCookie,tickLearnSessionOrigins,tickLearnStudyOrigin} from "@/lib/ticklearn-routes";
import { getDb } from "@/db";
import { accounts, googleIdentities, localCredentials, loginAttempts, sessions } from "@/db/schema";
import { StaleSessionCredentialError, createSession, currentIdentity, hashToken, verifyGoogleCredential, type Account } from "@/lib/auth";
import { normalizeUsername, validUsername, verifyPassword } from "@/lib/password";
import { isOwnerAccount, OWNER_EMAIL } from "@/lib/owner";
import { lifecycleView, pendingDeadline, pendingExpired } from "@/lib/account-lifecycle";
import { rows } from "@/lib/learning-server";
import { adminAuthority } from "@/lib/admin-authority";
import { adminPermissionContext } from "@/lib/admin-permission-access";
import { transferAccountSession } from "@/lib/account-session";
import { StudentContactError, studentContactRequired } from "@/lib/student-contact";
import { normalizeTickLearnPhone } from '@/lib/ticklearn-phone';
import { GOOGLE_LINK_PROMPT_SKIPPED, googleLinkOnboardingEligible } from "@/lib/google-link-onboarding";
import {watchPreviewConfig, watchPreviewEntry} from "@/lib/watch-preview-config";
import {isTickLearnAccount,pendingTickLearnAccount} from '@/lib/ticklearn-account';
import {readTickLearnTier,tickLearnContentTiers} from '@/lib/ticklearn-tiers';
import {tickLearnFreeDailyLimit,tickLearnFreeQuizLimit,tickLearnFreeUnlimited} from '@/lib/ticklearn-free';

async function authPayload(request: Request, account: Account | null | undefined, local: {username: string; mustChangePassword?: boolean | number} | null | undefined, google: {email: string} | null | undefined) {
  if (account?.role === 'pending' && !local?.mustChangePassword && request && new URL(request.url).origin === tickLearnStudyOrigin) {
    account = pendingTickLearnAccount(account) ?? account;
  }
  const group=account?await selectedGroup(account):null;
  const hierarchy=account&&group?await adminAuthority(account,group.id):{isGroupChief:false,canManageAdministrators:false};
  const permission=account?.role==="admin"&&group?await adminPermissionContext(transferAccountSession(account,{...account,groupId:group.id})):null;
  const showGoogleLinkOnboarding = googleLinkOnboardingEligible(account,local,google,Boolean(group&&env.GOOGLE_CLIENT_ID)) && !(await rows("SELECT 1 AS found FROM audit WHERE group_id=? AND actor_id=? AND lesson_id=? AND action=? LIMIT 1",account!.groupId,account!.id,`account:${account!.id}`,GOOGLE_LINK_PROMPT_SKIPPED)).length;
  const canWatch = account && (account.role==='teacher' || account.role==='student' ||
    account.role==='admin' && (isOwnerAccount(account) || hierarchy.isGroupChief));
  const watch = canWatch && group?.active && local && !local.mustChangePassword ? watchPreviewConfig(env) : null;
  const watchPreview = watch ? watchPreviewEntry(watch, new URL(request.url).origin) : undefined;
  const learn = account && isTickLearnAccount(account) ? account.role === 'learner'
    ? tickLearnContentTiers() && await readTickLearnTier(account.id)==='premium' ? {} : {tickLearnFree: tickLearnFreeUnlimited()
      ? {unlimited:true}
      : {dailyAttempts:tickLearnFreeDailyLimit(),quizzes:tickLearnFreeQuizLimit()}}
    : {tickLearnEnrolled:true} : {};
  return { account: account ? { groupId:group?.id || account.groupId,groupName:group?.name || null,groupUnavailable:Boolean(account && !group),id: account.id, email: google?.email || account.email, name: account.name, nameConfirmedAt: account.nameConfirmedAt, contactPhone:account.contactPhone, contactPhoneKind:account.contactPhoneKind, contactPhoneUpdatedAt:account.contactPhoneUpdatedAt, requiresStudentPhone:studentContactRequired(account,Boolean(group?.active&&local&&!local.mustChangePassword)), role: account.role, isOwner: isOwnerAccount(account), isGroupChief:hierarchy.isGroupChief, canManageAdministrators:Boolean(local&&!local.mustChangePassword&&hierarchy.canManageAdministrators), teacherName: account.teacherName, studentName: account.studentName, googleLinked: Boolean(google), emailLoginAvailable: Boolean(google && local), requiresAccountSetup: Boolean(google && !local), username: local?.username || null, mustChangePassword: Boolean(local?.mustChangePassword), showGoogleLinkOnboarding, ...(watchPreview?{watchPreview}:{}), ...(permission?{adminPermissions:permission}:{}), ...learn, ...lifecycleView(account) } : null, clientId: env.GOOGLE_CLIENT_ID || null };
}

export async function GET(request: Request) {
  const identity = await currentIdentity();
  const account = identity?.account, local = identity?.local, google = identity?.google;
  return NextResponse.json(await authPayload(request, account, local, google), {headers: {"Cache-Control": "no-store"}});
}

export async function HEAD() {
  const identity = await currentIdentity();
  return new Response(null, {status: identity ? 204 : 401, headers: {'Cache-Control': 'private, no-store'}});
}

export async function POST(request: Request) {
  if (new URL(request.url).origin !== request.headers.get("origin")) return NextResponse.json({ error: "Origin mismatch" }, { status: 403 });
  try {
    const body = await request.json() as { credential?: string; username?: string; password?: string;groupCode?:unknown;phone?:unknown;phoneKind?:unknown };
    if (body.username !== undefined) {
      const identifier = normalizeUsername(body.username);
      const emailLogin = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier) && identifier.length <= 254;
      if ((!emailLogin && !validUsername(identifier)) || typeof body.password !== "string" || body.password.length > 128) return NextResponse.json({ error: "账号或密码错误" }, { status: 401 });
      const db = getDb();
      const now = new Date();
      // Only verified Google identities can be used for email login. Ambiguous
      // legacy emails are refused; names/emails never silently merge accounts.
      const matches = emailLogin ? await rows<{accountId:string; username:string; passwordHash:string; mustChangePassword:number}>("SELECT c.account_id AS accountId,c.username,c.password_hash AS passwordHash,c.must_change_password AS mustChangePassword FROM local_credentials c JOIN google_identities g ON g.account_id = c.account_id WHERE lower(g.email) = ? LIMIT 2", identifier) : [];
      const credential = emailLogin ? (matches.length === 1 ? matches[0] : null) : await db.select().from(localCredentials).where(eq(localCredentials.username, identifier)).get();
      const username = credential?.username || identifier;
      const attempt = await db.select().from(loginAttempts).where(eq(loginAttempts.username, username)).get();
      if (attempt?.blockedUntil && Date.parse(attempt.blockedUntil) > now.getTime()) return NextResponse.json({ error: "尝试次数过多，请 15 分钟后再试，或联系管理员重置密码" }, { status: 429 });
      const valid = credential && await verifyPassword(body.password, credential.passwordHash);
      if (!valid) {
        const failures = attempt && now.getTime() - Date.parse(attempt.windowStart) < 15 * 60_000 ? attempt.failures + 1 : 1;
        const next = { failures, windowStart: failures === 1 ? now.toISOString() : attempt!.windowStart, blockedUntil: failures >= 5 ? new Date(now.getTime() + 15 * 60_000).toISOString() : null };
        await db.insert(loginAttempts).values({ username, ...next }).onConflictDoUpdate({ target: loginAttempts.username, set: next });
        return NextResponse.json({ error: "账号或密码错误" }, { status: 401 });
      }
      const loginIdentity = await db.select({account: accounts, googleEmail: googleIdentities.email}).from(accounts).leftJoin(googleIdentities, eq(googleIdentities.accountId, accounts.id)).where(eq(accounts.id, credential.accountId)).get();
      const loginAccount = loginIdentity?.account;
      if (!loginAccount || loginAccount.disabledAt) return NextResponse.json({ error: "账号已停用，请联系管理员" }, { status: 403 });
      if (pendingExpired(loginAccount)) return NextResponse.json({ error: "待分配账号已到期，请联系管理员" }, { status: 403 });
      if (attempt) await db.delete(loginAttempts).where(eq(loginAttempts.username, username));
      const session = await createSession(credential.accountId,request,credential.passwordHash,true);
      const response = NextResponse.json({ ok: true, ...await authPayload(request, loginAccount, credential, loginIdentity?.googleEmail ? {email: loginIdentity.googleEmail} : null) }, {headers: {"Cache-Control": "no-store"}});
      response.cookies.set("tuition_session", session.token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(session.expiresAt) });
      return response;
    }
    const { credential } = body;
    if (!credential) return NextResponse.json({ error: "Google 登录资料缺失" }, { status: 400 });
    const profile = await verifyGoogleCredential(credential);
    const db = getDb();
    const identity = await db.select().from(googleIdentities).where(eq(googleIdentities.subject, profile.id)).get();
    const accountId = identity?.accountId || profile.id;
    const existing = await db.select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (existing?.disabledAt) return NextResponse.json({ error: "账号已停用，请联系管理员" }, { status: 403 });
    if (existing && pendingExpired(existing)) return NextResponse.json({ error: "待分配账号已到期，请联系管理员" }, { status: 403 });
    const bootstrapAdmin = profile.email === OWNER_EMAIL;
    const now = new Date().toISOString();
    const group=!existing&&!bootstrapAdmin?await registrationGroup(body.groupCode):null;
    if(!existing&&!bootstrapAdmin&&!group)return NextResponse.json({error:"集团邀请链接无效或已停用"},{status:400});
    if (!existing) {
      if (body.phone === undefined) return NextResponse.json({needsPhone:true},{status:422,headers:{'Cache-Control':'no-store'}});
      const contactPhone = normalizeTickLearnPhone(body.phone);
      const contactPhoneKind = body.phoneKind ?? 'student';
      if (contactPhoneKind !== 'student' && contactPhoneKind !== 'parent') {
        throw new StudentContactError('请选择学生本人或家长的联系电话');
      }
      await db.batch([
      db.insert(accounts).values({ groupId:bootstrapAdmin?null:group!.id, id: profile.id, email: profile.email, name: profile.name, role: bootstrapAdmin ? "admin" : "pending", createdAt: now, pendingExpiresAt: bootstrapAdmin ? null : pendingDeadline(new Date(now)), activatedAt: bootstrapAdmin ? now : null, activationReason: bootstrapAdmin ? "owner" : null, contactPhone, contactPhoneKind, contactPhoneUpdatedAt:now }).onConflictDoNothing(),
      db.insert(googleIdentities).values({ subject: profile.id, accountId, email: profile.email, linkedAt: now }).onConflictDoNothing(),
      ]);
    } else await db.batch([
      db.update(accounts).set({ email: profile.email, ...(bootstrapAdmin ? {role:"admin", activatedAt: existing.activatedAt || now, activationReason: existing.activationReason || "owner", pendingExpiresAt:null} : {}) }).where(eq(accounts.id, accountId)),
      db.insert(googleIdentities).values({ subject: profile.id, accountId, email: profile.email, linkedAt: now }).onConflictDoUpdate({target:googleIdentities.subject,set:{email:profile.email}}),
    ]);
    // Resolve identity again after a concurrent link or first registration.
    const canonical = await db.select({account: accounts, username: localCredentials.username, mustChangePassword: localCredentials.mustChangePassword, email: googleIdentities.email}).from(googleIdentities).innerJoin(accounts, eq(accounts.id, googleIdentities.accountId)).leftJoin(localCredentials, eq(localCredentials.accountId, accounts.id)).where(eq(googleIdentities.subject, profile.id)).get();
    if (!canonical || canonical.account.disabledAt || pendingExpired(canonical.account)) return NextResponse.json({error:"账号暂时不可用，请联系管理员"},{status:403});
    const session = await createSession(canonical.account.id,request,undefined,true);
    const response = NextResponse.json({ ok: true, ...await authPayload(request, canonical.account, canonical.username ? {username: canonical.username, mustChangePassword: Boolean(canonical.mustChangePassword)} : null, {email: canonical.email}) }, {headers: {"Cache-Control": "no-store"}});
    response.cookies.set("tuition_session", session.token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(session.expiresAt) });
    return response;
  } catch (error) {
    if (error instanceof StudentContactError) return NextResponse.json({error:error.message === 'Invalid mobile number' ? '请填写含国家代码的联系电话，例如 +60123456789' : error.message},{status:400,headers:{'Cache-Control':'no-store'}});
    if (error instanceof StaleSessionCredentialError) return NextResponse.json({ error: "账号或密码错误" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: /无法连接 Google 登录验证服务/.test(message) ? message : /Google login is not configured/.test(message) ? "Google 登录尚未配置" : /Invalid Google|Google signing key unavailable|Google key lookup failed/.test(message) ? "Google 登录验证失败，请重试" : "登录失败，请稍后重试" }, { status: 400 });
  }
}

function logoutCors(request: Request) {
  const source = request.headers.get('Origin');
  const target = new URL(request.url).origin;
  if (!source || source === target) return undefined;
  if (!tickLearnSessionOrigins.includes(source) || !tickLearnSessionOrigins.includes(target)) return null;
  return {'Access-Control-Allow-Origin': source, 'Access-Control-Allow-Credentials': 'true'};
}

export function OPTIONS(request: Request) {
  const cors = logoutCors(request);
  const headers = {'Cache-Control': 'no-store', Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'};
  if (!cors || request.headers.get('Access-Control-Request-Method') !== 'DELETE') {
    return new Response(null, {status: 403, headers});
  }
  return new Response(null, {status: 204, headers: {...headers, ...cors,
    'Access-Control-Allow-Methods': 'DELETE',
    // A tab opened before deployment can still send the old account header.
    'Access-Control-Allow-Headers': 'X-TickLearn-Logout-Account'}});
}

export async function DELETE(request?: Request) {
  const cors = request && logoutCors(request);
  const headers = {'Cache-Control': 'private, no-store', Vary: 'Origin', ...cors};
  if (cors === null) return NextResponse.json({ok: false}, {status: 403, headers});

  const jar = await cookies();
  const cookieNames = ['tuition_session', tickLearnGoogleCookie];
  const tokens = cookieNames.flatMap(name => {
    const token = jar.get(name)?.value;
    return token ? [token] : [];
  });
  if (tokens.length) {
    const hashes = await Promise.all(tokens.map(hashToken));
    await getDb().delete(sessions).where(inArray(sessions.tokenHash, hashes));
  }

  const response = NextResponse.json({ok: true}, {headers});
  for (const name of cookieNames) {
    response.cookies.set(name, '', {httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0});
  }
  return response;
}
