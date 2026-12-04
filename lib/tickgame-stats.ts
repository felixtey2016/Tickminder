import {env} from 'cloudflare:workers';
import {accounts} from '@/db/schema';
import {getDb} from '@/db';
import {eq} from 'drizzle-orm';
import {bindAccountSession} from './account-session';
import {adminPermissionPredicate,hasAdminPermission} from './admin-permission-access';
import {DEFAULT_GROUP_ID} from './group-data';
import {isOwnerAccount} from './owner';
import {trackingEvent,type TrackingEvent} from './tickgame-stat-events';

export type GameCatalogViewer = {
  access:'admin'|'reader'|'free'; accountId:string; groupId:string|null; sourceHash:string;
};
const permission = 'accounts.view';
export const statsPageSize = 25;
const statsHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};

async function statsAdmin(viewer:GameCatalogViewer|null) {
  if (viewer?.access!=='admin') return null;
  const live=await getDb().select().from(accounts).where(eq(accounts.id,viewer.accountId)).get();
  if (!live || live.disabledAt || live.role!=='admin' || !live.groupId && !isOwnerAccount(live)) return null;
  const account=bindAccountSession({...live,groupId:live.groupId??DEFAULT_GROUP_ID},viewer.sourceHash);
  return await hasAdminPermission(account,permission)?account:null;
}

export async function canReadGameStats(viewer:GameCatalogViewer|null) {
  return Boolean(await statsAdmin(viewer));
}

type StatsRow = {
  accountId:string;name:string;email:string;role:string;groupName:string|null;gameId:string;
  playCount:number;totalSeconds:number;lastPlayedAt:number;progressPercent:number|null;
  currentStage:string|null;bestScore:number|null;lastScore:number|null;status:string;
};
export async function readGameStats(viewer:GameCatalogViewer|null,query:{game?:string;q?:string;page?:string}) {
  const admin=await statsAdmin(viewer);
  if (!admin) return null;
  const guard=adminPermissionPredicate(admin,permission);
  const search=(query.q??'').trim().slice(0,100).toLowerCase();
  const game=query.game??'';
  const page=/^[1-9]\d{0,2}$/.test(query.page??'')?Math.min(40,Number(query.page)):1;
  const filter=game?' AND s.game_id=?':'';
  const searchFilter=search?" AND instr(lower(a.name || ' ' || a.id || ' ' || coalesce(g.email,a.email,'') || ' ' || coalesce(c.username,'')),?)>0":'';
  const result=await env.DB!.prepare(`SELECT a.id AS accountId,a.name,coalesce(g.email,a.email,'') AS email,a.role,
    t.name AS groupName,s.game_id AS gameId,s.play_count AS playCount,s.total_seconds AS totalSeconds,
    s.last_played_at AS lastPlayedAt,s.progress_percent AS progressPercent,s.current_stage AS currentStage,
    s.best_score AS bestScore,s.last_score AS lastScore,s.status
    FROM tickgame_play_stats s JOIN accounts a ON a.id=s.account_id AND a.disabled_at IS NULL
    LEFT JOIN google_identities g ON g.account_id=a.id
    LEFT JOIN local_credentials c ON c.account_id=a.id
    LEFT JOIN tuition_groups t ON t.id=a.group_id
    WHERE s.scope_id=? AND (a.group_id=s.scope_id OR (a.group_id IS NULL AND s.scope_id=?))
      AND (${guard.sql})${filter}${searchFilter}
    ORDER BY s.last_played_at DESC,s.account_id,s.game_id LIMIT ? OFFSET ?`)
    .bind(admin.groupId,DEFAULT_GROUP_ID,...guard.args,...(game?[game]:[]),...(search?[search]:[]),
      statsPageSize+1,(page-1)*statsPageSize).all<StatsRow>();
  return {items:result.results.slice(0,statsPageSize),hasMore:result.results.length>statsPageSize&&page<40,page};
}

