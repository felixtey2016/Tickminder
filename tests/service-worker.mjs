import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const handlers = new Map(), stored = new Map(), fetched = [], shown = [];
const cache = {async match(request){return stored.get(request.url);},async put(request,response){
  // Node drops the mocked Fetch type on clone. Chrome preserves the basic response type.
  if (response.type === 'default') Object.defineProperty(response, 'type', {value:'basic'});
  stored.set(request.url,response);
},async keys(){return [...stored.keys()].map(url=>new Request(url));},async delete(request){return stored.delete(request.url);}};
const self = {location:{origin:'https://test.invalid'},addEventListener:(kind,handler)=>handlers.set(kind,handler),skipWaiting(){},clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async()=>{}},registration:{showNotification:async(title,options)=>shown.push({title,options})}};
const fetch = async request => {
  fetched.push(request.url);
  const response=new Response('public asset',{headers:{'cache-control':request.url.includes('no-store')?'no-store':'public, max-age=31536000'}});
  Object.defineProperty(response,'type',{value:'basic'});return response;
};
const source=fs.readFileSync(new URL('../public/notifications-sw.js',import.meta.url),'utf8');
vm.runInNewContext(source,{self,fetch,caches:{open:async()=>cache},URL,Request,Promise,setTimeout,clearTimeout});
async function request(path,options){const jobs=[];let response;handlers.get('fetch')({request:new Request('https://test.invalid'+path,options),respondWith:p=>{response=p;},waitUntil:p=>jobs.push(p)});const result=await response;await Promise.all(jobs);return result??null;}
for(const path of ['/','/?view=calendar','/api/state','/api/notifications','/api/files/private-id','/terms','/student.pdf','/_next/static/secret.js?token=x'])assert.equal(await request(path),null,path);
assert.equal(stored.size,0,'Private data never enters the asset cache');
await request('/_next/static/compiled-app.js');await request('/_next/static/compiled-app.js');assert.equal(fetched.length,1,'Repeat visits reuse public bundles');
await request('/_next/static/compiled-app.js',{cache:'reload'});assert.equal(fetched.length,2,'Explicit reload can refresh cached bundles');
await request('/mascots/no-store.svg');await request('/mascots/no-store.svg');assert.equal(fetched.length,4,'No-store is respected');
let warmed;handlers.get('message')({data:{type:'cache-public-assets',urls:['https://test.invalid/tickminder-logo.svg','https://test.invalid/api/state','https://foreign.invalid/_next/static/app.js','http://[bad']},waitUntil:p=>warmed=p});await warmed;
assert.ok(stored.has('https://test.invalid/tickminder-logo.svg'));assert.ok(!fetched.some(url=>url.includes('/api/')));
let pushed;handlers.get('push')({data:{json:()=>({id:'test',title:'即将上课',body:'科学 · 10:00',visual:'class-reminder'})},waitUntil:p=>pushed=p});await pushed;
assert.equal(shown.length,1);assert.match(shown[0].options.icon,/notify-class-reminder/);assert.equal(shown[0].options.data.url,'/?view=notifications');
console.log('PASS: public asset reuse/reload; private API/HTML/PDF exclusions; no-store; bounded warm URLs; push displays without an open page. Simulated browser runtime.');

// A failed cache operation must never lose a valid response or cause a second fetch.
const asset = new Request('https://test.invalid/_next/static/chunks/student-calendar.js');
function fixture(overrides = {}, network = fetch) {
  const events = {};
  const runtime = {
    self: {location: self.location, addEventListener: (type, handler) => {events[type] = handler;}},
    caches: {open: async () => ({...cache, ...overrides})},
    URL, Request, Promise, setTimeout, clearTimeout, fetch: network,
  };
  vm.runInNewContext(source, runtime);
  function load(req = asset) {
    let delivery;
    const jobs = [];
    events.fetch({request: req, respondWith: p => {delivery = p;}, waitUntil: p => jobs.push(p)});
    return {delivery, done: Promise.all(jobs)};
  }
  return {runtime, events, load};
}
const unavailable = async () => {throw new DOMException('storage unavailable', 'QuotaExceededError')};
for (const step of ['open', 'match', 'put', 'keys', 'delete', 'blocked', 'unavailable']) {
  const before = fetched.length;
  const {runtime, load} = fixture({
    keys: async () => Array(101).fill(asset),
    [step]: unavailable,
  });
  if (step === 'open') runtime.caches.open = unavailable;
  if (step === 'blocked') Object.defineProperty(runtime, 'caches', {get() {throw new Error('disabled');}});
  if (step === 'unavailable') delete runtime.caches;
  stored.clear();
  const {delivery, done} = load();
  assert.equal(await (await delivery).text(), 'public asset', step);
  await done;
  assert.equal(fetched.length, before + 1, step);
}
stored.clear();
const never = () => new Promise(() => {});
async function timely(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('cache blocked delivery')), 1500);
    })]);
  } finally {clearTimeout(timer);}
}
const stalled = fixture({match: never}).load();
assert.equal(await (await timely(stalled.delivery)).text(), 'public asset');
await stalled.done;
let release;
const pending = fixture({put: () => new Promise(resolve => {release = resolve;})}).load();
assert.equal(await (await timely(pending.delivery)).text(), 'public asset');
assert.equal(typeof release, 'function');
release();
await pending.done;
const offline = fixture({}, async () => {throw new Error('network unavailable')}).load();
await assert.rejects(offline.delivery, /network unavailable/);
await offline.done;

let writes = 0;
for (const control of ['no-store', 'private']) {
  const {load} = fixture({put: async () => {writes++;}}, async () => {
    const response = new Response('not reusable', {headers: {'Cache-Control': control}});
    Object.defineProperty(response, 'type', {value: 'basic'}); return response;
  });
  const {delivery, done} = load();
  assert.equal(await (await delivery).text(), 'not reusable');
  await done;
}
assert.equal(writes, 0);
assert.equal(fixture().load(new Request(asset, {cache:'no-store'})).delivery, undefined);
assert.equal(fixture().load(new Request(asset, {method:'POST'})).delivery, undefined);
assert.equal(fixture().load({method:'GET', mode:'navigate',url:asset.url}).delivery, undefined);
const warm = fixture({put: unavailable});
let waiting;
warm.events.message({data:{type:'cache-public-assets',urls:Array(33).fill(asset.url)}, waitUntil:p=>{waiting=p;}});
const beforeWarm = fetched.length;
await waiting;
assert.equal(fetched.length, beforeWarm + 30);
console.log('PASS: cache failures, slow reads, background writes, single fetch, private bypass, warm limit.');
