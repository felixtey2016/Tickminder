// Browser-independent regression checks for the two rendering paths used by TickLearn.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = f => fs.readFileSync(new URL('../'+f, import.meta.url), 'utf8');
const layout = source('app/layout.tsx');
const init = layout.match(/const initialAppearance = String\.raw`([\s\S]*?)`;/)?.[1];
assert(init && layout.includes('<head><script dangerouslySetInnerHTML={{__html:initialAppearance}}/></head>'));

for (const [cookie, saved, want] of [
  ['ticklearn_theme=light', 'dark', 'light'],
  ['a=b; ticklearn_theme=dark; c=d', 'light', 'dark'],
  ['ticklearn_theme=dark-extra', 'light', 'light'],
  ['other_ticklearn_theme=light', 'dark', 'dark'],
  ['', 'system', 'light'],
  ['', null, 'light'],
]) {
  const root = {style:{}, classList:{add(value){root.mode=value;}}};
  let preference = saved;
  vm.runInNewContext(init, {
    document:{cookie,documentElement:root},
    localStorage:{getItem:()=>preference,setItem:(key,value)=>{
      assert.equal(key,'tickminder.appearance');
      preference=value;
    }},
  });
  assert.equal(root.mode,want);
  assert.equal(root.style.colorScheme,want);
  assert.equal(preference,want);
}
const video = source('public/watch-preview.js');
for (const host of ['tickplay-staging.tickminder-qa-ngedu.workers.dev','tickplay.tickminder.com','another.workers.dev']) {
  const writes = [], listeners = {};
  const html = {lang:'en',dataset:{theme:'dark'}};
  let current='ticklearn_theme=light';
  const dialog = {querySelectorAll:()=>[],addEventListener:(key,fn)=>{listeners[key]=fn;}};
  vm.runInNewContext(video,{
    document:{
      documentElement:html,getElementById:id=>id==='watch-preferences-dialog'?dialog:null,
      get cookie(){return current;},
      set cookie(v){writes.push(v);if(v.startsWith('ticklearn_theme='))current=v.split(';')[0];},
      addEventListener:()=>{},
    },
    window:{addEventListener:(name,fn)=>{listeners[name]=fn;}},
    location:{hostname:host},
    localStorage:{getItem:()=>'dark',setItem:()=>{}},
  });
  assert.equal(html.dataset.theme,'light');
  listeners.click({target:{closest:()=>({classList:{contains:()=>false},dataset:{appearance:'dark'}})}});
  if(host==='another.workers.dev'){
    assert(!writes.some(s=>s.includes('Domain=')));
    continue;
  }
  const domain=host.split('.').slice(1).join('.');
  assert(writes.some(s=>s.startsWith('ticklearn_theme=dark;')&&s.includes(' Domain='+domain+';')&&s.includes(' Secure;')));
  assert.equal(html.dataset.theme,'dark');
  current='ticklearn_theme=light';
  listeners.pageshow();
  assert.equal(html.dataset.theme,'light');
}
const js=ts.transpileModule(source('lib/watch-preview-video.ts'),{compilerOptions:{
  module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,
}}).outputText;
const {watchCatalogParams}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
for(const [query,want] of [
  ['lang=en&learn=1&learnLang=ms&code=ignored&ticket=ignored','ms'],
  ['lang=zh&learn=1&learnLang=ms',null],
  ['lang=en&learnLang=ms',null],
  ['lang=en&learn=1&learnLang=unknown',null],
]){
  const params=watchCatalogParams(new URLSearchParams(query));
  assert.equal(params.get('learnLang'),want);
  assert(!params.has('code')&&!params.has('ticket'));
}
console.log('PASS: initial theme, video preference, restricted domain and return language');
