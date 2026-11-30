import {getLanguage} from '@/lib/i18n';
import type {StudentContactKind} from '@/lib/student-contact';

export function AccountContactNumber({phone,kind}: {phone?:string|null;kind?:StudentContactKind|null}) {
  if(!phone)return null;
  const zh=getLanguage()==='zh';
  const label=kind==='parent'?(zh?'家长联系号码':'Parent contact'):(zh?'本人联系号码':'Personal contact');
  return <small>{label} · <a href={'tel:'+phone}>{phone}</a></small>;
}
