import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

// Actual AccountDirectory, BulkDeleteTool, Radix dialog and global error host.
// Only APIs/data are fictional. Every non-loopback request is blocked.
const root=path.resolve(import.meta.dirname,'..'),require=createRequire(import.meta.url);
const {build}=require('esbuild'),postcss=require('postcss'),tailwindModule=require('@tailwindcss/postcss'),tailwind=tailwindModule.default||tailwindModule;
const playwright=process.env.PLAYWRIGHT_MODULE_PATH||'C:/Users/felix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const {chromium}=await import(playwright.startsWith('file:')?playwright:pathToFileURL(playwright).href);
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'tickminder-account-deactivation-')),evidence=process.env.ACCOUNT_UI_EVIDENCE_DIR;
if(evidence)fs.mkdirSync(evidence,{recursive:true});
const labels=[],screenshots=[];let browser,server,origin;
const check=(ok,label)=>{assert(ok,label);labels.push(label);};
const entry=`import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
import {AccountDirectory} from './app/account-directory';
import {invalidatePrivateReads,beginPrivateQuizMutation} from './lib/private-read-lifecycle';
window.notifyOtherTab=()=>invalidatePrivateReads('cross-tab-write');
window.notifyQuiz=()=>beginPrivateQuizMutation()();import {BulkDeleteTool} from './app/bulk-delete';import {AdminPermissionContext} from './app/admin-permission-context';import {installErrorDialogs} from './lib/error-dialogs';import {setLanguage} from './lib/i18n';
import './app/ui-refresh.css';import './app/people-settings-layout.css';import './app/settings-compact.css';import './app/appearance.css';
const params=new URLSearchParams(location.search),language=params.get('lang')||'en',scenario=params.get('scenario')||'',kind=params.get('kind');setLanguage(language);
const rows=[{id:'self',name:'Fictional current admin',role:'admin'},{id:'owner',name:'Fictional owner',role:'admin',isOwner:true},{id:'chief',name:'Fictional chief',role:'admin',isGroupChief:true},{id:'other-admin',name:'Fictional other administrator',role:'admin'},{id:'teacher',name:'Fictional teacher account',role:'teacher',teacherName:'Retained teacher entity',username:'fictional.teacher'},{id:'student',name:'Fictional student account',role:'student',studentName:'Retained student entity'},{id:'parent',name:'Fictional parent account',role:'parent',parentChildren:['Retained child']},{id:'disabled',name:'Fictional disabled account',role:'teacher',disabledAt:'2026-11-01'}];
function App(){const [users,setUsers]=useState(rows),[busy,setBusy]=useState(false),[denied,setDenied]=useState(false);useEffect(()=>installErrorDialogs(),[]);
const grants=['accounts.view',...(kind==='classroom'?['classrooms.view','classrooms.delete']:[]),...(scenario==='reader'||denied?[]:scenario==='disable-only'?['accounts.disable']:['accounts.delete','accounts.restore']),...(scenario==='parent-manager'?['parents.view','parents.manage']:[])];
const actor={id:'self',groupId:'fictional-account-ui',role:'admin',isGroupChief:scenario==='chief',canManageAdministrators:scenario==='chief',adminPermissions:{enforced:true,privileged:false,grants}};
const mutate=async body=>{setBusy(true);try{const response=await fetch(body.action==='permanentDelete'?'/api/manage':'/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const result=await response.json();if(!response.ok) return false;
if(body.action==='permanentDelete')setUsers(previous=>previous.map(user=>body.entries.some(entry=>entry.id===user.id)?{...user,disabledAt:'2026-11-04'}:user));if(body.action==='restoreAccount')setUsers(previous=>previous.map(user=>user.id===body.userId?{...user,disabledAt:null}:user));return true;}finally{setBusy(false);}};
return <AdminPermissionContext.Provider value={actor}><div className='app-shell'><header className='topbar'>Fictional fixed topbar</header><main className='workspace'><button data-testid='revoke' onClick={()=>setDenied(true)}>Revoke fixture permission</button>{kind?<BulkDeleteTool kind={kind} single records={[{id:'classroom',label:'Fictional history classroom'}]} mutate={mutate} busy={busy}/>:<AccountDirectory users={users} actor={actor} teachers={['Retained teacher entity']} students={['Retained student entity']} mutate={mutate} busy={busy} createForm={null}/>}</main></div></AdminPermissionContext.Provider>;}
createRoot(document.getElementById('root')).render(<App/>);`;
const tr=(lang,zh,en)=>lang==='zh'?zh:en;
async function fixture({width=390,language='en',scenario='',kind=''}={}){
 const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),requests=[],external=[],errors=[],native=[];
 const control={failPreview:scenario==='preview-error',blocked:scenario==='blocked',hold:false,release:null};
 page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>{native.push(dialog.message());void dialog.dismiss();});page.setDefaultTimeout(10000);
 await context.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());if(url.origin!==origin){external.push(url.origin);return route.abort('blockedbyclient');}if(!url.pathname.startsWith('/api/'))return route.continue();
 const body=request.postDataJSON();requests.push({path:url.pathname,body});
 const reply=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
 assert(['previewDelete','permanentDelete','restoreAccount'].includes(body.action),'Unexpected fictional account operation');
 if(body.action==='previewDelete'){
  if(control.failPreview){control.failPreview=false;return reply({error:'Fictional preview unavailable. Retry.'},503);}
  return reply({ok:true,previewAt:'2026-11-04T01:00:00.000Z',fingerprint:'fictional-proof',items:control.blocked?[]:body.entries.map(entry=>({id:entry.id,label:entry.kind==='classroom'?'Fictional history classroom':rowsLabel(entry.id),hours:0,checkedIn:0,effects:entry.kind==='classroom'?[{table:'classrooms',count:1,retained:true,action:'archive'},{table:'lessons',count:2,retained:true,action:'retain_history'},{table:'plans',count:1,retained:true,action:'retain_history'}]:[{table:'accounts',count:1,retained:true,action:'disable'},{table:'sessions',count:2,retained:false,action:'revoke'},{table:'students',count:1,retained:true},{table:'plans',count:1,retained:true}]})),blocked:control.blocked?body.entries.map(entry=>({id:entry.id,error:'Fictional protected account'})):[]});
 }
 if(control.hold)await new Promise(resolve=>{control.release=resolve;});
 if(body.action==='permanentDelete')assert(body.confirm===true&&body.fingerprint==='fictional-proof','Confirmation must include preview proof');
 return reply({ok:true,deletedCount:body.entries?.length,deactivatedCount:body.entries?.length,retainedData:true});
 });
 await page.goto(origin+'/?'+new URLSearchParams({lang:language,scenario,kind}),{waitUntil:'networkidle'});await page.locator('.workspace').waitFor();
 return {page,context,requests,control,width,language,native,async close(){check(errors.length===0,'No browser runtime error');check(native.length===0,'No native alert or confirmation interrupted the tested flow');check(external.length===0,'No external service was requested');await context.close();}};
}
function rowsLabel(id){return 'Fictional '+id+' account';}
async function accountRow(f,id='teacher',name='Fictional teacher account'){await f.page.getByRole('searchbox').fill(name);const row=f.page.locator('[data-account-id="'+id+'"]');await row.locator('.people-row-details > summary').click();return row;}
async function openDelete(f,id,name){const row=await accountRow(f,id,name);await row.getByRole('button',{name:tr(f.language,'删除账号（停用登录）','Delete account (disable login)'),exact:true}).click();const dialog=f.page.getByRole('dialog');await dialog.waitFor();return dialog;}
async function capture(f,name){if(evidence){await f.page.screenshot({path:path.join(evidence,name+'.png'),animations:'disabled'});screenshots.push(name);}}
try{
 // Exercise the exact shared mutation-feedback helper, including the old wire
 // action name, so a successful soft operation never claims a permanent wipe.
 const ts=require('typescript'),scheduler=ts.createSourceFile('scheduler.tsx',fs.readFileSync(path.join(root,'app/scheduler.tsx'),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const feedback=scheduler.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='actionSuccessText');assert(feedback);
 const feedbackBundle=await build({stdin:{contents:`import {t,getLanguage,setLanguage} from './lib/i18n';export {setLanguage};export ${feedback.getText(scheduler)}`,loader:'ts',resolveDir:root},bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
 const feedbackModule=await import('data:text/javascript;base64,'+Buffer.from(feedbackBundle.outputFiles[0].text).toString('base64'));
 for(const language of ['zh','en']){feedbackModule.setLanguage(language);for(const [entries,expected]of[[[{kind:'account',id:'a'}],tr(language,'账号登录已停用','Account login disabled')],[[{kind:'classroom',id:'c'}],tr(language,'历史记录保留','Historical records are retained')],[[{kind:'account'},{kind:'classroom'}],tr(language,'所选记录已处理','Selected records processed')]])check(feedbackModule.actionSuccessText('permanentDelete',{entries}).includes(expected),'Actual scheduler success copy matches retained-data semantics '+language);}
 await build({absWorkingDir:root,stdin:{contents:entry,resolveDir:root,sourcefile:'account-deactivation-fixture.tsx',loader:'tsx'},bundle:true,platform:'browser',format:'esm',jsx:'automatic',outfile:path.join(temporary,'ui.js'),assetNames:'assets/[name]-[hash]',loader:{'.woff':'file','.woff2':'file','.ttf':'file'},alias:{'@':root},logLevel:'silent'});
 const globals=await postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,'app/globals.css'),'utf8'),{from:path.join(root,'app/globals.css')}),css=globals.css+'\n'+fs.readFileSync(path.join(temporary,'ui.css'),'utf8');
 server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://fixture.test').pathname;if(pathname==='/ui.css'){res.setHeader('content-type','text/css');return res.end(css);}if(pathname==='/ui.js'||pathname.startsWith('/assets/')){const file=path.join(temporary,pathname.slice(1));assert(file.startsWith(temporary+path.sep));res.setHeader('content-type',pathname.endsWith('.js')?'application/javascript':'font/woff2');return res.end(fs.readFileSync(file));}res.setHeader('content-type','text/html');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ui.css"></head><body><div id="root"></div><script type="module" src="/ui.js"></script></body></html>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 for(const width of [320,390,1280])for(const language of ['en','zh']){
  const f=await fixture({width,language}),dialog=await openDelete(f);await dialog.locator('.delete-impact').waitFor();const copy=await dialog.innerText();
  check(copy.includes(tr(language,'学生、老师、科目配对、班级','Students, teachers, subject pairings, classrooms')),'Account confirmation lists retained business records '+width+'/'+language);
  check(copy.includes(tr(language,'停用登录，保留账号记录','Disable login, keep account record'))&&copy.includes(tr(language,'撤销登录会话','Revoke login sessions')),'Preview distinguishes retained account from revoked sessions');
  check(!copy.includes(tr(language,'永久删除无法恢复','Permanent deletion cannot be undone'))&&!copy.includes(tr(language,'解除功课关联','unlink homework')),'Account confirmation does not promise destructive business cleanup');
  const geometry=await dialog.evaluate(node=>{const r=node.getBoundingClientRect();return{left:r.left,right:r.right,width:innerWidth,scroll:document.documentElement.scrollWidth};});check(geometry.left>=-1&&geometry.right<=geometry.width+1&&geometry.scroll<=geometry.width+1,'Account confirmation fits viewport '+width+'/'+language);
  await capture(f,'account-deactivate-'+width+'-'+language);
  f.control.hold=true;await dialog.getByRole('button',{name:new RegExp('^'+tr(language,'确认停用登录','Confirm disable login'))}).click();
  await f.page.waitForFunction(()=>document.querySelector('[data-pinned-close]')?.disabled===true);check(await dialog.locator('[data-pinned-close]').isVisible(),'Close stays visible but disabled during mutation');await f.page.keyboard.press('Escape');check(await dialog.isVisible(),'Pending confirmation cannot be dismissed by Escape');
  while(!f.control.release)await new Promise(resolve=>setTimeout(resolve,10));f.control.release();await dialog.waitFor({state:'detached'});await f.page.locator('[data-account-id=teacher]').waitFor({state:'detached'});
  const writes=f.requests.filter(r=>r.body.action==='permanentDelete');check(writes.length===1&&writes[0].body.entries.length===1&&writes[0].body.entries[0].kind==='account','Account operation sends only the selected account, never person/plan entries');
  await f.page.getByRole('combobox',{name:tr(language,'显示记录','Show records'),exact:true}).selectOption('removed');const disabled=f.page.locator('[data-account-id=teacher]');await disabled.waitFor();await disabled.locator('.people-row-details > summary').click();
  check(await disabled.getByRole('button',{name:tr(language,'恢复启用','Reactivate'),exact:true}).count()===1,'Disabled account retains an authorized restore entry');
  check(await disabled.getByRole('button',{name:tr(language,'删除账号（停用登录）','Delete account (disable login)'),exact:true}).count()===0&&await f.page.locator('.people-batch').count()===0,'Disabled records offer no repeated or physical deletion entry');await f.close();
 }
 for(const scenario of ['reader','disable-only']){const f=await fixture({scenario}),row=await accountRow(f);check(await row.getByRole('button',{name:'Delete account (disable login)',exact:true}).count()===0,'Missing accounts.delete never grants deletion '+scenario);if(scenario==='disable-only')check(await row.getByRole('button',{name:'Deactivate account',exact:true}).count()===1,'Existing disable-only permission keeps its original action');await f.close();}
 const protectedFixture=await fixture({scenario:'chief'});for(const [id,name]of[['self','Fictional current admin'],['owner','Fictional owner'],['chief','Fictional chief']]){const row=await accountRow(protectedFixture,id,name);check(await row.getByRole('button',{name:'Delete account (disable login)',exact:true}).count()===0,'Self, Owner and group chief remain protected: '+id);}const ordinary=await accountRow(protectedFixture,'other-admin','Fictional other administrator');check(await ordinary.getByRole('button',{name:'Delete account (disable login)',exact:true}).count()===1,'Authorized chief can manage another ordinary administrator');await protectedFixture.close();
 const parent=await fixture();const parentRow=await accountRow(parent,'parent','Fictional parent account');check(await parentRow.getByRole('button',{name:'Delete account (disable login)',exact:true}).count()===0,'Parent accounts still require parents.manage');const otherAdmin=await accountRow(parent,'other-admin','Fictional other administrator');check(await otherAdmin.getByRole('button',{name:'Delete account (disable login)',exact:true}).count()===0,'Ordinary administrator cannot deactivate another administrator');await parent.close();
 const batch=await fixture();await batch.page.locator('.people-batch > summary').click();await batch.page.getByRole('button',{name:'Disable account logins…',exact:true}).click();let batchDialog=batch.page.getByRole('dialog');await batchDialog.locator('.delete-selection').waitFor();
 const options=await batchDialog.locator('.delete-selection label').allTextContents();check(options.length===2&&options.some(s=>s.includes('teacher'))&&options.some(s=>s.includes('student')),'Bulk choices exclude self, Owner, chief, other admins, unmanaged parents and disabled accounts');
 await batchDialog.getByRole('button',{name:'Select all records',exact:true}).click();await batchDialog.getByRole('button',{name:/^Preview deactivation impact/}).click();await batchDialog.locator('.delete-impact').waitFor();await batchDialog.getByRole('button',{name:/^Confirm disable login/}).click();await batchDialog.waitFor({state:'detached'});
 const batchWrite=batch.requests.find(request=>request.body.action==='permanentDelete');check(batchWrite?.body.entries.length===2&&batchWrite.body.entries.every(entry=>entry.kind==='account'),'Bulk confirmation submits account IDs only');await batch.close();
 const retry=await fixture({scenario:'preview-error'});let dialog=await openDelete(retry);await dialog.getByRole('alert').waitFor();await retry.page.waitForTimeout(80);check(retry.native.length===0,'Real error observer leaves failed preview inline');check(await dialog.locator('[data-pinned-close]').isEnabled(),'Preview error can be closed');await capture(retry,'account-preview-error-inline');await dialog.getByRole('button',{name:'Refresh preview',exact:true}).click();await dialog.locator('.delete-impact').waitFor();check(retry.requests.filter(r=>r.body.action==='previewDelete').length===2,'Failed preview can retry without a mutation');await dialog.locator('[data-pinned-close]').click();await dialog.waitFor({state:'detached'});await retry.close();
 for (const change of ['write','expire']) {
  const stale=await fixture({width:390});
  if(change==='expire')await stale.page.clock.install();
  const review=await openDelete(stale);
  await review.locator('.delete-impact').waitFor();
  await stale.page.evaluate(()=>window.notifyQuiz());
  check(await review.getByRole('button',{name:/^Confirm disable login/}).isEnabled(),'An unrelated quiz change keeps the review intact');
  if(change==='expire')await stale.page.clock.fastForward(300001);
  else await stale.page.evaluate(()=>window.notifyOtherTab());
  await review.getByRole('alert').waitFor();
  check((await review.getByRole('alert').innerText()).includes('Review it again') && await review.getByRole('button',{name:/^Confirm disable login/}).count()===0,'Stale review cannot be confirmed after '+change);
  check(stale.requests.length===1 && stale.requests[0].body.action==='previewDelete','No automatic retries or mutations on '+change);
  await capture(stale,'expired-review-'+change);
  await review.getByRole('button',{name:'Refresh preview',exact:true}).click();
  await review.locator('.delete-impact').waitFor();
  check(stale.requests.length===2 && stale.requests.every(r=>r.body.action==='previewDelete'),'Fresh preview does not submit a write after '+change);
  await stale.close();
 }
 const blocked=await fixture({scenario:'blocked'});dialog=await openDelete(blocked);await dialog.getByRole('alert').waitFor();check(await dialog.getByRole('button',{name:/^Confirm disable login/}).isDisabled(),'Blocked preview prevents confirmation');await blocked.page.waitForTimeout(80);await dialog.locator('[data-pinned-close]').click();await dialog.waitFor({state:'detached'});check(!blocked.requests.some(r=>r.body.action==='permanentDelete'),'Blocked account preview performs no write');await blocked.close();
 const classroom=await fixture({kind:'classroom'});await classroom.page.getByRole('button',{name:'Permanently delete',exact:true}).click();dialog=classroom.page.getByRole('dialog');await dialog.locator('.delete-impact').waitFor();const classroomCopy=await dialog.innerText();check(classroomCopy.includes('does not disable student subject pairings')&&classroomCopy.includes('Keep historical records'),'Classroom preview states retained pairings and historical records');check(!classroomCopy.includes('lesson hours reduced')&&!classroomCopy.includes('All courses and attendance in this classroom are deleted'),'Classroom preview never claims retained lessons were deleted');await classroom.close();
 const report={passed:true,checks:labels.length,labels,screenshots,actualComponents:true,actualGlobalErrorObserver:true,fictionalApis:true,productionWrites:0,externalRequests:0};if(evidence)fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,checks:labels.length,screenshots:screenshots.length}));
}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(temporary,{recursive:true,force:true});}
