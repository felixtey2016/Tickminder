(() => {
  const parentOrigin = document.currentScript.dataset.parent;
  const root = document.getElementById('root');
  const forms = [1, 2, 3, 4, 5];
  const channel = 'tickcard-progress-v1';
  const keys = new Map(forms.flatMap(form => {
    const suffix = form === 4 ? '' : '_form' + form;
    return [
      ['sejarah_tcg_owned_v1' + suffix, {form, field: 'owned'}],
      ['sejarah_tcg_badge_ranks_v1' + suffix, {form, field: 'ranks'}],
      ['sejarah-tcg.pack-session.v1.form' + form, {form, field: 'checkpoint'}],
    ];
  }));
  const progress = new Map();
  const empty = () => ({owned: {}, ranks: {}, checkpoint: null, history: []});
  let original;
  try { original = window.localStorage; } catch {}
  const send = (kind, extra = {}) => window.parent.postMessage({channel, kind, ...extra}, parentOrigin);
  let language='zh';
  const authorizations=new Map();
  const messages={
    zh:{limit:'开包次数已用完，请等额度刷新。',error:'暂时无法核对开包次数，请重试。'},
    en:{limit:'No pack openings left. Try again after the allowance resets.',error:'Could not check your pack allowance. Try again.'},
    ms:{limit:'Baki membuka pek telah habis. Cuba lagi selepas had ditetapkan semula.',error:'Had pek tidak dapat disemak. Cuba lagi.'},
  };
  window.tickCardAuthorizePack=(form,packId)=>new Promise(resolve=>{
    const timer=setTimeout(()=>{
      authorizations.delete(packId);
      resolve(messages[language].error);
    },22000);
    authorizations.set(packId,{resolve,timer});
    send('open-pack',{form,packId});
  });

  function hasProgress(state) {
    return Object.keys(state.owned).length > 0 || Object.keys(state.ranks).length > 0 ||
      Boolean(state.checkpoint?.pack || Object.keys(state.checkpoint?.ownedCounts ?? {}).length || state.history.length);
  }

  function capturePack(state) {
    const current = state.checkpoint?.pack;
    if (!current) return;
    state.history = [...state.history.filter(pack => pack.id !== current.id), current].slice(-60);
  }

  function readLegacy() {
    const prior = new Map();
    for (const [key, {form, field}] of keys) {
      let value;
      try { value = JSON.parse(original?.getItem(key) ?? 'null'); } catch { continue; }
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const state = prior.get(form) ?? empty();
      state[field] = value;
      prior.set(form, state);
    }
    for (const [form, state] of prior) {
      capturePack(state);
      if (!hasProgress(state)) prior.delete(form);
    }
    return prior;
  }

  const changed = new Set();
  function schedule(form) {
    if (changed.size === 0) queueMicrotask(() => {
      for (const pending of changed) send('change', {form:pending, progress:progress.get(pending)});
      changed.clear();
    });
    changed.add(form);
  }

  function start(preferredForm) {
    root.replaceChildren();
    Object.defineProperty(window,'localStorage',{configurable:true,value:{
      getItem(key) {
        const slot = keys.get(key);
        if (!slot) return original?.getItem(key) ?? null;
        const value = progress.get(slot.form)?.[slot.field];
        return value == null ? null : JSON.stringify(value);
      },
      setItem(key,value) {
        const slot = keys.get(key);
        if (!slot) { original?.setItem(key,value); return; }
        const state = progress.get(slot.form) ?? empty();
        const parsed = JSON.parse(value);
        if (JSON.stringify(state[slot.field]) === JSON.stringify(parsed)) return;
        state[slot.field] = parsed;
        if (slot.field === 'checkpoint') capturePack(state);
        progress.set(slot.form,state);
        if (hasProgress(state)) schedule(slot.form);
      },
    }});
    if (forms.includes(preferredForm)) {
      const url = new URL(window.location.href);
      url.searchParams.set('form',String(preferredForm));
      window.history.replaceState(window.history.state,'',url);
    }
    const game = document.createElement('script');
    game.type = 'module';
    game.src = './assets/index-CjJa0ldd.js';
    game.addEventListener('error',()=>send('game-error'));
    document.head.append(game);
    send('started');
  }

  function offerLegacy(prior, language) {
    const words = {
      zh:['这个浏览器有旧存档。确认是你自己的进度后，再导入当前账号。','导入旧存档','开始新存档'],
      en:['This browser has an older save. Import it only if it is yours.','Import old save','Start a new save'],
      ms:['Pelayar ini mempunyai simpanan lama. Import hanya jika simpanan itu milik anda.','Import simpanan lama','Mulakan simpanan baharu'],
    }[language] ?? [];
    const group = document.createElement('section');
    group.style.cssText = 'max-width:28em;margin:10vh auto;padding:1.25rem;display:grid;gap:.75rem;color:#eee;font:1rem system-ui';
    const prompt = document.createElement('p');
    prompt.textContent = words[0];
    group.append(prompt);
    for (const [label, importSave] of [[words[1],true],[words[2],false]]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.style.cssText = 'min-height:44px;padding:.6rem;border:1px solid #8576a8;border-radius:.5rem;background:#332a46;color:white;font:inherit';
      button.addEventListener('click',()=>{
        if (importSave) {
          for (const [form,state] of prior) {progress.set(form,state);schedule(form);}
          const preferred = [...prior].find(([,state])=>state.checkpoint?.pack)?.[0];
          start(preferred);
        } else start();
      },{once:true});
      group.append(button);
    }
    root.replaceChildren(group);
    send('legacy');
  }

  function receive(event) {
    if(event.origin!==parentOrigin||event.source!==window.parent||event.data?.channel!==channel)return;
    if(event.data.kind==='pack-result'){
      const attempt=authorizations.get(event.data.packId);
      if(!attempt)return;
      clearTimeout(attempt.timer);
      authorizations.delete(event.data.packId);
      attempt.resolve(event.data.allowed?null:messages[language][event.data.reason==='limit'?'limit':'error']);
      return;
    }
    if(event.data.kind!=='restore'||restored)return;
    restored=true;
    language=Object.hasOwn(messages,event.data.language)?event.data.language:'zh';
    clearInterval(repeatReady);
    for(const save of event.data.saves) {
      if(forms.includes(save.form))progress.set(save.form,save.progress);
    }
    const legacy = progress.size ? null : readLegacy();
    if(legacy?.size)offerLegacy(legacy,event.data.language);
    else start(event.data.preferredForm);
  }
  let restored=false;
  window.addEventListener('message',receive);
  const repeatReady = setInterval(()=>send('ready'),800);
  send('ready');
})();
