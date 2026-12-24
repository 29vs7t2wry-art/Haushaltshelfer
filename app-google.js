/* Google Kalender direkt im Browser (Google Identity Services + Calendar API).
   Bietet dieselbe Schnittstelle wie claude.use('mcp'): watchTool, callTool, invalidate. */
(()=>{
  // Client-ID aus der Google Cloud Console (OAuth-Client, Typ Webanwendung). Leer = Kalender noch nicht eingerichtet.
  const CLIENT_ID='396883346553-c9kq9j4kq8oi6mfor3r1idu566g0r9lj.apps.googleusercontent.com';
  const SCOPES='https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events';
  const API='https://www.googleapis.com/calendar/v3';
  const TZ=Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Berlin';
  if(!CLIENT_ID){window.hhGoogle=null;return}

  const KEY='hh-google-token';
  let tok=null;try{tok=JSON.parse(localStorage.getItem(KEY)||'null')}catch(e){tok=null}
  const valid=()=>tok&&tok.access_token&&tok.exp>Date.now()+60e3;
  const err=(code,message)=>Object.assign(new Error(message||code),{code});

  let gisP=null;
  function gis(){
    if(window.google?.accounts?.oauth2)return Promise.resolve();
    if(!gisP)gisP=new Promise((res,rej)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=res;s.onerror=()=>{gisP=null;rej(err('server_unavailable','Google-Anmeldung konnte nicht geladen werden.'))};document.head.appendChild(s)});
    return gisP;
  }
  gis().catch(()=>{}); // vorladen, damit der Klick sofort das Google-Fenster öffnen kann

  // Dauerzugang über Supabase (Edge Function google-token). mode: 'code' = Server hält den Zugang, 'token' = nur Browser.
  let mode=null,refreshing=null,lastOk=null;
  const save=r=>{tok={access_token:r.access_token,exp:Date.now()+(+r.expires_in||3600)*1000};try{localStorage.setItem(KEY,JSON.stringify(tok))}catch(e){}};
  async function silent(){
    if(!window.hhFn)return false;
    if(!refreshing)refreshing=(async()=>{try{const r=await window.hhFn('google-token',{action:'refresh'});
      if(r.status===503){mode='token';return false}
      mode='code';if(r.status===200&&r.body.access_token){save(r.body);lastOk=true;return true}lastOk=false;return false}
      catch(e){return false}finally{setTimeout(()=>{refreshing=null},0)}})();
    return refreshing;
  }
  let codeClient=null;
  function getCodeClient(){
    if(codeClient)return codeClient;
    codeClient=google.accounts.oauth2.initCodeClient({client_id:CLIENT_ID,scope:SCOPES,ux_mode:'popup',select_account:true,
      callback:async r=>{const w=waiting;waiting=null;if(!w)return;
        if(!r||!r.code){w.rej(err('approval_required',r&&r.error));return}
        try{const x=await window.hhFn('google-token',{action:'exchange',code:r.code});
          if(x.status===503){w.rej(err('not_configured','Das Google-Secret fehlt noch in Supabase.'));return}
          if(x.status!==200||!x.body.access_token){w.rej(err('approval_required','Google-Anmeldung fehlgeschlagen'+(x.body&&x.body.detail?' ('+x.body.detail+')':'')));return}
          save(x.body);if(!x.body.stored)console.warn('Google hat keinen Dauerzugang erteilt.');window.hhGoogleStored=!!x.body.stored;w.res();setTimeout(refreshAll,0)}
        catch(e){w.rej(err('server_unavailable'))}},
      error_callback:e=>{const w=waiting;waiting=null;if(w)w.rej(err('approval_required',e&&e.type))}});
    return codeClient;
  }
  let client=null,waiting=null;
  function getClient(){
    if(client)return client;
    client=google.accounts.oauth2.initTokenClient({client_id:CLIENT_ID,scope:SCOPES,
      callback:r=>{const w=waiting;waiting=null;if(!w)return;
        if(r&&r.access_token){tok={access_token:r.access_token,exp:Date.now()+(+r.expires_in||3600)*1000};try{localStorage.setItem(KEY,JSON.stringify(tok))}catch(e){}w.res();setTimeout(refreshAll,0)}
        else w.rej(err('approval_required',r&&r.error))},
      error_callback:e=>{const w=waiting;waiting=null;if(w)w.rej(err('approval_required',e&&e.type))}});
    return client;
  }
  // Muss direkt aus einem Klick heraus aufgerufen werden (Pop-up).
  function login(){
    if(!window.google?.accounts?.oauth2)return gis().then(()=>{throw err('approval_required','Bitte noch einmal tippen.')});
    return new Promise((res,rej)=>{waiting={res,rej};if(mode==='token')getClient().requestAccessToken({prompt:tok?'':'consent'});else getCodeClient().requestCode()});
  }

  async function api(path,opt={},retry=false){
    if(!valid()&&!(await silent()))throw err('approval_required');
    let r;
    try{r=await fetch(API+path,{...opt,headers:{Authorization:'Bearer '+tok.access_token,'Content-Type':'application/json',...(opt.headers||{})}})}
    catch(e){throw err('server_unavailable','Google Kalender ist nicht erreichbar.')}
    if(r.status===401){tok=null;try{localStorage.removeItem(KEY)}catch(e){}if(!retry&&await silent())return api(path,opt,true);throw err('approval_required')}
    const j=await r.json().catch(()=>({}));
    if(!r.ok)throw err(r.status>=500?'upstream_error':'tool_error',(j.error&&j.error.message)||('Fehler '+r.status));
    return j;
  }
  const rfc=s=>{const d=new Date(s);return isNaN(d)?s:d.toISOString()};
  const day=s=>String(s).slice(0,10);

  const tools={
    async list_calendars(){
      const out=[];let pt='';
      do{const j=await api('/users/me/calendarList?maxResults=250'+(pt?'&pageToken='+encodeURIComponent(pt):''));(j.items||[]).forEach(c=>out.push({id:c.id,summary:c.summaryOverride||c.summary||c.id,primary:!!c.primary,accessRole:c.accessRole,backgroundColor:c.backgroundColor||''}));pt=j.nextPageToken||''}while(pt);
      return {calendars:out};
    },
    async list_events(i){
      const cal=encodeURIComponent(i.calendarId||'primary');
      const q=new URLSearchParams({timeMin:rfc(i.startTime),timeMax:rfc(i.endTime),singleEvents:'true',orderBy:'startTime',maxResults:String(Math.min(+i.pageSize||250,2500)),timeZone:TZ});
      const out=[];let pt='';
      do{if(pt)q.set('pageToken',pt);const j=await api('/calendars/'+cal+'/events?'+q);(j.items||[]).forEach(e=>out.push(e));pt=j.nextPageToken||''}while(pt&&out.length<2500);
      return {events:out};
    },
    async create_event(i){
      const cal=encodeURIComponent(i.calendarId||'primary');
      const ev={summary:i.summary||''};
      if(i.allDay){ev.start={date:day(i.startTime)};ev.end={date:day(i.endTime)}}
      else{ev.start={dateTime:i.startTime,timeZone:TZ};ev.end={dateTime:i.endTime,timeZone:TZ}}
      if(Array.isArray(i.recurrenceData)&&i.recurrenceData.length)ev.recurrence=i.recurrenceData;
      if(i.description)ev.description=i.description;
      return await api('/calendars/'+cal+'/events',{method:'POST',body:JSON.stringify(ev)});
    },
    async update_event(i){
      const cal=encodeURIComponent(i.calendarId||'primary'),id=encodeURIComponent(i.eventId||'');
      if(!i.eventId)throw err('tool_error','Termin-ID fehlt');
      // Termin holen, Felder ersetzen und komplett zurückschreiben (sauberer Wechsel ganztägig/mit Uhrzeit).
      const ev=await api('/calendars/'+cal+'/events/'+id);
      ev.summary=i.summary||'';
      if(i.allDay){ev.start={date:day(i.startTime)};ev.end={date:day(i.endTime)}}
      else{ev.start={dateTime:i.startTime,timeZone:TZ};ev.end={dateTime:i.endTime,timeZone:TZ}}
      let res=await api('/calendars/'+cal+'/events/'+id,{method:'PUT',body:JSON.stringify(ev)});
      // Kalender wechseln: Termin nach dem Speichern in den Zielkalender verschieben
      if(i.toCalendarId&&i.toCalendarId!==(i.calendarId||'primary'))res=await api('/calendars/'+cal+'/events/'+id+'/move?destination='+encodeURIComponent(i.toCalendarId),{method:'POST'});
      return res;
    },
    async get_calendar(i){
      if(!i.calendarId)throw err('tool_error','Kalender-ID fehlt');
      const c=await api('/calendars/'+encodeURIComponent(i.calendarId));
      return {id:c.id,summary:c.summary||c.id};
    },
    async delete_event(i){
      const cal=encodeURIComponent(i.calendarId||'primary'),id=encodeURIComponent(i.eventId||'');
      if(!i.eventId)throw err('tool_error','Termin-ID fehlt');
      return await api('/calendars/'+cal+'/events/'+id,{method:'DELETE'});
    }
  };

  async function run(tool,input){
    const f=tools[tool];if(!f)throw err('not_in_manifest');
    return {payload:await f(input||{}),cache:{storedAt:Date.now()}};
  }

  const watchers=new Set();
  function fire(w){run(w.tool,w.input).then(result=>{if(w.on)w.cb({type:'data',result})},e=>{if(w.on)w.cb({type:'error',error:e})})}
  function refreshAll(){watchers.forEach(fire)}

  window.hhGoogle={
    watchTool(server,tool,input,cb,opts){
      const w={tool,input,cb,on:true};watchers.add(w);fire(w);
      const ms=opts&&opts.refetchInterval;const t=ms?setInterval(()=>{if(valid()||mode==='code')fire(w)},ms):null;
      return ()=>{w.on=false;watchers.delete(w);if(t)clearInterval(t)};
    },
    callTool(server,tool,input){
      // Ohne gültige Anmeldung zuerst das Google-Fenster öffnen (synchron im Klick).
      if(valid())return run(tool,input);
      // Zuerst still über den gespeicherten Dauerzugang versuchen; das Google-Fenster nur, wenn nötig.
      if(mode!=='token'&&lastOk!==false)return silent().then(ok=>ok?run(tool,input):login().then(()=>run(tool,input)));
      return login().then(()=>run(tool,input));
    },
    // Google-Fenster bewusst öffnen (aus einem Klick), um den Dauerzugang neu zu speichern.
    // Abfrage ohne Google-Fenster (für Ansichten, die nicht aus einem Klick kommen).
    query(server,tool,input){return run(tool,input)},
    connect(){mode='code';return login().then(()=>!!window.hhGoogleStored)},
    async invalidate(server,tool){watchers.forEach(w=>{if(!tool||w.tool===tool)fire(w)})},
    signOut(){tok=null;try{localStorage.removeItem(KEY)}catch(e){}refreshAll()}
  };
})();
