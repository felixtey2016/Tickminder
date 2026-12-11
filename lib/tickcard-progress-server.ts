import {z} from 'zod';
import {accountSessionPredicate,boundAccountSessionHash} from './account-session';
import {hashToken,type Account} from './auth';
import {kronikGameId} from './kronik-rewards-rules';
import {learningDb} from './learning-server';
import type {TickCardProgress,TickCardProgressRow} from './tickcard-progress-types';

const itemId=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const owned=z.record(itemId,z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
  .refine(value=>Object.keys(value).length<=1000);
const ranks=z.record(itemId,z.number().int().min(1).max(4))
  .refine(value=>Object.keys(value).length<=300);
const pack=z.object({
  id:z.string().min(1).max(120),volume:z.number().int().min(1).max(4),
  cards:z.array(z.object({id:itemId,fresh:z.boolean()})).length(10),
  nextIndex:z.number().int().min(0).max(10),
});
export const tickCardSaveInput=z.object({
  form:z.number().int().min(1).max(5),
  revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1),
  saveId:z.string().uuid(),
  progress:z.object({
    owned,ranks,checkpoint:z.object({ownedCounts:owned,pack:pack.nullable()}).nullable(),
    history:z.array(pack).max(60),
  }),
});
type Input=z.infer<typeof tickCardSaveInput>;
type SaveRow={form:number;revision:number;saveId:string;json:string};
const columns='form,revision,save_id AS saveId,progress_json AS json';

export async function tickCardProgressScope(account:Account) {
  const session=boundAccountSessionHash(account);
  return session ? hashToken('tickcard-progress-session:'+session) : null;
}

function decode(row:SaveRow):TickCardProgressRow {
  return {form:row.form,revision:row.revision,saveId:row.saveId,progress:JSON.parse(row.json) as TickCardProgress};
}

export async function readTickCardProgress(accountId:string) {
  const result=await learningDb().prepare(`SELECT ${columns} FROM tickcard_game_progress
    WHERE account_id=? AND game_id=? ORDER BY updated_at DESC,form`)
    .bind(accountId,kronikGameId).all<SaveRow>();
  return result.results.map(decode);
}

export async function saveTickCardProgress(account:Account,input:Input) {
  if(!boundAccountSessionHash(account))return {status:401} as const;
  const live=accountSessionPredicate(account);
  const db=learningDb();
  const json=JSON.stringify(input.progress);
  const row=await db.prepare(`INSERT INTO tickcard_game_progress
    (account_id,game_id,form,revision,save_id,progress_json,updated_at)
    SELECT ?,?,?,1,?,?,?
    WHERE (${live.sql}) AND EXISTS(SELECT 1 FROM accounts WHERE id=? AND disabled_at IS NULL)
      AND (?=0 OR EXISTS(SELECT 1 FROM tickcard_game_progress WHERE account_id=? AND game_id=? AND form=?))
    ON CONFLICT(account_id,game_id,form) DO UPDATE SET
      revision=tickcard_game_progress.revision+1,save_id=excluded.save_id,
      progress_json=excluded.progress_json,updated_at=excluded.updated_at
    WHERE tickcard_game_progress.revision=? AND tickcard_game_progress.save_id<>excluded.save_id
    RETURNING revision`)
    .bind(account.id,kronikGameId,input.form,input.saveId,json,new Date().toISOString(),...live.args,
      account.id,input.revision,account.id,kronikGameId,input.form,input.revision).first<{revision:number}>();
  if(row)return {status:200,revision:row.revision} as const;
  const current=await db.prepare(`SELECT revision,save_id AS saveId FROM tickcard_game_progress
    WHERE account_id=? AND game_id=? AND form=? AND (${live.sql})`)
    .bind(account.id,kronikGameId,input.form,...live.args).first<{revision:number;saveId:string}>();
  if(current?.saveId===input.saveId)return {status:200,revision:current.revision} as const;
  return {status:409} as const;
}
