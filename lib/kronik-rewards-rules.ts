export const kronikGameId = 'f0f2619a-4aee-4af7-9e6e-e6eaa4500981';
export const kronikVersion = '44099e09-31a8-474f-aa76-c7e17fafe4b3';
export const tickCardPath = '/tickcard';
export const tickCardName = 'TickCard (Beta)';
export const tickCardPlayPath = tickCardPath+'/play';
export const tickCardAdminPath = '/manage/tickcard';
export const tickCardAdminApi = '/api/tickcard/admin';

export function isTickCardPath(path:string) {
  const normalized=path.replace(/\/$/,'');
  return normalized===tickCardPath || normalized===tickCardPlayPath;
}
export const tickCardApiPath = '/api/tickcard';
export const rarityNames = ['C', 'R', 'SR', 'SSR', 'UR', 'SP'] as const;
export type CardRarity = typeof rarityNames[number];
export const kronikTiers = ['free','premium'] as const;
export type KronikTier = typeof kronikTiers[number];
export type KronikTierRules = {drawLimit:number;weights:number[]};
export type KronikCard = { id: string; name: string; rarity: CardRarity; image: string };
export type KronikDraw = { requestId: string; cardId: string; cardName: string; rarity: CardRarity; rewarded: number; createdAt: string };

const dayMs = 86_400_000;
const malaysiaOffset = 8 * 3_600_000;

export function kronikWeekStart(now: number) {
  const local = new Date(now + malaysiaOffset);
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  return new Date(monday - malaysiaOffset).toISOString();
}

export function kronikRandomInt(max: number) {
  if (!Number.isSafeInteger(max) || max < 1 || max > 2 ** 32) throw new Error('Invalid random range');
  const word = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % max);
  do { crypto.getRandomValues(word); } while (word[0] >= limit);
  return word[0] % max;
}

export function kronikWeekEnd(week: string) {
  return new Date(Date.parse(week) + 7 * dayMs).toISOString();
}

export const maxKronikResetDays = 30;

export function kronikDrawPeriod(now: number, days: number) {
  const duration = days * dayMs;
  // A fixed Monday at midnight in Malaysia keeps boundaries stable when settings change.
  const anchor = Date.UTC(1970,0,5) - malaysiaOffset;
  const start = anchor + Math.floor((now - anchor) / duration) * duration;
  return {startAt:new Date(start).toISOString(),resetAt:new Date(start+duration).toISOString()};
}

export function formatKronikReset(resetAt: string, language: 'zh'|'en'|'ms') {
  return new Intl.DateTimeFormat({zh:'zh-MY',en:'en-MY',ms:'ms-MY'}[language],{
    timeZone:'Asia/Kuala_Lumpur',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  }).format(new Date(resetAt));
}
