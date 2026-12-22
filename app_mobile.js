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
