import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const src=fs.readFileSync(new URL('../lib/workspace-shortcuts.ts',import.meta.url),'utf8');
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {workspaceShortcuts,workspaceRoleName}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const paths={
  admin:['calendar','schedule','studentRoster','accounts'],
  teacher:['calendar','lessons','homework','classrooms'],
  student:['calendar','homework','quizzes','materials'],
  parent:['calendar','homework','learning','recordings'],
  pending:[],
};
let checks=0;
for(const [role,ids] of Object.entries(paths)){
  for(let mask=0;mask<2**ids.length;mask++){
    const allowed=ids.filter((_,i)=>mask & (1<<i));
    const items=[...allowed,'groups','billing','activity'].reverse().map(id=>({id,label:'title-'+id}));
    const links=workspaceShortcuts(role,items);
    assert.deepEqual(links.map(x=>x.id),allowed);
    assert.ok(links.every(link=>items.includes(link)));
    checks++;
  }
  assert.ok(workspaceRoleName(role,true)&&workspaceRoleName(role,false));
}
console.log('PASS',checks,'shortcut availability combinations and bilingual role labels');
