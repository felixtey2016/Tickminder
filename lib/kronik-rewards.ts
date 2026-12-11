import { env } from 'cloudflare:workers';
import { z } from 'zod';
import type { Account } from './auth';
import { DEFAULT_GROUP_ID } from './group-data';
import { isOwnerAccount } from './owner';
import { learningDb } from './learning-server';
import { bundlePrefix } from './tickgame-studio-server';
import {kronikTierCase,kronikPeriodUsage} from './tickcard-pack-quota';
import { kronikDrawPeriod, kronikGameId, kronikRandomInt, kronikWeekStart, maxKronikResetDays, rarityNames, type KronikCard, type KronikDraw, type KronikTier, type KronikTierRules } from './kronik-rewards-rules';

type Campaign = {
  group_id: string; quiz_ids_json: string; enabled: number; min_score_percent: number;
  player_weekly_limit: number; reward_weekly_limit: number; weights_json: string; opens_at: string; revision: number;
  premium_player_weekly_limit: number|null; premium_weights_json: string|null; pack_limit_enabled:number;
  draw_reset_days:number;
};
export type KronikViewer = { accountId: string; groupId: string|null; access: 'admin'|'reader' };
const db = learningDb;
const campaign = () => db().prepare('SELECT * FROM kronik_campaigns WHERE game_id=?').bind(kronikGameId).first<Campaign>();
const integer = (min: number,max: number) => z.number().int().min(min).max(max);
const quizId = z.string().regex(/^[a-zA-Z0-9_-]{16,100}$/);
const tierSettings = z.object({
  drawLimit: integer(1,100),
  weights: z.array(integer(0,10000)).length(rarityNames.length),
}).refine(tier=>tier.weights.reduce((sum,weight)=>sum+weight,0)===10000);
const settings = z.object({
  quizIds: z.array(quizId).max(30),
  enabled: z.boolean(),
  packLimitEnabled: z.boolean().optional(),
  drawResetDays: integer(1,maxKronikResetDays).optional(),
  minScore: integer(0,100),
  tiers: z.object({free:tierSettings,premium:tierSettings}),
  rewardLimit: integer(0,100),
  revision: integer(0,2_000_000_000),
}).refine(input => (!input.enabled || input.quizIds.length>0) && new Set(input.quizIds).size===input.quizIds.length);
const cardSchema = z.array(z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  name: z.string().trim().min(1).max(240),
  rarity: z.enum(rarityNames),
  image: z.string().regex(/^assets\/cards\/[A-Za-z0-9_-]+\.webp$/),
})).min(1).max(2000);
let cachedDeck: { version: string; cards: KronikCard[] } | undefined;

async function deck(version: string) {
  if (cachedDeck?.version===version) return cachedDeck.cards;
  const item = await env.TICKGAME_ASSETS?.get(bundlePrefix(kronikGameId,version)+'data/ticklearn_reward_deck.json');
  if (!item || item.size>400_000) return null;
  const parsed = cardSchema.safeParse(await item.json());
  if (!parsed.success || new Set(parsed.data.map(card=>card.id)).size!==parsed.data.length ||
      !rarityNames.every(rarity => parsed.data.some(card=>card.rarity===rarity))) return null;
  cachedDeck = {version,cards:parsed.data};
  return parsed.data;
}

export const kronikReply = (data: unknown,status=200) => Response.json(data,{
  status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'},
});

// Quiz results and claim use the same server-side eligibility check.
const eligible = `SELECT c.game_id,c.group_id,p.quiz_id
  FROM kronik_campaigns c JOIN quiz_practice_attempts p ON p.group_id=c.group_id
  WHERE c.game_id=? AND c.enabled=1 AND p.id=? AND p.account_id=? AND p.group_id=?
    AND p.quiz_id IN(SELECT value FROM json_each(c.quiz_ids_json))
    AND p.status='submitted' AND p.discarded_at IS NULL AND p.submitted_at>=c.opens_at
    AND (c.min_score_percent=0 OR (p.pending_manual=0 AND p.total_score>0
      AND p.score*100>=p.total_score*c.min_score_percent))`;

export async function kronikQuizTicket(actor: Account, attempt: string, claim: boolean) {
  if (!quizId.safeParse(attempt).success || !actor.groupId || !['student','learner'].includes(actor.role)) return null;
  const args = [kronikGameId,attempt,actor.id,actor.groupId];
  if (claim) {
    await db().prepare(`INSERT INTO kronik_tickets(id,game_id,account_id,quiz_id,issued_at)
      SELECT ?,game_id,?,quiz_id,? FROM (${eligible}) WHERE true
      ON CONFLICT(game_id,account_id,quiz_id) DO NOTHING`)
      .bind(crypto.randomUUID(),actor.id,new Date().toISOString(),...args).run();
  }
  return db().prepare(`SELECT EXISTS(
    SELECT 1 FROM kronik_tickets t WHERE t.game_id=e.game_id AND t.account_id=? AND t.quiz_id=e.quiz_id
  ) AS claimed FROM (${eligible}) e`).bind(actor.id,...args).first<{claimed:number}>();
}

