"use client";
import {useEffect} from "react";
import { getLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {reportClientException} from "@/lib/diagnostics-client";
export default function ErrorPage({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
 useEffect(()=>{reportClientException(error,"render_failure");},[error]);
 const zh = getLanguage() === "zh";
 return <main className="workspace-startup page-recovery" data-error-popup-ignore>
   <h1 role="alert">{zh ? "页面暂时无法加载" : "This page could not load"}</h1>
   <p>{zh ? "请先重试。重新加载页面可能会丢失未保存的内容。" : "Try again first. Reloading the page may discard unsaved changes."}</p>
   <div>
     <Button type="button" onClick={reset}>{zh ? "重试" : "Try again"}</Button>
     <Button type="button" variant="outline" onClick={()=>window.location.reload()}>{zh ? "重新加载页面" : "Reload page"}</Button>
   </div>
 </main>;
}