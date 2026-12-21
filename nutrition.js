/* McRösti-Planer: Lebensmittelgruppen, Wochenbilanz und Hinweise für die Schwangerschaft.
   Keine Nährwerte: Rezepte bekommen nur Gruppen anhand der Zutatennamen.
   Quellen der Regeln (Stand Dez. 2026):
   - Netzwerk Gesund ins Leben (BLE): Handlungsempfehlungen Schwangerschaft, Infografik Omega-3
   - Bundesinstitut für Risikobewertung (BfR): Risikobewertung Schwangere
   - gesund.bund.de (BMG): Ernährung in der Schwangerschaft
   - Deutsche Gesellschaft für Ernährung (DGE): Lebensmittelbezogene Empfehlungen 2024
   Ob die Hinweise aktiv sind, ergibt sich aus dem ET im Reiter Baby (gemeinsamer Speicher), nicht aus dem Code. */
(()=>{
  const low=s=>String(s||'').toLowerCase();
  const VEG=/vegan|ersatz|soja|pflanzlich|kokos|mandelmus|hafer(drink|milch)/;
  /* Gruppen: Test auf den einfachen Zutatennamen (z[0]) */
  const G={
    gemuese:{n:'Gemüse',t:n=>/aubergine|artischock|salat|rucola|grüne bohnen|brokkoli|blumenkohl|champignon|pilz|seitling|shiitake|steinpilz|erbsen|fenchel|gurke|karotte|möhre|kohl|wirsing|sauerkraut|kürbis|lauch|^mais$|paprika(schote)?$|^paprika|rote bete|sellerie|spinat|süßkartoffel|tomate|zucchini|zuckerschoten|sprossen|suppengrün|mangold|radieschen|spargel/.test(n)&&!/pulver|paste|mark|saft|sauce|soße|getrocknete|kichererbsen|ketchup|kerne|knoblauch|schnittlauch/.test(n)},
    obst:{n:'Obst',t:n=>/ananas|apfel(?!essig)|avocado|banane|beere|himbeer(?!marmelade)|johannisbeer|granatapfel|mango|nektarine|pfirsich|datteln|rosinen|birne|trauben|kirsche(?!ntomate)/.test(n)&&!/marmelade|saft/.test(n)},
    huelsen:{n:'Hülsenfrüchte',t:n=>/(kidney|schwarze|weiße|rote|wachtel|cannellini|borlotti|dicke) ?bohnen|kichererbsen(?!mehl)|linsen|edamame|hummus|lupine/.test(n)&&!/grüne bohnen|kochwasser/.test(n)},
    vollkorn:{n:'Vollkorn',t:n=>/vollkorn|haferflocken|naturreis/.test(n)},
    milch:{n:'Milchprodukte',t:n=>/(^|[^a-zäöü])milch$|^milch|joghurt|quark|käse|parmesan|pecorino|mozzarella|feta|ricotta|mascarpone|cheddar|paneer|sahne|schmand|cremefine|crème fraîche|skyr|kefir|buttermilch/.test(n)&&!VEG.test(n)&&!/milchreis/.test(n)},
    fisch:{n:'Fisch',t:n=>/fisch(?!sauce)|lachs|thunfisch|seeteufel|makrele|hering|sardine|forelle|kabeljau|seelachs|dorsch|scholle|heilbutt|barsch|seehecht/.test(n)&&!VEG.test(n)},
    fischfett:{n:'fettreicher Meeresfisch',t:n=>/lachs|makrele|hering|sardine/.test(n)&&!VEG.test(n)},
    fleisch:{n:'Fleisch & Wurst',t:n=>/speck|nduja|steak|rind|schwein|(^|[^a-zäöü])hack|wurst|salami|chorizo|schinken|lamm|kalb|hähnchen|hühnchen|hühner|pute|geflügel(?!brühe|fond)|(^|[^a-zäöü])ente/.test(n)&&!VEG.test(n)},
    ei:{n:'Eier',t:n=>/^(ei|eier)$|eigelb|eiweiß/.test(n)},
    nuss:{n:'Nüsse & Samen',t:n=>/nüsse|(?<!muskat)nuss(?!öl)|cashew|mandel(?!aroma|öl)|pinienkerne|sonnenblumenkerne|kürbiskerne|sesam(?!öl)|chiasamen|leinsamen|tahini|erdnuss(?!öl)/.test(n)}
  };
  const ingr=r=>(r&&Array.isArray(r.z)?r.z:[]).filter(z=>z&&z[5]!=='h');
  function groups(r){const out={};for(const z of ingr(r)){const n=low(z[0]);for(const k in G)if(G[k].t(n))(out[k]=out[k]||[]).push(z)}return out}
  /* Fleisch in Gramm pro Portion, nur aus Angaben in g/kg und nur bei Rezepten mit Portionszahl */
  function meatG(r){if(!r||r.serv===null||r.serv===undefined)return null;let g=0,unk=false;
    for(const z of groups(r).fleisch||[]){const u=low(z[2]);if(u==='g')g+=+z[1]||0;else if(u==='kg')g+=(+z[1]||0)*1000;else unk=true}return {g,unk}}

  /* Hinweise für die Schwangerschaft: lv 'meiden' oder 'prüfen'. Test auf Name und Originalzeile. */
  const SRC={gil:'Gesund ins Leben',bfr:'BfR',bund:'gesund.bund.de'};
  const W=[
    {id:'alkohol',lv:'meiden',re:/(^|[^a-zäöü])(rot|weiß|weis|rosé|reis|kirsch)?wein(?!stein|essig|blätter|trauben)|bier(?!hefe)|(^|[^a-z])rum([^a-zäöü]|$)|amaretto|likör|sherry|portwein|marsala|sake|mirin|schnaps|cognac|brandy|wodka|grappa|calvados|whisk/,t:'Enthält Alkohol. Schwangere sollen Alkohol meiden.',s:['gil','bfr']},
    {id:'leber',lv:'meiden',re:/leber(?!käse)/,t:'Leber: Das BfR rät Schwangeren, auf Leber aller Tierarten zu verzichten.',s:['bfr']},
    {id:'quecksilber',lv:'meiden',re:/seeteufel|heilbutt|(^|[^a-zäöü])barsch|seehecht/,t:'Seeteufel, Heilbutt, Barsch und Seehecht sollen Schwangere wegen Quecksilber meiden.',s:['bfr']},
    {id:'thunfisch',lv:'prüfen',re:/thunfisch/,t:'Thunfisch: Das BfR rät Schwangeren, den Verzehr einzuschränken.',s:['bfr']},
    {id:'rauch',lv:'prüfen',re:/räucherlachs|geräuchert(e|er|es)? ?(lachs|fisch|forelle|makrele|aal)|graved|stremel/,t:'Geräucherter Fisch kann Erreger enthalten. Fisch nur gut durchgegart essen.',s:['bund','gil']},
    {id:'rohwurst',lv:'prüfen',re:/salami|chorizo|nduja|mettwurst|parmaschinken|serrano|prosciutto|roher schinken|rohschinken|speck|pancetta|guanciale/,t:'Roh gereifte Wurst oder roher Schinken: nur gut durchgegart essen, keine rohen tierischen Lebensmittel.',s:['gil','bund']},
    {id:'kaese',lv:'prüfen',re:/camembert|(^|[^a-zäöü])brie|feta|roquefort|gorgonzola|ofenkäse|raclette|parmesan|pecorino|grana padano|bergkäse|gruyère|comté|büffelmozzarella|ziegenkäse|schafskäse/,t:'Käse: auf der Packung prüfen, dass er nicht aus Rohmilch ist (z. B. werden Parmesan und Pecorino häufig aus Rohmilch hergestellt). Rohmilchkäse meiden.',s:['bund']},
    {id:'ei',lv:'prüfen',re:/eigelb|mayonnaise|aioli|mascarpone.*ei|tiramisu/,t:'Eier nur essen, wenn Eigelb und Eiweiß durch Erhitzen fest sind. Speisen mit rohen Eiern meiden.',s:['gil','bund']},
    {id:'sprossen',lv:'prüfen',re:/sprossen/,t:'Rohe Sprossen meiden oder vor dem Essen ausreichend erhitzen.',s:['bfr']},
    {id:'algen',lv:'prüfen',re:/kombu|nori|wakame|meeresalge|(^|[^a-zäöü])alge/,t:'Meeresalgen meiden, ihr Jodgehalt kann sehr hoch sein.',s:['gil','bund']},
    {id:'koffein',lv:'prüfen',re:/kaffee|espresso|matcha/,t:'Koffein nur in Maßen. Bis 200 mg am Tag gelten als unbedenklich.',s:['bund','bfr']},
    {id:'mohn',lv:'prüfen',re:/(^|[^a-zäöü])mohn/,t:'Mohn: große Mengen (z. B. Mohnkuchen) meiden.',s:['bund']},
    {id:'lakritz',lv:'prüfen',re:/lakritz|süßholz/,t:'Lakritz: auf regelmäßig größere Mengen verzichten.',s:['bund']}
  ];
  function warns(r){const out=[];const seen=new Set();
    for(const z of ingr(r)){const txt=low(z[0])+' | '+low(z[4]);if(VEG.test(low(z[0]))&&!/wein|kaffee|alge|kombu|sprossen/.test(txt))continue;
      for(const w of W)if(!seen.has(w.id)&&w.re.test(txt)){seen.add(w.id);out.push({...w,z:z[0]})}}
    return out}
  const bad=r=>warns(r).some(w=>w.lv==='meiden');

  /* Schwangerschaft aktiv, wenn im Reiter Baby ein ET gesetzt ist und er nicht länger als 2 Wochen zurückliegt */
  let et='';const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
  function preg(){if(!/^\d{4}-\d{2}-\d{2}$/.test(et))return false;const e=new Date(et+'T12:00:00');e.setDate(e.getDate()+14);const t=new Date(today()+'T12:00:00');
    const start=new Date(et+'T12:00:00');start.setDate(start.getDate()-280);return t>=start&&t<=e}
  (async()=>{let db=null;for(let i=0;i<40&&!db;i++){try{db=await window.claude?.use?.('db')}catch(x){}if(!db)await new Promise(r=>setTimeout(r,500))}
    if(!db||!db.doc)return;try{db.doc('baby/cfg').onSnapshot(s=>{const v=s&&s.data?s.data():null;const n=v&&v.et?String(v.et):'';if(n!==et){et=n;window.hhRerender&&window.hhRerender()}},()=>{})}catch(x){}})();

  const SRCTXT='Quellen: Netzwerk Gesund ins Leben, Bundesinstitut für Risikobewertung (BfR), gesund.bund.de, Deutsche Gesellschaft für Ernährung (DGE). Die Hinweise ersetzen keine Beratung durch Ärztin, Arzt oder Hebamme.';
  window.hhNut={G,groups,warns,bad,meatG,preg,SRC,SRCTXT};
})();
