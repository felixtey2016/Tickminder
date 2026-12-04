import {z} from 'zod';

const details = z.record(z.string().max(64),z.unknown()).refine(value=>{
  try {return JSON.stringify(value).length<=2048;} catch {return false;}
});
export const gameProgress = z.object({
  type:z.literal('tickgame:progress'),
  progressPercent:z.number().int().min(0).max(100).optional(),
  currentStage:z.string().trim().min(1).max(100).refine(value=>!/[\p{Cc}]/u.test(value)).optional(),
  score:z.number().int().min(-1000000).max(1000000).optional(),
  status:z.enum(['in_progress','completed']).optional(),
  details:details.optional(),
}).strict().refine(({type,...data})=>Object.values(data).some(value=>value!==undefined));
export const trackingEvent = z.object({
  gameId:z.union([z.literal('sejarah-bab-1'),z.string().uuid()]),
  runId:z.string().uuid(),
  event:z.enum(['start','heartbeat','progress','complete']),
  startedAt:z.number().int().positive(),
  sequence:z.number().int().min(0).max(12000),
  activeSeconds:z.number().int().min(0).max(86400),
  progress:gameProgress.optional(),
}).strict().superRefine((value,ctx)=>{
  if (value.event==='start' && (value.sequence!==0 || value.activeSeconds!==0 || value.progress) ||
      value.event!=='start' && value.sequence===0 ||
      (value.event==='progress'||value.event==='complete') && !value.progress ||
      value.event==='complete' && value.progress?.status!=='completed') {
    ctx.addIssue({code:'custom',message:'Invalid tracking event'});
  }
});
export type GameProgress = z.infer<typeof gameProgress>;
export type TrackingEvent = z.infer<typeof trackingEvent>;
