/* McRösti-Planer: Anbindung an Supabase (Anmeldung, gemeinsamer Speicher, Bilder).
   Stellt dieselbe Schnittstelle bereit, die die Seite bisher in Claude genutzt hat. */
(function(){
  const SB_URL='https://xbxncflicnruwkugmtly.supabase.co';
  const SB_KEY='sb_publishable_vRADLqSZXlv3OOY97LYcZA_w6WRytIn';
  const sb=window.supabase.createClient(SB_URL,SB_KEY);
  window.sb=sb;
  window.hhFn=async(name,body)=>{const {data:{session}}=await sb.auth.getSession();const r=await fetch(SB_URL+'/functions/v1/'+name,{method:'POST',headers:{'Content-Type':'application/json',apikey:SB_KEY,Authorization:'Bearer '+(session?session.access_token:'')},body:JSON.stringify(body||{})});return {status:r.status,body:await r.json().catch(()=>({}))}};
  const $=i=>document.getElementById(i);
  let HH=null,resolveReady;const ready=new Promise(r=>resolveReady=r);
  window.HH=()=>HH;

  /* ---------- Speicher (wie claude.use('db')) ---------- */
  const cache=new Map(),colL=new Map(),docL=new Map(),loading=new Map();
  const split=p=>{const i=p.indexOf('/');return [p.slice(0,i),p.slice(i+1)]};
  const colSnap=c=>({docs:[...(cache.get(c)||new Map())].map(([id,v])=>({id,exists:true,data:()=>v})),metadata:{fromCache:false}});
  function emit(c){
    (colL.get(c)||new Set()).forEach(f=>{try{f(colSnap(c))}catch(e){console.error(e)}});
    for(const [k,set] of docL){const [dc,id]=split(k);if(dc!==c)continue;const v=(cache.get(c)||new Map()).get(id);set.forEach(f=>{try{f({exists:v!==undefined,data:()=>v})}catch(e){console.error(e)}})}
  }
  /* ---------- Offline: lokale Kopie + Warteschlange für Änderungen ---------- */
  const LS={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}};
  const ck=c=>'hhc_'+HH+'_'+c,qk=()=>'hhq_'+HH;
  const netErr=e=>!navigator.onLine||!e||!e.code&&/fetch|network|load failed|timeout|offline/i.test(String(e.message||e));
  let queue=[],flushing=false,retryT=null;
  function badge(){let b=document.getElementById('syncBadge');if(!b){b=document.createElement('div');b.id='syncBadge';b.setAttribute('role','status');document.body.appendChild(b)}
    const n=queue.length;b.hidden=!n&&navigator.onLine;b.textContent=n?(navigator.onLine?'Wird synchronisiert … ('+n+')':'Offline: '+n+(n===1?' Änderung wird':' Änderungen werden')+' übertragen, sobald du wieder Empfang hast.'):'Offline. Du siehst den zuletzt geladenen Stand.'}
  const saveQ=()=>{LS.set(qk(),queue);badge()};
  const applyOp=(o)=>{const m=cache.get(o.c);if(!m)return;if(o.op==='set')m.set(o.id,o.data);else m.delete(o.id)};
  const keepCopy=c=>{const m=cache.get(c);if(m)LS.set(ck(c),[...m])};
  async function flush(){
    if(flushing||!queue.length||!HH)return;flushing=true;
    try{while(queue.length){const o=queue[0];let error;
        try{({error}=o.op==='set'?await sb.from('docs').upsert({household_id:HH,collection:o.c,id:o.id,data:o.data}):await sb.from('docs').delete().match({household_id:HH,collection:o.c,id:o.id}))}catch(e){error=e}
        if(error){if(netErr(error))break;console.error('Speichern abgelehnt',error);document.dispatchEvent(new CustomEvent('hh:syncerror',{detail:error}))}
        queue.shift();saveQ()}}
    finally{flushing=false;badge();clearTimeout(retryT);if(queue.length)retryT=setTimeout(flush,30000)}
  }
  addEventListener('online',()=>{badge();flush()});addEventListener('offline',badge);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')flush()});
  function enqueue(o){
    /* ältere Änderung am selben Eintrag ersetzen */
    queue=queue.filter(x=>!(x.c===o.c&&x.id===o.id&&!(flushing&&x===queue[0])));queue.push(o);saveQ();
    if(!cache.has(o.c))cache.set(o.c,new Map(LS.get(ck(o.c),[])));applyOp(o);keepCopy(o.c);emit(o.c);return flush()}
  function load(c){
    if(loading.has(c))return loading.get(c);
    const p=(async()=>{const out=new Map();
      try{let from=0;for(;;){const {data,error}=await sb.from('docs').select('id,data').eq('household_id',HH).eq('collection',c).range(from,from+999);if(error)throw error;data.forEach(r=>out.set(r.id,r.data));if(data.length<1000)break;from+=1000}}
      catch(e){const old=LS.get(ck(c),null);if(!old||!netErr(e))throw e;old.forEach(([id,v])=>out.set(id,v));badge()}
      cache.set(c,out);queue.filter(o=>o.c===c).forEach(applyOp);keepCopy(c);emit(c)})();
    loading.set(c,p);p.catch(()=>loading.delete(c));return p;
  }
  const db={
    collection(c){return {onSnapshot(fn,err){if(!colL.has(c))colL.set(c,new Set());colL.get(c).add(fn);if(cache.has(c))fn(colSnap(c));else load(c).catch(e=>err&&err(e));return ()=>colL.get(c).delete(fn)}}},
    doc(path){const [c,id]=split(path);return {
      async set(data){await enqueue({op:'set',c,id,data:JSON.parse(JSON.stringify(data))})},
      async delete(){await enqueue({op:'del',c,id})},
      onSnapshot(fn,err){const k=c+'/'+id;if(!docL.has(k))docL.set(k,new Set());docL.get(k).add(fn);if(cache.has(c)){const v=cache.get(c).get(id);fn({exists:v!==undefined,data:()=>v})}else load(c).catch(e=>err&&err(e));return ()=>docL.get(k).delete(fn)}
    }}
  };
  function live(){
    sb.channel('docs-'+HH).on('postgres_changes',{event:'*',schema:'public',table:'docs'},p=>{
      const r=(p.new&&p.new.collection)?p.new:p.old;if(!r||r.household_id!==HH||!cache.has(r.collection))return;
      if(queue.some(o=>o.c===r.collection&&o.id===r.id))return; /* eigene, noch nicht übertragene Änderung hat Vorrang */
      const m=cache.get(r.collection);if(p.eventType==='DELETE')m.delete(r.id);else m.set(r.id,p.new.data);keepCopy(r.collection);emit(r.collection);
    }).subscribe();
  }

  /* ---------- Bilder (wie claude.use('assets')) ---------- */
  const urls=new Map(),pending=new Set();let tmr=null;
  const assets={async upload(blob){const ext=(blob.type.split('/')[1]||'jpg').replace('jpeg','jpg');const path=HH+'/'+crypto.randomUUID()+'.'+ext;const {error}=await sb.storage.from('images').upload(path,blob,{contentType:blob.type,upsert:false});if(error)throw error;return {id:path,url:'',sizeBytes:blob.size,contentType:blob.type}}};
  window.hhImgRemove=async path=>{if(!path||!HH||!String(path).startsWith(HH+'/'))return;try{await sb.storage.from('images').remove([path])}catch(e){}};
  window.imgSrc=id=>{
    if(!id)return '';const u=urls.get(id);if(u&&u.exp>Date.now())return u.url;
    pending.add(id);clearTimeout(tmr);tmr=setTimeout(async()=>{const ids=[...pending];pending.clear();if(!ids.length||!HH)return;
      const {data,error}=await sb.storage.from('images').createSignedUrls(ids,3600);if(error||!data)return;
      data.forEach(d=>{if(d.signedUrl)urls.set(d.path,{url:d.signedUrl,exp:Date.now()+50*60e3})});
      document.dispatchEvent(new Event('hh:images'));},30);
    return 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  };

  /* ---------- Claude über Supabase (Edge Function claude-plan) ---------- */
  const ce=(code,message,extra)=>Object.assign(new Error(message||code),{code},extra||{});
  const claudeSample={async json(prompt,opt){
    let r;try{r=await window.hhFn('claude-plan',{prompt,model:opt&&opt.model})}catch(e){throw ce('server_unavailable')}
    if(r.status!==200){const c=r.body&&r.body.error;throw ce(c==='rate_limited'?'rate_limited':c||'server_error',(r.body&&r.body.detail)||'',{status:r.status})}
    const t=String(r.body.text||''),a=t.indexOf('{'),b=t.lastIndexOf('}');
    let o;try{o=JSON.parse(a>=0&&b>a?t.slice(a,b+1):t)}catch(e){throw ce('bad_output')}
    if(o&&typeof o==='object')Object.defineProperty(o,'_kosten',{value:{usd:r.body.cost_usd,inTok:r.body.input_tokens,outTok:r.body.output_tokens,model:r.body.model},enumerable:false});
    return o}};

  /* ---------- wie window.claude ---------- */
  window.claude={use:async n=>{await ready;if(n==='db')return db;if(n==='assets')return assets;if(n==='mcp')return window.hhGoogle||null;if(n==='sample')return claudeSample;return null}};

  /* ---------- Anmeldung und Haushalt ---------- */
  const msg=t=>{$('authMsg').textContent=t};
  async function afterLogin(){
    $('authForm').hidden=true;msg('Haushalt wird geladen …');
    try{await sb.rpc('accept_invites')}catch(e){}
    let {data,error}=await sb.from('household_members').select('household_id,role,households(name)').order('created_at');
    if(error&&netErr(error)){const o=LS.get('hh_last',null);if(o&&o.household_id){data=[o];error=null}}
    if(error){msg('Der Haushalt konnte nicht geladen werden: '+error.message);return}
    if(data.length)LS.set('hh_last',{household_id:data[0].household_id,role:data[0].role});
    if(!data.length){$('hhBox').hidden=false;msg('Du gehörst noch zu keinem Haushalt. Leg einen neuen an oder lass dich von jemandem einladen, der schon einen hat.');return}
    HH=data[0].household_id;window.HH_ROLE=data[0].role;
    $('auth').hidden=true;queue=LS.get(qk(),[]);badge();live();resolveReady();flush();
    document.dispatchEvent(new Event('hh:ready'));
  }
  $('authForm').addEventListener('submit',async e=>{
    e.preventDefault();const email=$('authEmail').value.trim(),pw=$('authPw').value;const mode=e.submitter&&e.submitter.id==='authSignup'?'up':'in';
    if(!email||pw.length<8){msg('Bitte E-Mail und ein Passwort mit mindestens 8 Zeichen eingeben.');return}
    msg(mode==='up'?'Konto wird angelegt …':'Anmeldung läuft …');
    if(mode==='up'){const {data,error}=await sb.auth.signUp({email,password:pw,options:{emailRedirectTo:location.origin+location.pathname}});if(error){msg(/database error|invite_required/i.test(error.message)?'Registrieren geht nur mit Einladung. Bitte lass dich von jemandem aus dem Haushalt mit genau dieser E-Mail-Adresse einladen.':error.message);return}if(!data.session){msg('Fast geschafft: Bestätige bitte den Link in der E-Mail, die Supabase dir geschickt hat. Danach meldest du dich hier an.');return}}
    else{const {error}=await sb.auth.signInWithPassword({email,password:pw});if(error){msg(error.message==='Invalid login credentials'?'E-Mail oder Passwort stimmt nicht.':error.message==='Email not confirmed'?'Bitte bestätige zuerst den Link in der E-Mail.':error.message);return}}
  });
  $('hhCreate').addEventListener('click',async()=>{const {error}=await sb.rpc('create_household',{p_name:$('hhName').value||'Haushalt'});if(error){msg(error.message);return}$('hhBox').hidden=true;afterLogin()});
  let started=false;
  sb.auth.onAuthStateChange((ev,session)=>{if(session&&!started){started=true;setTimeout(afterLogin,0)}if(ev==='SIGNED_OUT')location.reload()});
  window.hhSignOut=()=>{try{window.hhGoogle&&window.hhGoogle.signOut()}catch(e){}try{Object.keys(localStorage).filter(k=>/^(hhc_|hhq_|hh_last$)/.test(k)).forEach(k=>localStorage.removeItem(k))}catch(e){}return sb.auth.signOut()};
})();
