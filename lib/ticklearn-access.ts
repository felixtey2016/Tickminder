import type {currentIdentity} from './auth';

type Identity = NonNullable<Awaited<ReturnType<typeof currentIdentity>>>;

export function tickLearnAccountIssue(identity: Identity, learning = false) {
  if (learning && identity.account.role === 'pending' && !identity.local?.mustChangePassword) return null;
  if (identity.local?.mustChangePassword || (identity.google && !identity.local && identity.account.role !== 'learner')) return 'setup';
  if (identity.account.role === 'pending') return 'pending';
  return null;
}

export type TickLearnAccountIssue = NonNullable<ReturnType<typeof tickLearnAccountIssue>> | 'unavailable';