const drawColumns = 'request_id AS requestId,card_id AS cardId,card_name AS cardName,rarity,rewarded,created_at AS createdAt';
const playerTier = `(SELECT ${kronikTierCase}
  FROM accounts a WHERE a.id=? AND a.disabled_at IS NULL
    AND coalesce(a.group_id,?)=? AND a.role IN ('student','learner','pending'))`;

function rulesFor(config:Campaign,tier:KronikTier):KronikTierRules {
  return {
    drawLimit: tier==='premium' ? config.premium_player_weekly_limit??config.player_weekly_limit : config.player_weekly_limit,
    weights: JSON.parse(tier==='premium' ? config.premium_weights_json??config.weights_json : config.weights_json) as number[],
  };
}

export async function readKronikPlayer(viewer: KronikViewer) {
  const config = await campaign();
  if (!config || (viewer.groupId??DEFAULT_GROUP_ID)!==config.group_id) return null;
  const now=Date.now();
  const week = kronikWeekStart(now);
  const {startAt,resetAt}=kronikDrawPeriod(now,config.draw_reset_days);
  const results = await db().batch([
    db().prepare(`SELECT
      (SELECT count(*) FROM kronik_tickets WHERE game_id=? AND account_id=? AND used=0) AS tickets,
      ${kronikPeriodUsage('?','?')} AS draws,
      (SELECT count(*) FROM kronik_draws WHERE game_id=? AND week_start=? AND rewarded=1) AS rewards,
      ${playerTier} AS tier`)
      .bind(kronikGameId,viewer.accountId,kronikGameId,viewer.accountId,startAt,resetAt,
        kronikGameId,viewer.accountId,startAt,resetAt,kronikGameId,week,viewer.accountId,DEFAULT_GROUP_ID,config.group_id),
    db().prepare(`SELECT ${drawColumns} FROM kronik_draws WHERE game_id=? AND account_id=? ORDER BY created_at DESC LIMIT 60`)
      .bind(kronikGameId,viewer.accountId),
  ]);
  const totals = results[0].results[0] as {tickets:number;draws:number;rewards:number;tier:KronikTier|null};
  const rules=rulesFor(config,totals.tier??'free');
  return {
    tickets: totals.tickets, canDraw: Boolean(totals.tier), enabled: Boolean(config.enabled),
    drawsRemaining: Math.max(0,rules.drawLimit-totals.draws),
    rewardsRemaining: Math.max(0,config.reward_weekly_limit-totals.rewards),
    resetAt, weights: rules.weights,
    cards: results[1].results as KronikDraw[],
  };
}

export async function drawKronikCard(viewer: KronikViewer, version: string, requestId: string) {
  if (!z.string().uuid().safeParse(requestId).success) return kronikReply({error:'invalid'},400);
  const readDraw = () => db().prepare(`SELECT ${drawColumns} FROM kronik_draws WHERE game_id=? AND account_id=? AND request_id=?`)
    .bind(kronikGameId,viewer.accountId,requestId).first<KronikDraw>();
  const previous = await readDraw();
  if (previous) return kronikReply({draw:previous});
  const config = await campaign();
  if (!config?.enabled || (viewer.groupId??DEFAULT_GROUP_ID)!==config.group_id) return kronikReply({error:'closed'},409);
  const identity = await db().prepare(`SELECT ${playerTier} AS tier`)
    .bind(viewer.accountId,DEFAULT_GROUP_ID,config.group_id).first<{tier:KronikTier|null}>();
  if (!identity?.tier) return kronikReply({error:'forbidden'},403);
  const {tier}=identity;
  const {drawLimit,weights}=rulesFor(config,tier);
  const cards = await deck(version);
  if (!cards) return kronikReply({error:'deck'},503);
  let roll = kronikRandomInt(10000);
  const index = weights.findIndex(weight => (roll -= weight)<0);
  const pool = cards.filter(card=>card.rarity===rarityNames[index]);
  if (!pool.length) return kronikReply({error:'deck'},503);
  const card = pool[kronikRandomInt(pool.length)];
  const now = Date.now();
  const week = kronikWeekStart(now);
  const {startAt,resetAt}=kronikDrawPeriod(now,config.draw_reset_days);
  // One write serializes the quota check, draw receipt and trigger that consumes the ticket.
  const result = await db().prepare(`INSERT INTO kronik_draws
    (game_id,account_id,request_id,ticket_id,week_start,card_id,card_name,rarity,rewarded,created_at)
    SELECT c.game_id,t.account_id,?,t.id,?,?,?,?,CASE WHEN ?='SP' AND
      (SELECT count(*) FROM kronik_draws d WHERE d.game_id=c.game_id AND d.week_start=? AND d.rewarded=1)
       < c.reward_weekly_limit THEN 1 ELSE 0 END,?
    FROM kronik_campaigns c JOIN kronik_tickets t ON t.id=(
      SELECT id FROM kronik_tickets WHERE game_id=c.game_id AND account_id=? AND used=0 ORDER BY issued_at,id LIMIT 1)
    WHERE c.game_id=? AND c.revision=? AND c.enabled=1 AND c.group_id=?
    AND ${playerTier}=?
    AND ${kronikPeriodUsage('c.game_id','t.account_id')} < ?
    ON CONFLICT(game_id,account_id,request_id) DO NOTHING RETURNING ${drawColumns}`)
    .bind(requestId,week,card.id,card.name,card.rarity,card.rarity,week,new Date(now).toISOString(),
      viewer.accountId,kronikGameId,config.revision,config.group_id,viewer.accountId,DEFAULT_GROUP_ID,config.group_id,tier,startAt,resetAt,startAt,resetAt,drawLimit)
    .first<KronikDraw>();
  const draw = result ?? await readDraw();
  return draw ? kronikReply({draw}) : kronikReply({error:'unavailable'},409);
}

