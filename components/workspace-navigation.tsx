'use client';

import {useEffect,useId,useRef,useState} from 'react';
import {ChevronDown,ChevronRight,LogOut,UserRound,X,type LucideIcon} from 'lucide-react';
import {workspaceRoleName} from '@/lib/workspace-shortcuts';
import type {WorkspaceRole} from '@/lib/workspace-route';
import {moveNavigationFocus} from './navigation-keys';
import './workspace-navigation.css';

type Shortcut = {id:string;label:string;Icon:LucideIcon};
type Links = {zh:boolean;items:Shortcut[];active:string;choose:(id:string)=>void};

export function WorkspaceShortcuts({items,active,choose,zh,placement}:Links & {placement:'rail'|'home'|'account'}) {
  if(!items.length)return null;
  const title=zh?'常用功能':'Shortcuts';
  return <div className={'workspace-links workspace-links-'+placement} role="group" aria-label={title}
    onKeyDown={placement==='home'?undefined:event=>moveNavigationFocus(event,event.currentTarget,true)}>
    {placement==='rail'&&<strong aria-hidden="true">{title}</strong>}
    {items.map(({id,label,Icon})=><button key={id} type="button" data-shortcut={id}
      aria-current={active===id?'page':undefined} onClick={()=>choose(id)}>
      <Icon size={18} aria-hidden="true"/><span>{label}</span>
    </button>)}
  </div>;
}

// A disclosure of normal buttons keeps Tab, Shift+Tab and the app's existing
// unsaved-change guards. Never read a second copy of the account or its roles.
export function WorkspaceAccount({zh,role,name,group,links,openAccount,signOut}:{
  zh:boolean;role:WorkspaceRole;name:string;group?:string|null;links:Links;
  openAccount?():void;signOut():void;
}) {
  const [open,setOpen]=useState(false);
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),panelId=useId();
  const roleLabel=workspaceRoleName(role,zh);
  const close=()=>{setOpen(false);trigger.current?.focus({preventScroll:true});};
  const run=(action:()=>void)=>{close();action();};
  useEffect(()=>{
    if(!open)return;
    const outside=(event:Event)=>{if(event.target instanceof Node&&!root.current?.contains(event.target))setOpen(false);};
    const leave=()=>setOpen(false);
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside,true);
    window.addEventListener('popstate',leave);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside,true);
      window.removeEventListener('popstate',leave);
    };
  },[open]);
  return <div ref={root} className="workspace-account" onKeyDown={event=>{
    if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  }}>
    <button ref={trigger} type="button" className="workspace-account-toggle" aria-expanded={open}
      aria-controls={open?panelId:undefined} aria-label={(zh?'账号菜单':'Account menu')+' · '+roleLabel+' · '+name}
      onClick={()=>setOpen(value=>!value)}>
      <span className="workspace-avatar" aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase()||<UserRound size={18}/>}</span>
      <span className="workspace-identity"><b>{name}</b><small>{roleLabel}</small></span>
      <ChevronDown size={16} aria-hidden="true"/>
    </button>
    {open&&<div id={panelId} className="workspace-account-panel">
      <div><b>{name}</b><small>{roleLabel}{group?' · '+group:''}</small></div>
      {links.active!=='home'&&<WorkspaceShortcuts {...links} placement="account" choose={id=>run(()=>links.choose(id))}/>}
      {openAccount&&<button type="button" onClick={()=>run(openAccount)}><UserRound size={18} aria-hidden="true"/>{zh?'我的账号':'My account'}</button>}
      <button type="button" onClick={()=>run(signOut)}><LogOut size={18} aria-hidden="true"/>{zh?'退出登录':'Sign out'}</button>
    </div>}
  </div>;
}

export function WorkspaceTrail({zh,area,current,goUp}:{zh:boolean;area:string;current:string;goUp?:()=>void}) {
  const leaf=area!==current;
  return <nav className="workspace-trail" aria-label={zh?'当前位置':'Breadcrumb'}>
    {leaf&&<>
      {goUp?<button type="button" onClick={goUp}>{area}</button>:<span>{area}</span>}
      <ChevronRight size={16} aria-hidden="true"/>
    </>}
    <strong aria-current="page" title={current}>{current}</strong>
  </nav>;
}

export function WorkspaceSkip({zh}:{zh:boolean}){
  const move=(selector:string)=>{
    const target=document.querySelector<HTMLElement>(selector)??document.querySelector<HTMLElement>('.workspace-account-toggle');
    target?.focus({preventScroll:true});
    if(target?.id==='workspace-content')window.scrollTo(0,0);
  };
  return <div className="workspace-skip">
    <button type="button" onClick={()=>move('#workspace-content')}>{zh?'跳到内容':'Skip to content'}</button>
    <button type="button" onClick={()=>move('.mobile-bottom-nav-primary:not([hidden]) > button[aria-current]')}>{zh?'跳到主导航':'Skip to navigation'}</button>
  </div>;
}

export function WorkspaceFallback({zh,dismiss}:{zh:boolean;dismiss():void}) {
  return <div className="workspace-fallback" role="status">
    <span>{zh?'这个入口暂时不可用，已返回首页。请从当前账号的菜单选择功能。':'This link is unavailable. You’re back on Home. Choose an option from your account’s navigation.'}</span>
    <button type="button" onClick={dismiss} aria-label={zh?'关闭提示':'Dismiss message'}><X size={18} aria-hidden="true"/></button>
  </div>;
}
