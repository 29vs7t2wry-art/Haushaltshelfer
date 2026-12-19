/* Haushaltshelfer: Reiter „Baby“ (Schwangerschaftswoche + Checkliste bis zur Geburt).
   Daten im gemeinsamen Speicher: baby/cfg {et}, babyck/<id> {done} bzw. eigene Punkte {t,due,custom}. */
(function(){
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pdate=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)};
const addD=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const fd=d=>d.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'});
const fdl=d=>d.toLocaleDateString('de-DE',{weekday:'short',day:'numeric',month:'long',year:'numeric'});
const today=()=>{const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate())};
const days=(a,b)=>Math.round((b-a)/864e5);

let db=null,et='',done={},custom=[],viewW=null,hideDone=false,started=false;

/* Die Checkliste selbst liegt im gemeinsamen Speicher (baby/cfg), nicht im öffentlichen Code.
   Platzhalter {ET-49} usw. werden zu Datumsangaben relativ zum ET. */
let CK=[],NOTE='',BASIS='',cfg={};
function ssw(e,t){const d=280-days(t,e);return {d,w:Math.floor(d/7),r:((d%7)+7)%7}}
function dueOf(it,e){if(it.d)return pdate(it.d);if(typeof it.o==='number')return addD(e,it.o);if(it.due)return pdate(it.due);return null}
const tpl=(s,e)=>String(s||'').replace(/\{ET([+-]\d+)\}/g,(m,n)=>fd(addD(e,+n)));
const noteOf=(it,e)=>tpl(it.n,e);

function weekHtml(e,t){
  const cur=ssw(e,t),W=window.BABY_WEEKS||{};
  const nowWk=Math.min(42,Math.max(1,cur.w+1));if(viewW==null)viewW=nowWk;
  const k=viewW,x=W[k],isNow=k===nowWk,left=days(t,e);
  const prog=Math.max(0,Math.min(100,Math.round(cur.d/280*100)));
  let h=`<div class="card bhero"><div class="bnav"><button type="button" class="btn ghost" data-bw="-1" aria-label="Vorige Woche"${k<=4?' disabled':''}>‹</button><div><b>${k}. SSW</b><small>${isNow?'aktuelle Woche · SSW '+cur.w+'+'+cur.r:'SSW '+(k-1)+'+0 bis '+(k-1)+'+6'} · ${fd(addD(e,(k-1)*7-280))} bis ${fd(addD(e,(k-1)*7-274))}</small></div><button type="button" class="btn ghost" data-bw="1" aria-label="Nächste Woche"${k>=41?' disabled':''}>›</button></div>`;
  if(!isNow)h+=`<p style="margin:6px 0 0;text-align:center"><button type="button" class="btn ghost" data-bw="0">Zur aktuellen Woche</button></p>`;
  h+=`<div class="bprog" role="img" aria-label="${prog} Prozent der Schwangerschaft"><i style="width:${prog}%"></i></div><p class="fsub" style="margin:4px 0 0">${left>0?'Noch '+left+' Tage bis zum errechneten Termin ('+fdl(e)+')':left===0?'Heute ist der errechnete Termin':'Der errechnete Termin war vor '+(-left)+' Tagen'}</p></div>`;
  if(!x){h+=`<div class="card"><p class="none">Für die ${k}. SSW sind keine Infos hinterlegt.</p></div>`;return h}
  h+=`<div class="card"><h3>Das Wichtigste in der ${k}. SSW</h3><div class="btiles">${x.g?`<div class="btile"><small>Größe</small><b>${esc(x.g)}</b></div>`:''}${x.w?`<div class="btile"><small>Gewicht</small><b>${esc(x.w)}</b></div>`:''}${x.v?`<div class="btile"><small>Etwa so groß wie</small><b>${esc(x.v)}</b></div>`:''}</div>
    ${x.h?`<p class="bhl"><b>Besonders:</b> ${esc(x.h)}</p>`:''}${x.t?`<p class="bhl tip"><b>Tipp:</b> ${esc(x.t)}</p>`:''}</div>`;
  h+=`<div class="bcols"><div class="card"><h3>Euer Baby</h3><ul>${x.b.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></div><div class="card"><h3>Mama und Bauch</h3><ul>${x.m.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></div></div>`;
  if(x.c&&x.c.length)h+=`<div class="card"><h3>Checkliste für die ${k}. SSW</h3>${x.c.map((s,j)=>{const id='w'+k+'_'+j;return `<label class="it"><input type="checkbox" data-bck="${id}"${done[id]?' checked':''}><span>${esc(s)}</span></label>`}).join('')}</div>`;
  h+=`<p class="fsub" style="margin:4px 0 16px">Allgemeine Infos, in eigenen Worten zusammengefasst nach <a href="https://www.babelli.de/${k}-ssw/" target="_blank" rel="noopener">babelli.de/${k}-ssw</a>. Größe und Gewicht sind Durchschnittswerte. Bei Fragen zu eurer Schwangerschaft gilt, was Frauenärztin und Hebamme sagen.</p>`;
  return h;
}

