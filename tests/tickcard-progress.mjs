import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createFixtureLoader} from './fixture-loader.mjs';

const sql=new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,disabled_at TEXT);
  CREATE TABLE sessions(account_id TEXT,token_hash TEXT,expires_at TEXT);
  INSERT INTO accounts(id) VALUES('a'),('b');
  INSERT INTO sessions VALUES('a','session-a','9999'),('b','session-b','9999');`);
sql.exec(readFileSync(new URL('../drizzle/0080_tickcard_game_progress.sql',import.meta.url),'utf8'));
const statement=(query,args=[])=>({
  bind:(...values)=>statement(query,values),
  first:async()=>sql.prepare(query).get(...args)??null,
  all:async()=>({results:sql.prepare(query).all(...args)}),
});
globalThis.__tickCardSaveDb={prepare:statement};
const load=createFixtureLoader({
  runtimeFiles:['lib/auth.ts','lib/learning-server.ts'],
  runtimeUrl:'data:text/javascript,export const learningDb=()=>globalThis.__tickCardSaveDb,hashToken=async x=>x;',
  environmentUrl:'data:text/javascript,export const env={};',
});
const {bindAccountSession}= (await load('lib/account-session.ts')).module;
const {saveTickCardProgress,readTickCardProgress,tickCardSaveInput,tickCardProgressScope}=
  (await load('lib/tickcard-progress-server.ts')).module;
const a=bindAccountSession({id:'a'},'session-a');
const b=bindAccountSession({id:'b'},'session-b');
assert.notEqual(await tickCardProgressScope(a),await tickCardProgressScope(b));
const pack={id:'pack-1',volume:2,cards:Array.from({length:10},(_,i)=>({id:'F4S-'+i,fresh:true})),nextIndex:3};
const progress={owned:{'F4S-0':2},ranks:{'badge-1':2},checkpoint:{ownedCounts:{'F4S-0':2},pack},history:[pack]};
const first={form:4,revision:0,saveId:crypto.randomUUID(),progress};
assert.equal(tickCardSaveInput.safeParse(first).success,true);
assert.equal(tickCardSaveInput.safeParse({...first,form:6}).success,false);
assert.deepEqual(await saveTickCardProgress(a,first),{status:200,revision:1});
assert.deepEqual(await saveTickCardProgress(a,first),{status:200,revision:1});
assert.deepEqual(await readTickCardProgress(b.id),[]);
assert.equal((await readTickCardProgress(a.id))[0].progress.checkpoint.pack.nextIndex,3);
const next={...first,revision:1,saveId:crypto.randomUUID(),progress:{...progress,checkpoint:{...progress.checkpoint,pack:{...pack,nextIndex:4}}}};
assert.deepEqual(await saveTickCardProgress(a,next),{status:200,revision:2});
assert.deepEqual(await saveTickCardProgress(a,{...next,saveId:crypto.randomUUID()}),{status:409});
assert.equal((await readTickCardProgress(a.id))[0].progress.checkpoint.pack.nextIndex,4);
assert.deepEqual(await saveTickCardProgress(b,{...first,form:1}),{status:200,revision:1});
assert.equal((await readTickCardProgress(b.id))[0].form,1);
sql.exec("DELETE FROM sessions WHERE token_hash='session-a'");
assert.deepEqual(await saveTickCardProgress(a,{...first,form:2}),{status:409});
assert.equal((await readTickCardProgress(a.id)).length,1);
console.log('PASS account-isolated saves, pack position, independent forms, repeat requests, concurrent writes and revoked sessions.');
