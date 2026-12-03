import assert from 'node:assert/strict';
import {createFixtureLoader} from './fixture-loader.mjs';

let serial=0;
const objects=new Map();
const bucket={
  async get(key){
    const entry=objects.get(key);
    if(!entry)return null;
    return {etag:entry.etag,size:entry.bytes.length,body:entry.bytes,json:async()=>JSON.parse(entry.bytes.toString()),
      arrayBuffer:async()=>Uint8Array.from(entry.bytes).buffer};
  },
  async head(key){return this.get(key);},
  async put(key,value,options){
    const current=objects.get(key);
    if(options?.onlyIf?.etagMatches&&options.onlyIf.etagMatches!==current?.etag||
      options?.onlyIf?.etagDoesNotMatch==='*'&&current)return null;
    const entry={bytes:Buffer.from(value),etag:String(++serial)};
    objects.set(key,entry);
    return {etag:entry.etag,size:entry.bytes.length};
  },
};
let access='reader';
globalThis.__gameEditTest={
  TICKLEARN_CONTENT_TIERS:'1',TICKGAME_ASSETS:bucket,
  DB:{prepare(sql){return{bind(){return {first:async()=>sql.includes('tickgame_catalog_sessions')?{access}:null,all:async()=>({results:[]})};}};}},
};
const load=createFixtureLoader({
  runtimeUrl:'data:text/javascript,export const hashToken=async x=>x,toBase64Url=()=>"";',
  environmentUrl:'data:text/javascript,export const env=globalThis.__gameEditTest;',
});
const {studioApi,studioGames,studioCover}=(await load('lib/tickgame-studio-server.ts')).module;
const {tickGameCatalogRoute,tickGameAsset,gameOrigin}= (await load('lib/tickgame-demo.ts')).module;
const id='bfecc31e-cc17-46e1-8935-383a7caa69fb',version='d199eca4-a37d-424b-820e-3217dcfdc71e';
const inventory='studio/v1/catalog.json';
await bucket.put(inventory,JSON.stringify([{id,version,title:'Existing game',subject:'Sejarah',
  description:'Original description',cover:{version,type:'image/png'},publishedAt:'2026-12-01T00:00:00Z'}]));
await bucket.put('studio/v1/versions/'+id+'/'+version+'/ready.json','1');
await bucket.put('private/session-signing-key',Buffer.alloc(32,7));
const initial=(await studioGames(bucket)).find(game=>game.id===id);
async function edit(gameId,sourceVersion,revision,options={}){
 const form=new FormData();
 for(const [field,value] of Object.entries({title:'Edited game',subject:'History',description:'Updated instructions',
     version:sourceVersion,revision:String(revision),published:'false',freeAccess:'false',...options.fields}))form.set(field,value);
 if(options.cover)form.set('cover',options.cover);
 return studioApi(new Request('https://tickgame.tickminder.com/studio-api?action=edit&game='+gameId,{method:'POST',body:form}),bucket);
}
const cover=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0)],'cover.png',{type:'image/png'});
assert.equal((await edit(id,version,0,{cover})).status,200);
let state=(await studioGames(bucket)).find(game=>game.id===id);
assert.equal(state.title,'Edited game');
assert.equal(state.subject,'History');
assert.equal(state.description,'Updated instructions');
assert.equal(state.version,initial.version,'Editing keeps the existing game package');
assert.notEqual(state.cover.version,initial.cover.version);
assert.equal(state.published,false);
assert.equal(state.freeAccess,false);
assert.equal((await studioCover(bucket,id,state.cover,false)).size,cover.size);
assert.equal((await edit(id,version,0)).status,409,'stale edit is rejected');
const catalog=path=>tickGameCatalogRoute(new Request('https://tickgame.tickminder.com'+path,
  {headers:{cookie:'__Host-tickgame-catalog='+'A'.repeat(43)}}),bucket);
assert.equal((await catalog('/play?game='+id)).status,404);
assert.equal((await catalog('/covers/'+id)).status,404);
access='admin';
assert.equal((await catalog('/play?game='+id)).status,303);
assert.equal((await edit(id,version,1,{fields:{published:'true',freeAccess:'true'}})).status,200);
const reopened=(await studioGames(bucket)).find(game=>game.id===id);
assert.equal(reopened.cover.version,state.cover.version);
access='reader';
assert.equal((await catalog('/play?game='+id)).status,303);
assert.equal((await catalog('/covers/'+id)).status,200);
assert.equal((await edit(id,version,2,{fields:{published:'true',freeAccess:'false'}})).status,200);
access='free';
const lockedCover=await catalog('/covers/'+id);
assert.equal(lockedCover.status,200,'free accounts can view published premium game cover images');
assert.equal(lockedCover.headers.get('content-type'),'image/png');
assert.equal((await catalog('/covers/'+id+'?version='+version)).status,404,'draft cover remains admin-only');
assert.equal((await tickGameCatalogRoute(new Request('https://tickgame.tickminder.com/covers/'+id),bucket)).status,404);
const locked=await catalog('/play?game='+id);
assert.equal(locked.status,404,'a published premium game does not issue a launch ticket to a free account');
assert.equal(locked.headers.get('location'),null);
assert.equal((await catalog('/play?game='+id+'&version='+version)).status,404,'preview remains admin-only');
const unsigned=await tickGameAsset(new Request(gameOrigin+'/bundle/'+id+'/'+version+'/invalid/index.html'),bucket);
assert.equal(unsigned.status,404,'game files still require a signed launch ticket');
access='reader';
assert.equal((await catalog('/play?game='+id)).status,303,'an entitled account can still start the game');
assert.equal((await edit('sejarah-bab-1','legacy',0)).status,200);
assert.equal((await catalog('/play')).status,404);
assert.equal((await studioGames(bucket)).filter(game=>game.id==='sejarah-bab-1').length,1);
assert.equal((await edit('sejarah-bab-1','legacy',1,{fields:{published:'true'}})).status,200);
assert.equal((await catalog('/play')).status,303);
access='free';
assert.equal((await catalog('/play')).status,404,'the built-in game also enforces the premium setting');
console.log('PASS TickGame edit, cover replacement, stale edits, unpublishing and republishing, including the built-in game.');
