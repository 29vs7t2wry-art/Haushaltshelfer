/* McRösti-Planer: Reiter „Elterngeld“ (Schätzung nach BEEG, Stand für Geburten bis 31.10.2027).
   Rechenweg nach §§ 2, 2a, 2c, 2e, 2f, 3, 4, 4a, 4b BEEG. Lohnsteuer und Soli nach dem Programmablaufplan 2026
   (vendor/lohnsteuer2026.js, § 2e: PAP vom 1.1. des Jahres vor der Geburt), Sozialabgaben und Werbungskosten pauschal.
   Daten im gemeinsamen Speicher: elterngeld/cfg (nur für Haushaltsmitglieder sichtbar), nichts davon im Code. */
(function(){
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pdate=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)};
const addD=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const fd=d=>d.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'2-digit'});
const eur=v=>(Math.round(v*100)/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const numD=v=>{const x=parseFloat(String(v??'').replace(',','.'));return isFinite(x)&&x>0?x:0};
const num=v=>{const x=parseFloat(String(v??'').replace(/\./g,'').replace(',','.'));return isFinite(x)&&x>0?x:0};

/* Werte aus dem Gesetz (BEEG in der Fassung für Geburten ab 1.4.2025 bis 31.10.2027) */
const R={wk:1230/12,kv:0.09,rv:0.10,av:0.02,kist:0.08,cap:2770,min:300,max:1800,grenze:175000,gesch:0.10,geschMin:75,mehr:300};
const MON=32,BASISMAX=14;
const OPT=[['','–'],['B','Basis'],['BT','Basis + Teilzeit'],['P','Plus'],['PT','Plus + Teilzeit'],['PB','Partnerschaftsbonus']];
const isB=v=>v==='B'||v==='BT',isP=v=>v==='P'||v==='PT'||v==='PB',withTz=v=>v==='BT'||v==='PT'||v==='PB';

const sel=(k,i,l,opts,h,v)=>`<div class="f"><label for="eg${k}${i}">${l}</label><select id="eg${k}${i}" data-eg="${k}" data-i="${i}">${opts.map(o=>`<option value="${o[0]}"${o[0]===String(v)?' selected':''}>${o[1]}</option>`).join('')}</select>${h?`<small class="fsub">${h}</small>`:''}</div>`;
const P0=()=>({name:'',mom:false,brutto:'',stkl:'4',fak:'',zkf:'0',kvz:'2,9',kirche:false,kv:true,rv:true,av:true,tzBrutto:'',tzStkl:''});
let tzOpen=[false,false],db=null,started=false,et='',cfg=null,showAll=false,saveT=null;
const def=()=>({birth:'',mu12:false,gesch:false,mehr:0,grenze:false,p:[{...P0(),name:'Elternteil 1',mom:true},{...P0(),name:'Elternteil 2'}],plan:[Array(MON).fill(''),Array(MON).fill('')]});
function norm(v){const d=def();v=v&&typeof v==='object'?v:{};const o={...d,...v};
  o.p=[0,1].map(i=>({...P0(),...d.p[i],...((v.p||[])[i]||{})}));
  o.plan=[0,1].map(i=>{const a=((v.plan||[])[i]||[]).slice(0,MON).map(x=>OPT.some(o=>o[0]===x)?x:'');while(a.length<MON)a.push('');return a});
  o.mehr=Math.max(0,Math.min(5,Math.round(+o.mehr||0)));return o}

/* Elterngeld-Netto: Brutto − 1/12 Arbeitnehmer-Pauschbetrag − Steuern − pauschale Sozialabgaben (§ 2c, 2e, 2f) */
/* Steuern nach § 2e: Lohnsteuer mit Steuerklasse (ohne VI) und Faktor, Vorsorgepauschale ohne Kinderlosenzuschlag
   (§ 55 Abs. 3 SGB XI), bei privat Versicherten ohne Kranken-/Pflegeanteil; Soli und 8 % Kirchensteuer mit Kinderfreibeträgen. */
function tax(b,stkl,p){b=num(b);const L=window.hhLSt2026;if(!b||!L)return {lst:0,soli:0,kist:0,ok:!!L};
  const st=Math.min(5,Math.max(1,Math.round(+stkl||4))),f=numD(p.fak);
  const r=L({LZZ:2,RE4:Math.round(b*100),STKL:st,af:1,f:st===4&&f>0&&f<1?Math.round(f*1000)/1000:1,KRV:p.rv?0:1,ALV:p.av?0:1,PKV:p.kv?0:1,PKPV:0,KVZ:p.kv?Math.round(numD(p.kvz)*100)/100:0,PVZ:0,PVA:0,PVS:0,ZKF:Math.max(0,Math.round(numD(p.zkf)*2)/2),R:1});
  const lst=r.LSTLZZ/100,soli=r.SOLZLZZ/100,kist=p.kirche?Math.floor(r.BK*R.kist)/100:0;return {lst,soli,kist,ok:true}}
function netto(b,stkl,p){b=num(b);if(!b)return 0;const t=tax(b,stkl,p);
  const sv=b*((p.kv?R.kv:0)+(p.rv?R.rv:0)+(p.av?R.av:0));
  return Math.max(0,b-R.wk-t.lst-t.soli-t.kist-sv)}
/* Ersatzrate nach § 2 Abs. 1 und 2 */
function rate(E){if(E<1000)return Math.min(100,67+0.1*Math.floor((1000-E)/2))/100;if(E>1200)return Math.max(65,67-0.1*Math.floor((E-1200)/2))/100;return 0.67}
const r2=v=>Math.round(v*100)/100;
function amounts(p){const E=netto(p.brutto,p.stkl,p),Et=netto(p.tzBrutto,p.tzStkl||p.stkl,p),q=rate(E),base=Math.min(E,R.cap);
  const b0=Math.min(R.max,Math.max(R.min,q*base));            // Basis ohne Einkommen
  const bT=Math.min(R.max,Math.max(R.min,q*Math.max(0,base-Et))); // Basis mit Teilzeit (Differenz, § 2 Abs. 3)
  const p0=b0/2;                                                   // Plus ohne Einkommen (§ 4a)
  const pT=Math.max(R.min/2,Math.min(b0/2,q*Math.max(0,base-Et))); // Plus mit Teilzeit, höchstens halbes Basis
  return {E,Et,q,base,B:b0,BT:bT,P:p0,PT:pT,PB:pT}}
function extra(v,amt){let a=amt,half=isP(v);
  if(cfg.gesch)a+=Math.max(amt*R.gesch,half?R.geschMin/2:R.geschMin);
  if(cfg.mehr)a+=cfg.mehr*(half?R.mehr/2:R.mehr);return a}

/* Lebensmonate ab Geburt (Tag der Geburt bis Vortag desselben Tages im Folgemonat) */
function lmStart(b,n){const y=b.getFullYear(),m=b.getMonth()+n,d=b.getDate(),last=new Date(y,m+1,0).getDate();return new Date(y,m,Math.min(d,last))}
const birth=()=>{const s=cfg.birth||et;return /^\d{4}-\d{2}-\d{2}$/.test(s)?pdate(s):null};
/* Mutterschutz nach der Geburt: 8 Wochen, bei Früh-/Mehrlingsgeburt oder Behinderung 12 Wochen. Angenommen wird,
   dass Mutterschaftsgeld + Arbeitgeberzuschuss (zusammen etwa das bisherige Netto) das Elterngeld in diesen Tagen ganz aufzehren (§ 3). */
function muDays(b,n){const a=lmStart(b,n),e=lmStart(b,n+1),me=addD(b,(cfg.mu12||cfg.mehr?84:56));
  const tot=Math.round((e-a)/864e5),cov=Math.max(0,Math.min(Math.round((Math.min(e,me)-a)/864e5),tot));return {tot,cov}}

function calc(){const b=birth(),A=cfg.p.map(amounts),rows=[],err=[],warn=[];let sum=[0,0];
  const pl=cfg.plan,mom=cfg.p.findIndex(p=>p.mom);
  for(let n=0;n<MON;n++){const v=[pl[0][n],pl[1][n]],am=[0,0],notes=[];
    for(let i=0;i<2;i++){if(!v[i])continue;let a=extra(v[i],A[i][v[i]]);
      if(i===mom&&b){const m=muDays(b,n);if(m.cov){a=a*(1-m.cov/m.tot);notes.push(m.cov>=m.tot?'Mutterschutz':'Mutterschutz bis '+fd(addD(b,(cfg.mu12||cfg.mehr?84:56)-1)))}}
      am[i]=r2(a);sum[i]+=am[i]}
    rows.push({n:n+1,a:b?lmStart(b,n):null,e:b?addD(lmStart(b,n+1),-1):null,v,am,notes})}
  /* Prüfregeln (§ 4, § 4b) */
  const cnt=i=>pl[i].reduce((s,v)=>s+(isB(v)?1:v==='P'||v==='PT'?0.5:0),0),c=[cnt(0),cnt(1)],nm=i=>cfg.p[i].name||('Elternteil '+(i+1));
  const any=i=>pl[i].some(Boolean);
  if(cfg.grenze)err.push('Liegt das zu versteuernde Einkommen beider Eltern zusammen im letzten Steuerjahr vor der Geburt über 175.000 €, gibt es kein Elterngeld (§ 1 Abs. 8).');
  for(let n=BASISMAX;n<MON;n++)for(let i=0;i<2;i++)if(isB(pl[i][n]))err.push(`${nm(i)}: Basiselterngeld gibt es nur bis zum 14. Lebensmonat (Monat ${n+1}).`);
  const partner=c[0]>=2&&c[1]>=2,maxT=partner?14:12;
  if(c[0]+c[1]>maxT)err.push(`Zusammen ${String(c[0]+c[1]).replace('.',',')} Monatsbeträge geplant, erlaubt sind ${maxT}${partner?' (12 + 2 Partnermonate)':'. 14 gibt es nur, wenn beide mindestens 2 Monate nehmen'}. Ein Plus-Monat zählt als halber Monatsbetrag.`);
  for(let i=0;i<2;i++){if(c[i]>12)err.push(`${nm(i)}: höchstens 12 Monatsbeträge pro Elternteil (geplant ${String(c[i]).replace('.',',')}).`);
    if(any(i)&&pl[i].filter(Boolean).length<2)err.push(`${nm(i)}: Elterngeld gibt es für mindestens 2 Lebensmonate.`)}
  const simB=[];for(let n=0;n<MON;n++)if(isB(pl[0][n])&&isB(pl[1][n]))simB.push(n+1);
  if(!cfg.mehr){if(simB.length>1)err.push(`Beide gleichzeitig Basiselterngeld geht nur in einem Lebensmonat (geplant in ${simB.join(', ')}). Ausnahmen: Mehrlinge, Frühgeburt, Behinderung, Geschwisterbonus (§ 4 Abs. 6).`);
    if(simB.some(n=>n>12))err.push('Gleichzeitiges Basiselterngeld geht nur in den ersten 12 Lebensmonaten.')}
  let last=0;for(let n=MON-1;n>=BASISMAX;n--)if(pl[0][n]||pl[1][n]){last=n+1;break}
  if(last)for(let n=BASISMAX;n<last;n++)if(!pl[0][n]&&!pl[1][n]){err.push(`Ab dem 15. Lebensmonat muss Elterngeld Plus ohne Lücke weiterlaufen (Monat ${n+1} ist leer).`);break}
  const pb=i=>pl[i].map((v,n)=>v==='PB'?n+1:0).filter(Boolean),b0=pb(0),b1=pb(1);
  if(b0.length||b1.length){if(b0.join()!==b1.join())err.push('Partnerschaftsbonus müssen beide in denselben Monaten nehmen.');
    else{const ok=b0.every((n,k)=>!k||n===b0[k-1]+1);if(!ok)err.push('Die Partnerschaftsbonus-Monate müssen direkt aufeinander folgen.');if(b0.length<2||b0.length>4)err.push('Partnerschaftsbonus: 2 bis 4 Monate.')}
    warn.push('Partnerschaftsbonus nur, wenn beide in diesen Monaten im Durchschnitt 24 bis 32 Wochenstunden arbeiten (§ 4b).')}
  if(mom>=0&&b){for(let n=0;n<3;n++){const m=muDays(b,n);if(m.cov&&pl[mom][n]&&!isB(pl[mom][n]))err.push(`${nm(mom)}: Monate mit Mutterschutz zählen als Basiselterngeld (Monat ${n+1}).`);if(m.cov&&!pl[mom][n])warn.push(`${nm(mom)}: Monat ${n+1} liegt im Mutterschutz und zählt als Basis-Monat. Trag ihn als „Basis“ ein.`)}}
  for(let i=0;i<2;i++)if(pl[i].some(withTz)&&!num(cfg.p[i].tzBrutto))warn.push(`${nm(i)}: Für Monate mit Teilzeit fehlt das Brutto in Teilzeit, gerechnet wird mit 0 €.`);
  if(!window.hhLSt2026)err.push('Die Lohnsteuer-Berechnung ist nicht geladen. Bitte die Seite neu laden.');
  if(!b)warn.push('Ohne Geburtstermin kann ich Mutterschutz und Zeiträume nicht berechnen. Trag den ET im Reiter Baby oder hier ein.');
  return {A,rows,sum,err,warn:[...new Set(warn)]}}

/* ---------- Darstellung ---------- */
function pCard(i){const p=cfg.p[i],A=amounts(p),T=tax(p.brutto,p.stkl,p),Tt=tax(p.tzBrutto,p.tzStkl||p.stkl,p),s=(k,l,o,h)=>sel(k,i,l,o,h,p[k]),f=(k,l,h)=>`<div class="f"><label for="eg${k}${i}">${l}</label><input id="eg${k}${i}" data-eg="${k}" data-i="${i}" inputmode="decimal" value="${esc(p[k])}" placeholder="0">${h?`<small class="fsub">${h}</small>`:''}</div>`,
  c=(k,l)=>`<label class="it" style="border:0;min-height:36px"><input type="checkbox" data-eg="${k}" data-i="${i}"${p[k]?' checked':''}><span>${l}</span></label>`;
  return `<div class="card"><div class="f"><label for="egname${i}">Name</label><input id="egname${i}" data-eg="name" data-i="${i}" value="${esc(p.name)}" maxlength="30"></div>
  ${c('mom','bringt das Kind zur Welt (Mutterschutz)')}
  <h4 style="margin:12px 0 4px">Einkommen vor der Geburt (Monatsdurchschnitt)</h4>
  <p class="fsub" style="margin:0 0 8px">Die 12 Kalendermonate vor dem Geburtsmonat, bei der Mutter vor Beginn des Mutterschutzes. Nur laufendes Gehalt, ohne Weihnachts- oder Urlaubsgeld.</p>
  ${f('brutto','Brutto pro Monat (€)')}
  <div class="egopts" style="margin:0">${s('stkl','Steuerklasse',[1,2,3,4,5].map(n=>[String(n),['I','II','III','IV','V'][n-1]]),'Steuerklasse im Bemessungszeitraum')}${p.stkl==='4'?f('fak','Faktor (nur bei IV mit Faktor)','z. B. 0,935, leer = ohne'):''}</div>
  <div class="egopts" style="margin:0">${f('zkf','Kinderfreibeträge (Zähler)','beim ersten Kind 0')}${p.kv?f('kvz','Zusatzbeitrag Krankenkasse (%)','Durchschnitt 2026: 2,9'):''}</div>
  ${c('kirche','Kirchensteuerpflichtig')}${c('kv','gesetzlich kranken- und pflegeversichert')}${c('rv','rentenversicherungspflichtig')}${c('av','arbeitslosenversicherungspflichtig')}
  <div class="egres"><span>Lohnsteuer</span><b>${eur(T.lst)}</b>${T.soli?`<span>Solidaritätszuschlag</span><b>${eur(T.soli)}</b>`:''}${p.kirche?`<span>Kirchensteuer (8 %)</span><b>${eur(T.kist)}</b>`:''}<span>Elterngeld-Netto</span><b>${eur(A.E)}</b><span>Ersatzrate</span><b>${(A.q*100).toLocaleString('de-DE',{maximumFractionDigits:1})} %</b><span>Basiselterngeld</span><b>${eur(extra('B',A.B))}</b><span>Elterngeld Plus</span><b>${eur(extra('P',A.P))}</b></div>
  <details data-egtz="${i}" style="margin-top:10px"${tzOpen[i]||num(p.tzBrutto)?' open':''}><summary>Teilzeit während des Elterngelds</summary>
  <p class="fsub" style="margin:6px 0 8px">Für Monate mit „+ Teilzeit“ und Partnerschaftsbonus.</p>
  ${f('tzBrutto','Brutto in Teilzeit pro Monat (€)')}${s('tzStkl','Steuerklasse in Teilzeit',[['','wie oben'],...[1,2,3,4,5].map(n=>[String(n),['I','II','III','IV','V'][n-1]])])}
  <div class="egres"><span>Lohnsteuer in Teilzeit</span><b>${eur(Tt.lst)}</b><span>Netto in Teilzeit</span><b>${eur(A.Et)}</b><span>Basis + Teilzeit</span><b>${eur(extra('BT',A.BT))}</b><span>Plus + Teilzeit</span><b>${eur(extra('PT',A.PT))}</b></div></details></div>`}

function render(){const el=$('egBody');if(!el||!cfg)return;const act=document.activeElement,aid=act&&act.id,sel=act&&act.selectionStart;
  const C=calc(),b=birth(),nm=i=>esc(cfg.p[i].name||('Elternteil '+(i+1)));
  const vis=showAll?MON:Math.max(BASISMAX,...[0,1].map(i=>{let l=0;cfg.plan[i].forEach((v,n)=>{if(v)l=n+1});return l}));
  el.innerHTML=`<div class="card"><h3 style="margin:0 0 6px">Elterngeld berechnen</h3>
  <p class="fsub" style="margin:0">Eine Schätzung nach dem Bundeselterngeld- und Elternzeitgesetz (BEEG), wie es für Geburten bis zum 31.10.2027 gilt. Verbindlich ist nur der Bescheid der Elterngeldstelle. Das Familienministerium plant eine Reform für Geburten ab November 2027, beschlossen ist sie noch nicht. <a href="https://familienportal.de/familienportal/meta/egr" target="_blank" rel="noopener">Offizieller Elterngeldrechner</a> · <a href="https://www.gesetze-im-internet.de/beeg/" target="_blank" rel="noopener">BEEG</a></p>
  <div class="egopts"><div class="f"><label for="egbirth">Geburt (leer = ET aus dem Reiter Baby${et?': '+fd(pdate(et)):''})</label><input type="date" id="egbirth" data-eg="birth" value="${esc(cfg.birth)}"></div>
  <div class="f"><label for="egmehr">Mehrlinge (weitere Kinder)</label><input id="egmehr" data-eg="mehr" type="number" min="0" max="5" value="${cfg.mehr}"></div></div>
  <label class="it" style="border:0;min-height:36px"><input type="checkbox" data-eg="gesch"${cfg.gesch?' checked':''}><span>Geschwisterbonus (weiteres Kind unter 3 oder zwei unter 6 Jahren)</span></label>
  <label class="it" style="border:0;min-height:36px"><input type="checkbox" data-eg="mu12"${cfg.mu12?' checked':''}><span>12 Wochen Mutterschutz nach der Geburt (Frühgeburt, Behinderung)</span></label>
  <label class="it" style="border:0;min-height:36px"><input type="checkbox" data-eg="grenze"${cfg.grenze?' checked':''}><span>Zu versteuerndes Einkommen beider zusammen über 175.000 €</span></label></div>
  <div class="egcols">${pCard(0)}${pCard(1)}</div>
  <div class="card"><div class="bar" style="margin:0 0 8px"><h3 style="margin:0">Monate planen</h3><button class="btn ghost" type="button" id="egClear">Plan leeren</button></div>
  <p class="fsub" style="margin:0 0 8px">Pro Lebensmonat wählen. Basis bis zum 14. Lebensmonat, Elterngeld Plus bis zum 32. Ein Basis-Monat entspricht zwei Plus-Monaten.</p>
  <div class="egtw"><table class="egt"><thead><tr><th>Monat</th><th>Zeitraum</th><th>${nm(0)}</th><th>${nm(1)}</th></tr></thead><tbody>
  ${C.rows.slice(0,vis).map(r=>`<tr><td>${r.n}</td><td class="egd">${r.a?fd(r.a)+'–'+fd(r.e):''}</td>${[0,1].map(i=>`<td><select data-pl="${i}" data-n="${r.n-1}" aria-label="${nm(i)}, Monat ${r.n}">${OPT.filter(o=>!(r.n>BASISMAX&&(o[0]==='B'||o[0]==='BT'))||o[0]===r.v[i]).map(o=>`<option value="${o[0]}"${o[0]===r.v[i]?' selected':''}>${o[1]}</option>`).join('')}</select>${r.v[i]?`<small>${eur(r.am[i])}${i===cfg.p.findIndex(p=>p.mom)&&r.notes.length?' · '+esc(r.notes[0]):''}</small>`:''}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>
  <p style="margin:8px 0 0"><button class="lnk" type="button" id="egMore">${showAll?'Nur bis Monat 14 zeigen':'Monate 15 bis 32 zeigen'}</button></p></div>
  <div class="card"><h3 style="margin:0 0 8px">Ergebnis</h3>
  ${C.err.length?`<div class="egmsg bad">${C.err.map(x=>`<p>⚠ ${esc(x)}</p>`).join('')}</div>`:''}
  ${C.warn.length?`<div class="egmsg">${C.warn.map(x=>`<p>${esc(x)}</p>`).join('')}</div>`:''}
  <div class="egres big"><span>${nm(0)}</span><b>${eur(C.sum[0])}</b><span>${nm(1)}</span><b>${eur(C.sum[1])}</b><span>Zusammen</span><b>${eur(C.sum[0]+C.sum[1])}</b></div>
  <p class="fsub" style="margin:8px 0 0">Gerechnet wie die Elterngeldstelle: Brutto minus 102,50 € Werbungskostenpauschale, Lohnsteuer und Soli nach dem amtlichen Programmablaufplan 2026 aus Steuerklasse und Faktor, 8 % Kirchensteuer sowie pauschal 9 % Kranken- und Pflege-, 10 % Renten- und 2 % Arbeitslosenversicherung. Ersatzrate 67 %, ab 1.200 € Netto sinkend bis 65 %, unter 1.000 € steigend bis 100 %. Angerechnet werden höchstens 2.770 € Netto, gezahlt werden mindestens 300 € und höchstens 1.800 € Basiselterngeld. Für die Steuerklasse zählt, welche im Bemessungszeitraum überwiegend galt. Ein Wechsel wirkt nur, wenn er früh genug vor Beginn des Bemessungszeitraums erfolgt ist. In Mutterschutz-Tagen wird angenommen, dass Mutterschaftsgeld und Arbeitgeberzuschuss das Elterngeld ganz aufzehren.</p></div>`;
  if(aid){const n=$(aid);if(n){n.focus();try{if(sel!=null&&n.setSelectionRange&&n.type!=='number')n.setSelectionRange(sel,sel)}catch(x){}}}}

function persist(){clearTimeout(saveT);saveT=setTimeout(()=>{saveT=null;const v=JSON.parse(JSON.stringify(cfg));if(db)db.doc('elterngeld/cfg').set(v).catch(()=>{});else try{localStorage.setItem('hh_elterngeld',JSON.stringify(v))}catch(x){}},500)}
function bind(){const el=$('egBody');
  const onIn=e=>{const t=e.target,k=t.dataset.eg;if(e.type==='change'&&t.tagName==='INPUT'&&(t.type==='text'||!t.getAttribute('type')))return;
    if(t.dataset.pl!=null){cfg.plan[+t.dataset.pl][+t.dataset.n]=t.value;persist();render();return}
    if(!k)return;const i=t.dataset.i;
    if(i!=null){cfg.p[+i][k]=t.type==='checkbox'?t.checked:t.value;if(k==='mom'&&t.checked)cfg.p[1-i].mom=false}
    else cfg[k]=t.type==='checkbox'?t.checked:k==='mehr'?Math.max(0,Math.min(5,Math.round(+t.value||0))):t.value;
    persist();if(t.type==='checkbox'||t.tagName==='SELECT'||k==='birth'||k==='mehr')render();else clearTimeout(bind.rt),bind.rt=setTimeout(render,400)};
  el.addEventListener('toggle',e=>{const d=e.target;if(d.dataset&&d.dataset.egtz!=null)tzOpen[+d.dataset.egtz]=d.open},true);
  el.addEventListener('input',onIn);el.addEventListener('change',onIn);
  el.addEventListener('click',e=>{if(e.target.id==='egMore'){showAll=!showAll;render()}
    if(e.target.id==='egClear'){const b=e.target;if(b.dataset.arm){cfg.plan=[Array(MON).fill(''),Array(MON).fill('')];persist();render()}else{b.dataset.arm='1';b.textContent='Wirklich leeren?';setTimeout(()=>{if(b.isConnected){delete b.dataset.arm;b.textContent='Plan leeren'}},4000)}}})}
async function start(){if(started)return;started=true;bind();
  try{db=await window.claude?.use?.('db')}catch(x){db=null}
  if(!db){try{cfg=norm(JSON.parse(localStorage.getItem('hh_elterngeld')||'null'))}catch(x){cfg=norm(null)}render();return}
  cfg=cfg||norm(null);
  db.collection('baby').onSnapshot(s=>{s.docs.forEach(d=>{if(d.id==='cfg'){const v=d.data()||{};if(/^\d{4}-\d{2}-\d{2}$/.test(v.et||''))et=v.et}});render()},()=>{});
  db.collection('elterngeld').onSnapshot(s=>{s.docs.forEach(d=>{if(d.id==='cfg'){const a=document.activeElement;if(a&&$('egBody').contains(a)&&saveT)return;cfg=norm(d.data())}});render()},()=>{});
  render()}
window.egRender=()=>{start();render()};
window.hhEg={netto,rate,amounts:p=>amounts({...P0(),...p})};
})();
