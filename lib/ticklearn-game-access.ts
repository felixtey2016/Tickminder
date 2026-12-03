import {env} from 'cloudflare:workers';
import {builtinGameId,gameAccessVersion,type StudioGame} from './tickgame-studio-schema';
import {tickLearnContentTiers} from './ticklearn-tiers';

export const builtinTickGame:StudioGame = {id:builtinGameId,version:'legacy',freeAccess:true,title:'Warisan Negara Bangsa',subject:'Sejarah',description:'Sejarah Tingkatan 4 · Bab 1 · Demo',cover:{version:'legacy',type:'image/png'},publishedAt:''};
type GameAccess = Pick<StudioGame,'id'|'version'|'accessVersion'|'freeAccess'>;

export async function tickLearnGameFreeFlags(games: GameAccess[]) {
  const flags = new Map(games.map(game=>[game.id,game.freeAccess!==false]));
  if (!tickLearnContentTiers() || !games.length) return flags;
  const result = await env.DB!.prepare(`SELECT p.game_id AS id,p.free FROM json_each(?) AS requested
    JOIN ticklearn_game_access p ON p.game_id=json_extract(requested.value,'$.id')
      AND p.version=json_extract(requested.value,'$.version')`)
    .bind(JSON.stringify(games.map(game=>({id:game.id,version:gameAccessVersion(game)})))).all<{id:string;free:number}>();
  for (const row of result.results) flags.set(row.id,row.free===1);
  return flags;
}

export async function tickLearnGameIsFree(game: GameAccess) {
  return (await tickLearnGameFreeFlags([game])).get(game.id)===true;
}
