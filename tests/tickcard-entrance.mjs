import assert from 'node:assert/strict';
import {createFixtureLoader} from './fixture-loader.mjs';

const {kronikGameId,kronikVersion}=await import('../lib/kronik-rewards-rules.ts');
const prefix='studio/v1/versions/'+kronikGameId+'/'+kronikVersion;
const entries=new Map([
  ['private/session-signing-key',Buffer.alloc(32,13)],
  [prefix+'/ready.json',Buffer.from('1')],
  [prefix+'/files/index.html',Buffer.from('<title>Kronik Merdeka</title><script type="module" crossorigin src="./assets/index-CjJa0ldd.js"></script>')],
]);
const bucket={
  async get(key) {
    const body=entries.get(key);
    return body ? {body,size:body.length,arrayBuffer:async()=>Uint8Array.from(body).buffer} : null;
  },
  async head(key) { return this.get(key); },
};
const load=createFixtureLoader({
  runtimeUrl:'data:text/javascript,export const hashToken=async x=>x,toBase64Url=()=>"";',
  environmentUrl:'data:text/javascript,export const env={};',
});
const {tickLearnAuthLink,tickLearnReturn,tickLearnStudyOrigin}= (await load('lib/ticklearn-routes.ts')).module;
const {tickLearnNavItems}= (await load('lib/ticklearn-navigation.ts')).module;
const {catalogOrigin,gameOrigin,launchTickGameBundle,tickGameAsset,tickGameCatalogRoute}= (await load('lib/tickgame-demo.ts')).module;

const entry=tickLearnNavItems('zh').find(item=>item.key==='card');
assert.equal(entry.name,'TickCard (Beta)');
assert.equal(entry.href,tickLearnStudyOrigin+'/tickcard/play?lang=zh');
const auth=new URL(tickLearnAuthLink(entry.href,'zh'));
assert.equal(auth.searchParams.get('next'),entry.href);
assert.equal(tickLearnReturn('https://unrelated.example/tickcard','zh').pathname,'/ticklearn/study');
const legacy=await tickGameCatalogRoute(new Request(catalogOrigin+'/games/'+kronikGameId+'?lang=en'));
assert.equal(legacy.status,303);
assert.equal(legacy.headers.get('location'),tickLearnStudyOrigin+'/tickcard/play?lang=en');
const oldPlay=await tickGameCatalogRoute(new Request(catalogOrigin+'/play?game='+kronikGameId),bucket);
assert.equal(oldPlay.status,404);
const signed=await launchTickGameBundle(bucket,kronikGameId,kronikVersion);
assert.equal(signed.status,303);
const file=await tickGameAsset(new Request(signed.headers.get('location')),bucket);
assert.equal(file.status,200);
assert.match(await file.text(),/Kronik Merdeka<\/title><script defer src="\.\/__tickcard-save\.js"/);
const bridge=await tickGameAsset(new Request(new URL('__tickcard-save.js',signed.headers.get('location'))),bucket,{
  fetch:async request=>{
    assert.equal(new URL(request.url).pathname,'/branding/tickcard-save-frame.js');
    return new Response('/* bridge */');
  },
});
assert.equal(bridge.status,200);
assert.match(bridge.headers.get('content-type'),/javascript/);
assert.equal(new URL(signed.headers.get('location')).origin,gameOrigin);
assert.match(file.headers.get('content-security-policy'),new RegExp('frame-ancestors '+tickLearnStudyOrigin+'$'));
const unsigned=await tickGameAsset(new Request(gameOrigin+'/bundle/'+kronikGameId+'/'+kronikVersion+'/unsigned/'),bucket);
assert.equal(unsigned.status,404);
console.log('PASS TickCard navigation, sign-in return, old TickGame link, and isolated signed card player.');
