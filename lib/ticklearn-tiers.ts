import {env} from 'cloudflare:workers';

export const tickLearnContentTiers = () => env.TICKLEARN_CONTENT_TIERS === '1';
export const tickLearnTier = (value: unknown) => value === 'premium' ? 'premium' : 'free';

export async function readTickLearnTier(accountId: string) {
  if (!tickLearnContentTiers()) return 'free';
  const row = await env.DB!.prepare("SELECT ticklearn_tier AS tier FROM accounts WHERE id=? AND role='learner' AND disabled_at IS NULL")
    .bind(accountId).first<{tier: string}>();
  return tickLearnTier(row?.tier);
}