export async function campaignAdmin(viewer: KronikViewer) {
  if (viewer.access!=='admin') return null;
  const [config,account] = await Promise.all([campaign(),db().prepare(`SELECT id,email,role,group_id AS groupId
    FROM accounts WHERE id=? AND disabled_at IS NULL AND role='admin'`)
    .bind(viewer.accountId).first<Pick<Account,'id'|'email'|'role'|'groupId'>>()]);
  if (!config || !account || account.groupId!==config.group_id && !isOwnerAccount(account)) return null;
  return config;
}

export async function readKronikAdmin(viewer: KronikViewer) {
  const config = await campaignAdmin(viewer);
  if (!config) return kronikReply({error:'forbidden'},403);
  const quizzes = await db().prepare(`SELECT id,title FROM quizzes WHERE group_id=? AND question_count>0
    AND deleted_at IS NULL AND public_blocked_at IS NULL
    AND (visibility<>'private' OR EXISTS(SELECT 1 FROM quiz_publications pub WHERE pub.quiz_id=quizzes.id AND pub.status='approved')
      OR id IN(SELECT value FROM json_each(?)))
    ORDER BY title,id LIMIT 1000`).bind(config.group_id,config.quiz_ids_json).all<{id:string;title:string}>();
  return kronikReply({
    quizzes: quizzes.results, quizIds: JSON.parse(config.quiz_ids_json),
    tiers:{free:rulesFor(config,'free'),premium:rulesFor(config,'premium')},
    revision: config.revision, enabled: Boolean(config.enabled), packLimitEnabled:Boolean(config.pack_limit_enabled), minScore: config.min_score_percent,
    drawResetDays:config.draw_reset_days, rewardLimit: config.reward_weekly_limit,
  });
}

export async function updateKronikAdmin(viewer: KronikViewer, payload: unknown) {
  const config = await campaignAdmin(viewer);
  if (!config) return kronikReply({error:'forbidden'},403);
  const input = settings.safeParse(payload);
  if (!input.success) return kronikReply({error:'settings'},400);
  const {quizIds,tiers,enabled,packLimitEnabled,drawResetDays,minScore,rewardLimit,revision} = input.data;
  const quizJson = JSON.stringify(quizIds);
  const now = new Date().toISOString();
  const changed = await db().prepare(`UPDATE kronik_campaigns SET quiz_ids_json=?,enabled=?,pack_limit_enabled=?,
    draw_reset_days=?, min_score_percent=?, player_weekly_limit=?, reward_weekly_limit=?, weights_json=?,
    premium_player_weekly_limit=?, premium_weights_json=?, revision=revision+1,
    updated_by=?, updated_at=?, opens_at=CASE WHEN enabled=0 AND ?=1 THEN ? ELSE opens_at END
    WHERE game_id=? AND revision=?
    AND NOT EXISTS(SELECT 1 FROM json_each(?) entry WHERE NOT EXISTS(
      SELECT 1 FROM quizzes q WHERE q.id=entry.value AND q.group_id=kronik_campaigns.group_id AND q.question_count>0
        AND q.deleted_at IS NULL AND q.public_blocked_at IS NULL))
    RETURNING revision`)
    .bind(quizJson,Number(enabled),Number(packLimitEnabled??Boolean(config.pack_limit_enabled)),drawResetDays??config.draw_reset_days,minScore,tiers.free.drawLimit,rewardLimit,JSON.stringify(tiers.free.weights),
      tiers.premium.drawLimit,JSON.stringify(tiers.premium.weights),
      viewer.accountId,now,Number(enabled),now,kronikGameId,revision,quizJson).first();
  if (!changed) return kronikReply({error:'settings-conflict'},409);
  return readKronikAdmin(viewer);
}

export async function kronikCardArt(version: string, id: string, now: number) {
  const card = (await deck(version))?.find(entry=>entry.id===id);
  const object = card && await env.TICKGAME_ASSETS?.get(bundlePrefix(kronikGameId,version)+card.image);
  if (!object) return new Response(null,{status:404});
  return new Response(object.body,{headers:{
    'Content-Type':'image/webp','Content-Length':String(object.size),'X-Content-Type-Options':'nosniff',
    'Cache-Control':'private, max-age=600','Expires':new Date(now+600_000).toUTCString(),
  }});
}
