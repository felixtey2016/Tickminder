import { openAsBlob } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.[a-z0-9]+$/i.test(specifier) && context.parentURL?.endsWith('/tickgame-web-zip.ts')) {
      return nextResolve(specifier+'.ts',context);
    }
    return nextResolve(specifier,context);
  },
});

const {openWebGameZip}=await import('../lib/tickgame-web-zip.ts');
const {gameUploadRequest}=await import('../lib/tickgame-studio-schema.ts');
const {kronikGameId,rarityNames}=await import('../lib/kronik-rewards-rules.ts');
const [source,destination]=process.argv.slice(2);
if (!source || !destination) throw new Error('Pass the game ZIP and a staging spool directory');
const root=resolve(destination);
const version='44099e09-31a8-474f-aa76-c7e17fafe4b3';
const prefix=`studio/v1/versions/${kronikGameId}/${version}`;
const paths=new Set();
const bulk=[];
const fileRecords=[];
const spool = async (key,body) => {
  const path=join(root,key);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,body);
  bulk.push({key,path});
};
const zip=await openWebGameZip(await openAsBlob(source));
for (const [i,file] of zip.files.entries()) {
  const body=Buffer.from(await (await zip.unpack(i)).arrayBuffer());
  if (crc32(body)!==file.crc) throw new Error('ZIP CRC mismatch at '+file.path);
  paths.add(file.path);
  await spool(prefix+'/files/'+file.path,body);
  fileRecords.push(file);
}

const masterPaths=zip.files.map(file=>file.path).filter(path=>/^data\/cards_master(?:_form[1-5])?\.json$/.test(path));
if (masterPaths.length!==5) throw new Error('Expected five card catalogues');
const cards=new Map();
let missingArt=0;
for (const path of masterPaths) {
  const rows=JSON.parse(await readFile(join(root,prefix,'files',path),'utf8'));
  for (const row of rows) {
    const image=String(row.image).replace(/^\//,'');
    if (!/^assets\/cards\/[A-Za-z0-9_-]+\.webp$/.test(image)||!paths.has(image)) { missingArt++; continue; }
    const {id,rarity}=row;
    const name=row.display_name||row.name_bm;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)||typeof name!=='string'||!name.trim()||name.length>240||
        !rarityNames.includes(rarity)||cards.has(id)) throw new Error('Invalid or repeated card in '+path);
    cards.set(id,{id,name,rarity,image});
  }
}
if (!rarityNames.every(rarity=>[...cards.values()].some(card=>card.rarity===rarity))) throw new Error('Reward deck is incomplete');
const deck=Buffer.from(JSON.stringify([...cards.values()]));
const deckPath='data/ticklearn_reward_deck.json';
if (paths.has(deckPath)||deck.length>400000) throw new Error('Reward deck cannot be added');
await spool(prefix+'/files/'+deckPath,deck);
fileRecords.push({path:deckPath,size:deck.length,crc:crc32(deck)});
const cover=await readFile(join(root,prefix,'files/assets/brand/og_share_form1_to_form5.jpg'));
const data=gameUploadRequest.parse({
  title:'Kronik Merdeka · Sejarah Form 1–5',subject:'Sejarah',
  description:'Sejarah Tingkatan 1–5 · Kad koleksi dan galeri sejarah.',
  freeAccess:true,files:fileRecords,cover:{type:'image/jpeg',size:cover.length},
});
await spool(prefix+'/cover',cover);
const draft={game:kronikGameId,version,title:data.title,subject:data.subject,description:data.description,
  freeAccess:true,previousVersion:null,previousSettingsRevision:0,cover:{version,type:'image/jpeg'},
  coverSize:cover.length,files:data.files,createdAt:Date.now()};
await spool(prefix+'/manifest.json',Buffer.from(JSON.stringify(draft)));
await writeFile(join(root,'bulk.json'),JSON.stringify(bulk));
await writeFile(join(root,'draft.json'),JSON.stringify(draft));
console.log(`Validated ${zip.files.length} ZIP files, ${cards.size} reward cards, ${missingArt} card entries without bundled images.`);
