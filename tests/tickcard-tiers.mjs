import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createFixtureLoader} from './fixture-loader.mjs';
import {kronikDrawPeriod,kronikGameId,kronikVersion,kronikWeekStart,rarityNames} from '../lib/kronik-rewards-rules.ts';

const sqlite=new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE tuition_groups(id TEXT PRIMARY KEY);
  CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT,group_id TEXT,student_name TEXT,disabled_at TEXT,ticklearn_tier TEXT);
  CREATE TABLE sessions(account_id TEXT,token_hash TEXT,expires_at TEXT);
  CREATE TABLE students(group_id TEXT,name TEXT,active INTEGER);
  CREATE TABLE quizzes(id TEXT PRIMARY KEY,group_id TEXT,title TEXT,question_count INTEGER,visibility TEXT,deleted_at TEXT,public_blocked_at TEXT);
  CREATE TABLE quiz_publications(quiz_id TEXT,status TEXT);
  INSERT INTO tuition_groups VALUES('next-genn-edu');
  INSERT INTO students VALUES('next-genn-edu','Tuition student',1),('next-genn-edu','Former student',0);
  INSERT INTO quizzes VALUES('quiz-test-eligible-one','next-genn-edu','Sejarah test',1,'public',NULL,NULL);
`);
for (const [id,role,group,name,tier] of [
  ['admin','admin','next-genn-edu',null,null],
  ['free','learner',null,null,'free'],
  ['subscriber','learner',null,null,'premium'],
  ['tuition','student','next-genn-edu','Tuition student','free'],
  ['former','student','next-genn-edu','Former student','free'],
]){
  sqlite.prepare('INSERT INTO accounts VALUES(?,?,?,?,?,NULL,?)').run(id,id+'@example.test',role,group,name,tier);
  sqlite.prepare("INSERT INTO sessions VALUES(?,?,'9999-01-01T00:00:00.000Z')").run(id,id+'-session');
}
const migrate=file=>sqlite.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
migrate('0078_kronik_card_rewards.sql');
sqlite.prepare(`INSERT INTO kronik_campaigns(game_id,group_id,opens_at,updated_at,player_weekly_limit) VALUES(?,'next-genn-edu','2020','2020',6)`).run(kronikGameId);
migrate('0079_kronik_tier_rules.sql');
migrate('0081_tickcard_pack_limits.sql');
migrate('0082_tickcard_draw_reset.sql');
let beforeDraw;
const prepare=(sql,args=[])=>{
  const all=()=>({results:sqlite.prepare(sql).all(...args)});
  return {
    bind:(...next)=>prepare(sql,next),
    all:async()=>all(),
    first:async()=>{
      if(sql.startsWith('INSERT INTO kronik_draws')&&beforeDraw){const callback=beforeDraw;beforeDraw=null;callback();}
      return sqlite.prepare(sql).get(...args)??null;
    },
  };
};
const deck=rarityNames.map(rarity=>({id:rarity,name:rarity,rarity,image:'assets/cards/'+rarity+'.webp'}));
globalThis.__tickCardTiers={db:{prepare,batch:async statements=>Promise.all(statements.map(s=>s.all()))},
  assets:{get:async()=>({size:600,json:async()=>deck})}};
const load=createFixtureLoader({
  runtimeFiles:['lib/auth.ts','lib/learning-server.ts','lib/owner.ts'],
  runtimeUrl:'data:text/javascript,export const learningDb=()=>globalThis.__tickCardTiers.db,isOwnerAccount=()=>false;',
  environmentUrl:'data:text/javascript,export const env={TICKGAME_ASSETS:globalThis.__tickCardTiers.assets};',
});
const {readKronikAdmin,updateKronikAdmin,readKronikPlayer,drawKronikCard}=(await load('lib/kronik-rewards.ts')).module;
const {bindAccountSession}=(await load('lib/account-session.ts')).module;
const {reserveTickCardPack}=(await load('lib/tickcard-pack-quota.ts')).module;
const actor=id=>({accountId:id,access:id==='admin'?'admin':'reader',groupId:['free','subscriber'].includes(id)?null:'next-genn-edu'});
const admin=actor('admin');
const original=await (await readKronikAdmin(admin)).json();
assert.deepEqual(original.tiers.free,original.tiers.premium,'existing rule also initializes the new tier');
assert.equal(original.tiers.free.drawLimit,6);
assert.equal(original.drawResetDays,7);
const settings={...original,quizIds:['quiz-test-eligible-one'],enabled:true,rewardLimit:1,tiers:{
  free:{drawLimit:1,weights:[10000,0,0,0,0,0]},premium:{drawLimit:3,weights:[0,0,0,0,0,10000]},
}};
assert.equal((await readKronikAdmin(actor('free'))).status,403);
assert.equal((await updateKronikAdmin(actor('free'),settings)).status,403);
assert.equal((await updateKronikAdmin(admin,settings)).status,200);
for(const id of ['free','subscriber','tuition','former']){
  for(let i=0;i<4;i++)sqlite.prepare(`INSERT INTO kronik_tickets VALUES(?,?,?,?,?,0)`).run(id+i,kronikGameId,id,'quiz-'+i,String(i));
}
const read=id=>readKronikPlayer(actor(id));
const draw=(id,request=crypto.randomUUID())=>drawKronikCard(actor(id),kronikVersion,request);
assert.equal((await draw('free')).status,200);
assert.equal((await read('free')).cards[0].rarity,'C');
assert.equal((await draw('free')).status,409);
assert.equal((await read('free')).tickets,3);
assert.equal((await read('former')).drawsRemaining,1);
for(const id of ['subscriber','tuition']) assert.equal((await read(id)).drawsRemaining,3);
const paid=await Promise.all(['subscriber','tuition'].map(async id=>(await (await draw(id)).json()).draw));
assert.ok(paid.every(result=>result.rarity==='SP'));
assert.equal(paid.reduce((sum,result)=>sum+result.rewarded,0),1,'both tiers share one reward cap');
sqlite.exec("UPDATE accounts SET ticklearn_tier='premium' WHERE id='free'");
assert.equal((await read('free')).drawsRemaining,2,'tier changes do not reset draws');
const ticketCount=(await read('free')).tickets;
beforeDraw=()=>sqlite.exec("UPDATE accounts SET ticklearn_tier='free' WHERE id='free'");
assert.equal((await draw('free')).status,409,'a concurrent tier change invalidates an uncommitted roll');
assert.equal((await read('free')).tickets,ticketCount);

const open=(id,form,packId)=>reserveTickCardPack(bindAccountSession({id},id+'-session'),{form,packId});
async function saveSettings(changes){
  const {revision}=await (await readKronikAdmin(admin)).json();
  return updateKronikAdmin(admin,{...settings,...changes,revision});
}
assert.equal((await saveSettings({enabled:false,quizIds:[]})).status,200);
assert.equal((await open('free',4,'a-b-c-1')).status,429,'an existing task draw uses one opening');
assert.equal((await open('former',4,'a-b-c-1')).status,200,'original packs work without a Quiz campaign');
assert.equal((await open('former',4,'a-b-c-1')).status,200,'retry uses the same receipt');
assert.equal((await open('former',5,'a-b-c-2')).status,429,'switching forms cannot renew the limit');
const subscriberOpens=await Promise.all([1,2,3].map(i=>open('subscriber',5,'a-b-d-'+i)));
assert.deepEqual(subscriberOpens.map(({status})=>status).sort(),[200,200,429]);
assert.equal(subscriberOpens[2].quota.remaining,0);
assert.equal((await saveSettings({})).status,200);
assert.equal((await draw('former')).status,409,'an original pack also uses one task draw');
sqlite.exec("DELETE FROM sessions WHERE account_id='tuition'");
assert.equal((await open('tuition',4,'a-b-c-3')).status,403,'a signed-out session cannot reserve a pack');
assert.equal((await saveSettings({packLimitEnabled:false})).status,200);
assert.equal((await open('former',4,'a-b-c-4')).quota.enabled,false);
assert.equal(sqlite.prepare("SELECT week_start FROM tickcard_pack_opens WHERE pack_id='a-b-c-4'").get().week_start,null);
const now=Date.now();
const day=kronikDrawPeriod(now,1), custom=kronikDrawPeriod(now,3);
assert.equal(kronikDrawPeriod(now,7).startAt,kronikWeekStart(now));
assert.match(day.resetAt,/T16:00:00\.000Z$/,'daily quota resets at Malaysian midnight');
assert.equal(Date.parse(custom.resetAt)-Date.parse(custom.startAt),3*86_400_000);
assert.equal((await saveSettings({drawResetDays:31})).status,400);
assert.equal((await saveSettings({packLimitEnabled:true,drawResetDays:1})).status,200);
assert.equal((await open('former',4,'a-b-c-5')).status,429,'changing the interval still counts openings inside it');
const afterDailyReset=await reserveTickCardPack(bindAccountSession({id:'former'},'former-session'),
  {form:4,packId:'a-b-c-6'},Date.parse(day.resetAt));
assert.equal(afterDailyReset.status,200);
assert.equal(afterDailyReset.quota.remaining,0);
assert.equal((await saveSettings({packLimitEnabled:true,drawResetDays:3})).status,200);
assert.equal((await read('former')).resetAt,custom.resetAt);
assert.equal((await read('subscriber')).rewardsRemaining,0,'changing draw cycle keeps the weekly prize cap');
console.log('PASS free and paid odds, original pack limits, shared per-account usage and prize cap, retries, live tier changes, and admin access.');
