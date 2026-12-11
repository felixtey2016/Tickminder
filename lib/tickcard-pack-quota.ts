import {z} from 'zod';
import {accountSessionPredicate,boundAccountSessionHash} from './account-session';
import type {Account} from './auth';
import {learningDb} from './learning-server';
import {kronikDrawPeriod,kronikGameId,kronikWeekStart} from './kronik-rewards-rules';

export const tickCardOpenInput=z.object({
  form:z.number().int().min(1).max(5),
  packId:z.string().regex(/^[a-f0-9]{1,8}(?:-[a-f0-9]{1,8}){3}$/),
});
type OpenInput=z.infer<typeof tickCardOpenInput>;
export type TickCardPackQuota={enabled:boolean;remaining:number|null;limit:number|null;resetAt:string};

export const kronikTierCase = `CASE WHEN (a.role='learner' AND a.ticklearn_tier='premium')
  OR (a.role='student' AND EXISTS(SELECT 1 FROM students s
    WHERE s.group_id=a.group_id AND s.name=a.student_name AND s.active=1))
  THEN 'premium' ELSE 'free' END`;

// Expressions here are internal SQL aliases or placeholders, never request values.
export function kronikPeriodUsage(game:string,account:string){
  return `((SELECT count(*) FROM kronik_draws d WHERE d.game_id=${game} AND d.account_id=${account} AND d.created_at>=? AND d.created_at<?)
    +(SELECT count(*) FROM tickcard_pack_opens p WHERE p.game_id=${game} AND p.account_id=${account}
      AND p.week_start IS NOT NULL AND p.opened_at>=? AND p.opened_at<?))`;
}

const limitForTier=`CASE WHEN (${kronikTierCase})='premium'
  THEN coalesce(c.premium_player_weekly_limit,c.player_weekly_limit) ELSE c.player_weekly_limit END`;

async function configuredDrawDays() {
  const rule=await learningDb().prepare('SELECT draw_reset_days AS days FROM kronik_campaigns WHERE game_id=?')
    .bind(kronikGameId).first<{days:number}>();
  return rule?.days??7;
}

export async function readTickCardPackQuota(accountId:string,now=Date.now()):Promise<TickCardPackQuota|null> {
  const days=await configuredDrawDays();
  const {startAt,resetAt}=kronikDrawPeriod(now,days);
  const config=await learningDb().prepare(`SELECT c.pack_limit_enabled AS enabled,
      ${limitForTier} AS drawLimit,${kronikPeriodUsage('c.game_id','a.id')} AS used
    FROM kronik_campaigns c JOIN accounts a ON a.id=? AND a.disabled_at IS NULL
    WHERE c.game_id=? AND c.draw_reset_days=?`)
    .bind(startAt,resetAt,startAt,resetAt,accountId,kronikGameId,days).first<{enabled:number;drawLimit:number;used:number}>();
  if(!config)return null;
  return {enabled:Boolean(config.enabled),
    limit:config.enabled?config.drawLimit:null,
    remaining:config.enabled?Math.max(0,config.drawLimit-config.used):null,resetAt};
}

export async function reserveTickCardPack(account:Account,input:OpenInput,now=Date.now()){
  if(!boundAccountSessionHash(account))return {status:401,quota:null} as const;
  const db=learningDb();
  const live=accountSessionPredicate(account);
  const days=await configuredDrawDays();
  const {startAt,resetAt}=kronikDrawPeriod(now,days);
  const week=kronikWeekStart(now);
  // This write and the Quiz draw write each check the combined usage atomically.
  const row=await db.prepare(`INSERT INTO tickcard_pack_opens(account_id,game_id,form,pack_id,week_start,opened_at)
    SELECT a.id,c.game_id,?,?,CASE WHEN c.pack_limit_enabled=1 THEN ? ELSE NULL END,?
    FROM kronik_campaigns c JOIN accounts a ON a.id=? AND a.disabled_at IS NULL
    WHERE c.game_id=? AND c.draw_reset_days=? AND (${live.sql})
      AND (c.pack_limit_enabled=0 OR ${kronikPeriodUsage('c.game_id','a.id')}<${limitForTier})
    ON CONFLICT(account_id,game_id,pack_id) DO NOTHING RETURNING form`)
    .bind(input.form,input.packId,week,new Date(now).toISOString(),account.id,kronikGameId,days,...live.args,startAt,resetAt,startAt,resetAt)
    .first<{form:number}>();
  const existing=row??await db.prepare(`SELECT form FROM tickcard_pack_opens
    WHERE account_id=? AND game_id=? AND pack_id=? AND (${live.sql})`)
    .bind(account.id,kronikGameId,input.packId,...live.args).first<{form:number}>();
  const quota=await readTickCardPackQuota(account.id,now);
  if(existing)return {status:existing.form===input.form?200:409,quota};
  if(!quota)return {status:503,quota};
  return {status:quota.remaining===0?429:403,quota};
}
