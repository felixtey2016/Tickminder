import {env} from 'cloudflare:workers';
import type {StudioGame} from './tickgame-studio-schema';
import {tickLearnContentTiers} from './ticklearn-tiers';

export const builtinTickGame = {id:'sejarah-bab-1',version:'legacy',freeAccess:true};
type GameAccess = Pick<StudioGame,'id'|'version'|'freeAccess'>;

export async function tickLearnGameFreeFlags(games: GameAccess[]) {
  const flags = new Map(games.map(game=>[game.id,game.freeAccess!==false]));
  if (!tickLearnContentTiers() || !games.length) return flags;
  const result = await env.DB!.prepare(`SELECT p.game_id AS id,p.free FROM json_each(?) AS requested
    JOIN ticklearn_game_access p ON p.game_id=json_extract(requested.value,'$.id')
      AND p.version=json_extract(requested.value,'$.version')`)
    .bind(JSON.stringify(games.map(({id,version})=>({id,version})))).all<{id:string;free:number}>();
  for (const row of result.results) flags.set(row.id,row.free===1);
  return flags;
}

export async function tickLearnGameIsFree(game: GameAccess) {
  return (await tickLearnGameFreeFlags([game])).get(game.id)===true;
}
