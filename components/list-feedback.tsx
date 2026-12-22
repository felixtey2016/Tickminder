"use client";

import type { RefObject } from "react";
import { CloudOff, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ListLoading({label}:{label:string}) {
  return <div className="list-loading" role="status" aria-atomic="true">
    <p>{label}</p>
    <div aria-hidden="true"><span/><span/><span/></div>
  </div>;
}

// An inline recovery for reads only. Failed writes retain the application's confirmation flow.
export function ReadFailure({title, detail, retry, onRetry, returnFocus, pending = false}:{
  title:string; detail:string; retry:string; onRetry:()=>Promise<void>; returnFocus:RefObject<HTMLInputElement|HTMLSelectElement|null>; pending?:boolean;
}) {
  async function retryRead(keyboard:boolean){
    await onRetry();
    // Do not take focus back from someone who has already moved on.
    if (keyboard) requestAnimationFrame(()=>{
      if(document.activeElement===document.body) returnFocus.current?.focus({preventScroll:true});
    });
  }
  return <div className="read-failure" data-error-popup-ignore>
    <CloudOff size={20} aria-hidden="true"/>
    <div role="alert" aria-atomic="true"><strong>{title}</strong>{detail && detail !== title && <p>{detail}</p>}</div>
    <Button type="button" data-recovery="list" variant="outline" disabled={pending} aria-busy={pending} onClick={event=>void retryRead(event.detail===0)}>
      <RotateCw size={16} aria-hidden="true"/>{retry}
    </Button>
  </div>;
}
