import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {drizzle} from 'drizzle-orm/d1';
import {createFixtureLoader} from './fixture-loader.mjs';

const sqlite = new DatabaseSync(':memory:');
for (const file of fs.readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort()) sqlite.exec(fs.readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
const queries=[];
function statement(sql,values=[]){const execute=(arrays=false)=>{assert(values.length<=100,'D1 bind limit');queries.push(sql);const s=sqlite.prepare(sql);if(arrays)s.setReturnArrays(true);return s.columns().length?{results:s.all(...values),meta:{changes:0}}:{results:[],meta:s.run(...values)};};return{bind:(...v)=>statement(sql,v),all:async()=>execute(),first:async()=>execute().results[0]||null,raw:async()=>execute(true).results,run:async()=>execute(),execute};}
const d1={prepare:statement,batch:async items=>{sqlite.exec('BEGIN');try{const r=items.map(s=>s.execute());sqlite.exec('COMMIT');return r;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};

const runtime=globalThis.__startup={
  getDb:()=>drizzle(d1),learningDb:()=>d1,env:{DB:d1,ADMIN_PERMISSIONS_MODE:'enforced'},
  cookies:async()=>({get:name=>name==='tuition_session'&&token?{value:token}:undefined}),
  selectedGroup:async a=>({id:a.groupId}),
  OWNER_EMAIL:'owner@startup.example.test',isOwnerAccount:()=>false,
  first:async(sql,...v)=>statement(sql,v).first(),rows:async(sql,...v)=>(await statement(sql,v).all()).results,
  pdfLimits:()=>({total:1000000,perFile:100000}),pdfBucket:()=>({}),
  operationId:value=>String(value),operationHash:()=>{throw Error('Unexpected write in state test');},
  learningCalls:0,classCalls:0,
  learningState:async()=>{runtime.learningCalls++;return{materials:[],homework:[],submissions:[],studyBlocks:[],eligible:[]};},
  classroomsState:async()=>{runtime.classCalls++;return[];},
};
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const runtimeUrl=data('export const {getDb,learningDb,env,cookies,selectedGroup,OWNER_EMAIL,isOwnerAccount,first,rows,pdfLimits,pdfBucket,operationId,operationHash,learningState,classroomsState}=globalThis.__startup');
const nextUrl=data('export const NextResponse={json:(data,options)=>Response.json(data,options)};');
const load=createFixtureLoader({runtimeUrl,environmentUrl:runtimeUrl,
  runtimeFiles:['lib/learning-server.ts','lib/learning-operations.ts','lib/owner.ts','lib/groups-server.ts','lib/pdf-storage.ts'],
  transform:(file,src)=>(file==='app/api/state/route.ts'?src.replace('"@/lib/classrooms-server"',JSON.stringify(runtimeUrl)):src).replace(/(['"])(next\/server|next\/headers|@\/db)\1/g,(_,q,id)=>JSON.stringify(id==='next/server'?nextUrl:runtimeUrl))});
const module=async file=>(await load(file)).module;
const now=new Date().toISOString(); let token='session-a';
for(const [id,role,teacher,student] of [['teacher-a','teacher','Teacher A',null],['teacher-b','teacher','Teacher B',null],['student-a','student',null,'Student A'],['admin','admin',null,null],['google-setup','student',null,'Student A']]) sqlite.prepare('INSERT INTO accounts(id,email,name,role,teacher_name,student_name,created_at,name_confirmed_at,activated_at)VALUES(?,?,?,?,?,?,?,?,?)').run(id,id+'@example.test',id,role,teacher,student,now,now,now);
for(const id of ['teacher-a','teacher-b','student-a','admin'])sqlite.prepare('INSERT INTO local_credentials(account_id,username,password_hash,must_change_password,updated_at) VALUES(?,?,?,0,?)').run(id,id,'fixture-only',now);
sqlite.prepare('INSERT INTO google_identities(subject,account_id,email,linked_at)VALUES(?,?,?,?)').run('proof','google-setup','setup@example.test',now);

const permissions=await module('lib/admin-permissions.ts');
sqlite.prepare("INSERT INTO admin_permission_profiles(group_id,account_id,revision,grants_json,origin,updated_at) SELECT group_id,id,1,?,'new',? FROM accounts WHERE id='admin'").run(JSON.stringify(permissions.normalizeAdminGrants([...permissions.SUPPORTED_ADMIN_GRANTS])),now);
const auth=await module('lib/auth.ts');
async function login(id,expires=Date.now()+60000){token='session-'+id;sqlite.prepare('INSERT OR REPLACE INTO sessions(token_hash,account_id,expires_at)VALUES(?,?,?)').run(await auth.hashToken(token),id,new Date(expires).toISOString());}
await login('teacher-a');queries.length=0;assert.equal((await auth.currentBusinessAccount()).id,'teacher-a');assert.equal(queries.length,1,'Identity must be fetched with a single query');assert.ok(!queries[0].includes('password_hash'));
await login('google-setup');assert.equal(await auth.currentBusinessAccount(),null);assert.equal((await auth.currentAccount()).id,'google-setup');
await login('teacher-a',Date.now()-1000);assert.equal(await auth.currentAccount(),null);
await login('teacher-a');sqlite.prepare("UPDATE accounts SET disabled_at=? WHERE id='teacher-a'").run(now);assert.equal(await auth.currentAccount(),null);sqlite.prepare("UPDATE accounts SET disabled_at=NULL WHERE id='teacher-a'").run();
sqlite.prepare("UPDATE local_credentials SET must_change_password=1 WHERE account_id='teacher-a'").run();assert.equal(await auth.currentBusinessAccount(),null);sqlite.prepare("UPDATE local_credentials SET must_change_password=0 WHERE account_id='teacher-a'").run();

for(const suffix of ['A','B']){sqlite.prepare('INSERT INTO teachers(name,created_at)VALUES(?,?)').run('Teacher '+suffix,now);sqlite.prepare('INSERT INTO students(name,name_key,created_at)VALUES(?,?,?)').run('Student '+suffix,suffix,now);sqlite.prepare('INSERT INTO plans(key,student,subject,teacher_name,created_at)VALUES(?,?,?,?,?)').run('Student '+suffix+'|Science','Student '+suffix,'Science','Teacher '+suffix,now);}
for(const [id,student,teacher,status] of [['own','Student A','Teacher A','scheduled'],['cancel','Student A','Teacher A','cancelled'],['foreign','Student B','Teacher B','scheduled'],['inactive','Student B','Teacher A','scheduled']])sqlite.prepare('INSERT INTO lessons(id,student,subject,teacher_name,planned_start,planned_end,status,created_by,updated_at)VALUES(?,?,?,?,?,?,?,?,?)').run(id,student,'Science',teacher,id==='inactive'?'2026-10-11T12:00:00Z':'2026-10-10T12:00:00Z',id==='inactive'?'2026-10-11T13:00:00Z':'2026-10-10T13:00:00Z',status,'fixture',now);
const route=await module('app/api/state/route.ts');
const get=async scope=>{const response=await route.GET(new Request('https://example.test/api/state?month=2026-10'+(scope?'&scope='+scope:'')));return{status:response.status,data:await response.json()};};
await login('teacher-a');queries.length=0;let response=await get('core');assert.equal(response.status,200);assert.deepEqual(response.data.lessons.map(l=>l.id).sort(),['cancel','own']);assert.equal(runtime.learningCalls,0);assert.equal(runtime.classCalls,0);assert.equal(response.data.users,undefined);assert.ok(queries.some(q=>/FROM lessons l\b/i.test(q)&&/l\.teacher_name\s*=\s*\?/.test(q)));assert.equal((await get('accounts')).status,403);assert.equal((await get('activity')).status,403);
response=await get('learning');assert.deepEqual(response.data.loadedScopes,['learning']);assert.equal(response.data.lessons,undefined);assert.equal(runtime.learningCalls,1);
response=await get();assert.ok(response.data.learning);assert.ok(response.data.classrooms);assert.ok(response.data.terms);assert.deepEqual(response.data.lessons.map(l=>l.id).sort(),['cancel','own']);
await login('student-a');response=await get('core');assert.deepEqual(response.data.lessons.map(l=>l.id),['own']);assert.equal(response.data.plans,undefined);assert.equal(response.data.users,undefined);
await login('admin');response=await get('core');assert.equal(response.data.lessons.length,4);assert.equal(response.data.users,undefined);response=await get('accounts');assert.equal(response.data.users.length,5);assert.ok(!JSON.stringify(response.data).includes('fixture-only'));assert.equal((await get('invalid')).status,400);
token=null;assert.equal((await get('core')).status,401);
sqlite.close();console.log('PASS startup: one identity query; expiry/disabled/setup/password gates; role-filtered SQL; teacher active plans; student cancellation privacy; lazy scopes; admin-only scopes; compatible full response; no credential hashes returned.');
