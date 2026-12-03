import {readTickLearnTier} from './ticklearn-tiers';
import {env} from 'cloudflare:workers';
import {boundAccountSessionHash, transferAccountSession} from './account-session';
import {currentIdentity, type Account} from './auth';
import {DEFAULT_GROUP_ID} from './group-data';
import {pendingExpired} from './account-lifecycle';
import {tickLearnSignupReason} from './ticklearn-routes';

export function isTickLearnAccount(account: Account) {
  return account.role === 'learner' && account.groupId === null ||
    account.role === 'student' && account.groupId === DEFAULT_GROUP_ID && account.activationReason === tickLearnSignupReason;
}

export function pendingTickLearnAccount(account: Account) {
  if (account.role !== 'pending' || account.disabledAt || pendingExpired(account)) return null;
  return transferAccountSession(account, {...account, role: 'learner', groupId: null,
    teacherName: null, studentName: null, activationReason: null});
}

type Identity = Awaited<ReturnType<typeof currentIdentity>>;

export async function tickLearnAccountForIdentity(identity: Identity, allowPending = false) {
  if (!identity || identity.local?.mustChangePassword) return null;
  const pending = allowPending ? pendingTickLearnAccount(identity.account) : null;
  if (pending) return transferAccountSession(pending, {...pending, groupId: DEFAULT_GROUP_ID});
  if (!isTickLearnAccount(identity.account)) return null;
  if (identity.account.role === 'student') {
    const eligible = await env.DB?.prepare(`SELECT 1 FROM students s JOIN tuition_groups g ON g.id=s.group_id AND g.active=1
      WHERE s.group_id=? AND s.name=? AND s.active=1`).bind(DEFAULT_GROUP_ID, identity.account.studentName).first();
    return eligible ? identity.account : null;
  }
  return transferAccountSession(identity.account, {...identity.account, groupId: DEFAULT_GROUP_ID});
}

export async function currentTickLearnAccount() {
  return tickLearnAccountForIdentity(await currentIdentity());
}

export async function currentTickLearnWatchViewer(identity: Identity, allowPending = false) {
  const account = await tickLearnAccountForIdentity(identity, allowPending);
  const sourceHash = account && boundAccountSessionHash(account);
  return account && sourceHash ? {groupId: DEFAULT_GROUP_ID, accountId: account.id, name: account.name,
    role: account.role === 'student' ? 'student' as const : 'learner' as const, tickLearn:1, premium:Number(identity?.account.role==='learner'&&await readTickLearnTier(account.id)==='premium'), sourceHash} : null;
}
