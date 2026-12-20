/* McRösti-Planer: Rezept-Import aus PDF, Link, Text und Fotos.
   Die Zerlegung macht die Edge Function recipe-import (Claude), die App zeigt eine Vorschau und speichert die ausgewählten Rezepte.
   Nutzt aus dem Hauptskript window.hhRec (RD, db, uid, catGuess). */
(function(){
  const $=i=>document.getElementById(i),H=window.hhRec;
  const D=$('imD');if(!D||!H)return;
  const catGuess=n=>H.catGuess(n),uid=()=>H.uid();
  let mode='pdf',found=[],pdfDoc=null,pdfPages=[],cost=0,busy=false,srcUrl='';
  const msg=t=>{$('imMsg').textContent=t};
  const MAXC=4;
  const ERR={not_configured:'Der Claude-Zugang ist auf dem Server noch nicht eingerichtet.',bad_key:'Der Claude-API-Schlüssel wurde abgelehnt.',rate_limited:'Claude ist gerade ausgelastet. Bitte in einer Minute noch einmal versuchen.',refusal:'Claude hat die Anfrage abgelehnt.',too_long:'Der Text ist zu lang für einen Durchgang.',bad_output:'Claudes Antwort konnte nicht gelesen werden.',fetch_failed:'Die Seite konnte nicht geladen werden.',bad_url:'Der Link ist ungültig.',unauthorized:'Bitte erneut anmelden.',forbidden:'Nur Haushaltsmitglieder können importieren.',api_error:'Claude meldet einen Fehler.',server_error:'Serverfehler beim Import.'};
  const errText=b=>ERR[b&&b.error]||('Der Import ist fehlgeschlagen'+(b&&b.error?' ('+b.error+')':'')+'.');
  const usd=v=>(v*100).toLocaleString('de-DE',{maximumFractionDigits:1})+' US-Cent';
  const known=()=>[...new Set(Object.values(H.RD||{}).flatMap(r=>(r.z||[]).filter(z=>z[5]!=='h').map(z=>z[0])))].slice(0,600);
  const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim();
  function existing(title){const t=norm(title);if(!t)return null;const all=Object.values(H.RD||{});
    /* zuerst genau gleicher Name, erst dann ähnlicher Anfang (sonst trifft „Butter-Tofu“ ein anderes Rezept „Butter Tofu: …“) */
    return all.find(r=>norm(r.n)===t)||all.find(r=>{const n=norm(r.n);return n.length>8&&t.length>8&&(n.startsWith(t)||t.startsWith(n))})||null}

  async function call(body){
    if(!window.hhFn)throw new Error('Importieren geht erst nach der Anmeldung.');
    const r=await window.hhFn('recipe-import',{...body,model:$('imModel').value,known:known()});
    if(r.body&&r.body.usage&&r.body.usage.cost_usd){cost+=r.body.usage.cost_usd;showCost()}
    if(r.status!==200)throw new Error(errText(r.body));
    return r.body;
  }
  function showCost(){$('imCost').textContent=cost?'Claude-Kosten für diesen Import: '+usd(cost):''}

  /* ---------- Modus ---------- */
  $('imMode').addEventListener('click',e=>{const b=e.target.closest('[data-im]');if(!b||busy)return;mode=b.dataset.im;
    $('imMode').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
    D.querySelectorAll('.impane').forEach(p=>p.hidden=p.dataset.pane!==mode);$('imModelBox').hidden=mode==='json';msg('')});
  $('imOpen').addEventListener('click',()=>{if(!D.open)D.showModal()});
  $('imClose').addEventListener('click',()=>D.close());
  D.addEventListener('click',e=>{if(e.target===D)D.close()});
  $('recFile').addEventListener('change',()=>setTimeout(()=>{msg($('recMsg').textContent)},400));

  /* ---------- PDF ---------- */
  let pdfjs=null;
  async function loadPdfjs(){if(pdfjs)return pdfjs;pdfjs=await import('./vendor/pdfjs/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('vendor/pdfjs/pdf.worker.min.mjs',location.href).href;return pdfjs}
  function pageText(tc){
    const it=tc.items.filter(i=>i.str&&i.str.trim()).map(i=>({x:i.transform[4],y:i.transform[5],w:i.width||0,s:i.str}));
    it.sort((a,b)=>b.y-a.y||a.x-b.x);const lines=[];
    for(const i of it){const l=lines.find(l=>Math.abs(l.y-i.y)<3);if(l)l.items.push(i);else lines.push({y:i.y,items:[i]})}
    lines.sort((a,b)=>b.y-a.y);
    return lines.map(l=>{l.items.sort((a,b)=>a.x-b.x);let t='',end=null;for(const i of l.items){if(end!==null)t+=i.x-end>18?'   |   ':(i.x-end>1.5?' ':'');t+=i.s;end=i.x+i.w}return t}).join('\n');
  }
  $('imPdf').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f||busy)return;busy=true;reset();
    try{
      msg('PDF wird gelesen …');const lib=await loadPdfjs();
      pdfDoc=await lib.getDocument({data:new Uint8Array(await f.arrayBuffer())}).promise;pdfPages=[];
      for(let i=1;i<=pdfDoc.numPages;i++){const p=await pdfDoc.getPage(i);pdfPages.push(pageText(await p.getTextContent()));if(i%5===0)msg('PDF wird gelesen … Seite '+i+' von '+pdfDoc.numPages)}
      const chars=pdfPages.join('').length;
      if(chars<200){msg('In diesem PDF ist kaum Text. Vermutlich sind die Seiten nur Bilder. Dann am besten über „Fotos“ importieren.');return}
      srcUrl='';
      if(pdfDoc.numPages<=4){msg('Rezepte werden erkannt …');const r=await call({mode:'text',text:pdfPages.map((p,i)=>'=== Seite '+(i+1)+' ===\n'+p).join('\n')});add(r.recipes.map(x=>({...x,_page:1})));done();return}
      msg(pdfDoc.numPages+' Seiten gelesen. Claude sucht die einzelnen Rezepte …');
      const toc=(await call({mode:'toc',pages:pdfPages})).toc.filter(t=>t.title&&t.first_page>=1&&t.last_page>=t.first_page&&t.first_page<=pdfPages.length);
      if(!toc.length){msg('Im PDF wurden keine Rezepte gefunden.');return}
      let n=0,fail=0;msg(toc.length+' Rezepte gefunden. Sie werden jetzt einzeln aufbereitet … 0 von '+toc.length);
      const ex=[];const queue=toc.filter(t=>{const e=existing(t.title);if(e){ex.push({title:e.n,_exist:e.id,_hasImg:!!e.img,_page:t.photo_page||t.first_page,_dup:true,_on:!e.img});return false}return true});
      if(ex.length){found.push(...ex);render()}
      async function worker(){while(queue.length){const t=queue.shift();
        const a=Math.max(1,(t.photo_page||t.first_page)),b=Math.min(pdfPages.length,t.last_page);
        const text=pdfPages.slice(Math.min(a,t.first_page)-1,b).map((p,i)=>'=== Seite '+(Math.min(a,t.first_page)+i)+' ===\n'+p).join('\n');
        try{const r=await call({mode:'text',text,hint:t.title});const x=r.recipes&&r.recipes[0];if(x)add([{...x,_page:t.photo_page||t.first_page}]);else fail++}catch(e){fail++;if(/Schlüssel|eingerichtet|anmelden/.test(e.message)){queue.length=0;msg(e.message);throw e}}
        n++;msg(toc.length+' Rezepte gefunden. Sie werden jetzt einzeln aufbereitet … '+n+' von '+queue0)}}
      const queue0=queue.length;if(queue0)msg(toc.length+' Rezepte gefunden'+(ex.length?', davon '+ex.length+' schon vorhanden':'')+'. Die neuen werden jetzt einzeln aufbereitet … 0 von '+queue0);
      await Promise.all(Array.from({length:Math.min(MAXC,queue0)},worker));
      done(fail?fail+(fail===1?' Rezept konnte':' Rezepte konnten')+' nicht aufbereitet werden.':'');
    }catch(err){msg(err.message||'Das PDF konnte nicht gelesen werden.')}
    finally{busy=false;e.target.value=''}
  });
  async function pageImage(n){
    if(!pdfDoc||!n)return null;try{
      const p=await pdfDoc.getPage(n),v=p.getViewport({scale:1}),sc=Math.min(2,1000/v.width),vp=p.getViewport({scale:sc});
      const c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
      await p.render({canvasContext:c.getContext('2d'),viewport:vp,canvas:c}).promise;
      return await new Promise(r=>c.toBlob(r,'image/jpeg',.82));
    }catch(e){return null}
  }

  /* ---------- Link, Text, Fotos ---------- */
  $('imUrlGo').addEventListener('click',()=>run(async()=>{
    const u=$('imUrl').value.trim();if(!/^https?:\/\//i.test(u))throw new Error('Bitte einen vollständigen Link mit https:// eingeben.');
    msg('Seite wird geladen …');const r=await call({mode:'url',url:u});srcUrl=r.source||u;
    if(!r.recipes||!r.recipes.length)throw new Error('Auf dieser Seite wurde kein Rezept gefunden.');
    add(r.recipes.map(x=>({...x,_img:r.image||null,_src:srcUrl})));done(r.structured&&!r.usage?'Die Seite lieferte das Rezept fertig aufbereitet.':'');
  }));
  $('imTextGo').addEventListener('click',()=>run(async()=>{
    const t=$('imText').value.trim();if(t.length<30)throw new Error('Bitte einen Rezepttext einfügen.');
    msg('Rezepte werden erkannt …');const r=await call({mode:'text',text:t});add(r.recipes);done();
  }));
  async function shrink(file){
    const img=await createImageBitmap(file);const sc=Math.min(1,1600/Math.max(img.width,img.height));
    const c=document.createElement('canvas');c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    return c.toDataURL('image/jpeg',.85);
  }
  $('imImgGo').addEventListener('click',()=>run(async()=>{
    const fs=[...$('imImg').files].slice(0,6);if(!fs.length)throw new Error('Bitte zuerst Fotos auswählen.');
    msg('Fotos werden vorbereitet …');const imgs=[];for(const f of fs)imgs.push(await shrink(f));
    msg('Claude liest die Fotos …');const r=await call({mode:'images',images:imgs});add(r.recipes);done();
  }));
  async function run(fn){if(busy)return;busy=true;reset();try{await fn()}catch(e){msg(e.message||'Der Import ist fehlgeschlagen.')}finally{busy=false}}

  /* ---------- Vorschau ---------- */
  function reset(){found=[];cost=0;showCost();$('imList').innerHTML='';$('imFoot').hidden=true}
  function add(list){
    for(const x of list||[]){if(!x||!x.title)continue;x._dup=!!existing(x.title)||found.some(f=>norm(f.title)===norm(x.title));x._on=!x._dup;found.push(x)}
    render();
  }
  function done(extra){
    const nOn=found.filter(f=>f._on).length;
    msg(found.length?(found.length+(found.length===1?' Rezept':' Rezepte')+' erkannt. Bitte kurz prüfen und auswählen.'+(found.some(f=>f._dup&&!f._exist)?' Schon vorhandene sind abgewählt.':'')+(extra?' '+extra:'')):('Es wurde kein Rezept erkannt.'+(extra?' '+extra:'')));
    $('imFoot').hidden=!found.length;$('imSave').textContent=nOn?'Ausgewählte übernehmen ('+nOn+')':'Nichts ausgewählt';$('imSave').disabled=!nOn;
  }
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function render(){
    $('imList').innerHTML=found.map((x,i)=>{if(x._exist)return '<div class="imr"><input type="checkbox" id="imc'+i+'" data-imc="'+i+'"'+(x._on?' checked':'')+(x._hasImg?' disabled':'')+'><label for="imc'+i+'"><b>'+esc(x.title)+'</b><small>'+(x._hasImg?'Gibt es schon, mit Bild. Wird nicht verändert.':'Gibt es schon. Mit Häkchen wird nur das Bild aus dem PDF ergänzt.')+'</small></label></div>';const ing=(x.ingredients||[]).length;
      const meta=[x.servings?x.servings+' Portionen':'Portionen unbekannt',x.minutes?x.minutes+' Min.':'',ing+' Zutaten',(x.steps||[]).length+' Schritte',(x.tags||[]).join(', ')].filter(Boolean).join(' · ');
      return '<div class="imr">'+(x._img?'<img src="'+esc(x._img)+'" alt="">':'')+'<input type="checkbox" id="imc'+i+'" data-imc="'+i+'"'+(x._on?' checked':'')+'><label for="imc'+i+'"><b>'+esc(x.title)+'</b><small>'+esc(meta)+'</small>'+(x._dup?'<small class="w">Gibt es schon in euren Rezepten.</small>':'')+(!ing?'<small class="w">Keine Zutaten erkannt.</small>':'')+'</label></div>'}).join('');
    done();
  }
  $('imList').addEventListener('change',e=>{const c=e.target.closest('[data-imc]');if(!c)return;found[+c.dataset.imc]._on=c.checked;done()});

  /* ---------- Speichern ---------- */
  function toDoc(x){
    const serv=+x.servings>0?+x.servings:null,z=[];let g='';
    for(const i of x.ingredients||[]){
      const grp=String(i.group||'').trim();if(grp&&grp!==g)z.push([grp.slice(0,120),0,'','Vorrat',grp.slice(0,200),'h']);g=grp;
      const name=String(i.name||i.raw||'').trim().slice(0,120);if(!name)continue;const q=typeof i.qty==='number'&&isFinite(i.qty)&&i.qty>0?i.qty:0;
      z.push([name,serv?Math.round(q/serv*10000)/10000:q,String(i.unit||'').slice(0,30),catGuess(name),String(i.raw||name).slice(0,200)]);
    }
    const steps=(x.steps||[]).map(s=>String(s).trim()).filter(Boolean).slice(0,40);
    const tips=(x.tips||[]).map(s=>String(s).trim()).filter(Boolean);if(tips.length)steps.push('Tipps:\n'+tips.map(t=>'• '+t).join('\n'));
    return {id:'i_'+uid(),n:String(x.title).replace(/\s+/g,' ').trim().slice(0,200),t:+x.minutes>0?Math.round(+x.minutes):null,tags:(x.tags||[]).map(String).slice(0,12),serv,z,steps,src:/^https:\/\//.test(x._src||'')?x._src:'',img:'',st:'neu',ts:Date.now()};
  }
  async function dataUrlBlob(u){const r=await fetch(u);return await r.blob()}
  $('imSave').addEventListener('click',async()=>{
    if(busy)return;const db=H.db;if(!db){msg('Speichern geht erst, wenn du angemeldet bist.');return}
    const sel=found.filter(f=>f._on);if(!sel.length)return;busy=true;$('imSave').disabled=true;
    let assets=null;try{assets=await window.claude?.use?.('assets')}catch(e){}
    let n=0,img=0,err=0,add=0;
    for(const x of sel){
      msg('Speichere … '+(n+err+add+1)+' von '+sel.length);
      if(x._exist){const e=H.RD[x._exist];try{const blob=await pageImage(x._page);if(e&&!e.img&&blob&&assets){const a=await assets.upload(blob);await db.doc('recipes/'+e.id).set({...e,img:String(a.id)});add++;x._saved=true}else err++}catch(er){err++}continue}
      const d=toDoc(x);
      try{let blob=null;if(x._img)blob=await dataUrlBlob(x._img);else if(x._page)blob=await pageImage(x._page);
        if(blob&&assets){const a=await assets.upload(blob);d.img=String(a.id);img++}}catch(e){}
      try{await db.doc('recipes/'+d.id).set(d);n++;x._on=false;x._saved=true}catch(e){err++}
    }
    found=found.filter(f=>!f._saved);render();busy=false;
    msg([n?n+(n===1?' Rezept':' Rezepte')+' übernommen'+(img?', '+img+' mit Bild':''):'',add?add+(add===1?' Bild':' Bilder')+' bei vorhandenen Rezepten ergänzt':'',err?err+' fehlgeschlagen':''].filter(Boolean).join(', ')+'.'+(n?' Neue Rezepte stehen unter „Noch nie gekocht“.':''));
    $('imFoot').hidden=!found.length;
  });
})();
