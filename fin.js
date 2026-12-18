/* Reiter Finanzen: Import eines DKB-Exports (xlsx) und Auswertung.
   Eigene Konten: owner = eigener Login (nur selbst sichtbar). WG-Konto: owner = null (ganzer Haushalt). */
(function(){
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur=v=>(Math.round(v)).toLocaleString('de-DE')+' €';
const eur2=v=>v.toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const MN=['Jan','Feb','Mär','Apr','Mai','Jun','Jul','Aug','Sep','Okt','Nov','Dez'];
const SHARED=n=>/^wg$|gemeinschaft/i.test(String(n||'').trim());
const CATN={'Essen & Trinken':'Essen & Trinken','Mobilitaet':'Mobilität','Versicherungen':'Versicherungen','Sonstiges':'Sonstiges','Lifestyle':'Lifestyle','Freizeit':'Freizeit','Wohnen':'Wohnen','Finanzen':'Finanzen & Gebühren','Drogerie':'Drogerie','Gesundheit':'Gesundheit','Kinder':'Kinder'};
const UML=[['Mobilitaet','Mobilität'],['Aerzt','Ärzt'],['Buecher','Bücher'],['gebuehren','gebühren'],['ertraege','erträge'],['faehig','fähig'],['Kaeufe','Käufe'],['jaehrlich','jährlich'],['Ueberweisung','Überweisung'],['Geschaeft','Geschäft'],['Fuehr','Führ'],['Gebuehr','Gebühr']];
const nice=s=>{let t=String(s||'');for(const [a,b] of UML)t=t.split(a).join(b);return t};
const catName=c=>CATN[c]||nice(c)||'Ohne Kategorie';

let rows=null,labels={},view=localStorage.getItem('fin_view')||'mine',year=localStorage.getItem('fin_year')||'',openCat='',loading=false,msg='';

/* ---------- xlsx lesen (ohne Bibliothek) ---------- */
async function unzip(buf){
  const dv=new DataView(buf),u8=new Uint8Array(buf);let e=-1;
  for(let i=buf.byteLength-22;i>=Math.max(0,buf.byteLength-66000);i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
  if(e<0)throw new Error('Keine gültige Excel-Datei (.xlsx).');
  const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files={};
  for(let k=0;k<n;k++){
    const meth=dv.getUint16(p+10,true),csz=dv.getUint32(p+20,true),fl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
    const name=new TextDecoder().decode(u8.subarray(p+46,p+46+fl));
    files[name]={meth,csz,off};p+=46+fl+xl+cl;
  }
  return async name=>{const f=files[name];if(!f)return null;
    const ln=dv.getUint16(f.off+26,true),lx=dv.getUint16(f.off+28,true),st=f.off+30+ln+lx,raw=u8.subarray(st,st+f.csz);
    if(f.meth===0)return new TextDecoder().decode(raw);
    const ds=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(ds).text()};
}
async function readXlsx(file){
  const get=await unzip(await file.arrayBuffer()),P=new DOMParser();
  let ss=[];const sx=await get('xl/sharedStrings.xml');
  if(sx){const d=P.parseFromString(sx,'application/xml');ss=[...d.getElementsByTagName('si')].map(si=>[...si.getElementsByTagName('t')].map(t=>t.textContent).join(''))}
  let sheet='xl/worksheets/sheet1.xml';
  const wb=await get('xl/workbook.xml'),rel=await get('xl/_rels/workbook.xml.rels');
  if(wb&&rel){const w=P.parseFromString(wb,'application/xml'),r=P.parseFromString(rel,'application/xml');const s0=w.getElementsByTagName('sheet')[0];
    const rid=s0&&(s0.getAttribute('r:id')||s0.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));
    const t=[...r.getElementsByTagName('Relationship')].find(x=>x.getAttribute('Id')===rid);
    if(t){const tg=t.getAttribute('Target');sheet=tg.startsWith('/')?tg.slice(1):'xl/'+tg.replace(/^\.\//,'')}}
  const sh=await get(sheet);if(!sh)throw new Error('Tabellenblatt nicht gefunden.');
  const d=P.parseFromString(sh,'application/xml'),out=[];
  const col=ref=>{let n=0;for(const ch of ref.replace(/\d+/g,''))n=n*26+ch.charCodeAt(0)-64;return n-1};
  for(const r of d.getElementsByTagName('row')){const a=[];
    for(const c of r.getElementsByTagName('c')){const t=c.getAttribute('t'),v=c.getElementsByTagName('v')[0];let val=null;
      if(t==='s')val=v?ss[+v.textContent]:null;
      else if(t==='inlineStr'){const is=c.getElementsByTagName('is')[0];val=is?[...is.getElementsByTagName('t')].map(x=>x.textContent).join(''):null}
      else if(t==='str'||t==='e')val=v?v.textContent:null;
      else if(t==='b')val=v?v.textContent==='1':null;
      else val=v?+v.textContent:null;
      a[col(c.getAttribute('r')||'A')]=val}
    out.push(a)}
  return out;
}
const toIso=v=>{if(typeof v==='number'){const d=new Date(Date.UTC(1899,11,30)+Math.round(v*864e5));return d.toISOString().slice(0,10)}
  const s=String(v||'').trim();let m=s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);if(m){const y=m[3].length===2?'20'+m[3]:m[3];return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')}
  m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[0]:null};
const num=v=>typeof v==='number'?v:(v==null||v===''?null:parseFloat(String(v).replace(/\./g,'').replace(',','.')));

async function doImport(file){
  const sb=window.sb,HH=window.HH&&window.HH();if(!sb||!HH){setMsg('Bitte zuerst anmelden.');return}
  setMsg('Datei wird gelesen …');
  let t;try{t=await readXlsx(file)}catch(e){setMsg('Die Datei konnte nicht gelesen werden: '+e.message);return}
  const H=(t[0]||[]).map(x=>String(x||'').trim()),ix=n=>H.indexOf(n);
  const need=['Buchungstag','Referenzkonto','Name Referenzkonto','Betrag','Buchungs-ID'];
  if(need.some(n=>ix(n)<0)){setMsg('Das sieht nicht wie ein DKB-Export „Alle Buchungen“ aus. Es fehlen Spalten: '+need.filter(n=>ix(n)<0).join(', '));return}
  const {data:{user}}=await sb.auth.getUser();
  const g=(r,n)=>{const i=ix(n);return i<0?null:r[i]};
  const own=new Set(t.slice(1).map(r=>g(r,'Referenzkonto')).filter(Boolean));
  const list=[];
  t.slice(1).forEach((r,i)=>{const id=g(r,'Buchungs-ID'),d=toIso(g(r,'Buchungstag')),amt=num(g(r,'Betrag'));if(!id||!d||amt==null)return;
    const iban=String(g(r,'Referenzkonto')||''),acc=String(g(r,'Name Referenzkonto')||'Konto'),cp=String(g(r,'IBAN Beguenstigter/Auftraggeber')||'');
    list.push({household_id:HH,id:String(id),owner:SHARED(acc)?null:user.id,acc,iban4:iban.slice(-4),d,amt,bal:num(g(r,'Kontostand')),
      party:g(r,'Beguenstigter/Auftraggeber')||null,purpose:String(g(r,'Verwendungszweck')||'').slice(0,160)||null,
      cat:g(r,'Analyse-Hauptkategorie')||null,sub:g(r,'Analyse-Unterkategorie')||null,umb:g(r,'Analyse-Umbuchung')==='ja',
      dir:g(r,'Analyse-Betrag')||null,art:g(r,'Analyse-Umsatzart')||null,vertrag:g(r,'Analyse-Vertrag')==='ja',turnus:g(r,'Analyse-Vertragsturnus')||null,
      tags:g(r,'Tags')||null,cp4:own.has(cp)?cp.slice(-4):null,seq:i})});
  if(!list.length){setMsg('Keine Buchungen in der Datei gefunden.');return}
  for(let i=0;i<list.length;i+=500){setMsg('Speichere Buchungen … '+Math.min(i+500,list.length)+' von '+list.length);
    const {error}=await sb.from('fin_tx').upsert(list.slice(i,i+500),{onConflict:'household_id,id'});
    if(error){setMsg('Speichern fehlgeschlagen: '+error.message);return}}
  rows=null;setMsg(list.length.toLocaleString('de-DE')+' Buchungen importiert. Doppelte werden automatisch erkannt.');load();
}

/* ---------- Laden ---------- */
let loadP=null;
function load(){if(!loadP)loadP=load0().finally(()=>{loadP=null});return loadP}
async function load0(){
  const sb=window.sb,HH=window.HH&&window.HH();if(!sb||!HH||loading)return;loading=true;
  try{const out=[];for(let f=0;;f+=1000){const {data,error}=await sb.from('fin_tx').select('id,owner,acc,iban4,d,amt,bal,party,purpose,cat,sub,umb,art,vertrag,turnus,tags,cp4,seq').eq('household_id',HH).order('d').order('id').range(f,f+999);
      if(error)throw error;out.push(...data);if(data.length<1000)break}
    rows=out.map(r=>({...r,amt:+r.amt,bal:r.bal==null?null:+r.bal}));
    const {data:lb}=await sb.from('docs').select('id,data').eq('household_id',HH).eq('collection','finacc');labels={};(lb||[]).forEach(x=>{if(x.data&&x.data.label)labels[x.id]=x.data.label});
  }catch(e){setMsg('Die Finanzdaten konnten nicht geladen werden.')}
  loading=false;render();
}
function setMsg(m){msg=m;const el=$('finMsg');if(el)el.textContent=m}

/* ---------- Auswertung ---------- */
function accounts(list){const m=new Map();for(const r of list){const k=r.iban4;if(!m.has(k))m.set(k,{k,acc:r.acc,shared:r.owner==null,first:r.d,last:r.d,bal:null,lastKey:''});const a=m.get(k);
    if(r.d<a.first)a.first=r.d;const key=r.d+'|'+String(1e9-(r.seq??0)).padStart(10,'0');if(key>a.lastKey){a.lastKey=key;a.last=r.d;if(r.bal!=null)a.bal=r.bal}}
  const arr=[...m.values()],dup=new Set(arr.map(a=>a.acc).filter((n,i,x)=>x.indexOf(n)!==i));
  arr.forEach(a=>a.label=labels[a.k]||(dup.has(a.acc)?a.acc+' …'+a.k:a.acc));return arr.sort((a,b)=>(b.bal||0)-(a.bal||0))}
function classify(r,accs){ /* returns {kind:'in'|'out'|'save'|'skip'|'wg', cat} */
  const wgK=new Set(accs.filter(a=>a.shared).map(a=>a.k));
  if(r.owner==null)return null;
  if(r.cp4&&wgK.has(r.cp4))return {kind:'wg',cat:'Beitrag WG-Konto'};
  if(r.umb)return {kind:'skip'};
  if(r.cat==='Sparen')return {kind:'save',cat:nice(r.sub||'Sparen')};
  if(r.cat==='Einnahmen'&&r.sub==='Kapitalertraege'&&/verkauf|auszahlung vom trade republic/i.test(r.purpose||''))return {kind:'save',cat:'Wertpapierverkauf'};
  if(r.cat==='Einnahmen')return {kind:r.sub==='Kapitalertraege'?'cap':'in',cat:nice(r.sub||'Einnahmen')};
  return {kind:'out',cat:catName(r.cat),sub:nice(r.sub||'')};
}
function yearsOf(list){return [...new Set(list.map(r=>r.d.slice(0,4)))].sort()}

/* ---------- Diagramme ---------- */
function barChart(series,cats,opt){ /* series:[{name,cls,vals}] grouped bars, one axis */
  const W=720,Hh=220,pl=56,pb=26,pt=10,max=Math.max(1,...series.flatMap(s=>s.vals.map(v=>Math.max(0,v))));
  const step=niceStep(max),top=Math.ceil(max/step)*step,gw=(W-pl-8)/cats.length,bw=Math.max(3,Math.min(22,(gw-6)/series.length-2));
  const y=v=>pt+(Hh-pt-pb)*(1-v/top);let s=`<svg viewBox="0 0 ${W} ${Hh}" class="fc" role="img" aria-label="${esc(opt.label)}">`;
  for(let v=0;v<=top+1e-9;v+=step)s+=`<line x1="${pl}" x2="${W-4}" y1="${y(v)}" y2="${y(v)}" class="gr"/><text x="${pl-6}" y="${y(v)+4}" class="ax" text-anchor="end">${esc(short(v))}</text>`;
  cats.forEach((c,i)=>{const x0=pl+i*gw+(gw-series.length*(bw+2))/2;
    s+=`<g class="hit" data-tip="${esc(c+': '+series.map(se=>se.name+' '+eur(se.vals[i])).join(' · '))}"><rect x="${pl+i*gw}" y="${pt}" width="${gw}" height="${Hh-pt-pb}" fill="transparent"/>`;
    series.forEach((se,j)=>{const v=Math.max(0,se.vals[i]),h=y(0)-y(v);if(h>0.5){const x=x0+j*(bw+2),r=Math.min(4,bw/2,h);s+=`<path class="${se.cls}" d="M${x},${y(0)}V${y(v)+r}q0,-${r} ${r},-${r}h${bw-2*r}q${r},0 ${r},${r}V${y(0)}Z"/>`}});
    s+='</g>';
    if(cats.length<=14||i%2===0)s+=`<text x="${pl+i*gw+gw/2}" y="${Hh-8}" class="ax" text-anchor="middle">${esc(c)}</text>`});
  return s+`<line x1="${pl}" x2="${W-4}" y1="${y(0)}" y2="${y(0)}" class="bl"/></svg>`;
}
function lineChart(pts,opt){ /* pts:[{x:label,v}] */
  const W=720,Hh=220,pl=64,pb=26,pt=12;if(pts.length<2)return '';
  const vs=pts.map(p=>p.v),mn=Math.min(0,...vs),mx=Math.max(1,...vs),step=niceStep(mx-mn),lo=Math.floor(mn/step)*step,hi=Math.ceil(mx/step)*step;
  const x=i=>pl+(W-pl-10)*i/(pts.length-1),y=v=>pt+(Hh-pt-pb)*(1-(v-lo)/(hi-lo||1));
  let s=`<svg viewBox="0 0 ${W} ${Hh}" class="fc" role="img" aria-label="${esc(opt.label)}">`;
  for(let v=lo;v<=hi+1e-9;v+=step)s+=`<line x1="${pl}" x2="${W-4}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'bl':'gr'}"/><text x="${pl-6}" y="${y(v)+4}" class="ax" text-anchor="end">${esc(short(v))}</text>`;
  s+=`<path class="ln" d="${pts.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+','+y(p.v).toFixed(1)).join('')}"/>`;
  const every=Math.ceil(pts.length/8);pts.forEach((p,i)=>{if((i%every===0&&i<pts.length-every/2)||i===pts.length-1)s+=`<text x="${x(i)}" y="${Hh-8}" class="ax" text-anchor="${i===pts.length-1?'end':i===0?'start':'middle'}">${esc(p.x)}</text>`});
  const lp=pts[pts.length-1];s+=`<circle cx="${x(pts.length-1)}" cy="${y(lp.v)}" r="4" class="dt"/>`;
  const gw=(W-pl-10)/(pts.length-1);pts.forEach((p,i)=>{s+=`<rect class="hit" x="${x(i)-gw/2}" y="${pt}" width="${gw}" height="${Hh-pt-pb}" fill="transparent" data-tip="${esc(p.x+': '+eur(p.v))}" data-cx="${x(i)}"/>`});
  return s+`<line class="xh" x1="0" x2="0" y1="${pt}" y2="${Hh-pb}" hidden/></svg>`;
}
const niceStep=r=>{const raw=r/4,p=Math.pow(10,Math.floor(Math.log10(raw||1))),n=raw/p;return (n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*p};
const short=v=>Math.abs(v)>=1000?(v/1000).toLocaleString('de-DE',{maximumFractionDigits:1})+' T€':Math.round(v)+' €';
const table=(head,body)=>`<details class="ftab"><summary>Als Tabelle</summary><div class="tw"><table><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body.map(r=>`<tr>${r.map((c,i)=>`<td${i?' class="n"':''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
const hbars=(items,tot,key)=>`<div class="hb">${items.map(it=>`<div class="hbr${it.sub?' sub':''}"${it.k&&key?` data-${key}="${esc(it.k)}" role="button" tabindex="0" aria-expanded="${openCat===it.k}"`:''} data-tip="${esc(it.n+': '+eur(it.v)+(tot?' ('+Math.round(it.v/tot*100)+' %)':''))}"><span class="hn">${esc(it.n)}</span><span class="ht"><i style="width:${Math.max(0.5,it.v/Math.max(1,items.reduce((m,x)=>Math.max(m,x.v),0))*100)}%"></i></span><span class="hv">${esc(eur(it.v))}</span></div>`).join('')}</div>`;
const tile=(l,v,s)=>`<div class="ftile"><span>${esc(l)}</span><b>${esc(v)}</b>${s?`<small>${esc(s)}</small>`:''}</div>`;

/* ---------- Ansicht: meine Konten ---------- */
function renderMine(all,accs){
  const mine=all.filter(r=>r.owner!=null),ys=yearsOf(mine);if(!mine.length)return '<p class="none">Noch keine eigenen Konten importiert.</p>';
  const Y=ys.includes(year)?year:'alle',mAcc=accs.filter(a=>!a.shared);
  const C=mine.map(r=>({r,c:classify(r,accs)}));
  const inY=x=>Y==='alle'||x.r.d.startsWith(Y);
  /* Kontostände */
  const total=mAcc.reduce((s,a)=>s+(a.bal||0),0);
  let h=monthSec(all,accs,false)+`<div class="ftiles">${tile('Guthaben eigene Konten',eur(total),'ohne Depotwerte')}${mAcc.map(a=>tile(a.label,a.bal==null?'–':eur2(a.bal),'Stand '+fd(a.last))).join('')}</div>`;
  /* Vermögensverlauf */
  const months=monthRange(mine[0].d,mine[mine.length-1].d);const ev=monthEnd(mine,mAcc,months);
  h+=`<section class="fsec"><h3>Guthaben über die Zeit</h3><p class="fsub">Summe aller eigenen Konten am Monatsende (ohne Depotwerte).</p>${lineChart(ev.map(p=>({x:p.m,v:p.v})),{label:'Guthaben am Monatsende'})}${table(['Monat','Guthaben'],ev.slice().reverse().map(p=>[p.m,eur(p.v)]))}</section>`;
  /* Einnahmen / Ausgaben */
  const per=new Map(),key=x=>Y==='alle'?x.r.d.slice(0,4):x.r.d.slice(5,7);
  const cats=Y==='alle'?ys:MN.map((m,i)=>String(i+1).padStart(2,'0'));
  cats.forEach(c=>per.set(c,{i:0,o:0,s:0,k:0}));
  for(const x of C){if(!inY(x)||!x.c)continue;const p=per.get(key(x));if(!p)continue;const k=x.c.kind;
    if(k==='in')p.i+=x.r.amt;else if(k==='cap')p.k+=x.r.amt;else if(k==='out'||k==='wg')p.o-=x.r.amt;else if(k==='save')p.s-=x.r.amt}
  const lab=Y==='alle'?cats:MN,P=cats.map(c=>per.get(c));
  const sI=P.reduce((s,p)=>s+p.i,0),sO=P.reduce((s,p)=>s+p.o,0),sS=P.reduce((s,p)=>s+p.s,0),sK=P.reduce((s,p)=>s+p.k,0);
  h+=`<section class="fsec"><h3>Einnahmen und Ausgaben ${Y==='alle'?'pro Jahr':Y}</h3><div class="ftiles">${tile('Einnahmen',eur(sI),'Gehalt, Mieteinnahmen, Sonstiges')}${tile('Ausgaben',eur(sO),'inkl. Beitrag WG-Konto')}${tile('Übrig',eur(sI-sO))}${tile('Sparquote',sI>0?Math.round((sI-sO)/sI*100)+' %':'–','Anteil der Einnahmen, der übrig blieb')}${tile('Gespart / angelegt (netto)',eur(sS),'Sparpläne, Bausparen, Wertpapiere, abzüglich Verkäufe')}${tile('Kapitalerträge',eur(sK),'separat, nicht in der Sparquote')}</div>
    <div class="flg"><span><i class="sw s1"></i>Einnahmen</span><span><i class="sw s2"></i>Ausgaben</span></div>
    ${barChart([{name:'Einnahmen',cls:'b1',vals:P.map(p=>p.i)},{name:'Ausgaben',cls:'b2',vals:P.map(p=>p.o)}],lab,{label:'Einnahmen und Ausgaben'})}
    ${table([Y==='alle'?'Jahr':'Monat','Einnahmen','Ausgaben','Übrig','Gespart','Kapitalerträge'],P.map((p,i)=>[lab[i],eur(p.i),eur(p.o),eur(p.i-p.o),eur(p.s),eur(p.k)]))}</section>`;
  /* Kategorien */
  const cm=new Map(),sm=new Map();
  for(const x of C){if(!inY(x)||!x.c||(x.c.kind!=='out'&&x.c.kind!=='wg'))continue;cm.set(x.c.cat,(cm.get(x.c.cat)||0)-x.r.amt);
    if(x.c.sub){const k=x.c.cat+'|'+x.c.sub;sm.set(k,(sm.get(k)||0)-x.r.amt)}}
  const items=[];[...cm].filter(([,v])=>v>0.5).sort((a,b)=>b[1]-a[1]).forEach(([n,v])=>{items.push({n,v,k:n});
    if(openCat===n)[...sm].filter(([k,v])=>k.startsWith(n+'|')&&v>0.5).sort((a,b)=>b[1]-a[1]).forEach(([k,v])=>items.push({n:k.split('|')[1],v,sub:true}))});
  h+=`<section class="fsec"><h3>Ausgaben nach Kategorie ${Y==='alle'?'(gesamt)':Y}</h3><p class="fsub">Auf eine Kategorie tippen, um die Unterkategorien zu sehen. Erstattungen sind schon abgezogen.</p>${hbars(items,sO,'fcat')}</section>`;
  /* Verträge */
  const last=new Map();for(const r of mine){if(!r.vertrag||r.amt>=0)continue;const k=(r.party||'')+'|'+(r.sub||'');const o=last.get(k);if(!o||r.d>o.d)last.set(k,r)}
  const since=new Date();since.setMonth(since.getMonth()-14);const sIso=since.toISOString().slice(0,10);
  const fac={monatlich:1,vierteljaehrlich:1/3,jaehrlich:1/12};
  const vt=[...last.values()].filter(r=>r.d>=sIso).map(r=>({n:r.party||'?',sub:nice(r.sub||''),t:r.turnus||'monatlich',a:-r.amt,m:-r.amt*(fac[r.turnus]??1),d:r.d})).sort((a,b)=>b.m-a.m);
  const vm=vt.reduce((s,v)=>s+v.m,0);
  h+=`<section class="fsec"><h3>Wiederkehrende Zahlungen</h3><p class="fsub">Von der DKB als Vertrag erkannt, letzte Zahlung in den vergangenen 14 Monaten. Zusammen etwa ${esc(eur(vm))} pro Monat.</p><div class="tw"><table><thead><tr><th>Empfänger</th><th>Kategorie</th><th>Turnus</th><th class="n">Betrag</th><th class="n">pro Monat</th><th class="n">zuletzt</th></tr></thead><tbody>${vt.map(v=>`<tr><td>${esc(v.n)}</td><td>${esc(v.sub)}</td><td>${esc(nice(v.t))}</td><td class="n">${esc(eur2(v.a))}</td><td class="n">${esc(eur2(v.m))}</td><td class="n">${esc(fd(v.d))}</td></tr>`).join('')}</tbody></table></div></section>`;
  /* Reisen */
  h+=tagsSec(all.filter(r=>r.owner!=null),'Reisen und Anlässe (eigene Konten)');
  /* Jahresübersicht */
  return h;
}
function tagsSec(list,title){const t=new Map();for(const r of list){if(!r.tags||r.umb)continue;for(const g of String(r.tags).split(/[,;]/).map(s=>s.trim()).filter(Boolean)){const o=t.get(g)||{v:0,a:r.d,b:r.d};o.v-=r.amt;if(r.d<o.a)o.a=r.d;if(r.d>o.b)o.b=r.d;t.set(g,o)}}
  if(!t.size)return '';const it=[...t].sort((a,b)=>b[1].a.localeCompare(a[1].a));
  return `<section class="fsec"><h3>${esc(title)}</h3><p class="fsub">Nach den Tags aus der DKB-App, netto (Erstattungen abgezogen).</p><div class="tw"><table><thead><tr><th>Tag</th><th>Zeitraum</th><th class="n">Ausgaben</th></tr></thead><tbody>${it.map(([g,o])=>`<tr><td>${esc(g)}</td><td>${esc(fd(o.a)+(o.a!==o.b?' – '+fd(o.b):''))}</td><td class="n">${esc(eur(o.v))}</td></tr>`).join('')}</tbody></table></div></section>`}

/* ---------- Ansicht: WG-Konto ---------- */
function renderWG(all,accs){
  const wg=all.filter(r=>r.owner==null);if(!wg.length)return '<p class="none">Noch kein WG-Konto importiert.</p>';
  const ys=yearsOf(wg),Y=ys.includes(year)?year:'alle',inY=r=>Y==='alle'||r.d.startsWith(Y),a=accs.find(x=>x.shared);
  const contrib=r=>r.amt>0&&(r.umb||r.cat==='Sparen'||(r.cat==='Einnahmen'&&/Dauerauftrag|Ueberweisung/.test(r.art||'')));
  const refund=r=>r.amt<0&&r.umb; /* Rückzahlung an ein eigenes Konto */
  const L=wg.filter(inY);
  const ppl=new Map();for(const r of L){if(contrib(r)||refund(r)){const n=r.party||'Unbekannt';ppl.set(n,(ppl.get(n)||0)+r.amt)}}
  const exp=L.filter(r=>!contrib(r)&&!refund(r));const sumE=-exp.reduce((s,r)=>s+r.amt,0),sumC=[...ppl.values()].reduce((s,v)=>s+v,0);
  let h=monthSec(all,accs,true)+`<div class="ftiles">${tile('Kontostand WG',a&&a.bal!=null?eur2(a.bal):'–',a?'Stand '+fd(a.last):'')}${tile('Einzahlungen '+(Y==='alle'?'gesamt':Y),eur(sumC))}${tile('Ausgaben '+(Y==='alle'?'gesamt':Y),eur(sumE),'Erstattungen abgezogen')}</div>`;
  const pp=[...ppl].filter(([,v])=>Math.abs(v)>0.5).sort((a,b)=>b[1]-a[1]);
  h+=`<section class="fsec"><h3>Einzahlungen pro Person ${Y==='alle'?'(gesamt)':Y}</h3><p class="fsub">Daueraufträge und Überweisungen aufs WG-Konto, abzüglich Rückzahlungen.</p>${hbars(pp.slice(0,8).map(([n,v])=>({n,v:Math.max(0,v)})),sumC)}</section>`;
  /* Ausgaben pro Monat */
  const cats=Y==='alle'?ys:MN.map((m,i)=>String(i+1).padStart(2,'0')),per=new Map(cats.map(c=>[c,{o:0,f:0}]));
  for(const r of exp){const p=per.get(Y==='alle'?r.d.slice(0,4):r.d.slice(5,7));if(!p)continue;p.o-=r.amt;if(r.sub==='Lebensmittel')p.f-=r.amt}
  const lab=Y==='alle'?cats:MN,P=cats.map(c=>per.get(c));
  h+=`<section class="fsec"><h3>Ausgaben ${Y==='alle'?'pro Jahr':'pro Monat '+Y}</h3><div class="flg"><span><i class="sw s1"></i>Lebensmittel</span><span><i class="sw s2"></i>Alle Ausgaben</span></div>${barChart([{name:'Lebensmittel',cls:'b1',vals:P.map(p=>p.f)},{name:'Alle Ausgaben',cls:'b2',vals:P.map(p=>p.o)}],lab,{label:'Ausgaben WG-Konto'})}${table([Y==='alle'?'Jahr':'Monat','Lebensmittel','Alle Ausgaben'],P.map((p,i)=>[lab[i],eur(p.f),eur(p.o)]))}</section>`;
  /* Kategorien */
  const cm=new Map(),sm=new Map();for(const r of exp){const c=catName(r.cat);cm.set(c,(cm.get(c)||0)-r.amt);const k=c+'|'+nice(r.sub||'');sm.set(k,(sm.get(k)||0)-r.amt)}
  const items=[];[...cm].filter(([,v])=>v>0.5).sort((a,b)=>b[1]-a[1]).forEach(([n,v])=>{items.push({n,v,k:n});if(openCat===n)[...sm].filter(([k,v])=>k.startsWith(n+'|')&&v>0.5).sort((a,b)=>b[1]-a[1]).forEach(([k,v])=>items.push({n:k.split('|')[1]||'Ohne',v,sub:true}))});
  h+=`<section class="fsec"><h3>Ausgaben nach Kategorie ${Y==='alle'?'(gesamt)':Y}</h3><p class="fsub">Auf eine Kategorie tippen, um die Unterkategorien zu sehen.</p>${hbars(items,sumE,'fcat')}</section>`;
  h+=tagsSec(wg,'Reisen und Anlässe (WG-Konto)');
  return h;
}

const fd=iso=>{const [y,m,d]=iso.split('-');return d+'.'+m+'.'+y};
function monthRange(a,b){const out=[];let y=+a.slice(0,4),m=+a.slice(5,7);const Y=+b.slice(0,4),M=+b.slice(5,7);while(y<Y||(y===Y&&m<=M)){out.push(y+'-'+String(m).padStart(2,'0'));if(++m>12){m=1;y++}}return out}
function monthEnd(list,accs,months){const by=new Map(accs.map(a=>[a.k,[]]));for(const r of list)if(by.has(r.iban4)&&r.bal!=null)by.get(r.iban4).push(r);
  for(const arr of by.values())arr.sort((x,y)=>x.d<y.d?-1:x.d>y.d?1:(y.seq??0)-(x.seq??0));
  return months.map(m=>{let v=0;for(const arr of by.values()){let b=null;for(const r of arr){if(r.d.slice(0,7)<=m)b=r.bal;else break}v+=b||0}const [y,mm]=m.split('-');return {m:MN[+mm-1]+' '+y.slice(2),v}})}

/* ---------- Verträge/Abos aus den Buchungen erkennen ---------- */
const KMAP=[[/miete/i,'Miete'],[/strom/i,'Strom'],[/gas/i,'Gas'],[/internet|telefon/i,'Internet'],[/mobilfunk/i,'Handy'],[/serien|filme|musik|podcast|prime|in-app|streaming/i,'Streaming'],[/versicherung/i,'Versicherung'],[/sport|fitness|mitgliedschaft/i,'Fitness'],[/buecher|zeitung/i,'Zeitung']];
const ignored=()=>{try{return JSON.parse(localStorage.getItem('hh_ctIgnore')||'[]')}catch(e){return []}};
function detect(list,all){
  const today=new Date().toISOString().slice(0,10),day=s=>Date.parse(s)/864e5,grp=new Map();
  const wgK=new Set(list.filter(r=>r.owner==null).map(r=>r.iban4));
  for(const r of list){if(r.amt>=0||!r.party)continue;let t='fix';
    if(r.owner!=null&&r.cp4&&wgK.has(r.cp4))t='wgb';else if(r.umb)continue;else if(r.cat==='Sparen')t='save';else if(r.cat==='Essen & Trinken')continue;
    if(t!=='fix'&&!all)continue;
    const k=t+'|'+r.iban4+'|'+(t==='wgb'?'':r.party.trim().toLowerCase())+(t==='save'?'|'+Math.round(-r.amt):'');if(!grp.has(k))grp.set(k,[]);grp.get(k).push(r)}
  const out=[],ign=ignored();
  for(const [k,l0] of grp){if(ign.includes(k))continue;const t=k.split('|')[0];
    let l=l0;if(t==='wgb'){const dauer=l0.filter(r=>/Dauerauftrag/.test(r.art||''));if(dauer.length>=3)l=dauer}
    if(l.length<2)continue;l.sort((a,b)=>a.d<b.d?-1:1);
    if(t==='wgb'){const m=new Map();for(const r of l){const mm=r.d.slice(0,7);m.set(mm,(m.get(mm)||0)-r.amt)}
      const lr=l[l.length-1];if(day(today)-day(lr.d)>75)continue;const ms=[...m.keys()].sort().slice(-4,-1),v=ms.length?ms.reduce((s,x)=>s+m.get(x),0)/ms.length:-lr.amt;
      out.push({key:k,type:t,name:'Beitrag WG-Konto',sub:'Daueraufträge ans WG-Konto (Ø letzte Monate)',kind:'Sonstiges',cost:v,int:1,last:lr.d,n:l.length,wg:false,iban4:lr.iban4,acc:lr.acc,dkb:false,late:false});continue}
    const last=l.slice(-6),gaps=[];for(let i=1;i<last.length;i++)gaps.push(day(last[i].d)-day(last[i-1].d));
    const g3=gaps.slice(-3),md=g3.slice().sort((a,b)=>a-b)[Math.floor(g3.length/2)];
    const T=md>=25&&md<=35?1:md>=80&&md<=100?3:md>=340&&md<=390?12:0;if(!T)continue;if(T!==12&&l.length<3)continue;
    if(Math.max(...gaps.slice(-2))>({1:35,3:100,12:390})[T]*2.2)continue;
    const vf=last.some(r=>r.vertrag),am=last.map(r=>-r.amt),mean=am.reduce((s,v)=>s+v,0)/am.length,cv=Math.sqrt(am.reduce((s,v)=>s+(v-mean)**2,0)/am.length)/Math.max(1,mean);
    if(!vf&&!(cv<0.05&&l.length>=(T===12?3:4)))continue;
    const lr=l[l.length-1],age=day(today)-day(lr.d);if(age>md*4+10)continue;const late=age>md*1.6+10;
    const sub=nice(lr.sub||''),isin=t==='save'&&(String(lr.purpose||'').match(/ISIN\s*([A-Z]{2}[A-Z0-9]{10})/)||[])[1];out.push({key:k,type:t,name:isin?'Sparplan '+isin:(t==='save'&&/^abbuchung$/i.test(lr.party)?'Sparplan '+eur(-lr.amt):lr.party),sub,kind:(KMAP.find(([re])=>re.test(lr.sub||''))||[,'Sonstiges'])[1],cost:-lr.amt,int:T,last:lr.d,n:l.length,wg:lr.owner==null,iban4:lr.iban4,acc:lr.acc,dkb:vf,late});
  }
  return out.sort((a,b)=>b.cost/b.int-a.cost/a.int);
}
/* ---------- Monatsübersicht ---------- */
function monthSec(list,accs,wgView){
  const det=detect(list,true).filter(c=>wgView?c.wg:!c.wg);
  const fix=det.filter(c=>c.type!=='save'),sav=det.filter(c=>c.type==='save');
  const now=new Date(),ms=[];for(let k=3;k>=1;k--){const d=new Date(now.getFullYear(),now.getMonth()-k,1);ms.push(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))}
  const inM=r=>ms.includes(r.d.slice(0,7));let inc=0,out=0,one=0;
  if(wgView){const contrib=r=>r.amt>0&&(r.umb||r.cat==='Sparen'||(r.cat==='Einnahmen'&&/Dauerauftrag|Ueberweisung/.test(r.art||'')));
    for(const r of list){if(r.owner!=null||!inM(r))continue;if(contrib(r))inc+=r.amt;else if(r.amt<0&&r.umb)inc+=r.amt;else out-=r.amt}}
  else for(const r of list){if(r.owner==null||!inM(r))continue;const c=classify(r,accs);if(!c)continue;if(c.kind==='in'){if(/Lohn|Gehalt|Miete/i.test(r.sub||''))inc+=r.amt;else one+=r.amt}else if(c.kind==='out'||c.kind==='wg')out-=r.amt}
  inc/=3;out/=3;one/=3;
  const F=fix.reduce((s,c)=>s+c.cost/c.int,0),S=sav.reduce((s,c)=>s+c.cost/c.int,0),V=Math.max(0,out-F),U=inc-F-S-V;
  const lbl=k=>{const a=accs.find(x=>x.k===k);return a?a.label:'…'+k};
  const by=new Map();for(const c of fix){if(!by.has(c.iban4))by.set(c.iban4,[]);by.get(c.iban4).push(c)}
  const iv={1:'monatlich',3:'vierteljährlich',12:'jährlich'};
  const row=c=>`<tr><td>${esc(c.name)}${c.late?' <small class="warn">läuft das noch?</small>':''}</td><td>${esc(c.sub)}</td><td>${esc(iv[c.int])}</td><td class="n">${esc(eur2(c.cost))}</td><td class="n">${esc(eur2(c.cost/c.int))}</td><td>${c.type==='wgb'?'':`<button class="x" type="button" data-fign="${esc(c.key)}" title="Läuft nicht mehr, ausblenden" aria-label="${esc(c.name)} ausblenden">×</button>`}</td></tr>`;
  const seg=[['Fixkosten',F,'b1'],['Sparraten',S,'b3'],['Variable Ausgaben',V,'b2'],['Übrig',Math.max(0,U),'b4']],tot=Math.max(1,seg.reduce((s,x)=>s+x[1],0));
  const mlab=ms.map(m=>MN[+m.slice(5)-1]).join(', ');
  return `<section class="fsec"><h3>Monatsübersicht</h3><p class="fsub">${wgView?'Einzahlungen':'Einnahmen'} und Ausgaben als Durchschnitt der letzten drei vollen Monate (${esc(mlab)}). Fixkosten sind die erkannten Verträge und Abos, umgerechnet auf einen Monat. Mit × blendest du etwas aus, das nicht mehr läuft.</p>
  <div class="ftiles">${tile(wgView?'Einzahlungen Ø':'Regelmäßige Einnahmen Ø',eur(inc),wgView?'pro Monat':'Gehalt und Mieteinnahmen pro Monat')}${tile('Fixkosten',eur(F),fix.length+' Verträge/Abos')}${sav.length?tile('Sparraten',eur(S),'feste Sparpläne'):''}${tile('Variable Ausgaben Ø',eur(V),'alles außer Fixkosten')}${tile('Übrig pro Monat',eur(U),U<0?'mehr ausgegeben als eingenommen':'')}</div>
  <div class="stk" role="img" aria-label="Aufteilung pro Monat">${seg.filter(x=>x[1]>0.5).map(x=>`<i class="${x[2]}" style="flex:${x[1]/tot}" data-tip="${esc(x[0]+': '+eur(x[1])+' ('+Math.round(x[1]/tot*100)+' %)')}"></i>`).join('')}</div>
  <div class="flg">${seg.filter(x=>x[1]>0.5).map(x=>`<span><i class="sw ${x[2].replace('b','s')}"></i>${esc(x[0])} ${esc(eur(x[1]))}</span>`).join('')}</div>
  ${[...by].map(([k,l])=>`<h4 class="fh4">Fixkosten ${esc(lbl(k))}: ${esc(eur(l.reduce((s,c)=>s+c.cost/c.int,0)))} pro Monat</h4><div class="tw"><table><thead><tr><th>Empfänger</th><th>Kategorie</th><th>Turnus</th><th class="n">Betrag</th><th class="n">pro Monat</th><th></th></tr></thead><tbody>${l.map(row).join('')}</tbody></table></div>`).join('')}
  ${sav.length?`<h4 class="fh4">Sparraten: ${esc(eur(S))} pro Monat</h4><div class="tw"><table><thead><tr><th>Empfänger</th><th>Kategorie</th><th>Turnus</th><th class="n">Betrag</th><th class="n">pro Monat</th><th></th></tr></thead><tbody>${sav.map(row).join('')}</tbody></table></div>`:''}
  ${!wgView&&one>0.5?`<p class="fsub">Nicht eingerechnet: sonstige, meist einmalige Einnahmen von zusammen ${esc(eur(one*3))} in diesen drei Monaten.</p>`:''}
  </section>`;
}
window.finContracts=async()=>{if(!rows)await load();return rows?detect(rows,false):null};

/* ---------- Rahmen ---------- */
function render(){
  const box=$('finBody');if(!box)return;
  if(!rows){box.innerHTML='<p class="none">Lade Finanzdaten …</p>';if(!(window.sb&&window.HH&&window.HH())){clearTimeout(render.t);render.t=setTimeout(()=>{const p=$('p-finanzen');if(p&&!p.hidden)render()},800);return}load();return}
  const accs=accounts(rows),hasWG=rows.some(r=>r.owner==null),hasMine=rows.some(r=>r.owner!=null);
  if(!rows.length){box.innerHTML='<p class="none">Noch keine Daten. Lade oben einen DKB-Export „Alle Buchungen“ (.xlsx) hoch.</p>';return}
  if(view==='wg'&&!hasWG)view='mine';if(view==='mine'&&!hasMine&&hasWG)view='wg';
  const list=view==='wg'?rows.filter(r=>r.owner==null):rows.filter(r=>r.owner!=null),ys=yearsOf(list);
  const sel=ys.includes(year)?year:'alle';
  box.innerHTML=`<div class="bar fbar"><div class="seg" role="group" aria-label="Ansicht">${hasMine?`<button type="button" data-fv="mine" aria-pressed="${view==='mine'}">Meine Konten</button>`:''}${hasWG?`<button type="button" data-fv="wg" aria-pressed="${view==='wg'}">WG-Konto</button>`:''}</div>
    <label class="fy">Zeitraum <select id="finYear"><option value="alle">Alle Jahre</option>${ys.slice().reverse().map(y=>`<option${y===sel?' selected':''}>${y}</option>`).join('')}</select></label></div>`+
    (view==='wg'?renderWG(rows,accs):renderMine(rows,accs))+
    `<p class="fsub">Alle Zahlen stammen aus dem DKB-Export und den Kategorien der DKB. Umbuchungen zwischen deinen eigenen Konten zählen nicht als Einnahme oder Ausgabe. Depotwerte sind nicht enthalten.</p>`;
}
document.addEventListener('click',e=>{
  const v=e.target.closest('[data-fv]');if(v){view=v.dataset.fv;openCat='';localStorage.setItem('fin_view',view);render();return}
  const ig=e.target.closest('[data-fign]');if(ig){const l=ignored();l.push(ig.dataset.fign);localStorage.setItem('hh_ctIgnore',JSON.stringify(l));render();return}
  const c=e.target.closest('[data-fcat]');if(c){openCat=openCat===c.dataset.fcat?'':c.dataset.fcat;render()}
});
document.addEventListener('keydown',e=>{const c=e.target.closest&&e.target.closest('[data-fcat]');if(c&&(e.key==='Enter'||e.key===' ')){e.preventDefault();c.click()}});
document.addEventListener('change',e=>{
  if(e.target.id==='finYear'){year=e.target.value;localStorage.setItem('fin_year',year);openCat='';render()}
  if(e.target.id==='finFile'&&e.target.files[0]){doImport(e.target.files[0]);e.target.value=''}
});
/* Tooltip */
let tip=null;
document.addEventListener('pointermove',e=>{const t=e.target.closest&&e.target.closest('#p-finanzen [data-tip]');
  if(!tip){tip=document.createElement('div');tip.className='ftip';tip.setAttribute('role','status');document.body.appendChild(tip)}
  document.querySelectorAll('#p-finanzen .xh').forEach(x=>x.setAttribute('hidden',''));
  if(!t){tip.hidden=true;return}
  tip.textContent=t.dataset.tip;tip.hidden=false;const w=tip.offsetWidth;tip.style.left=Math.min(innerWidth-w-8,Math.max(8,e.clientX+12))+'px';tip.style.top=(e.clientY+16)+'px';
  if(t.dataset.cx){const xh=t.closest('svg').querySelector('.xh');xh.setAttribute('x1',t.dataset.cx);xh.setAttribute('x2',t.dataset.cx);xh.removeAttribute('hidden')}
});
window.finRender=render;
{const p=$('p-finanzen');if(p&&!p.hidden)render()}
})();