function ckHtml(e,t){
  let total=0,nd=0;const soon=addD(t,14);
  const row=(it,id)=>{total++;if(done[id])nd++;if(hideDone&&done[id])return '';const du=dueOf(it,e),nt=noteOf(it,e);
    const st=done[id]?'':du&&du<t?' late':du&&du<=soon?' soon':'';
    return `<div class="bck${st}${done[id]?' dn':''}"><label class="it"><input type="checkbox" data-bck="${esc(id)}"${done[id]?' checked':''}><span>${esc(it.t)}${nt?`<small>${esc(nt)}</small>`:''}</span></label>${du?`<span class="bdue">${st===' late'?'überfällig · ':''}bis ${fd(du)}</span>`:''}${it.custom?`<button type="button" class="x" data-bdel="${esc(id)}" aria-label="Punkt löschen">×</button>`:''}</div>`};
  let body='';
  for(const gr of CK){let r='';for(const it of gr.items)r+=row(it,it.id);
    body+=`<div class="bgrp"><h4>${esc(gr.g)}${gr.after?' <small>(Fristen bei Geburt am ET)</small>':''}</h4>${gr.info?`<p class="fsub">${esc(tpl(gr.info,e))}</p>`:''}${r||'<p class="none">Alles erledigt.</p>'}</div>`}
  if(custom.length){let r='';for(const c of custom.slice().sort((a,b)=>(a.due||'9').localeCompare(b.due||'9')))r+=row(c,c.id);body+=`<div class="bgrp"><h4>Eigene Punkte</h4>${r||'<p class="none">Alles erledigt.</p>'}</div>`}
  return `<div class="card"><div class="bar" style="margin:0 0 8px"><h3 style="margin:0">Checkliste bis zur Geburt</h3><span class="fsub">${nd} von ${total} erledigt</span><button type="button" class="btn ghost" id="bHide">${hideDone?'Erledigte zeigen':'Erledigte ausblenden'}</button></div>
    <div class="bprog"><i style="width:${total?Math.round(nd/total*100):0}%"></i></div>${body}
    <form id="bAdd" class="bad"><input id="bAddT" placeholder="Eigenen Punkt hinzufügen" autocomplete="off" aria-label="Neuer Punkt"><input id="bAddD" type="date" aria-label="Fällig bis (optional)"><button class="btn" type="submit">Hinzufügen</button></form>
    <p class="fsub" style="margin:10px 0 0">${esc(BASIS)} Termine werden aus dem ET berechnet. ${esc(NOTE)}</p></div>`;
}

function render(){
  const box=$('babyBody');if(!box)return;
  if(!$('bEt').matches(':focus'))$('bEt').value=et;
  if(!et){box.innerHTML='<div class="card"><p class="none">'+(db?'Bitte oben den errechneten Termin eintragen.':'Lade …')+'</p></div>';return}
  const e=pdate(et),t=today();
  box.innerHTML=weekHtml(e,t)+ckHtml(e,t);
}
async function save(path,data){if(!db)return;try{await db.doc(path).set(data)}catch(x){const m=$('bMsg');if(m)m.textContent='Speichern hat nicht geklappt, bitte erneut versuchen.'}}
async function del(path){if(!db)return;try{await db.doc(path).delete()}catch(x){}}

async function start(){
  if(started)return;started=true;
  try{db=await window.claude?.use?.('db')}catch(x){db=null}
  if(!db){render();return}
  db.collection('baby').onSnapshot(s=>{s.docs.forEach(d=>{if(d.id==='cfg'){const v=d.data()||{};if(/^\d{4}-\d{2}-\d{2}$/.test(v.et||''))et=v.et;cfg=v;if(Array.isArray(v.ck))CK=v.ck;NOTE=String(v.note||'');BASIS=String(v.basis||'')}});render()},()=>{});
  db.collection('babyck').onSnapshot(s=>{done={};custom=[];s.docs.forEach(d=>{const v=d.data()||{};if(v.custom)custom.push({id:d.id,t:String(v.t||''),due:v.due||'',custom:true});if(v.done)done[d.id]=true});render()},()=>{});
}

document.addEventListener('click',e=>{
  const p=$('p-baby');if(!p||!p.contains(e.target))return;
  const b=e.target.closest('[data-bw]');if(b){const d=+b.dataset.bw;if(d===0)viewW=null;else viewW=Math.min(41,Math.max(4,(viewW||4)+d));render();return}
  if(e.target.closest('#bHide')){hideDone=!hideDone;render();return}
  const x=e.target.closest('[data-bdel]');if(x){const id=x.dataset.bdel;custom=custom.filter(c=>c.id!==id);delete done[id];render();del('babyck/'+id)}
});
document.addEventListener('change',e=>{
  const c=e.target.closest('#p-baby [data-bck]');if(c){const id=c.dataset.bck;if(c.checked)done[id]=true;else delete done[id];render();
    const cu=custom.find(z=>z.id===id);save('babyck/'+id,cu?{t:cu.t,due:cu.due,custom:true,done:c.checked}:{done:c.checked,ts:Date.now()});return}
  if(e.target.id==='bEt'){const v=e.target.value;if(/^\d{4}-\d{2}-\d{2}$/.test(v)){et=v;viewW=null;render();save('baby/cfg',{...cfg,et:v})}}
});
document.addEventListener('submit',e=>{if(e.target.id!=='bAdd')return;e.preventDefault();
  const t=$('bAddT').value.trim();if(!t)return;const due=$('bAddD').value||'';
  const id='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  custom.push({id,t,due,custom:true});render();save('babyck/'+id,{t,due,custom:true,done:false});
});

window.babyRender=()=>{start();render()};
})();
