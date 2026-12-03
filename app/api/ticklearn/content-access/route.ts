import {currentBusinessAccount} from '@/lib/auth';
import {adminActorGuard,adminAuthority,authorityGuard,isAdminAuthorityFailure} from '@/lib/admin-authority';
import {adminPermissionFailure} from '@/lib/admin-permission-access';
import {guardedCoreDb,requireCorePermissions} from '@/lib/admin-core-permissions';
import {appendAudit} from '@/lib/audit-log';
import {DEFAULT_GROUP_ID} from '@/lib/group-data';
import {quizPublicVersionSql} from '@/lib/quiz-sharing-access';
import {quizRequestBytes} from '@/lib/quiz-server';
import {isOwnerAccount} from '@/lib/owner';
import {studioGames} from '@/lib/tickgame-studio-server';
import {tickLearnGameFreeFlags} from '@/lib/ticklearn-game-access';
import {gameAccessVersion} from '@/lib/tickgame-studio-schema';
import {tickLearnContentTiers} from '@/lib/ticklearn-tiers';

const pageSize=50;
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const kinds=['quiz','video','game'] as const;
type Kind=typeof kinds[number];
const parseKind=(value:unknown)=>kinds.find(kind=>kind===value);
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(value);
const inventory=async()=>(await studioGames()).filter(game=>game.published!==false);
const content={
  quiz:{table:'quizzes',alias:'q',from:`quizzes q JOIN quiz_versions v ON v.quiz_id=q.id AND v.group_id=q.group_id AND v.revision=q.shared_revision`,where:`q.deleted_at IS NULL AND ${quizPublicVersionSql()}`,version:'CAST(q.shared_revision AS TEXT)',title:"json_extract(v.content_json,'$.title')"},
  video:{table:'watch_preview_videos',alias:'q',from:'watch_preview_videos q',where:'1',version:"''",title:'q.title'},
};

async function administrator(kind:Kind) {
  const actor=await currentBusinessAccount();
  if(!tickLearnContentTiers()||actor?.role!=='admin'||actor.groupId!==DEFAULT_GROUP_ID)return null;
  const keys=kind==='quiz'?['accounts.view','quizzes.share']:['accounts.view'];
  await requireCorePermissions(actor,keys);
  if(kind!=='quiz'&&!isOwnerAccount(actor)&&!(await adminAuthority(actor,actor.groupId)).isGroupChief)return null;
  return {actor,db:guardedCoreDb(actor,keys)};
}

export async function GET(request:Request) {
  const url=new URL(request.url),kind=parseKind(url.searchParams.get('kind'));
  if(!kind)return reply({error:'invalid'},400);
  try{
    const context=await administrator(kind);
    if(!context)return reply({error:'forbidden'},403);
    const {actor,db}=context;
    const search=(url.searchParams.get('q')||'').trim().toLowerCase().slice(0,100);
    const offset=Math.max(0,Math.min(100000,Math.trunc(Number(url.searchParams.get('offset'))) || 0));
    if(kind==='game'){
      const games=(await inventory()).filter(game=>game.title.toLowerCase().includes(search))
        .sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id)).slice(offset,offset+pageSize+1);
      const flags=await tickLearnGameFreeFlags(games);
      return reply({items:games.slice(0,pageSize).map(game=>({id:game.id,title:game.title,version:gameAccessVersion(game),freeAccess:flags.get(game.id)})),hasMore:games.length>pageSize});
    }
    const source=content[kind];
    const [,rows]=await db.batch([adminActorGuard(actor),db.prepare(`SELECT q.id,${source.title} AS title,${source.version} AS version,q.ticklearn_free AS freeAccess
       FROM ${source.from} WHERE q.group_id=? AND (${source.where}) AND instr(lower(${source.title}),?)>0
       ORDER BY lower(${source.title}),q.id LIMIT ? OFFSET ?`).bind(actor.groupId,search,pageSize+1,offset)]);
    return reply({items:rows.results.slice(0,pageSize),hasMore:rows.results.length>pageSize});
  }catch(error){return reply({error:'unavailable'},adminPermissionFailure(error)||isAdminAuthorityFailure(error)?403:503);}
}

export async function POST(request:Request) {
  if(request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'forbidden'},403);
  try{
    const body=JSON.parse(new TextDecoder().decode(await quizRequestBytes(request,20000)));
    const kind=parseKind(body?.kind),selection:unknown=body?.items;
    if(!kind||typeof body.freeAccess!=='boolean'||!Array.isArray(selection)||!selection.length||selection.length>100||
      selection.some(item=>!validId(item?.id)||typeof item.version!=='string'||item.version.length>80))return reply({error:'invalid'},400);
    const items=selection.map(({id,version})=>({id:String(id),version:String(version)}));
    if(new Set(items.map(item=>item.id)).size!==items.length)return reply({error:'invalid'},400);
    const context=await administrator(kind);
    if(!context)return reply({error:'forbidden'},403);
    const {actor,db}=context,payload=JSON.stringify(items),at=new Date().toISOString(),free=Number(body.freeAccess);
    const guards=[adminActorGuard(actor)];
    if(kind!=='quiz'&&!isOwnerAccount(actor))guards.push(authorityGuard({
      sql:'EXISTS(SELECT 1 FROM tuition_groups WHERE id=? AND chief_admin_id=? AND active=1)',args:[actor.groupId,actor.id],
    },'admin_authority_changed'));
    let write:D1PreparedStatement;
    if(kind==='game'){
      const active=new Map((await inventory()).map(game=>[game.id,gameAccessVersion(game)]));
      if(items.some(item=>active.get(item.id)!==item.version))return reply({error:'changed'},409);
      write=db.prepare(`INSERT INTO ticklearn_game_access(game_id,version,free)
        SELECT json_extract(value,'$.id'),json_extract(value,'$.version'),? FROM json_each(?) WHERE 1
        ON CONFLICT(game_id,version) DO UPDATE SET free=excluded.free`).bind(free,payload);
    }else{
      const source=content[kind];
      guards.push(authorityGuard({sql:`NOT EXISTS(SELECT 1 FROM json_each(?) wanted WHERE NOT EXISTS(
        SELECT 1 FROM ${source.from} WHERE q.id=json_extract(wanted.value,'$.id') AND q.group_id=?
        AND ${source.version}=json_extract(wanted.value,'$.version') AND (${source.where})))`,
        args:[payload,actor.groupId]},'admin_authority_changed'));
      write=db.prepare(`UPDATE ${source.table} SET ticklearn_free=? WHERE group_id=?
        AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?))`).bind(free,actor.groupId,payload);
    }
    await db.batch([...guards,write,appendAudit(db,{groupId:DEFAULT_GROUP_ID,lessonId:'ticklearn:'+kind,
      actorId:actor.id,actorName:actor.name,objectName:'TickLearn',action:'setTickLearnContentAccess',before:null,
      after:{kind,freeAccess:body.freeAccess,items},at})]);
    return reply({ok:true,count:items.length});
  }catch(error){
    if(error instanceof SyntaxError)return reply({error:'invalid'},400);
    return reply({error:'unavailable'},adminPermissionFailure(error)?403:isAdminAuthorityFailure(error)?409:503);
  }
}