export async function readTrackingEvent(request:Request) {
  const reader=request.body?.getReader();
  if (!reader) return null;
  const bytes=new Uint8Array(4096);
  let length=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(length+value.length>bytes.length){await reader.cancel();return null;}
      bytes.set(value,length);
      length+=value.length;
    }
    const parsed=trackingEvent.safeParse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length))));
    return parsed.success?parsed.data:null;
  } catch {return null;}
  finally {reader.releaseLock();}
}

export const trackingReply = (status:number) => new Response(null,{status,headers:statsHeaders});

export async function recordGameStats(viewer:GameCatalogViewer,event:TrackingEvent,now=Date.now()) {
  const db=env.DB!;
  const scope=viewer.groupId??DEFAULT_GROUP_ID;
  const live=`EXISTS(SELECT 1 FROM sessions s JOIN accounts a ON a.id=s.account_id
    WHERE s.token_hash=? AND s.account_id=? AND s.expires_at>? AND a.disabled_at IS NULL AND a.group_id IS ?
      AND NOT EXISTS(SELECT 1 FROM local_credentials lc WHERE lc.account_id=a.id AND lc.must_change_password=1))`;
  const identity=[viewer.sourceHash,viewer.accountId,new Date(now).toISOString(),viewer.groupId];
  if (event.event==='start') {
    if(Math.abs(now-event.startedAt)>120000)return trackingReply(400);
    await db.prepare(`INSERT INTO tickgame_play_stats
      (account_id,game_id,scope_id,play_count,last_played_at,status,run_id,run_started_at,run_received_at)
      SELECT ?,?,?,1,?,'started',?,?,? WHERE ${live}
      ON CONFLICT(account_id,game_id) DO UPDATE SET play_count=play_count+1,last_played_at=excluded.last_played_at,
        run_id=excluded.run_id,run_started_at=excluded.run_started_at,run_received_at=excluded.run_received_at,
        run_seconds=0,last_sequence=0
      WHERE excluded.run_started_at>run_started_at AND excluded.run_id<>run_id
        AND excluded.run_received_at-run_received_at>=5000`)
      .bind(viewer.accountId,event.gameId,scope,now,event.runId,event.startedAt,now,...identity).run();
    return trackingReply(204);
  }
  const {progress}=event, score=progress?.score??null;
  const completed=progress?.status==='completed';
  const percent=completed?100:progress?.progressPercent??null;
  const status=completed?'completed':'in_progress';
  const seconds=`max(run_seconds,min(?,max(0,cast((?-run_received_at)/1000 AS integer)),run_seconds+120))`;
  await db.prepare(`UPDATE tickgame_play_stats SET
      total_seconds=total_seconds+${seconds}-run_seconds,run_seconds=${seconds},
      last_sequence=?,last_played_at=?,
      progress_percent=CASE WHEN ? IS NULL THEN progress_percent ELSE max(coalesce(progress_percent,0),?) END,
      current_stage=coalesce(?,current_stage),best_score=CASE WHEN ? IS NULL THEN best_score ELSE max(coalesce(best_score,?),?) END,
      last_score=coalesce(?,last_score),status=CASE WHEN status='completed' THEN status ELSE ? END,
      details_json=coalesce(?,details_json)
    WHERE account_id=? AND game_id=? AND run_id=? AND last_sequence<?
      AND ?>=run_received_at AND ?-run_received_at<=86400000
      AND (?-last_played_at>=5000 OR (?='completed' AND status<>'completed')) AND ${live}`)
    .bind(event.activeSeconds,now,event.activeSeconds,now,event.sequence,now,percent,percent,
      progress?.currentStage??null,score,score,score,score,status,progress?.details?JSON.stringify(progress.details):null,
      viewer.accountId,event.gameId,event.runId,event.sequence,now,now,now,status,...identity).run();
  return trackingReply(204);
}
