'use client';

import {useEffect,useState,type FormEvent} from 'react';
import {prepareGameCover} from '@/lib/tickgame-cover-upload';
import {builtinGameId,maxCoverBytes,studioGamePath,type StudioGame} from '@/lib/tickgame-studio-schema';

export function TickGameEdit({language,game,freeAccess,tierControls}:{
  language:'zh'|'en';game:StudioGame;freeAccess:boolean;tierControls:boolean;
}) {
  const text=(zh:string,en:string)=>language==='zh'?zh:en;
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [cover,setCover]=useState<File|null>(null),[preview,setPreview]=useState('');
  useEffect(()=>{
    if(!cover){setPreview('');return;}
    const url=URL.createObjectURL(cover);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[cover]);
  const existing='/covers/'+(game.id===builtinGameId?'sej-f4-bab-1':game.id)+'?cover='+encodeURIComponent(game.cover.version);
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy)return;
    setError('');
    if(cover&&cover.size>maxCoverBytes){setError(text('封面不能超过 5 MB。','The cover must be 5 MB or smaller.'));return;}
    const form=new FormData(event.currentTarget);
    form.set('revision',String(game.settingsRevision??0));
    form.set('version',game.version);
    form.set('published',String(form.has('published')));
    form.set('freeAccess',String(tierControls?form.has('freeAccess'):freeAccess));
    setBusy(true);
    try {
      if(cover)form.set('cover',await prepareGameCover(cover));else form.delete('cover');
      const response=await fetch('/studio-api?'+new URLSearchParams({action:'edit',game:game.id}),{method:'POST',body:form});
      if(response.status===409)throw Error(text('游戏刚被修改。请刷新后重试。','The game changed. Reload and try again.'));
      if(!response.ok){
        const body=await response.json().catch(()=>null) as {error?:string}|null;
        throw Error(body?.error==='cover-format'?text('封面请用 PNG、JPG 或 WebP。','Use a PNG, JPG or WebP cover.'):text('保存失败，请重试。','Could not save. Try again.'));
      }
      location.assign(studioGamePath(game.id)+'?'+new URLSearchParams({lang:language}));
    }catch(reason){setError(reason instanceof Error?reason.message:text('保存失败，请重试。','Could not save. Try again.'));}
    finally{setBusy(false);}
  }
  return <section className="tickgame-studio">
    <h1>{text('编辑游戏','Edit game')}</h1>
    <form className="tickgame-upload-form tickgame-edit-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>{text('基本资料','Game details')}</legend>
        <label>{text('标题','Title')}<input name="title" defaultValue={game.title} required maxLength={100}/></label>
        <label>{text('科目','Subject')}<input name="subject" defaultValue={game.subject} required maxLength={55}/></label>
        <label>{text('说明','Description')}<textarea name="description" defaultValue={game.description} maxLength={500} rows={4}/></label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>{text('游戏封面','Game cover')}</legend>
        <img className="tickgame-edit-cover" src={preview||existing} width={320} height={180} alt={text('游戏封面预览','Game cover preview')}/>
        <label>{text('更换封面','Replace cover')}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>setCover(event.target.files?.[0]??null)}/></label>
      </fieldset>
      <fieldset className="tickgame-edit-visibility" disabled={busy}>
        <legend>{text('发布与访问','Publishing and access')}</legend>
        <label className="tickgame-edit-option"><input name="published" type="checkbox" defaultChecked={game.published!==false}/> {text('公开游戏','Publish game')}</label>
        {tierControls&&<label className="tickgame-edit-option"><input name="freeAccess" type="checkbox" defaultChecked={freeAccess}/> {text('公开后开放给免费账号','Allow free accounts when published')}</label>}
      </fieldset>
      <div className="tickgame-studio-actions">
        <button className="tickgame-fullscreen-button tickgame-submit" disabled={busy} type="submit">{busy?text('保存中…','Saving…'):text('保存更改','Save changes')}</button>
        {game.id!==builtinGameId&&<a className="tickgame-fullscreen-button" href={'/studio?'+new URLSearchParams({lang:language,game:game.id})}>{text('上传新版游戏 ZIP','Upload a new game ZIP')}</a>}
      </div>
      {error&&<p role="alert">{error}</p>}
    </form>
  </section>;
}
