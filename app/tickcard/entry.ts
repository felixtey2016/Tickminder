import {headers} from 'next/headers';
import {notFound,redirect} from 'next/navigation';
import {currentIdentity} from '@/lib/auth';
import {tickCardViewer} from '@/lib/tickcard-access';
import {tickLearnAccessLink,tickLearnAuthLink,tickLearnLanguage,tickLearnStudyOrigin,tickMinderEntry,tickMinderEntryQuery} from '@/lib/ticklearn-routes';

export type TickCardQuery = {lang?:string;minderFrom?:string};

export async function openTickCardPage(query:TickCardQuery,path:string) {
  if ((await headers()).get('host')!==new URL(tickLearnStudyOrigin).host) notFound();
  const language=tickLearnLanguage(query.lang);
  const entry=tickMinderEntry(query.minderFrom);
  const suffix='?lang='+language+tickMinderEntryQuery(entry);
  const identity=await currentIdentity();
  if (!identity) redirect(tickLearnAuthLink(path+suffix,language));
  const viewer=await tickCardViewer(identity);
  if (!viewer) redirect(tickLearnAccessLink(tickLearnStudyOrigin,path+suffix,language));
  return {language,entry,suffix,account:identity.account};
}
