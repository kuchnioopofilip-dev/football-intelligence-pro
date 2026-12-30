/* Optional real-browser UI regression: node tests/ranked_ui_check.js
   Requires Playwright and local Chromium; provider endpoints are mocked. */
const {chromium}=require('playwright');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const html=execFileSync('python',['-c','import server; print(server.html())'],{encoding:'utf8',maxBuffer:10_000_000});
 const css=fs.readFileSync('app-mobile.css','utf8');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const now=Date.now(),kickoff=Math.floor(now/1000)+3600,day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const f={id:'10',homeId:'h',awayId:'a',home:'Test NBA Home',away:'Test NBA Away',kickoff,date:day,time:'23:00',state:'pre',statusName:'STATUS_SCHEDULED',finished:false};
  const soccer={...f,id:'20',home:'Test Football Home',away:'Test Football Away',leagueId:'eng.1',league:'Premier League',status:'STATUS_SCHEDULED'};
  const base={matched:true,live:false,offerKickoff:kickoff,fetchedAt:new Date(now).toISOString()};
  const nquotes=[{stat:'PTS',threshold:5,player:'Example Player',teamSide:'1',price:1.5,market:'Punkty zawodnika',marketId:'p1',selection:'5+'},{stat:'PTS',threshold:20,player:'Example Player',teamSide:'1',price:2.1,market:'Punkty zawodnika',marketId:'p2',selection:'20+'}];
  const nqi={...base,quotes:nquotes,offerCount:2,markets:[]};
  const hist=Array.from({length:20},(_,i)=>({stats:{PTS:i%5===0?10:25}}));
  const nd={fixture:f,teams:[{id:'h',name:f.home,rosterAvailable:true,players:[{id:'p',name:'Example Player',inRoster:true,history:hist}]}]};
  const fq={...base,quotes:[{market:'goals',side:'over',line:2.5,price:2,player:null,marketName:'Liczba goli',selection:'Powyżej 2.5'},{market:'corners',side:'over',line:9.5,price:2.1,player:null,marketName:'Liczba rzutów rożnych',selection:'Powyżej 9.5'}]};
  const h=Array.from({length:20},()=>({own:{Goals:2,'Corner Kicks':6},opp:{Goals:1,'Corner Kicks':5}}));
  const a=Array.from({length:20},()=>({own:{Goals:1,'Corner Kicks':5},opp:{Goals:2,'Corner Kicks':6}}));
  const fd={fixture:soccer,historyH:h,historyA:a,players:{teams:[]},provider:'ESPN'};
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());let body=null;
   if(u.pathname==='/')return r.fulfill({status:200,contentType:'text/html',body:html});
   if(u.pathname==='/app-mobile.css')return r.fulfill({status:200,contentType:'text/css',body:css});
   if(u.pathname==='/api/nba/fixtures')body={matches:[f]};
   else if(u.pathname==='/api/nba/coupon-quotes')body=nqi;
   else if(u.pathname==='/api/nba/coupon-history')body=nd;
   else if(u.pathname==='/api/football/coupon-fixtures')body={matches:[soccer],unavailable:[]};
   else if(u.pathname==='/api/superbet/quotes')body=fq;
   else if(u.pathname==='/api/football/coupon-history')body=fd;
   else if(u.pathname==='/api/superbet/status')body={configured:true};
   if(body!==null)return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   return r.fulfill({status:400,contentType:'application/json',body:'{"error":"Test offline"}'});
  });
  await page.goto('http://localhost:7899/');
  await page.locator('#ctHomeQuick [data-fi-go=nbaCoupons]').click();
  await page.locator('#nbcStart').click();
  await page.waitForFunction(()=>document.querySelector('#nbcStatus').textContent.startsWith('Gotowe:'),{},{timeout:10000});
  const nba=page.locator('#nbcAllLines');
  assert(await nba.isVisible(),'NBA ranking hidden by app-view styling');
  assert.deepEqual(await nba.locator('.nbc-rank-rate').allTextContents(),['100%','80%']);
  await page.locator('#nbcCards [data-rank-jump]').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'nbcAllLines');
  await page.waitForFunction(()=>{const box=document.querySelector('#nbcAllLines').getBoundingClientRect();return box.top>=0&&box.top<window.innerHeight/2;});
  await page.locator('#nbcMin').selectOption('100');
  assert.deepEqual(await nba.locator('.nbc-rank-rate').allTextContents(),['100%']);
  await page.locator('#nbcMin').selectOption('60');
  assert.deepEqual(await nba.locator('.nbc-rank-rate').allTextContents(),['100%','80%']);
  // Reopen the dashboard to access the football module with its mobile quick button.
  await page.reload();
  await page.locator('#ctHomeQuick [data-fi-go=footballCoupons]').click();
  await page.locator('#fcStart').click();
  await page.waitForFunction(()=>document.querySelector('#fcStatus').textContent.startsWith('Gotowe:'),{},{timeout:10000});
  const football=page.locator('#fcAllLines');
  assert(await football.isVisible(),'football ranking hidden by app-view styling');
  assert.equal(await football.locator('.nbc-rank-rate').count(),2);
  await page.locator('#fcCards [data-rank-jump]').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'fcAllLines');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'mobile horizontal overflow');
  console.log('Mobile UI regression passed: both ranked lists visible, correct order, threshold switch and jump link.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
