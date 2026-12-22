import type {KeyboardEvent} from 'react';

/** Move focus in one bounded group. Selection still requires Enter, Space or
 * a click, so inspecting a tab does not fetch data or discard a form. */
export function moveNavigationFocus(event:KeyboardEvent<HTMLElement>,group:HTMLElement,vertical=false){
  if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  const next=vertical?'ArrowDown':'ArrowRight';
  const previous=vertical?'ArrowUp':'ArrowLeft';
  if(![next,previous,'Home','End'].includes(event.key))return;
  const buttons=Array.from(group.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled):not([aria-disabled=true])'))
    .filter(button=>button.getClientRects().length>0);
  const index=buttons.findIndex(button=>event.target===button);
  if(index<0||buttons.length<2)return;
  const last=buttons.length-1;
  const offset=event.key===next?1:-1;
  const destination=event.key==='Home'?0:event.key==='End'?last:Math.max(0,Math.min(last,index+offset));
  event.preventDefault();
  buttons[destination].focus();
}
