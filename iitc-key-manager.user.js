// ==UserScript==
// @id             iitc-plugin-key-manager@emgeka
// @name           IITC plugin: Key Manager
// @namespace      https://github.com/emgeka/iitc-key-manager
// @author         emgeka
// @category       Misc
// @version        0.1.0.015
// @updateURL      https://raw.githubusercontent.com/emgeka/iitc-key-manager-updates/main/iitc-key-manager.user.js
// @downloadURL    https://raw.githubusercontent.com/emgeka/iitc-key-manager-updates/main/iitc-key-manager.user.js
// @description    Key Manager 0.1.0-beta.15 – Portalschlüssel verwalten und Bestände austauschen
// @match          https://intel.ingress.com/*
// @match          https://intel-x.ingress.com/*
// @grant          none
// ==/UserScript==
function wrapper(info) {
  'use strict';
  const w = window;
  if (!w.plugin) w.plugin = function () {};
  const installed=info.script.version;
  const activeChannel=info.channel;
  const native=!!info.mobileFile || typeof w.app?.getVersionCode==='function' ||
    typeof w.app?.reloadIITC==='function' || /IITC-Mobile\//i.test(w.navigator?.userAgent || '');
  const identity=installed+(info.fileName?' · '+info.fileName:'');
  function warnDuplicate(detail) {
    if(w.__kmDuplicateNotice) return;
    w.__kmDuplicateNotice='Key Manager wurde mehrfach geladen. '+detail+
      ' Bitte in IITC unter Plugins nur eine Kopie aktivieren und IITC neu laden.';
    w.plugin.keyManager?.showDuplicate?.();
    w.alert?.(w.__kmDuplicateNotice);
  }
  if(w.plugin.keyManager || w.__kmRegistered) {
    warnDuplicate('Übersprungen: '+identity+'.');
    return;
  }
  w.__kmRegistered=true;
  let initialized=false;
  function setup() {
    if(initialized) return;
    initialized=true;
    if(w.plugin.keyManager) {
      warnDuplicate('Übersprungen: '+identity+'.');
      return;
    }
    const feed = 'https://raw.githubusercontent.com/emgeka/iitc-key-manager-updates/main/';
    const channels = {
      stable: {name:'Stable',url:feed+'stable/iitc-key-manager.user.js'},
      beta: {name:'Beta',url:feed+'iitc-key-manager.user.js'}
    };
    const prefix = 'emgeka.keyManager.v1.';
    const stepJournal=prefix+'lastStep';
    let displayed=null, stepping=false;
    const journal = prefix + 'undo';
    const valid = g => typeof g === 'string' && /^[a-zA-Z0-9._:-]+$/.test(g) &&
      !(g in Object.prototype) && !['keys','prototype'].includes(g);
    const quantity = n => Number.isSafeInteger(n) && n >= 0;
    const keys = () => w.plugin.keys?.keys && typeof w.plugin.keys.keys === 'object' &&
      !Array.isArray(w.plugin.keys.keys) ? w.plugin.keys : null;
    const writable = () => typeof keys()?.addKey === 'function';
    function count(g) {
      const k = keys();
      if (!k || !valid(g)) return null;
      const n = k.keys[g];
      return n === undefined ? 0 : quantity(n) ? n : null;
    }
    function read(key, fallback) {
      try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
    }
    const names = new Map(Object.entries(read(prefix+'names', {})));
    let dirty=false, cacheError=false;
    const clean=(g,t)=>typeof t==='string' && t.trim()!==g ? t.trim() : '';
    function cached(g) {
      try { return clean(g,w.portalDetail?.get?.(g)?.title); }
      catch { return ''; }
    }
    const title=g=>clean(g,w.portals?.[g]?.options?.data?.title) || cached(g) || clean(g,names.get(g));
    function remember(g,t) {
      const name=clean(g,t);
      if(!valid(g) || !name || names.get(g)===name) return;
      names.set(g,name); dirty=true;
    }
    function flushNames() {
      if(!dirty) return;
      try {
        localStorage.setItem(prefix+'names',JSON.stringify(Object.fromEntries(names)));
        dirty=false; cacheError=false;
      } catch { cacheError=true; }
    }
    function collect() {
      const bm=w.plugin.bookmarks;
      for(const folders of [bm?.currentProject?.portals,bm?.bkmrksObj?.portals]) {
        for(const folder of Object.values(folders || {})) {
          for(const item of Object.values(folder?.bkmrk || {})) {
            if(count(item?.guid)>0 && !names.has(item.guid)) remember(item.guid,item.label);
          }
        }
      }
      for(const g of Object.keys(keys()?.keys || {})) if(count(g)>0) remember(g,title(g));
      flushNames();
    }
    const lookupAllowed=g=>/^[0-9a-f]{32}\.[0-9a-f]{1,4}$/i.test(g);
    async function lookup() {
      if(busy || typeof w.portalDetail?.request!=='function') return;
      refresh();
      const missing=missingRows.filter(r=>lookupAllowed(r.guid));
      if(!missing.length || !confirm('Bis zu '+missing.length+' Portaldetails nacheinander über IITC bei Intel abrufen? Nur Namen werden lokal gespeichert.')) return;
      lock(true);
      let loaded=0, failed=0, consecutive=0;
      try {
        for(const {guid:g} of missing) {
          if(stop || consecutive>=3) break;
          if(title(g) || (section==='stock' && !(count(g)>0))) continue;
          msg('Namen laden · '+(loaded+failed+1)+' / '+missing.length);
          let timeout;
          try {
            const result=await Promise.race([Promise.resolve(w.portalDetail.request(g)),
              new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('timeout')),20000);})]);
            const t=clean(g,result?.title) || title(g);
            if(!t) throw Error('Kein Name');
            remember(g,t); flushNames(); loaded++; consecutive=0;
          } catch(e) { failed++; consecutive=e?.message==='timeout'?3:consecutive+1; }
          finally { clearTimeout(timeout); }
          if(loaded+failed<missing.length && consecutive<3)
            for(let i=0;i<20 && !stop;i++) await new Promise(resolve=>setTimeout(resolve,100));
        }
      } finally {
        lock(false); refresh();
        msg((stop?'Abgebrochen. ':consecutive>=3?'Abruf gestoppt. ':'')+loaded+' Namen geladen · '+failed+' fehlgeschlagen');
      }
    }
    const confirmed = () => {
      const a = read('emgeka.droneNavigator.v1.confirmedKeys', []);
      return new Set(Array.isArray(a) ? a.filter(valid) : []);
    };
    const pause = () => new Promise(resolve => setTimeout(resolve, 10));
    let busy = false, stop = false, preview = [], stock = [], section = 'stock', page = 0;
    const box = document.createElement('dialog');
    box.id = 'ekm';
    box.lang = 'de';
    box.setAttribute('aria-label','Key Manager');
    const displayVersion=activeChannel==='beta'
      ? installed.split('.').slice(0,3).join('.')+'-beta.'+Number(installed.split('.').pop()) : installed;
    box.innerHTML = `
      <style>
      #ekm{position:fixed;inset:0;margin:auto;padding:0;width:min(540px,96vw);max-width:96vw;
        max-height:90vh;max-height:90dvh;overflow:auto;background:#0a202b;color:#effafa;
        border:1px solid #337786;border-radius:12px;font:15px/1.45 system-ui;text-align:left;color-scheme:dark}
      #ekm{z-index:10001;box-sizing:border-box;max-width:100vw;max-height:100dvh;overflow:hidden}
      #ekm[open]{display:flex;flex-direction:column}
      #ekm main{min-height:0;flex:1;overflow:auto;overscroll-behavior:contain}
      #ekm header,#ekm footer{flex:none}
      #ekm #kmDrag,#ekm .grip{touch-action:none;user-select:none;-webkit-user-select:none}
      #ekm header.titlebar{display:flex;align-items:center;gap:6px;padding:7px 10px;background:#10293d;color:#62e8f4;font:700 13px/1.4 system-ui,sans-serif;user-select:none;touch-action:none}
      #ekm #kmDrag{cursor:grab;display:flex;align-items:center;align-self:stretch;gap:6px;flex:1;min-width:0}
      #ekm #kmDrag:active{cursor:grabbing}
      #ekm #kmDrag .caption{display:flex;flex-wrap:wrap;align-items:center;flex:1;min-width:0;gap:0 6px}
      #ekm #kmDrag small{font-size:11px;color:#afd1dd;margin-left:auto}
      #ekm header.titlebar button{flex:none;width:34px;min-width:0;min-height:34px;margin:0;padding:6px;font:inherit;color:inherit;background:#153348;border:1px solid #336079;border-radius:6px;touch-action:manipulation}
      #ekm header.titlebar button:hover{border-color:#5ce8ff;color:#62e8f4;background:#153348}
      @media(max-width:600px){#ekm header.titlebar{padding:5px 8px} #ekm header.titlebar button{min-height:38px}}
      #ekm .grip{position:absolute;bottom:0;right:0;cursor:nwse-resize;width:44px;height:44px;display:grid;place-items:end;padding:7px;color:#74e9d7;z-index:3}
      #ekm .grip::after{content:"";width:21px;height:21px;background:repeating-linear-gradient(135deg,transparent 0 3px,currentColor 3px 5px);clip-path:polygon(100% 0,100% 100%,0 100%)}
      #ekm #kmWest{left:0;right:auto;transform:scaleX(-1);cursor:nesw-resize}
      #ekm .grip:focus-visible,#ekm #kmDrag:focus-visible{outline:2px solid #74e9d7;outline-offset:-3px}
      #ekm footer{padding-inline:45px!important;min-height:44px;max-height:36%;overflow:auto}
      #ekm.folded main,#ekm.folded footer,#ekm.short #kmSync{display:none}
      #ekm select{font:inherit;color:inherit;background:#143947;padding:7px;min-height:42px;max-width:100%;border:1px solid #417281;border-radius:7px}
      #ekm .toolbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px}
      #ekm .line.tabs{gap:4px}
      #ekm .tabs button{flex:1;white-space:nowrap;padding:6px 3px;font-size:14px}
      #ekm .tabs button.active{font-weight:650}
      #ekm .row small{font-variant-numeric:tabular-nums}
      #ekm.compact footer{padding-top:3px;padding-bottom:3px}
      #ekm.compact #kmSync{display:none}
      #ekm *{box-sizing:border-box;overflow-wrap:anywhere}
      #ekm header,#ekm footer{position:sticky;z-index:1;background:#103341;padding:9px 13px}
      #ekm header{top:0} #ekm footer{bottom:0}
      #ekm main{padding:10px 13px}
      #ekm .line{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
      #ekm b,#ekm .grow{flex:1;min-width:80px}
      #ekm button,#ekm input,#ekm textarea,#ekm .file{
        font:inherit;font-weight:500;min-height:42px;border:1px solid #417281;border-radius:7px;
        padding:8px;color:#edffff;background:#143947;max-width:100%;margin:2px 0;cursor:pointer}
      #ekm input,#ekm textarea{background:#061a24;width:100%;cursor:text;font-size:16px}
      #ekm input[type=checkbox]{width:21px;min-height:21px;accent-color:#51e6ce;cursor:pointer}
      #ekm button:disabled{opacity:.45;cursor:default}
      #ekm .active,#ekm #kmApply,#ekm button:enabled:hover{background:#65e8cf;color:#00242c}
      #ekm small{display:block;color:#a6c9d1;font-size:13px}
      #ekm .step{display:flex;align-items:center;gap:3px;max-width:100%}
      #ekm .step button{width:44px;height:44px;padding:0;font:600 23px/1 system-ui;touch-action:manipulation;user-select:none}
      #ekm .step span{font:600 18px system-ui;font-variant-numeric:tabular-nums;min-width:4ch;text-align:center}
      #ekm .step .trash{margin-left:5px;background:transparent;border-color:transparent;color:#ffaba3}
      #ekm .step .trash svg{display:block;margin:auto;pointer-events:none}
      #ekm #kmRemoveDialog{position:fixed;inset:0;margin:auto;padding:18px;width:min(360px,92vw);color:#effafa;background:#103341;border:1px solid #417281;border-radius:12px}
      #kmRemoveDialog::backdrop{background:#00131cbb}
      #ekm #kmRemoveYes{background:#ffaba3;color:#421811}
      #ekm .visit{color:#70edda;margin-top:3px}
      #ekm .row{padding:9px 0;border-bottom:1px solid #29505d}
      #ekm .warn{color:#ffd090} #ekm [hidden]{display:none!important}
      #ekmLaunch{width:36px;height:36px;border-radius:5px;background:#10293d;color:#62e8f4;border:1px solid #336079;cursor:pointer;font:bold 13px system-ui}
      #ekmLaunch[aria-pressed=true]{background:#62e8f4;color:#091828}
      </style>
      <dialog id="kmRemoveDialog" aria-labelledby="kmRemoveTitle" aria-describedby="kmRemoveText">
        <b id="kmRemoveTitle"></b><p id="kmRemoveText"></p>
        <div class="line"><button class="grow" id="kmRemoveNo" autofocus>Abbrechen</button>
        <button class="grow" id="kmRemoveYes">Entfernen</button></div>
      </dialog>
      <header class="titlebar">
        <div id="kmDrag" tabindex="0" title="Fenster verschieben · Ziehen oder Pfeiltasten"><span aria-hidden="true">⠿</span><span class="caption">Key Manager <small>${displayVersion}</small></span></div>
        <button id="kmReset" title="Position und Größe zurücksetzen" aria-label="Position und Größe zurücksetzen">↺</button>
        <button id="kmFold" aria-expanded="true" aria-controls="kmBody" title="Einklappen" aria-label="Einklappen">−</button>
        <button id="kmClose" title="Schließen" aria-label="Schließen">×</button>
      </header>
      <main id="kmBody">
      <button id="kmUpdates" aria-expanded="false" aria-controls="kmChannels">Updates ▾</button>
      <div class="warn" id="kmDuplicate" role="alert" hidden></div>
      <section id="kmChannels" hidden class="row" aria-label="Update-Kanal">
        <b>Update-Kanal</b>
        <div class="line"><button class="grow" id="kmStable">Stable</button><button class="grow" id="kmBeta">Beta</button></div>
        <small>Stable enthält freigegebene Versionen. Beta bringt neue Funktionen zum Testen.</small>
        <p id="kmInstalled"></p>
        <small id="kmFileName" hidden></small>
        <div id="kmAfter" role="status" hidden></div>
        <div id="kmNative" hidden>
          <p>IITC Mobile aktualisiert die vorhandene Plugindatei im eingestellten Prüfintervall.</p>
          <details><summary>Jetzt aktualisieren</summary>
            <p>Einstellungen → Erweiterte Einstellungen → Updates für Benutzerplugins → Pluginupdate erzwingen</p>
            <small>Prüft alle aktivierten Benutzerplugins. Nach „Erweiterung aktualisiert“ IITC neu laden. Erneutes Hinzufügen per URL oder Datei kann Kopien anlegen.</small>
          </details>
          <button id="kmReload" hidden>IITC neu laden</button>
        </div>
        <button id="kmCheck">Jetzt nach Updates suchen</button>
        <p id="kmChannelStatus" role="status"></p>
        <div id="kmInstall" hidden>
          <div class="line"><a id="kmLink" target="_blank" rel="noopener noreferrer" style="color:#65e8cf;padding:10px 0">Skript öffnen ↗</a>
          <button id="kmCopyLink">URL kopieren</button></div>
          <input readonly hidden id="kmAddress" aria-label="Installationsadresse">
          <small>Falls IITC nicht öffnet, die URL in der Pluginverwaltung installieren. Vorhandenes Plugin ersetzen und Karte neu laden.</small>
        </div>
      </section>
      <div id="kmTotal"></div>
      <div class="line tabs"><button id="kmStock">Bestand</button><button id="kmPortals">Portale</button><button id="kmDrone" hidden>Drohne</button><button id="kmEdit">Import</button></div>

      <div id="kmBackups"><div id="kmRecovery" class="warn"></div><button id="kmUndo">Letzte Übernahme zurücknehmen</button></div>
      <div id="kmSource" hidden>
      <div class="row"><button id="kmSelected">Markiertes Portal</button>
      <input id="kmGuid" placeholder="Portal-GUID" aria-label="Portal-GUID">
      <div class="line"><input class="grow" id="kmCount" inputmode="numeric" placeholder="Zielmenge" aria-label="Zielmenge">
      <button id="kmManual">Prüfen</button></div></div>
      <div class="row"><textarea id="kmText" rows="3" placeholder="JSON hier einfügen" aria-label="JSON"></textarea>
      <div class="line"><label class="file">Datei öffnen<input hidden id="kmFile" type="file" accept=".json,application/json"></label>
      <button id="kmParse">Text prüfen</button></div></div>
      <div id="kmMeta"></div>
      <label class="line"><input id="kmHide" type="checkbox" checked>Unveränderte ausblenden</label>
      <button id="kmAll">Eindeutige Zugänge auswählen</button> <button id="kmNone">Auswahl aufheben</button></div>
      <div id="kmInventory">
      <div id="kmVisitOptions" hidden><label class="line"><input id="kmVisits" type="checkbox">Drohnenstatus pro Portal anzeigen</label></div>
      <div id="kmFilters" hidden>
        <div class="toolbar">
          <select id="kmOrigin" aria-label="Portalquelle und Name"><option value="all">Alle bekannten Portale</option><option value="saved">Im Namensspeicher</option><option value="map">Auf der Karte geladen</option><option value="unnamed">Ohne Namen</option></select>
          <select id="kmScope" aria-label="Schlüssel filtern"><option value="all">Alle Bestände</option><option value="with">Mit Schlüssel</option><option value="without">Ohne Schlüssel</option></select>
          <select id="kmSort" aria-label="Portale sortieren"><option value="name">Name A–Z</option><option id="kmRecent" value="recent">Letzte Landung</option><option id="kmFrequent" value="frequent">Meiste Landungen</option><option value="keys">Meiste Schlüssel</option></select>
        </div>
        <small id="kmVisitSummary"></small>
      </div>
      <input id="kmSearch" type="search" placeholder="Portalname oder GUID" aria-label="Suche">
      <small id="kmMissing"></small><button id="kmLoad">Fehlende Namen laden</button>
      <div id="kmExports"><button id="kmExport">JSON exportieren</button> <button id="kmCopy">JSON anzeigen</button></div></div>
      <div id="kmRows"></div>
      <div class="line"><button id="kmPrev">Zurück</button><span id="kmPage" class="grow"></span><button id="kmNext">Weiter</button></div>
      </main>
      <footer><small id="kmSync">Aktiver IITC Sync kann Änderungen und Rücknahmen an andere Geräte weitergeben.</small>
      <div id="kmMsg" role="status" class="warn"></div>
      <button id="kmStepUndo" hidden>Letzten Tipp zurücknehmen</button><button id="kmApply">Auswahl übernehmen</button><button id="kmCancel" hidden>Abbrechen</button></footer>
      <span class="grip" id="kmWest" tabindex="0" role="group" title="Größe ändern" aria-label="Größe links mit Pfeiltasten ändern"></span>
      <span class="grip" id="kmResize" tabindex="0" role="group" title="Größe ändern" aria-label="Größe rechts mit Pfeiltasten ändern"></span>`;
    for(const event of ['pointerdown','mousedown','touchstart','click','dblclick','wheel'])
      box.addEventListener?.(event,e=>e.stopPropagation());
    document.body.append(box);
    const el = id => box.querySelector('#km'+id);
    const msg = t => el('Msg').textContent = t;
    const body=el('Body'), frameKey=prefix+'window';
    const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
    const validFrame=r=>r && ['x','y','width','height'].every(k=>Number.isFinite(r[k])) && r.width>0 && r.height>0;
    let frame=read(frameKey,null), gesture=null, folded=false;
    if(!validFrame(frame)) frame=null;
    function area() {
      const vp=w.visualViewport;
      return {width:vp?.width||w.innerWidth,height:vp?.height||w.innerHeight,
        left:vp?.offsetLeft||0,top:vp?.offsetTop||0};
    }
    // Fit a temporary rectangle. Only an explicit user gesture changes the preference.
    function fitFrame(rect) {
      const {width,height,left,top}=area();
      if(!width || !height) return;
      const a=clamp(rect?.width??Math.min(540,width-12),300,width);
      const full=clamp(rect?.height??Math.min(750,height-24),300,height);
      box.style.width=a+'px';
      const b=folded?Math.min((box.querySelector('header').offsetHeight||50)+2,height):full;
      const x=clamp(rect?.x??(width-a)/2,0,width-a);
      const y=clamp(rect?.y??(height-full)/2,0,height-b);
      Object.assign(box.style,{margin:'0',inset:'auto',left:(x+left)+'px',top:(y+top)+'px',width:a+'px',height:b+'px'});
      box.classList.toggle('compact',b<460);

      box.classList.toggle('short',!folded && b<280);
      return {x,y,width:a,height:full};
    }
    function saveFrame() {
      try {localStorage.setItem(frameKey,JSON.stringify(frame));} catch {}
    }
    function setFold(value) {
      gesture=null;
      folded=value;
      box.classList.toggle('folded',value);
      el('Resize').hidden=el('West').hidden=value;
      const btn=el('Fold');
      btn.textContent=value?'+':'−';
      btn.title=value?'Aufklappen':'Einklappen';
      btn.setAttribute('aria-label',btn.title);
      btn.setAttribute('aria-expanded',String(!value));
      fitFrame(frame);
    }
    function adjust(id,r,dx,dy) {
      const {width,height}=area();
      if(id==='Drag') {
        const pos=fitFrame({...r,x:r.x+dx,y:r.y+dy});
        frame={...pos,width:frame?.width??r.width,height:frame?.height??r.height};
        return;
      }
      const west=id==='West', right=r.x+r.width;
      const a=clamp(r.width+(west?-dx:dx),300,west?right:width-r.x);
      const b=clamp(r.height+dy,300,height-r.y);
      const pos=fitFrame({x:west?right-a:r.x,y:r.y,width:a,height:b});
      frame={...pos,width:dx?a:(frame?.width??a),height:dy?b:(frame?.height??b)};
    }
    for(const id of ['Drag','Resize','West']) {
      const handle=el(id);
      handle.onpointerdown=e=>{
        if(e.button!==0 || gesture || !e.isPrimary || (folded && id!=='Drag')) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        gesture={id:e.pointerId,x:e.clientX,y:e.clientY,start:fitFrame(frame),original:frame};
      };
      handle.onpointermove=e=>{
        if(!gesture || gesture.id!==e.pointerId) return;
        adjust(id,gesture.start,e.clientX-gesture.x,e.clientY-gesture.y);
      };
      handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=e=>{
        if(gesture?.id!==e.pointerId) return;
        if(e.type==='pointercancel') {frame=gesture.original;fitFrame(frame);}
        else saveFrame();
        gesture=null;
      };
      handle.onkeydown=e=>{
        if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        const n=e.shiftKey?1:10;
        adjust(id,fitFrame(frame),e.key==='ArrowLeft'?-n:e.key==='ArrowRight'?n:0,
          e.key==='ArrowUp'?-n:e.key==='ArrowDown'?n:0);
        saveFrame();
      };
    }
    el('Fold').onclick=()=>setFold(!folded);
    el('Reset').onclick=()=>{gesture=null;frame=null;setFold(false);saveFrame();};
    function fitVisible() {
      if(!box.open) return;
      if(gesture) {frame=gesture.original;gesture=null;}
      fitFrame(frame);
    }
    w.addEventListener?.('resize',fitVisible);
    w.visualViewport?.addEventListener('resize',fitVisible);
    w.visualViewport?.addEventListener('scroll',fitVisible);
    box.onkeydown=e=>{if(e.key==='Escape' && !busy && !removeDialog.open) hide();};
    function backup(key=journal) {
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      const j = JSON.parse(raw);
      const seen = new Set();
      if (!j || !Array.isArray(j.rows) || !['running','done','stopped','undo'].includes(j.state) ||
        !j.rows.every(r => valid(r.g) && !seen.has(r.g) && seen.add(r.g) &&
          quantity(r.from) && quantity(r.to) && ['new','pending','ok','back'].includes(r.status)))
        throw Error('Sicherung beschädigt');
      return j;
    }
    function save(j,key=journal) {
      const data = JSON.stringify(j);
      localStorage.setItem(key,data);
      if (localStorage.getItem(key)!==data) throw Error('Sicherung fehlgeschlagen');
    }
    function recovery() {
      el('Undo').hidden = true;
      try {
        const j = backup();
        const open = j?.rows.filter(r=>['ok','pending'].includes(r.status)) || [];
        el('Recovery').textContent = !open.length ? '' :
          (j.state==='done'?'':'Unterbrochener Vorgang · ') + open.length+' Einträge zur Rücknahme verfügbar.';
        el('Undo').hidden = !open.length;
        el('Undo').disabled = !writable();
        return true;
      } catch {
        el('Recovery').textContent = 'Sicherung nicht lesbar. Schreiben gesperrt.';
        return false;
      }
    }
    function stepUndoState() {
      const btn=el('StepUndo');
      btn.hidden=section!=='stock' || busy;
      try {
        const saved=backup(stepJournal), last=saved?.rows[0];
        btn.textContent=saved?.removed && last?.status!=='back'?'Entfernen rückgängig machen':'Letzten Tipp zurücknehmen';
        btn.disabled=!writable() || !last || last.status==='back' || count(last.g)!==last.to;
      } catch { btn.disabled=true; }
    }
    function refresh() {
      if(!stepping) collect();
      stock = [];
      let sum = 0n, invalid = 0;
      for (const g of Object.keys(keys()?.keys || {})) {
        const n = count(g);
        if (n===null) invalid++;
        else if (n>0) { stock.push({guid:g,title:title(g),count:n}); sum += BigInt(n); }
      }
      el('Total').textContent = keys() ? stock.length+' Portale · '+sum+' Schlüssel'+
        (invalid?' · '+invalid+' ungültig':'')+(writable()?'':' · nur Lesen') :
        'IITC Keys fehlt. Nur Vorschau möglich.';
      el('Copy').disabled = el('Export').disabled = !keys() || invalid>0;
      recovery();
      stepUndoState();
      if(!stepping) render();
    }
    function choose(mode) {
      if(!el('Channels').hidden) showChannels(false);
      if(section!==mode) el('Search').value='';
      if(mode!==section && (mode==='drone' || mode==='portals')) {
        el('Scope').value='all'; el('Origin').value='all'; el('Sort').value='name';
      }
      displayed=null; section=mode; page=0; body.scrollTop=0; msg(''); refresh();
    }
    function invalidate() {
      if (!preview.length || busy) return;
      preview=[]; page=0; el('Meta').textContent='';
      render(); msg('Eingabe geändert. Bitte erneut prüfen.');
    }
    function edit(g) {
      invalidate();
      choose('edit');
      el('Guid').value=g;
      el('Count').value=count(g)??'';
      el('Count').focus(); el('Count').select();
    }
    function selection() {
      const n = preview.filter(r=>r.selected).length;
      el('Apply').textContent = n+' Änderungen übernehmen';
      el('Apply').disabled = busy || !n || !writable() || !recovery();
    }
    // Navigator owns visit state. The v1 adapter only discovers candidate identities.
    let missingRows=[];
    const byName=new Intl.Collator('de',{numeric:true,sensitivity:'base'});
    function visit(nav,g) {
      try {
        const stats=nav.getVisitStats?.(g);
        const n=quantity(stats?.confirmedCount)?stats.confirmedCount:0;
        if(!n) {
          const seen=stats?.visited ?? nav.hasVisited?.(g);
          if(seen!==true) return seen===false?null:undefined;
        }
        const time=n?Date.parse(stats.lastConfirmedAt):NaN;
        return {n,time:Number.isFinite(time)?time:0,text:n?'Drohne · '+n+'× bestätigt':'Drohne · besucht'};
      } catch { return undefined; }
    }
    function portalRows(nav,drone) {
      const ids=new Map();
      function add(g,t='') {
        if(!valid(g)) return;
        const name=clean(g,t);
        if(!ids.has(g) || (!ids.get(g) && name)) ids.set(g,name);
      }
      const manual=read('emgeka.droneNavigator.v1.manualVisits',[]);
      if(Array.isArray(manual)) for(const item of manual) if(Array.isArray(item)) add(item[0]);
      for(const r of Object.values(read('emgeka.droneNavigator.v1.jumps',{}))) {
        if(!drone && r?.from) {
          const t=clean(r.from.id,r.from.name);
          add(r.from.id,/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(t)?'':t);
        }
        if(!drone || r?.result==='Erfolgreich') {
          const t=clean(r?.to?.id,r?.to?.name);
          add(r?.to?.id,/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(t)?'':t);
        }
      }
      for(const [g,item] of Object.entries(w.plugin.dh_visits?.droneVisited || {})) if(item?.visited===true) add(g);
      if(!drone) for(const g of confirmed()) add(g);
      for(const g of names.keys()) add(g);
      for(const g of Object.keys(keys()?.keys || {})) add(g);
      for(const g of Object.keys(w.portals || {})) add(g);
      const bm=w.plugin.bookmarks;
      for(const folders of [bm?.currentProject?.portals,bm?.bkmrksObj?.portals]) {
        for(const folder of Object.values(folders || {})) {
          for(const item of Object.values(folder?.bkmrk || {})) add(item?.guid,item?.label);
        }
      }
      const found=[];
      for(const [guid,hint] of ids) {
        const data=nav?visit(nav,guid):null;
        if(drone && !data) continue;
        const t=title(guid)||hint;
        if(drone && t) remember(guid,t);
        found.push({guid,title:t,count:count(guid),reference:true,data});
      }
      flushNames();
      const scope=el('Scope').value, order=el('Sort').value;
      const origin=el('Origin').value;
      const withKeys=found.filter(r=>r.count>0).length;
      const visited=found.filter(r=>r.data).length;
      el('VisitSummary').textContent=found.length+(drone?' besuchte Portale':' bekannte Portale')+
        (nav && !drone?' · '+visited+' mit Drohnenbesuch':'')+
        (keys()?' · '+withKeys+' mit Schlüssel':' · Schlüsselbestand unbekannt');
      el('Scope').disabled=!keys();
      if(!keys()) el('Scope').value='all';
      const filtered=found.filter(r=>{
        if(!drone) {
          if(origin==='saved' && !clean(r.guid,names.get(r.guid))) return false;
          if(origin==='map' && !w.portals?.[r.guid]) return false;
          if(origin==='unnamed' && r.title) return false;
        }
        return !keys() || (scope==='with'?r.count>0:scope==='without'?r.count===0:true);
      });
      return filtered.sort((a,b)=>{
        const d=order==='recent'?(b.data?.time||0)-(a.data?.time||0):
          order==='frequent'?(b.data?.n||0)-(a.data?.n||0):
          order==='keys'?(b.count??-1)-(a.count??-1):0;
        return d || Number(!a.title)-Number(!b.title) || byName.compare(a.title,b.title) || a.guid.localeCompare(b.guid);
      });
    }
    const visitPrefs=read(prefix+'visitDisplay',null);
    el('Visits').checked=visitPrefs?.show===true;
    el('Visits').onchange=()=>{
      try { localStorage.setItem(prefix+'visitDisplay',JSON.stringify({show:el('Visits').checked})); } catch {}
      render();
    };
    el('Origin').onchange=el('Scope').onchange=el('Sort').onchange=()=>{page=0;render();};
    // Navigator 16 dispatches its event just before persisting a new jump.
    w.addEventListener?.('droneNavigator:visitsChanged',()=>Promise.resolve().then(()=>{
      if(box.open && section!=='edit' && !busy) render();
    }));
    function render() {
      const nav=w.plugin?.droneNavigator;
      const available=typeof nav?.getVisitStats==='function' || typeof nav?.hasVisited==='function';
      if(section==='drone' && !available) section='stock';
      const list=section!=='edit', drone=section==='drone';
      const portals=section==='portals', catalog=portals || drone;
      const visits=list && available && (catalog || el('Visits').checked);
      el('Portals').classList.toggle('active',portals);
      el('Origin').hidden=!portals;
      el('Total').hidden=catalog;
      el('Recent').hidden=el('Frequent').hidden=!available;
      if(!available && ['recent','frequent'].includes(el('Sort').value)) el('Sort').value='name';
      el('Drone').hidden=!available;
      el('Drone').classList.toggle('active',drone);
      el('VisitOptions').hidden=!available || catalog;
      el('Filters').hidden=!catalog;
      el('Exports').hidden=el('Backups').hidden=el('Sync').hidden=catalog;
      el('Source').hidden=list; el('Inventory').hidden=!list; el('Apply').hidden=list;
      el('Stock').classList.toggle('active',section==='stock'); el('Edit').classList.toggle('active',!list);
      const query=el('Search').value.trim().toLowerCase();
      // Keep locally zeroed rows at their original positions until the view changes.
      if(list && !catalog) {
        const latest=new Map(stock.map(r=>[r.guid,r]));
        const keep=[];
        for(const old of displayed || []) {
          const fresh=latest.get(old.guid);
          if(fresh) { keep.push(fresh); latest.delete(old.guid); }
          else if(old.count===0 && count(old.guid)===0) keep.push(old);
        }
        displayed=keep.concat([...latest.values()]);
      }
      stepUndoState();
      const view=catalog?portalRows(available?nav:null,drone):displayed;
      const rows=list ? view.filter(r=>(r.guid+' '+r.title).toLowerCase().includes(query)) :
        preview.filter(r=>!el('Hide').checked || !r.same);
      missingRows=list?rows.filter(r=>!r.title):[];
      const missing=missingRows;
      el('Load').hidden=!missing.length;
      el('Load').disabled=typeof w.portalDetail?.request!=='function' || !missing.some(r=>lookupAllowed(r.guid));
      el('Missing').textContent=(missing.length?(missing.length===1?'Ein Portalname fehlt. ':missing.length+' Portalnamen fehlen. ')+(el('Load').disabled?'Kein Abruf möglich. ':''):'')+
        (cacheError?'Namensspeicher voll. Neue Namen nur in dieser Sitzung.':'');
      const pages=Math.max(1,Math.ceil(rows.length/30));
      page=Math.min(page,pages-1);
      el('Prev').disabled=!page; el('Next').disabled=page===pages-1;
      el('Page').textContent=rows.length+' Treffer · '+(page+1)+'/'+pages;
      const root=el('Rows'); root.replaceChildren();
      if(catalog && !rows.length) {
        const empty=document.createElement('p');
        empty.textContent=portals?'Keine Portale für diese Auswahl.':query || el('Scope').value==='with' || el('Scope').value==='without'?
          'Keine Besuche für diese Auswahl.':'Keine Besuche im Drone Navigator gefunden. Drone-Helper-Markierungen dort übernehmen.';
        root.append(empty);
      }
      for (const r of rows.slice(page*30,page*30+30)) {
        const row=document.createElement(list?'div':'label');
        row.className='line row';
        const label=document.createElement('div'); label.className='grow';
        label.textContent=r.title || (r.guid?'Name unbekannt':'GUID fehlt');
        if(visits) {
          const data=catalog?r.data:visit(nav,r.guid);
          if(data) {
            const value=data.text+(catalog && data.time?' · '+new Date(data.time).toLocaleDateString('de-DE'):'');
            const note=document.createElement('small');
            note.className='visit'; note.textContent=value; label.append(note);
          } else {
            const note=document.createElement('small');
            note.textContent=data===undefined?'Drohne · Status unbekannt':'Drohne · kein Besuch erfasst';
            label.append(note);
          }
        }
        if (!list) {
          const sub=document.createElement('small');
          sub.textContent=r.guid;
          label.append(sub);
        }
        if (r.reference && list) {
          const empty=document.createElement('small');
          empty.textContent=(r.count??'?')+' Schlüssel';
          row.append(label,empty);
        } else if (list) {
          const group=document.createElement('div'); group.className='step';
          const minus=document.createElement('button'), plus=document.createElement('button');
          const amount=document.createElement('span');
          amount.setAttribute('aria-live','polite');
          minus.textContent='−'; plus.textContent='+';
          const name=r.title || r.guid;
          minus.setAttribute('aria-label',name+' – einen Schlüssel abziehen');
          plus.setAttribute('aria-label',name+' – einen Schlüssel hinzufügen');
          const trash=document.createElement('button');
          trash.className='trash';
          trash.title='Aus dem Bestand entfernen';
          trash.setAttribute('aria-label',name+' aus dem Bestand entfernen');
          trash.innerHTML='<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7"/></svg>';
          trash.onclick=()=>askRemove(r);
          function paint() {
            trash.disabled=!writable() || r.count===0;
            amount.textContent=String(r.count);
            minus.disabled=!writable() || r.count===0;
            plus.disabled=!writable() || r.count===Number.MAX_SAFE_INTEGER;
          }
          minus.onclick=()=>step(r,-1,paint);
          plus.onclick=()=>step(r,1,paint);
          paint(); group.append(minus,amount,plus,trash); row.append(label,group);
        } else {
          const check=document.createElement('input'); check.type='checkbox';
          check.disabled=!r.allowed; check.checked=!!r.selected;
          check.onchange=()=>{r.selected=check.checked;selection();};
          const note=document.createElement('small'); note.className='warn';
          note.textContent=r.note; label.append(note);
          const d=r.to-r.from;
          row.append(check,label,(r.from??'?')+' → '+(r.to??'?')+
            (r.to===null||r.from===null?'':' ('+(d>0?'+':'')+d+')'));
        }
        root.append(row);
      }
      selection();
    }
    function lock(value) {
      busy=value; stop=false; stepUndoState();
      box.querySelector('main').inert=value;
      box.querySelector('header').inert=value;
      el('Apply').disabled=true; el('Cancel').hidden=!value;
      el('Cancel').disabled=false;
    }
    function summary(changed,same,unknown,failed) {
      return changed+' übernommen · '+same+' unverändert · '+unknown+' ungeklärt · '+failed+' fehlgeschlagen';
    }
    async function inspect(input, manual=false) {
      if (busy) return;
      choose('edit'); lock(true);
      preview=[]; el('Meta').textContent=''; render();
      try {
        const data = manual ? input : JSON.parse(typeof input==='string'?input:await input.text());
        if (data?.version!==1 || data.scope!=='partial' || !Array.isArray(data.keys))
          throw Error('Erwartet werden Version 1, scope „partial“ und eine Liste „keys“.');
        const rows=[], ids=new Set(), duplicates=new Set(), titles=new Map(), collisions=new Set();
        const local=confirmed();
        function register(t,g) {
          const s=t.trim().toLowerCase();
          if (!s) return;
          if (titles.has(s) && titles.get(s)!==g) collisions.add(s);
          titles.set(s,g);
        }
        for (const r of stock) register(r.title,r.guid);
        for (const item of data.keys) {
          if (rows.length%500===0) {
            msg('Prüfe '+rows.length+' / '+data.keys.length); await pause();
            if(stop) return msg('Prüfung abgebrochen. Keine Änderung.');
          }
          const g=typeof item?.guid==='string'?item.guid:'';
          if(ids.has(g)) duplicates.add(g);
          ids.add(g);
          const t=typeof item?.title==='string'?item.title.trim():'';
          const known=valid(g)?title(g):'';
          register(t||known,g);
          rows.push({guid:g,title:t||known,from:count(g),to:quantity(item?.count)?item.count:null,
            mismatch:!!(t && known && t!==known)});
        }
        for (const r of rows) {
          const g=r.guid;
          const error=!valid(g)?'GUID ungültig':duplicates.has(g)?'Doppelte GUID – einzeln klären':
            r.to===null?'Menge unbekannt oder ungültig':r.from===null?'Bestand unbekannt':'';
          const warning=r.to===0 && local.has(g)?'Drone Navigator lokal bestätigt – prüfen':
            r.mismatch?'Abweichender Name – GUID prüfen':
            collisions.has(r.title.toLowerCase())?'Gleicher Name – GUID einzeln prüfen':
            r.to===0?'Nullsetzung einzeln bestätigen':'';
          r.same=!error && r.from===r.to && !(r.to===0 && local.has(g));
          r.allowed=!error && r.from!==r.to;
          r.note=error || warning;
          r.auto=r.allowed && !warning && r.to>r.from;
          r.selected=manual && r.allowed && !warning;
        }
        preview=rows;
        const same=rows.filter(r=>r.same).length;
        el('Meta').textContent=(typeof data.source==='string'?data.source:'Unbekannte Quelle')+' · '+
          (typeof data.observedAt==='string'?data.observedAt:'Zeit unbekannt')+' · '+rows.length+
          ' Zeilen · '+same+' unverändert · '+rows.filter(r=>!r.allowed&&!r.same).length+' ungeklärt';
        msg('Zielmengen auswählen. Fehlende Portale bleiben unverändert.');
      } catch(e) { msg(e instanceof SyntaxError?'JSON nicht lesbar.':e.message); }
      finally { lock(false); refresh(); }
    }

    // Keys persists the entire map. Reject a stale tab before it can replace another tab's data.
    function checkDisk(k) {
      if (!k.KEY?.key) return;
      const disk=JSON.parse(localStorage.getItem(k.KEY.key)||'{}');
      if (!disk || Object.keys(disk).length!==Object.keys(k.keys).length ||
          Object.keys(k.keys).some(g=>disk[g]!==k.keys[g]))
        throw Error('Speicher und IITC Keys weichen ab. IITC neu laden.');
    }
    const removeDialog=el('RemoveDialog');
    let pendingRemoval=null;
    function askRemove(r) {
      if(busy || removeDialog.open || !r.count || !writable()) return;
      pendingRemoval={...r};
      const ambiguous=!r.title || stock.some(other=>other.guid!==r.guid && other.title===r.title);
      el('RemoveTitle').textContent=(r.title || 'Portal')+' entfernen?';
      el('RemoveText').textContent=(ambiguous?r.guid+' · ':'')+
        (r.count===1?'Der letzte Schlüssel wird':'Alle '+r.count+' Schlüssel werden')+
        ' aus IITC Keys entfernt. Aktiver Sync kann die Änderung weitergeben.';
      removeDialog.showModal();
    }
    removeDialog.oncancel=e=>{ e.stopPropagation(); pendingRemoval=null; };
    el('RemoveNo').onclick=()=>{ pendingRemoval=null; removeDialog.close(); };
    el('RemoveYes').onclick=()=>{
      const snapshot=pendingRemoval;
      pendingRemoval=null;
      removeDialog.close();
      if(snapshot && box.open) step(snapshot,-snapshot.count,null,true);
    };
    function step(row,delta,paint,removed=false) {
      if(busy || stepping || section!=='stock' || !writable()) return;
      const k=keys(), g=row.guid, from=row.count, to=from+delta;
      if(!quantity(to)) return;
      let attempted=false;
      try {
        checkDisk(k);
        if(count(g)!==from) throw Error('Bestand wurde geändert. Bitte erneut prüfen.');
        const previous=backup(stepJournal);
        if(previous && previous.state!=='done' &&
           previous.rows.some(r=>r.status==='pending' && count(r.g)===r.to))
          if(!confirm('Letzter Tipp unterbrochen. Aktuellen Wert behalten und mit der Änderung fortfahren?')) return;
        const entry={g,from,to,status:'pending'};
        const j={state:'running',removed,rows:[entry]};
        save(j,stepJournal);
        stepping=true; attempted=true;
        k.addKey(delta,g);
        if(count(g)!==to) throw Error('Zielwert nicht erreicht.');
        entry.status='ok'; j.state='done'; save(j,stepJournal);
        if(removed) {
          displayed=displayed.filter(item=>item.guid!==g);
          stepping=false;
          msg((row.title || 'Portal')+' entfernt.');
        } else {
          row.count=to;
          paint();
          msg('');
        }
        refresh();
      } catch(e) {
        stepping=false;
        refresh();
        msg(attempted?'Speicherfehler. IITC neu laden und Bestand prüfen.':
          e.name==='QuotaExceededError'?'Speicher voll. Keine Änderung.':e.message);
      } finally { stepping=false; }
    }
    async function change(undo,key=journal) {
      if (busy || !writable() || (key===journal && !recovery())) return;
      const k=keys();
      let j=backup(key), rows, same=0, failed=0, done=0, unknown=0, reason='', started=false;
      if (undo) {
        rows=j?.rows.filter(r=>['ok','pending'].includes(r.status)).reverse();
        if (!rows?.length) return;
        const possible=rows.filter(r=>count(r.g)===r.to);
        const conflicts=rows.filter(r=>count(r.g)!==r.to && count(r.g)!==r.from);
        const details=conflicts.slice(0,5).map(r=>r.g+' ('+count(r.g)+')').join('\n');
        const uncertain=possible.filter(r=>r.status==='pending');
        if(uncertain.length && !confirm('Schreibvorgang unterbrochen. Nur fortfahren, wenn dieser Zielwert aus der letzten Änderung stammt: '+uncertain.map(r=>r.g+' → '+r.to).join(', '))) return;
        if(key===stepJournal && possible.length && !confirm((title(rows[0].g)||rows[0].g)+' von '+rows[0].to+' auf '+rows[0].from+' zurücksetzen?')) return;
        if(key===journal && !confirm(possible.length+' Werte zurücksetzen? '+conflicts.length+' Konflikte bleiben geschützt.\n'+details+
          '\nAktiver IITC Sync kann die Rücknahme weitergeben.')) return;
        j.state='undo';
      } else {
        const chosen=preview.filter(r=>r.selected && r.allowed);
        if(!chosen.length) return;
        const replace=j?.rows.some(r=>['ok','pending'].includes(r.status));
        if(!confirm(chosen.length+' Zielmengen übernehmen, davon '+chosen.filter(r=>!r.to).length+
          ' auf null?\n'+(replace?'Die bisherige Rücknahme wird ersetzt.\n':'')+
          'Aktiver IITC Sync kann diese Änderungen weitergeben.')) return;
        same=preview.filter(r=>r.same).length;
        unknown=preview.length-same-chosen.length;
        rows=chosen.map(r=>({g:r.guid,from:r.from,to:r.to,status:'new'}));
        j={state:'running',rows};
      }
      lock(true);
      try {
        checkDisk(k);
        const stale=rows.filter(r=>count(r.g)!==r.from);
        if(!undo && stale.length) throw Error('Bestand geändert. Erneut prüfen: '+stale.slice(0,3).map(r=>r.g).join(', '));
        save(j,key); started=true;
        let lastYield=Date.now();
        for (let i=0;i<rows.length;i++) {
          const r=rows[i];
          if (i%10===0 || Date.now()-lastYield>65) {
            msg((undo?'Rücknahme ':'Import ')+i+' / '+rows.length);
            await pause(); lastYield=Date.now();
            if(stop) { reason='Abgebrochen.'; break; }
            checkDisk(k);
            if(localStorage.getItem(key)!==JSON.stringify(j)) throw Error('Sicherung extern geändert.');
          }
          const before=undo?r.to:r.from, after=undo?r.from:r.to;
          if(k!==keys()) throw Error('IITC Keys gewechselt.');
          if(count(r.g)!==before) {
            if(undo && count(r.g)===after) { same++; r.status='back'; save(j,key); continue; }
            unknown++; reason='Konflikt bei '+r.g+'. Geschützt.'; continue;
          }
          // Mark only the imminent write. A crash must never offer untouched rows for undo.
          if(!undo) { r.status='pending'; save(j,key); }
          try {
            k.addKey(after-before,r.g);
            if(count(r.g)!==after) throw Error('Zielwert nicht erreicht');
          } catch(e) {
            failed++; throw Error('Schreibfehler bei '+r.g+'. IITC neu laden und Sicherung prüfen.');
          }
          done++; r.status=undo?'back':'ok'; save(j,key);
        }
        j.state=stop?'stopped':'done'; save(j,key);
        if(!undo) {
          const completed=new Set(rows.filter(r=>r.status==='ok').map(r=>r.g));
          for(const r of preview) if(completed.has(r.guid) && r.title && !r.mismatch) remember(r.guid,r.title);
          flushNames();
          if(cacheError) reason+=' Namen nicht gespeichert.';
        }
      } catch(e) {
        reason=e.name==='QuotaExceededError'?'Speicher voll. Vorgang gestoppt.':e.message;
      } finally {
        lock(false);
        if(started && key===journal) {
          preview=[]; el('Meta').textContent=''; choose('stock');
        } else refresh();
        const untouched=rows.length-done-failed-(undo?same:0);
        msg((undo?'Rücknahme · ':'')+summary(done,same,undo?untouched:unknown,failed)+' '+reason+
          (!undo && untouched?' '+untouched+' ausgewählte nicht geschrieben.':''));
      }
    }
    for (const id of ['Text','Guid','Count']) el(id).oninput=invalidate;
    // The host reads update URLs from the installed header. Only an installation changes channels.
    const cacheKey=prefix+'update.'+activeChannel+'.'+installed;
    const versionOK=v=>typeof v==='string' && /^\d{1,8}(?:\.\d{1,8}){2,3}$/.test(v);
    function compareVersions(a,b) {
      const left=a.split('.').map(Number), right=b.split('.').map(Number);
      for(let i=0;i<4;i++) {
        const d=(left[i]||0)-(right[i]||0);
        if(d) return d;
      }
      return 0;
    }
    const cachedUpdate=read(cacheKey,null);
    let latest=versionOK(cachedUpdate?.version) && Number.isSafeInteger(cachedUpdate.at)?cachedUpdate:null;
    let selectedChannel=activeChannel, checkId=0, controller, running=null, checkFailed=false;
    el('Installed').textContent='Aktiv · '+channels[activeChannel].name+' '+installed;
    if(info.fileName) {
      el('FileName').textContent='Aktive Datei · '+info.fileName;
      el('FileName').hidden=false;
    }
    function showDuplicate() {
      if(!w.__kmDuplicateNotice) return;
      el('Duplicate').textContent=w.__kmDuplicateNotice;
      el('Duplicate').hidden=false;
    }
    function checkCopies() {
      const km=(w.bootPlugins || []).filter(fn=>fn?.info?.script?.name==='Key Manager');
      if(km.length>1) warnDuplicate('Aktiv: '+identity+'.');
      showDuplicate();
    }
    el('Native').hidden=!native;
    if(native) {
      el('Check').textContent='Version auf GitHub prüfen';
      el('Reload').hidden=typeof w.app?.reloadIITC!=='function';
      el('Reload').onclick=()=>{
        if(!busy && typeof w.app?.reloadIITC==='function' &&
           confirm('IITC mit den vorhandenen Dateien neu laden? Ungespeicherte Eingaben gehen verloren.'))
          w.app.reloadIITC(false);
      };
      try {
        const lastKey=prefix+'lastRun.'+activeChannel;
        const previous=localStorage.getItem(lastKey);
        if(versionOK(previous) && previous!==installed) {
          el('After').hidden=false;
          el('After').textContent=compareVersions(installed,previous)>0?
            'Aktualisiert von '+previous+' auf '+installed+'.':
            'Vorher lief '+previous+'. Bitte auf mehrere aktive Kopien prüfen.';
        }
        localStorage.setItem(lastKey,installed);
      } catch { /* Optional version history. */ }
    }
    function badge() {
      const newer=!checkFailed && latest && compareVersions(latest.version,installed)>0;
      el('Updates').textContent=(newer?'Updates • Neu':'Updates')+(el('Channels').hidden?' ▾':' ▴');
    }
    function cancelCheck() {
      checkId++;
      controller?.abort();
      controller=null;
    }
    function showChannels(show) {
      cancelCheck();
      el('Channels').hidden=!show;
      el('Updates').setAttribute('aria-expanded',String(show));
      badge();
      if(show) { body.scrollTop=0; selectChannel(activeChannel); }
    }
    async function fetchVersion(target,request,force) {
      const timer=setTimeout(()=>request.abort(),10000);
      try {
        const url=target.url+(force?'?check='+Date.now():'');
        const response=await fetch(url,{signal:request.signal,credentials:'omit',
          referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'});
        if(response.status===404) return null;
        if(!response.ok) throw Error();
        // Validate metadata only. Never execute the downloaded source.
        const text=await response.text();
        const header=text.match(/^\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/);
        if(!header) throw Error();
        const meta=Object.fromEntries(Array.from(header[1].matchAll(/^\/\/\s*@(\S+)[ \t]+(.+)$/gm),m=>[m[1],m[2].trim()]));
        if(meta.id!=='iitc-plugin-key-manager@emgeka' || meta.updateURL!==target.url ||
           meta.downloadURL!==target.url || !versionOK(meta.version)) throw Error();
        return meta.version;
      } finally { clearTimeout(timer); }
    }
    function installLink(target,label) {
      if(native) return;
      el('Link').href=el('Address').value=target.url;
      el('Link').textContent=label+' ↗';
      el('Install').hidden=false;
    }
    function showResult() {
      badge();
      if(selectedChannel!==activeChannel) return;
      el('Check').disabled=!!running;
      el('Install').hidden=true;
      const status=el('ChannelStatus');
      if(running) { status.textContent='Prüfe auf GitHub …'; return; }
      if(checkFailed) { status.textContent='Prüfung fehlgeschlagen. Bitte später erneut versuchen.'; return; }
      if(!latest) { status.textContent='Noch keine Prüfung erfolgt.'; return; }
      const cmp=compareVersions(latest.version,installed);
      const time=new Date(latest.at).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'});
      status.textContent=(cmp>0?'Neue Version verfügbar':cmp===0?'Du bist auf dem aktuellen Stand':'Installierte Version ist neuer')+
        ' · GitHub '+latest.version+' · Geprüft am '+time;
      if(cmp>0) {
        if(native) status.textContent+=' · Bitte über „Jetzt aktualisieren“ in IITC prüfen.';
        else installLink(channels[activeChannel],'Skript öffnen');
      }
    }
    function checkActive(force=false) {
      if(native && !force) { showResult(); return; }
      if(running) return running;
      const age=latest?Date.now()-latest.at:Infinity;
      if(!force && !checkFailed && age>=0 && age<6*3600000) { showResult(); return; }
      checkFailed=false;
      running=Promise.resolve().then(()=>fetchVersion(channels[activeChannel],new AbortController(),force))
        .then(version=>{
          if(!version) throw Error();
          latest={version,at:Date.now()};
          try { localStorage.setItem(cacheKey,JSON.stringify(latest)); } catch {}
        }).catch(()=>{checkFailed=true;})
        .finally(()=>{running=null;showResult();});
      showResult();
      return running;
    }
    async function selectChannel(id) {
      cancelCheck();
      selectedChannel=id;
      const seq=checkId, target=channels[id], status=el('ChannelStatus');
      el('Install').hidden=true;
      el('Address').hidden=true;
      el('CopyLink').textContent='URL kopieren';
      el('Check').hidden=id!==activeChannel;
      for(const [key,c] of Object.entries(channels)) {
        const button=el(c.name);
        button.textContent=c.name+(key===activeChannel?' · aktiv':'');
        button.classList.toggle('active',key===id);
        button.setAttribute('aria-pressed',String(key===id));
      }
      if(id===activeChannel) { showResult(); return; }
      status.textContent=target.name+' wird auf GitHub geprüft …';
      try {
        controller=new AbortController();
        const version=await fetchVersion(target,controller,false);
        if(seq!==checkId) return;
        if(!version) {
          status.textContent='Noch keine '+target.name+'-Version verfügbar. '+channels[activeChannel].name+' bleibt aktiv.';
          return;
        }
        status.textContent=target.name+' '+version+' verfügbar. '+channels[activeChannel].name+' bleibt aktiv.';
        if(native) status.textContent+=' Für einen Kanalwechsel die vorhandene Datei durch die andere Kanaldatei ersetzen. Nur eine Kopie aktivieren.';
        else installLink(target,'Skript öffnen');
      } catch {
        if(seq===checkId) status.textContent='GitHub-Prüfung fehlgeschlagen. Zum Wiederholen erneut auf '+target.name+' tippen.';
      }
    }
    el('Check').onclick=()=>checkActive(true);
    el('Updates').onclick=()=>showChannels(el('Channels').hidden);
    el('Stable').onclick=()=>selectChannel('stable');
    el('Beta').onclick=()=>selectChannel('beta');
    el('CopyLink').onclick=async()=>{
      const seq=checkId;
      try {
        await navigator.clipboard.writeText(el('Address').value);
        if(seq===checkId) el('CopyLink').textContent='Kopiert ✓';
      } catch {
        if(seq!==checkId) return;
        const input=el('Address');
        input.hidden=false; input.focus(); input.select();
        el('CopyLink').textContent='URL manuell kopieren';
      }
    };
    let scroll=0;
    function markOpen(value) {
      launch.setAttribute('aria-pressed',String(value));
      launch.title=value?'Key Manager ausblenden':'Key Manager öffnen';
    }
    function hide() {
      if(busy || removeDialog.open) return;
      scroll=body.scrollTop;
      box.close();
      markOpen(false);
    }
    box.onclose=()=>markOpen(!!box.open);
    el('Close').onclick=hide;
    box.oncancel=e=>{if(busy)e.preventDefault();};
    el('Portals').onclick=()=>choose('portals');
    el('Drone').onclick=()=>choose('drone');
    el('Stock').onclick=()=>choose('stock');
    el('Edit').onclick=()=>choose('edit');
    el('Selected').onclick=()=>valid(w.selectedPortal)?edit(w.selectedPortal):msg('Zuerst ein Portal markieren.');
    el('Manual').onclick=()=>{
      const guid=el('Guid').value.trim(), n=el('Count').value.trim();
      inspect({version:1,scope:'partial',source:'Manuell',observedAt:new Date().toLocaleString('de-DE'),
        keys:[{guid,count:/^\d+$/.test(n)?Number(n):null}]},true);
    };
    el('Parse').onclick=()=>inspect(el('Text').value);
    el('File').onchange=e=>{
      const file=e.target.files[0]; e.target.value='';
      if(file) inspect(file);
    };
    el('Hide').onchange=el('Search').oninput=()=>{page=0; render();};
    el('Prev').onclick=()=>{page--; render(); body.scrollTop+=el('Rows').getBoundingClientRect().top-body.getBoundingClientRect().top;};
    el('Next').onclick=()=>{page++; render(); body.scrollTop+=el('Rows').getBoundingClientRect().top-body.getBoundingClientRect().top;};
    el('All').onclick=()=>{for(const r of preview) if(r.auto) r.selected=true;render();};
    el('None').onclick=()=>{for(const r of preview) r.selected=false;render();};
    el('Apply').onclick=()=>change(false);
    el('StepUndo').onclick=()=>change(true,stepJournal);
    el('Undo').onclick=()=>change(true);
    el('Cancel').onclick=()=>{stop=true;el('Cancel').disabled=true;};
    el('Copy').onclick=()=>{
      refresh(); if(el('Export').disabled) return msg('Export nicht verfügbar. Bestand prüfen.');
      choose('edit'); invalidate();
      el('Text').value=JSON.stringify({version:1,scope:'partial',source:'IITC Keys',observedAt:new Date().toISOString(),keys:stock},null,2);
      el('Text').focus(); el('Text').select(); msg('JSON zum Kopieren markiert.');
    };
    el('Export').onclick=()=>{
      refresh(); if(el('Export').disabled) return;
      const data={version:1,scope:'partial',source:'IITC Keys',observedAt:new Date().toISOString(),keys:stock};
      const json=JSON.stringify(data,null,2);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));
      a.download='IITC-Keys.json'; document.body.append(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    };
    const open=()=>{
      if(box.open) { if(folded) setFold(false); return; }
      checkCopies(); box.show(); setFold(false); markOpen(true);
      refresh(); body.scrollTop=scroll; checkActive();
    };
    w.plugin.keyManager={open,version:installed,fileName:info.fileName,channel:activeChannel,showDuplicate};
    checkCopies();
    el('Load').onclick=lookup;
    let timer;
    function updated() {
      if(stepping) return;
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if(busy) return;
        if(box.open) refresh(); else collect();
      },150);
    }
    function listen(event,fn) {
      if(w.IITC?.hooks?.on) w.IITC.hooks.on(event,fn);
      else w.addHook?.(event,fn);
    }
    for(const event of ['pluginKeysUpdateKey','pluginKeysRefreshAll','mapDataRefreshEnd']) listen(event,updated);
    listen('portalAdded',data=>{
      const options=data?.portal?.options;
      if(count(options?.guid)>0) { remember(options.guid,options.data?.title); updated(); }
    });
    listen('portalDetailLoaded',data=>{
      if(count(data?.guid)>0) { remember(data.guid,data.details?.title); updated(); }
    });
    collect();
    const launch=document.createElement('button');
    launch.id='ekmLaunch'; launch.textContent='KM'; launch.setAttribute('aria-controls','ekm');
    launch.onclick=()=>box.open?hide():open();
    markOpen(false);
    if(w.L?.control && w.map) {
      const control=w.L.control({position:'topleft'});
      control.onAdd=()=>{w.L.DomEvent.disableClickPropagation(launch);return launch;};
      control.addTo(w.map);
    } else {
      launch.style.cssText='position:fixed;left:8px;top:80px;z-index:2000';
      document.body.append(launch);
    }
  }
  setup.info=info;
  (w.bootPlugins=w.bootPlugins||[]).push(setup);
  if(w.iitcLoaded) setup();
}
(function(){
  const script=document.createElement('script');
  const info={channel:'beta',fileName:'',mobileFile:false,script:{name:'Key Manager',version:'0.1.0.015'}};
  try {
    const source=new URL(document.currentScript?.src);
    info.mobileFile=source.hostname==='plugin.iitcm.localhost';
    if(info.mobileFile || source.pathname.endsWith('.user.js')) {
      const name=decodeURIComponent(source.pathname.split('/').pop()).split(/[\\/]/).pop();
      if(name && name.length<=240 && !/[\x00-\x1f]/.test(name)) info.fileName=name;
    }
  } catch { /* Inline injections may not expose a source URL. */ }
  script.textContent='('+wrapper.toString()+')('+JSON.stringify(info)+');';
  (document.head||document.documentElement).append(script);
  script.remove();
})();
