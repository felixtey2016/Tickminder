import {currentBusinessAccount, type currentIdentity} from './auth';
import {tickLearnAccountIssue} from './ticklearn-access';
import type {KronikViewer} from './kronik-rewards';

type Identity = Awaited<ReturnType<typeof currentIdentity>>;

export async function tickCardViewer(identity: Identity): Promise<KronikViewer|null> {
  if (!identity || tickLearnAccountIssue(identity,true)) return null;
  const account = identity.account;
  const administrator = account.role==='admin' ? await currentBusinessAccount(identity) : null;
  return {
    accountId: account.id,
    groupId: administrator?.groupId??account.groupId,
    access: administrator?.role==='admin'?'admin':'reader',
  };
}

export async function tickCardAdminViewer(): Promise<KronikViewer|null> {
  const account=await currentBusinessAccount();
  if(account?.role!=='admin')return null;
  return {accountId:account.id,groupId:account.groupId,access:'admin'};
}
