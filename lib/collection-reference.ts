/** One bank trace per organisation, independent of staff member, file or row order. */
export const normaliseTrace = (value:string)=>value.trim().toUpperCase().replace(/\s+/g,'');
export async function transferKey(value:string) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normaliseTrace(value)));
  return 'bank_'+[...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
