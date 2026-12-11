export type PackCheckpoint = {
  id:string;
  volume:number;
  cards:{id:string;fresh:boolean}[];
  nextIndex:number;
};
export type TickCardProgress = {
  owned:Record<string,number>;
  ranks:Record<string,number>;
  checkpoint:{ownedCounts:Record<string,number>;pack:PackCheckpoint|null}|null;
  history:PackCheckpoint[];
};
export type TickCardProgressRow = {
  form:number;
  revision:number;
  saveId:string;
  progress:TickCardProgress;
};
export const tickCardProgressApi = '/api/tickcard/progress';
export const tickCardSaveHeader = 'X-TickCard-Session';
export const maxTickCardSaveBytes = 60 * 1024;
