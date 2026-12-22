"use client";
import "@/lib/student-offboarding-i18n";
import { useAdminAction } from "./admin-permission-context";
import {groupFetch} from "@/lib/group-client";

import { useEffect, useRef, useState } from "react";
import { getPrivateReadSnapshot, subscribePrivateReadLifecycle } from "@/lib/private-read-lifecycle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDialogState } from "@/lib/use-dialog-state";
import { actionFailureMessage, readApiJson } from "@/lib/action-feedback";
import { getLanguage, t } from "@/lib/i18n";
import { formatDurationHours } from "@/lib/duration-format";
import type {AdminGrantKey} from "@/lib/admin-permissions";
import type { Mutate } from "./directory-tools";
type RecordItem = {id:string;label:string};
type Preview = { items:Array<{id:string;label:string;date?:string;effects:Array<{table:string;count:number;retained:boolean;action?:"archive"|"deactivate"|"retain_finance"|"retain_history"|"disable"|"revoke"}>;hours:number;checkedIn:number}>; blocked:Array<{id:string;error:string}>; fingerprint:string;previewAt:string };
// Mirror the /api/manage confirmation window. Measure from request start,
// so client/server clock skew and time spent in a sleeping tab cannot extend it.
const previewLifetime = 300_000;
type ActivePreview = Preview & { expires: number; dataEpoch: number; clearEpoch: number; selection: string };
function previewDelay(expires: number) {
  return Math.max(0, expires - Date.now());
}
function stalePreview(preview: ActivePreview, selection: string) {
  const current = getPrivateReadSnapshot();
  return Date.now() >= preview.expires || current.clearEpoch !== preview.clearEpoch ||
    current.dataEpoch !== preview.dataEpoch || selection !== preview.selection;
}
const effectNames:Record<string,string> = {billing_rate_versions:"未使用的收费版本",billing_rates:"未使用的收费设置",prepayment_collection_settings:"未使用的收款安排",billing_subjects:"未使用的收费科目",class_sessions:"独立课次",resource_assignments:"班级资源引用",class_recordings:"课堂录影链接",recording_recipients:"录影分配",parent_notifications:"家长课程通知",notification_items:"课程通知",site_notifications:"站内课程通知",class_session_participants:"课次参与学生",homework_feedback:"老师批改反馈",homework_resubmission_grants:"重交授权记录",learning_notifications:"教学通知",learning_versions:"内容历史版本",homework_score_history:"历史评分记录",accounts:"账号",sessions:"登录会话",assignments:"账号科目关联",study_blocks:"个人学习计划",local_credentials:"密码登录",google_identities:"Google 登录关联",login_attempts:"登录尝试记录",plans:"学生科目绑定",teachers:"老师名单",students:"学生名单",lessons:"课程",reschedule_requests:"改期申请",homework:"功课",homework_recipients:"功课分配与分数",homework_submissions:"功课提交记录",teaching_materials:"教学资料",material_recipients:"资料分配",classroom_announcements:"班级公告",classroom_members:"班级成员",classrooms:"班级",classroom_folders:"文件夹"};
export function BulkDeleteTool({kind,records,mutate,busy,single=false,message}: {kind:string;records:RecordItem[];mutate:Mutate;busy:boolean;single?:boolean;message?:string}) {
  const can=useAdminAction();
  const account=kind==='account',zh=getLanguage()==='zh';
  const grant=({account:"accounts.delete",teacher:"teachers.delete",student:"students.delete",plan:"plans.delete",lesson:"lessons.delete",classroom:"classrooms.delete",homework:"homework.delete"} as Record<string,AdminGrantKey>)[kind];
  const [open,setOpen] = useDialogState<boolean|null>(`delete-preview-${kind}-${single?records[0]?.id:"bulk"}`,null);
  const [selected,setSelected] = useState<string[]>([]), [preview,setPreview] = useState<ActivePreview|null>(null), [loading,setLoading] = useState(false);
  const [error,setError]=useState(''),[confirming,setConfirming]=useState(false);
  const pending=loading||confirming||busy;
  const inFlight = useRef(false);
  const chosen = selected.filter(id=>records.some(r=>r.id===id));
  const selection = (ids:string[]) => JSON.stringify([kind, ids.map(id=>[id,records.find(r=>r.id===id)?.label])]);
  const selectedKey = preview ? selection(chosen) : "";
  const outdated = zh ? "预览已过期或资料有变，请重新预览后再确认。" : "The preview expired or data changed. Review it again before confirming.";
  useEffect(()=>{
    if (!preview || !open || confirming) return;
    const verify = () => {
      if (!inFlight.current && stalePreview(preview,selectedKey)) {
        setPreview(null);
        setError(outdated);
      }
    };
    const timer = window.setTimeout(verify,previewDelay(preview.expires));
    const unsubscribe = subscribePrivateReadLifecycle(verify);
    document.addEventListener("visibilitychange",verify);
    window.addEventListener("pageshow",verify);
    verify();
    return ()=>{
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange",verify);
      window.removeEventListener("pageshow",verify);
    };
  },[preview,open,confirming,selectedKey,outdated]);
  async function loadPreview(ids:string[]) {
    if(inFlight.current || busy || !ids.length)return;
    const expires = Date.now()+previewLifetime, {clearEpoch}=getPrivateReadSnapshot();
    inFlight.current=true;setLoading(true);setPreview(null);setError('');
    try {
      const response=await groupFetch("/api/manage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"previewDelete",entries:ids.map(id=>({kind,id}))})});
      const data=await readApiJson<Preview & {error?:string}>(response);
      if(!response.ok) throw new Error(t(data.error || "请求失败"));
      if (!data.blocked.length && (data.items.length!==ids.length || !ids.every(id=>data.items.some(item=>item.id===id)))) {
        setError(outdated);
        return;
      }
      setPreview({...data,expires,clearEpoch,dataEpoch:getPrivateReadSnapshot().dataEpoch,selection:selection(ids)});
    }catch(e){setError(actionFailureMessage(e));}finally{setLoading(false);inFlight.current=false;}
  }
  function start(){setSelected(single?[records[0].id]:[]);setPreview(null);setError('');setOpen(true);if(single)void loadPreview([records[0].id]);}
  if(grant&&!can(grant))return null;
  return <><Button type="button" size="sm" variant="outline" className="danger-action" disabled={pending||!records.length} onClick={start}>{account?(single?(zh?'删除账号（停用登录）':'Delete account (disable login)'):(zh?'批量停用账号登录…':'Disable account logins…')):t(single?"永久删除":"批量删除…")}</Button>
    <Dialog open={Boolean(open)} onOpenChange={next=>{if(!next&&!pending){setOpen(null);setPreview(null);setError('');}}}><DialogContent className="lesson-dialog directory-dialog deletion-dialog" data-error-popup-ignore closeDisabled={pending} onEscapeKeyDown={event=>{if(pending)event.preventDefault();}} onInteractOutside={event=>{if(pending)event.preventDefault();}}><DialogHeader><DialogTitle>{account?(preview?(zh?'确认停用账号登录':'Confirm account login deactivation'):(zh?'选择要停用登录的账号':'Choose accounts to deactivate')):t(preview?"删除影响预览":"选择要删除的记录")}</DialogTitle></DialogHeader>
      <p className="muted">{account?(zh?'此操作仅停用登录并结束现有登录会话。学生、老师、科目配对、班级、课程、功课及财务记录全部保留，不会连带删除。其他资料如需清理，请之后单独操作。可由有权限的管理员恢复登录。':'This only disables login and ends existing sessions. Students, teachers, subject pairings, classrooms, lessons, homework and financial records remain intact. Delete other data separately if needed. An authorized administrator can restore login.'):kind==='classroom'?(zh?'移除班级不会停用学生科目配对。已有课程、出勤和财务记录会保留；有历史记录的班级将退出有效班级列表。':'Removing a classroom does not disable student subject pairings. Existing lessons, attendance and financial history remain; classrooms with history leave the active list.'):t("永久删除无法恢复。历史操作日志保留；共用 PDF 仅在没有任何引用时清理。")}</p>{message&&<p>{t(message)}</p>}
      {error&&<p role="alert" data-error-popup-ignore>{error}</p>}
      {!single&&!preview&&!loading&&<><div className="learning-card-actions"><Button type="button" variant="outline" size="sm" onClick={()=>setSelected(records.slice(0,50).map(r=>r.id))}>{t(records.length > 50 ? "选择前 50 条记录" : "选择全部记录")}</Button><Button type="button" size="sm" variant="outline" onClick={()=>setSelected([])}>{t("清空已选")}</Button></div><div className="delete-selection">{records.map(r=><label className="check-row" key={r.id}><input type="checkbox" checked={chosen.includes(r.id)} disabled={!chosen.includes(r.id)&&chosen.length>=50} onChange={e=>setSelected(prev=>e.target.checked?[...prev,r.id]:prev.filter(id=>id!==r.id))}/>{r.label}</label>)}</div><Button disabled={!chosen.length||busy} onClick={()=>void loadPreview(chosen)}>{account?(zh?'预览停用影响':'Preview deactivation impact'):t("预览删除影响")} · {chosen.length}</Button></>}
      {loading&&<p role="status">{account?(zh?'正在核对账号登录停用范围…':'Checking account login deactivation…'):t("正在核对删除影响…")}</p>}
      {single&&!preview&&!loading&&<Button disabled={!chosen.length||pending} onClick={()=>void loadPreview(chosen)}>{t("刷新预览")}</Button>}
      {preview&&<><div className="delete-impact">{preview.items.map(item=><article key={item.id}><strong>{item.label}</strong>{item.date&&<small>{new Intl.DateTimeFormat(getLanguage()==="zh"?"zh-CN":"en-GB",{timeZone:"Asia/Kuala_Lumpur",dateStyle:"medium",timeStyle:"short"}).format(new Date(item.date))}</small>}<ul>{item.effects.map((effect,i)=><li key={i}>{effect.action==='disable'?(zh?'停用登录，保留账号记录':'Disable login, keep account record'):effect.action==='revoke'?(zh?'撤销登录会话':'Revoke login sessions'):effect.action==='retain_history'?(zh?'保留历史记录':'Keep historical records'):effect.action==="retain_finance"?(zh?"保留财务底档，从班级名单移除":"Keep financial history; remove from classroom lists"):effect.action==="deactivate"?(zh?"停用配对，保留资料":"Disable pairing, keep its data"):effect.action==="archive"?(zh?"退出有效班级列表，保留记录":"Remove from active classrooms, keep records"):account&&effect.retained?(zh?'保留':'Keep'):t(effect.retained?"保留，解除功课关联":"删除")} · {effect.table==="parent_financial_access"?(zh?"家长财务授权记录":"Parent financial access records"):t(effectNames[effect.table]||"关联记录")}：{effect.count}</li>)}</ul>{kind==='lesson'&&<p>{t("已记录出席的课程")}：{item.checkedIn} · {t("已上课时减少")}：{formatDurationHours(item.hours, getLanguage())}</p>}</article>)}{preview.blocked.map(item=><article className="error" data-error-popup-ignore key={item.id}><strong>{records.find(r=>r.id===item.id)?.label||t("所选记录")}</strong><p>{t(item.error)}</p></article>)}</div>
        {kind==='student'?<p>{getLanguage()==='zh'?'已取消课程会一并删除；仅属于此学生的空班级会自动清理或隐藏，具体范围以预览为准。':'Cancelled lessons are deleted. Otherwise empty classrooms belonging only to this student are removed or hidden, as listed in the preview.'}</p>:["teacher","plan"].includes(kind)&&<p>{t("独立排课及历史课时保留。")}</p>}
        {kind==='classroom'&&<p>{zh?'具体移除或保留范围以以上预览为准。其他资料如需清理，请之后单独操作。':'The preview above lists what is removed or retained. Delete other data separately if needed.'}</p>}{kind==='lesson'&&<p>{t("网站课时统计将更新。")}</p>}
        {preview.blocked.length>0&&<p role="alert" data-error-popup-ignore>{account?(zh?'部分账号无法停用登录。请调整选择后重新预览；此次不会处理任何账号。':'Some account logins cannot be disabled. Adjust the selection and preview again; no accounts will be changed.') :t("部分记录无法删除，请调整选择后重新预览。此次不会删除任何记录。")}</p>}
        <div className="learning-card-actions"><Button type="button" variant="outline" disabled={pending} onClick={()=>{setPreview(null);setError('');}}>{t("返回选择")}</Button><Button variant="destructive" disabled={pending||preview.blocked.length>0||!preview.items.length} onClick={async()=>{if(inFlight.current||pending)return;
          if (stalePreview(preview,selectedKey)) {setPreview(null);setError(outdated);return;}
          inFlight.current=true;setConfirming(true);setError('');try{if(await mutate({action:"permanentDelete",entries:chosen.map(id=>({kind,id})),fingerprint:preview.fingerprint,previewAt:preview.previewAt,confirm:true})){setOpen(null);setSelected([]);setPreview(null);}else{setPreview(null);setError(zh?'操作未确认，请重新预览后重试。':'The result was not confirmed. Preview again before retrying.');}}catch(e){setPreview(null);setError(actionFailureMessage(e));}finally{inFlight.current=false;setConfirming(false);}}}>{account?(zh?'确认停用登录':'Confirm disable login'):kind==='classroom'?(zh?'确认移除班级':'Confirm remove classroom'):t("确认永久删除")} · {preview.items.length}</Button></div>
      </>}
    </DialogContent></Dialog></>;
}
