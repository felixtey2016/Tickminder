'use client';

import {useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {groupFetch} from '@/lib/group-client';
import {getLanguage} from '@/lib/i18n';

type Kind='quiz'|'video'|'game';
type Item={id:string;title:string;version:string;freeAccess:boolean|number};
const kinds: {id:Kind;zh:string;en:string}[]=[
  {id:'quiz',zh:'Quiz 与主观题',en:'Quiz and subjective questions'},
  {id:'video',zh:'TickPlay 视频',en:'TickPlay videos'},
  {id:'game',zh:'TickGame 游戏',en:'TickGame games'},
];

export default function TickLearnContentAccessManager({canQuiz,canMedia}:{canQuiz:boolean;canMedia:boolean}) {
  const options=kinds.filter(item=>item.id==='quiz'?canQuiz:canMedia);
  const [open,setOpen]=useState(false);
  const [kind,setKind]=useState<Kind>(canQuiz?'quiz':'video');
  const [query,setQuery]=useState(''),[search,setSearch]=useState('');
  const [offset,setOffset]=useState(0),[revision,refresh]=useState(0);
  const [items,setItems]=useState<Item[]>([]),[selected,setSelected]=useState<Set<string>>(()=>new Set());
  const [hasMore,setHasMore]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const zh=getLanguage()==='zh',label=(chinese:string,english:string)=>zh?chinese:english;
  const title=label('TickLearn 内容权限','TickLearn content access');

  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    setBusy(true);setError('');setSelected(new Set());
    const params=new URLSearchParams({kind,q:search,offset:String(offset)});
    void groupFetch('/api/ticklearn/content-access?'+params,{signal:controller.signal,cache:'no-store'}).then(async response=>{
      if(!response.ok)throw Error();
      const data=await response.json() as {items:Item[];hasMore:boolean};
      setItems(data.items);setHasMore(data.hasMore);
    }).catch(()=>{if(!controller.signal.aborted){setItems([]);setHasMore(false);setError(zh?'暂时无法加载内容。':'Unable to load content.');}}).finally(()=>{
      if(!controller.signal.aborted)setBusy(false);
    });
    return ()=>controller.abort();
  },[open,kind,search,offset,revision,zh]);

  async function apply(freeAccess:boolean) {
    if(busy||!selected.size)return;
    const targets=items.filter(item=>selected.has(item.id)).map(({id,version})=>({id,version}));
    setBusy(true);setError('');setNotice('');
    try{
      const response=await groupFetch('/api/ticklearn/content-access',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({kind,items:targets,freeAccess}),
      });
      if(response.status===409) {
        refresh(value=>value+1);
        setNotice(label('内容已变更，请重新选择。','Content changed. Select the items again.'));
        return;
      }
      if(!response.ok)throw Error();
      setItems(previous=>previous.map(item=>selected.has(item.id)?{...item,freeAccess}:item));
      setSelected(new Set());
      setNotice(label('已更新 '+targets.length+' 项。',targets.length+' items updated.'));
    }catch{setError(label('更新失败，请重试。','The update failed. Try again.'));}
    finally{setBusy(false);}
  }

  if(!options.length)return null;
  return <>
    <Button type="button" variant="outline" onClick={()=>{setOpen(true);setNotice('');}}>{title}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="lesson-dialog directory-dialog">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{label('批量设置已发布内容可由哪些 TickLearn 账号访问。','Set access for published TickLearn content in bulk.')}</DialogDescription></DialogHeader>
        <div className="directory-toolbar" aria-label={label('内容类型','Content type')}>
          {options.map(option=><Button key={option.id} type="button" variant={kind===option.id?'default':'outline'} aria-pressed={kind===option.id} disabled={busy} onClick={()=>{setKind(option.id);setOffset(0);setNotice('');}}>{zh?option.zh:option.en}</Button>)}
        </div>
        <form className="account-provisioning-form" onSubmit={event=>{event.preventDefault();setOffset(0);setSearch(query.trim());setNotice('');}}>
          <label>{label('搜索标题','Search titles')}<input type="search" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)}/></label>
          <Button variant="outline" type="submit" disabled={busy}>{label('搜索','Search')}</Button>
        </form>
        <div className="directory-toolbar">
          <label><input type="checkbox" disabled={busy||!items.length} checked={items.length>0&&selected.size===items.length} onChange={event=>setSelected(event.target.checked?new Set(items.map(item=>item.id)):new Set())}/> {label('选择本页','Select this page')}</label>
          <span>{label('已选','Selected')} {selected.size}</span>
          <Button type="button" disabled={busy||!selected.size} onClick={()=>void apply(true)}>{label('开放给免费账号','Allow free accounts')}</Button>
          <Button type="button" variant="outline" disabled={busy||!selected.size} onClick={()=>void apply(false)}>{label('仅高级账号','Premium only')}</Button>
        </div>
        <div aria-busy={busy}>
          {items.map(item=><label className="user-row directory-person-row" key={item.id}>
            <input type="checkbox" disabled={busy} checked={selected.has(item.id)} onChange={event=>{const checked=event.target.checked;setSelected(previous=>{const next=new Set(previous);if(checked)next.add(item.id);else next.delete(item.id);return next;});}}/>
            <span><strong>{item.title}</strong><br/><small>{item.freeAccess?label('免费账号可访问','Available to free accounts'):label('仅高级账号','Premium only')}</small></span>
          </label>)}
          {!busy&&!items.length&&!error&&<p>{label('没有符合条件的已发布内容。','No matching published content.')}</p>}
        </div>
        {(offset>0||hasMore)&&<div className="directory-toolbar">
          <Button type="button" variant="outline" disabled={busy||offset===0} onClick={()=>setOffset(value=>Math.max(0,value-50))}>{label('上一页','Previous page')}</Button>
          <Button type="button" variant="outline" disabled={busy||!hasMore} onClick={()=>setOffset(value=>value+50)}>{label('下一页','Next page')}</Button>
        </div>}
        {notice&&<p role="status">{notice}</p>}
        {error&&<p role="alert">{error}</p>}
      </DialogContent>
    </Dialog>
  </>;
}
