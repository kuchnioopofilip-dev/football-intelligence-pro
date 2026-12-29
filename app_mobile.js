(function(){
 if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/service-worker.js').catch(()=>{});
 const box=$('ctInstall'),btn=$('ctInstallBtn'),hint=$('ctInstallHint');if(!box)return;
 let prompt=null;
 const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 if(!standalone()){
  box.hidden=false;
  hint.textContent=/iPhone|iPad|iPod/i.test(navigator.userAgent)?'Safari: Udostępnij → Do ekranu początkowego.':'Zainstaluj z menu przeglądarki, jeśli jest dostępna taka opcja.';
  btn.textContent='Jak dodać';
 }
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();prompt=e;box.hidden=false;btn.textContent='Zainstaluj';hint.textContent='Otwieraj FI PRO bezpośrednio z ekranu głównego.';});
 btn.onclick=async()=>{if(prompt){const p=prompt;prompt=null;await p.prompt();await p.userChoice;btn.textContent='Jak dodać';}else hint.textContent=/iPhone|iPad|iPod/i.test(navigator.userAgent)?'Otwórz stronę w Safari, dotknij Udostępnij i wybierz „Do ekranu początkowego”.':'Otwórz menu Chrome lub Edge i wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.';};
 window.addEventListener('appinstalled',()=>{box.hidden=true;});
})();

/* Mobile-first workspace polish. Existing views and their handlers stay mounted. */
(function fiPocketWorkspace(){
 function boot(){
  document.body.classList.add('fi-polished');
  const dock=$('fiMobileDock'),nav=$('nav'),home=$('dashboard');
  // Daily sports are one tap away; Scanner and Analysis stay in the dashboard and menu.
  const shortcuts=[['scanner','nbaCoupons','◉','Kosz'],['analysis','footballCoupons','⚽','Piłka']];
  for(const [old,key,icon,label] of shortcuts){
   const b=dock?.querySelector('[data-fi-go="'+old+'"]');if(!b)continue;
   b.dataset.fiGo=key;b.replaceChildren();const glyph=document.createElement('span');glyph.className='dock-icon';glyph.setAttribute('aria-hidden','true');glyph.textContent=icon;b.append(glyph,label);
  }
  const activeDock=tab=>['nba','nbaCoupons'].includes(tab)?'nbaCoupons':['footballCoupons','analysis','markets','halves','players','data','context','scanner'].includes(tab)?'footballCoupons':['dashboard','journal'].includes(tab)?tab:'menu';
  function syncDock(){const key=activeDock(document.body.dataset.view);for(const b of dock?.querySelectorAll('button')||[]){const active=(b.dataset.fiGo||'menu')===key;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}}
  nav?.addEventListener('click',syncDock);syncDock();
  // Reuse and reorder the original dashboard cards rather than duplicating their content.
  const quick=$('ctHomeQuick'),hero=home?.querySelector('.dash-hero-grid'),ledger=hero?.querySelector('.dash-ledger');
  if(quick&&hero&&ledger){
   const icons={'nbaCoupons':'◉','footballCoupons':'⚽','hockeyCoupons':'🏒','tennisCoupons':'🎾','couponTracker':'▥','scanner':'⌕'};
   const labels={'nbaCoupons':'Koszykówka','footballCoupons':'Statystyki piłkarskie','hockeyCoupons':'Statystyki hokejowe','tennisCoupons':'Tenis ATP / WTA','couponTracker':'Moja skuteczność','scanner':'Skaner meczów'};
   const sub={'nbaCoupons':'NBA · Euroliga · EuroCup','footballCoupons':'Kupony i lista typów','hockeyCoupons':'Ligi światowe · lista typów','tennisCoupons':'Turnieje · historia i Value','couponTracker':'Historia analiz','scanner':'Analiza wielu spotkań'};
   const scan=document.createElement('button');scan.type='button';scan.dataset.fiGo='scanner';quick.insertBefore(scan,quick.children[2]||null);
   for(const b of quick.querySelectorAll('button[data-fi-go]')){const key=b.dataset.fiGo;if(!labels[key])continue;b.replaceChildren();const i=document.createElement('span');i.className='fi-quick-icon';i.setAttribute('aria-hidden','true');i.textContent=icons[key];const copy=document.createElement('div');const title=document.createElement('strong');title.textContent=labels[key];const desc=document.createElement('small');desc.textContent=sub[key];copy.append(title,desc);b.append(i,copy);}
   const area=document.createElement('div');area.className='fi-home-quick-area';const heading=document.createElement('h2');heading.textContent='Szybki dostęp';area.append(heading,quick);hero.insertBefore(area,ledger);
  }
  if(home){
   const tools=home.querySelector('.dash-tool-grid');if(tools){const heading=document.createElement('div');heading.className='fi-home-heading';const title=document.createElement('h2');title.textContent='Narzędzia analityczne';const all=document.createElement('button');all.type='button';all.textContent='Wszystkie moduły';all.onclick=()=> $('fiDockMenu')?.click();heading.append(title,all);tools.before(heading);}
   const install=$('ctInstall');if(install)home.append(install);
  }
  // Identical navigation in both sports. Scroll only; never hide or recreate the filters/results.
  for(const [id,prefix] of [['nbaCoupons','nbc'],['footballCoupons','fc'],['hockeyCoupons','hc'],['tennisCoupons','tc']]){
   const root=$(id),form=root?.querySelector('.nbc-head'),cards=$(prefix+'Cards');if(!form||!cards)continue;
   form.id=prefix+'Settings';root.classList.add('fi-coupon-workspace');
   for(const control of form.querySelectorAll('select,input')){const label=control.parentElement?.querySelector('label');if(label&&control.id&&!label.htmlFor)label.htmlFor=control.id;}
   const rail=document.createElement('div');rail.className='fi-coupon-rail';rail.setAttribute('role','group');rail.setAttribute('aria-label','Przejdź do części analizy');
   const keys=[['settings','Filtry'],['coverage','Pokrycie'],['sets','Zestawy'],['rank','Lista typów']];
   const valueTab=$(prefix+'ValueTab'),valueHome=$(prefix+'ValueHome'),valuePanel=$(prefix+'ValuePanel');
   if(valueTab){keys.push(['value','Value']);rail.style.gridTemplateColumns='repeat(5,minmax(0,1fr))';}
   function target(key){return key==='value'?valuePanel:key==='settings'?form:key==='coverage'?cards.querySelector('.ct-coverage'):key==='sets'?$(prefix+'Sets'):$(prefix+'AllLines');}
   function sync(){for(const b of rail.querySelectorAll('button')){b.disabled=!target(b.dataset.fiJump);}}
   for(const [key,label] of keys){const b=document.createElement('button');b.type='button';b.dataset.fiJump=key;b.textContent=label;b.onclick=()=>{if(key==='value')valueTab?.click();else if(key!=='settings'&&valuePanel&&!valuePanel.hidden)valueHome?.click();const dest=target(key);if(!dest)return;dest.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};rail.append(b);}
   root.insertBefore(rail,form);sync();new MutationObserver(sync).observe(cards,{childList:true,subtree:true});
  }
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
