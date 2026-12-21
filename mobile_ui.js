/* FIPRO | presentation layer only. Keeps existing controls, API calls and storage. */
(function fiMobileStudio(){
    const css=document.createElement('style');css.id='fiStudioStyle';
    css.textContent=`
    :root{
      --bg:#0b0b13;--panel:#171724;--panel-raised:#202034;--line:#323249;
      --text:#f4f3fc;--muted:#a9a9c1;--green:#9ce7be;--blue:#b2b9ff;
      --green-dim:#17352f;--danger:#ffadb9;--focus:#c6b7ff;--radius:18px;
      --accent:#b4a5ff;--accent-strong:#917aff;--accent-deep:#322758;--ink:#1c1534;
      --surface:#11111e;--surface-up:#222238;--border-soft:#303047;
      --shadow:0 12px 30px #00000024;--sidebar-width:258px;--mobile-head:66px;
    }
    html{scrollbar-color:#55516d #10101b}
    body{background:radial-gradient(ellipse at 68% 0%,#24203c 0,transparent 35%),var(--bg);color:var(--text);font-variant-numeric:tabular-nums}
    body .app-main,body .workspace,body section,body .grid,body .grid>*,body .card{min-width:0;max-width:100%}
    body .workspace{max-width:1520px;padding-top:0}
    body .workspace h2{font-size:21px;letter-spacing:-.035em;font-weight:780}
    body .workspace h3{font-size:16px;letter-spacing:-.025em;font-weight:720}
    body .workspace h4{letter-spacing:-.02em;color:var(--text)}
    body .workspace label{font-size:12px;color:#c7c5d8;font-weight:650;line-height:1.4;margin-top:8px}
    body .workspace p.muted{color:var(--muted);line-height:1.55}
    body button{border:1px solid #3c3b55;background:#24233a;color:#eae7fb;border-radius:12px;min-height:44px;touch-action:manipulation}
    body button:not(:disabled):hover{background:#302d49;border-color:#615982;color:white}
    body button.primary{background:var(--accent);border-color:var(--accent);color:var(--ink);font-weight:820;box-shadow:none}
    body button.primary:not(:disabled):hover{background:#d0c4ff;border-color:#d0c4ff;color:var(--ink)}
    body button.primary:active{background:#a190f0;color:var(--ink)}
    body button:focus-visible,body input:focus-visible,body select:focus-visible,body textarea:focus-visible,body summary:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
    body input,body select,body textarea{background-color:#10101c;color:var(--text);border-color:#3c3b52;border-radius:12px;max-width:100%}
    body input:focus,body select:focus,body textarea:focus{border-color:var(--accent);background-color:#18172b}
    body input::placeholder,body textarea::placeholder{color:#8e8da5}
    body input[type=checkbox],body input[type=radio]{accent-color:var(--accent)}
    body input[type=file]{padding:10px;font-size:13px;border-style:dashed}
    body input[type=file]::file-selector-button{font:inherit;font-weight:700;color:#e8e2ff;background:#30284c;border:1px solid #554677;border-radius:9px;padding:9px;margin:0 9px 0 0;cursor:pointer}
    body .card{border:1px solid var(--line);border-radius:var(--radius);background:var(--panel);box-shadow:none;padding:22px;margin-bottom:16px}
    body .card>.card,body .card .grid>.card{background:#131320;border-color:#32334a}
    body .card:has(>.metric){background:linear-gradient(145deg,#222238,#171724 80%);border-color:#3b3856;border-radius:16px;min-height:92px}
    body .card>.metric{color:#f3f1ff;letter-spacing:-.045em;font-weight:790}
    body .card>small:first-child{color:#bab9d1}
    body .notice{background:#292131;border-color:#786052;color:#f0d7b6}
    body #status{background:#1b1930;border-color:#493d68;border-left:3px solid var(--accent);color:#e0d9fc}
    body #status:before{border-color:#74669f;color:#c9b9ff}
    body .pair{border-color:#34334a;align-items:flex-start}
    body .pair>*,body .pair b{min-width:0;overflow-wrap:anywhere}
    body .pair b{color:#f0edf9}
    body details{border-color:#3a3851;background:#121220;border-radius:13px}
    body details summary{color:#d7d1ef}
    body details[open] summary{color:var(--accent)}
    body .tablewrap{background:#121220;border:1px solid #35354c;border-radius:13px;overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch;overscroll-behavior-inline:contain}
    body table td,body table th{border-color:#303046}
    body table th{color:#cfcae4;background:#232239;font-weight:700}
    body table tbody tr:nth-child(even) td{background:#1e1d3060}
    body table tbody tr:hover td{background:#282641}
    body .bar,body progress,body progress::-webkit-progress-bar{background:#302e47}
    body progress::-webkit-progress-value{background:var(--accent)}
    body progress::-moz-progress-bar{background:var(--accent)}
    body .sidebar{background:linear-gradient(160deg,#11101d 0%,#141427 100%);border-color:#34324a;padding:25px 14px 16px}
    body .brand{gap:12px;padding:0 9px 24px}
    body .brand-mark{background:linear-gradient(140deg,#b9a9ff,#7d65e8);color:#1b1234;border:0;border-radius:13px;box-shadow:0 8px 26px #9279ff35;font-size:22px;font-weight:900;letter-spacing:-.1em}
    body .brand-mark::after{background:#fff3}
    body .brand-text strong{font-size:16px;font-weight:790;letter-spacing:-.04em}
    body .brand-text span{color:#aaa4c5;font-weight:650}
    body .brand-text b{color:var(--accent)}
    body #fiNavSearch{background:#1b192d;border-color:#3b3752;color:var(--text);min-height:44px;border-radius:12px}
    body #nav button{min-height:44px;border-radius:11px;color:#bab7d1;font-size:13px}
    body #nav button.active{background:#30274d;border-color:#6a5692;color:#f2eaff;font-weight:750}
    body #nav button.active::before{color:#c3b5ff}
    body #nav button.active::after{background:var(--accent);width:3px;left:2px}
    body #nav button:not(:disabled):hover{background:#23203a;border-color:#39334f}
    body .nav-label{color:#9993b5}
    body .sidebar-foot{border-color:#39354a;color:#a6a0be}
    body .topbar{border-color:#34334a;margin-bottom:20px;min-height:74px}
    body .crumb{color:#a6a1be}
    body .crumb span:last-child{font-size:17px;font-weight:800;color:#f7f3ff}
    body .source-pill{border-color:#454061;background:#232039;color:#ded6f7;font-size:11px}
    body .source-pill .source-dot{background:#a2e3b8}
    body .top-date{color:#b4aecb}
    body .hero{border-color:#605287;border-radius:22px;background:#1a1730;box-shadow:none;isolation:isolate}
    body .hero::before{opacity:.84;background-position:center 55%;filter:saturate(.7) hue-rotate(25deg)}
    body .hero::after{background:linear-gradient(90deg,rgba(18,16,36,.99) 0%,rgba(24,18,46,.92) 36%,rgba(33,22,61,.38) 86%),linear-gradient(0deg,#18152cbb,transparent)}
    body .hero-inner{padding:30px}
    body .hero-kicker{color:#d8cdfd;font-size:12px;letter-spacing:.04em}
    body .hero h1{font-weight:840;letter-spacing:-.06em;line-height:1.05;font-size:clamp(32px,4.2vw,56px);color:#ffffff;text-wrap:balance}
    body .hero p{color:#d1cbe5;font-size:14px;max-width:390px}
    body .hero-actions button.primary{background:var(--accent);border-color:var(--accent);color:var(--ink)}
    body .hero-actions button:not(.primary){background:#211b37;border-color:#8372ab;color:#eee7ff}
    body .dash-ledger{background:linear-gradient(150deg,#28223f,#191827 76%);border-color:#514568}
    body .dash-balance{font-weight:830;letter-spacing:-.045em}
    body .dash-mini-grid>div,body .dash-recent-grid>div{background:#141423;border-color:#3e3854;border-radius:12px}
    body .dash-tool{background:#1a192a;border-color:#36334c;border-radius:17px;gap:12px}
    body .dash-tool .tool-icon{background:#2b2851;color:#c6bcff;border-radius:13px}
    body .dash-tool:nth-child(2) .tool-icon{background:#283749;color:#a9dcff}
    body .dash-tool:nth-child(3) .tool-icon{background:#20403c;color:#a4efd5}
    body .dash-tool:nth-child(4) .tool-icon{background:#43334f;color:#e6c6ff}
    body .dash-tool small,body .fi-fixture-meta small,body .dash-card-head small{color:#aaa8c4}
    body .dash-fixture{background:#141423;border-color:#35354d;border-radius:13px}
    body .dash-fixture .fi-score{background:#27253d;border-radius:10px}
    body .dash-empty,body .dash-load{background:#12121e;border-color:#45415a;color:#bcb8d2}
    body .dash-load::before{border-top-color:var(--accent)}
    body .fi-toast{background:#29223e;border-color:#7765a8;color:#f0e9ff}
    body footer{color:#9e9ab5;border-color:#34324a}
    body #analysis>.card:first-child{border-color:#51466e;background:linear-gradient(145deg,#242039,#171724 70%)}
    body #scanner>.fi-scan-form{background:linear-gradient(150deg,#26213b,#171724 65%);border-color:#57476f}
    body #scanner .fi-scan-form>h2{font-size:25px;font-weight:820}
    body #scanner .fi-scan-form .grid{gap:12px}
    body #scanner .scan-offer-filter{padding:11px 12px;border:1px solid #4d426b;background:#24203a;border-radius:12px;min-height:48px;line-height:1.35}
    body #scanner .scan-offer-filter input{accent-color:var(--accent);width:20px;height:20px;flex-basis:20px}
    body #scanner #scanOfferHint{font-size:12px;margin:8px 1px 14px}
    body #scanStatus,body #sbStatus{background:#141321;border:1px solid #37344c;border-radius:11px;padding:10px 12px;font-size:12px;overflow-wrap:anywhere}
    body #scanResults .scan-summary-tile{background:#24213c;border-color:#4b4066;border-radius:13px}
    body #scanResults .scan-summary-tile strong{color:#f5efff}
    body #scanResults .scan-summary-tile small{color:#bcb3d6}
    body #scanResults .scan-match-group{border:1px solid #413952;background:#141423;border-radius:16px;padding:15px;margin-top:14px}
    body #scanResults .scan-match-head h4{color:#f7f4ff;font-size:17px}
    body #scanResults .scan-match-head .scan-match-count{color:#c6b6ff}
    body #scanResults .scan-prob-track{background:#3d3557}
    body #scanResults .scan-prob-fill{background:linear-gradient(90deg,#8771ff,#d0c1ff)}
    body #scanResults .scan-match-table td.scan-chance{color:#c7b9ff}
    body #scanResults .scan-match-table .scan-offer-price{display:inline-block;background:#203b33;color:#b0f2d0;border:1px solid #345848;padding:3px 7px;border-radius:7px;line-height:1.2;font-size:11px;font-weight:720;margin:5px 0 0}
    body #scanResults .scan-match-table .scan-player-name{color:#bdb7d0}
    body #sbPanel{border-color:#51426f;background:#171724}
    body #sbPanel h2{font-size:22px;letter-spacing:-.035em}
    body #sbPanel .sb-value-tiles{gap:10px}
    body #sbPanel .sb-value-tile{background:var(--tile-bg);border-radius:16px;min-height:112px;border-color:var(--tile-border);padding:13px}
    body #sbPanel .sb-value-tile[data-kind=positive]{--tile-bg:#17352e;--tile-color:#a1edc6;--tile-border:#406751}
    body #sbPanel .sb-value-tile[data-kind=neutral]{--tile-bg:#382e24;--tile-color:#ffdb91;--tile-border:#6d5638}
    body #sbPanel .sb-value-tile[data-kind=negative]{--tile-bg:#382431;--tile-color:#ffb6c4;--tile-border:#724756}
    body #sbPanel .sb-value-tile[aria-pressed=true]{border-color:var(--tile-color);background:var(--tile-bg);box-shadow:inset 0 0 0 1px var(--tile-color)}
    body #sbPanel .sb-value-tile:hover{border-color:var(--tile-color);color:var(--tile-color)}
    body #sbPanel .sb-value-tile small{color:#ddd3e0}
    body #sbPanel .sb-value-tile .sb-tile-count{font-weight:820;font-size:30px}
    body #sbPanel .sb-match{background:#121220;border-color:#3c354f;border-radius:15px}
    body #sbPanel .sb-match-title{background:#27223e;color:#f2edfc;padding:13px 14px}
    body #sbPanel .sb-match-title small,body #sbPanel .sb-row small{color:#b4adcb}
    body #sbPanel .sb-row{border-color:#37334b}
    body #sbPanel .sb-row>div:last-child{padding:6px 8px;border-radius:9px;background:#212037}
    body #sbPanel .sb-value-heading{font-size:17px;font-weight:760;color:#eee8fc}
    body #journal .bj-ticket,body #journal .bj-trend-panel,body #journal .bj-history-summary,body #journal .bj-ocr-file{background:#121220;border-color:#3b354e!important;border-radius:15px}
    body #journal .bj-ticket h4{font-size:16px;color:#f4eeff}
    body #journal .bj-month strong{color:#f2eaff}
    body #journal .bj-day{background:#222238;border-color:#3b3850}
    body #journal .bj-day.bj-positive{background:#24533e;color:#b6f3cc}
    body #journal .bj-day.bj-negative{background:#5b2c3d;color:#ffd2da}
    body #journal .bj-day[aria-pressed=true]{outline:2px solid var(--accent);outline-offset:1px}
    body #journal .bj-leg textarea{background:#10101c}
    body #bjCapitalOverview .grid>.card:first-child{background:linear-gradient(135deg,#3b2e68,#231b3b);border-color:#70609a}
    body #bjCapitalOverview .grid>.card:first-child .metric{color:#f4efff}
    body #bjCapitalOverview .grid>.card:first-child small{color:#d2c7ee}
    .fi-module-rail{display:none}
    .fi-module-rail button{white-space:nowrap;min-width:0}
    .fi-rail-status{font-size:11px;color:#b1aac7;padding:3px 3px 1px;line-height:1.35;overflow-wrap:anywhere;flex:1;min-width:0}.fi-rail-status-row{display:flex;align-items:center;gap:8px}.fi-rail-status-row:has(.fi-rail-status:empty):has(button[hidden]){display:none}
    @media(min-width:801px){
      body .workspace{padding-left:clamp(24px,3vw,48px);padding-right:clamp(24px,3vw,48px)}
      body #scanner .fi-scan-form>.grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr))}
      body #scanner .fi-scan-form>.grid>div:has(#scanMarket){grid-column:auto}
      body #sbPanel .sb-row>div:last-child{text-align:center}
    }
    @media(max-width:800px){
      :root{--sidebar-width:min(330px,89vw);--mobile-head:64px}
      html{scroll-padding-top:calc(var(--mobile-head) + env(safe-area-inset-top) + 60px);scroll-padding-bottom:calc(86px + env(safe-area-inset-bottom))}
      body{background:radial-gradient(ellipse at 80% 0%,#25203e 0,transparent 34%),var(--bg)}
      body .app-main{margin-left:0;width:100%;min-width:0}
      body .workspace{padding:0 14px calc(92px + env(safe-area-inset-bottom));max-width:100%}
      body .topbar{position:sticky;top:0;z-index:42;min-height:calc(var(--mobile-head) + env(safe-area-inset-top));padding:env(safe-area-inset-top) 14px 0;margin:0 -14px 12px;gap:8px;border-color:#3b3554;background:rgba(15,14,27,.96);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
      body .topbar-left{gap:10px;overflow:hidden}
      body .crumb{display:flex;flex-direction:column;align-items:flex-start;gap:1px;line-height:1.1;min-width:0;white-space:nowrap}
      body .crumb>span:first-child{display:block;color:#a9a1c8;font-size:10px;letter-spacing:.01em;font-weight:650}
      body .crumb .slash{display:none}
      body .crumb span:last-child{font-size:18px;line-height:1.3;letter-spacing:-.035em;max-width:100%;overflow:hidden;text-overflow:ellipsis}
      body .menu-toggle{display:grid;place-items:center;min-height:44px;width:44px;flex:0 0 44px;background:#28213f;border-color:#51416f;border-radius:13px}
      body .menu-toggle i,body .menu-toggle i::before,body .menu-toggle i::after{background:#d7caff}
      body .topbar-right{gap:0;flex-shrink:0}
      body .source-pill{padding:6px 9px;font-size:10px;line-height:1.2;border-radius:9px}
      body .sidebar{height:100dvh;padding-top:max(18px,env(safe-area-inset-top));padding-bottom:max(14px,env(safe-area-inset-bottom));z-index:80;border-right:1px solid #494161}
      body .mobile-backdrop{z-index:75;background:#080810b8}
      body #nav button{min-height:47px;font-size:14px;padding:10px 12px}
      body #fiNavSearch{font-size:16px}
      body .mobile-dock{z-index:65;left:10px;right:10px;bottom:calc(8px + env(safe-area-inset-bottom));padding:5px 5px 6px;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;border:1px solid #49415f;border-radius:23px;background:rgba(28,25,44,.96);box-shadow:0 8px 35px #0009;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
      body .mobile-dock button{min-height:56px;padding:5px 1px;border-radius:17px;gap:3px;color:#b6b0ca;background:transparent;border:1px solid transparent;font-size:10px;font-weight:700}
      body .mobile-dock button .dock-icon{font-size:22px;line-height:1.02;color:#b8afd9}
      body .mobile-dock button.active{background:#a995ff;border-color:#c1b2ff;color:#201536;box-shadow:0 3px 12px #9379ff38}
      body .mobile-dock button.active .dock-icon{color:#201536}
      body .mobile-dock button:not(.active):hover{background:#36304a;border-color:#4a405e}
      body.fi-keyboard-open .mobile-dock{display:none}
      body.nav-open .mobile-dock{visibility:hidden}
      body .fi-toast{bottom:calc(86px + env(safe-area-inset-bottom));border-radius:13px;left:14px;right:14px}
      body .card{padding:16px;border-radius:17px;margin-bottom:12px}
      body .workspace h2{font-size:20px}
      body .workspace h3{font-size:16px}
      body .workspace p.muted,body .workspace small{overflow-wrap:anywhere}
      body .workspace label{font-size:12px;line-height:1.35}
      body input:not([type=checkbox]):not([type=radio]),body select,body textarea{font-size:16px;width:100%;max-width:100%;min-height:48px;padding:11px 12px;box-sizing:border-box}
      body input[type=date]{-webkit-appearance:none;appearance:none;min-width:0;width:100%;overflow:hidden;padding-right:8px}
      body input[type=date]::-webkit-date-and-time-value{text-align:left;min-width:0}
      body select:not([multiple]){padding-right:30px;background-position:calc(100% - 16px) 50%,calc(100% - 11px) 50%}
      body textarea{line-height:1.45}
      body .workspace button:not(.stat-tip):not(.bj-day){min-height:46px}
      body .workspace button.primary{min-height:50px}
      body .workspace .actions{gap:9px;align-items:stretch}
      body .workspace .actions button{min-width:0;word-break:normal;white-space:normal;flex:1 1 124px;font-size:13px}
      body .workspace .actions button.primary{flex:1.2 1 140px}
      body .grid{gap:10px}
      body .grid>.card{margin-bottom:0}
      body .grid:has(>.card>.metric){grid-template-columns:repeat(2,minmax(0,1fr))}
      body .grid:has(>.card>.metric)>.card:has(>.metric){padding:12px;min-height:85px}
      body .card .metric{font-size:25px}
      body .notice,body #status{padding:10px 12px;font-size:12px;margin-bottom:12px}
      body .tablewrap{border-radius:11px;max-width:100%}
      body table td,body table th{padding:11px 10px;font-size:12px}
      body .heat td,body .heat th{padding:7px 4px;font-size:11px}
      body .hero{min-height:0;border-radius:19px}
      body .hero-inner{padding:22px 18px;width:100%;max-width:none}
      body .hero::after{background:linear-gradient(90deg,#17132aee,#17132a99 73%,#17132a70),linear-gradient(0deg,#17132ab8,transparent)}
      body .hero h1{font-size:35px;max-width:none;margin-bottom:7px}
      body .hero p{max-width:290px;font-size:13px}
      body .hero-kicker{font-size:11px;margin-bottom:8px}
      body .hero-actions{display:grid;grid-template-columns:1.1fr 1fr;gap:8px;margin-top:17px}
      body .hero-actions button{font-size:12px;padding:10px 7px;min-width:0;white-space:normal}
      body .dash-hero-grid{gap:12px;margin-bottom:12px}
      body .dash-ledger{padding:16px}
      body .dash-balance{font-size:34px;margin:6px 0 12px}
      body .dash-mini-grid{gap:8px}
      body .dash-mini-grid>div{padding:10px}
      body .dash-tool-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-bottom:12px}
      body .dash-tool{padding:12px 10px;min-height:75px;border-radius:14px;gap:8px}
      body .dash-tool .tool-icon{width:34px;height:34px;flex-basis:34px;font-size:20px;border-radius:10px}
      body .dash-tool strong{font-size:13px}
      body .dash-tool small{font-size:11px;line-height:1.3}
      body .dash-tool .tool-arrow{display:none}
      body .dash-main-grid{grid-template-columns:minmax(0,1fr);gap:12px}
      body .dash-side{grid-template-columns:minmax(0,1fr);gap:12px}
      body .dash-schedule-controls{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      body .dash-schedule-controls>button{grid-column:1/-1}
      body .dash-fixture{grid-template-columns:54px minmax(0,1fr) auto;gap:9px;padding:10px 9px}
      body .dash-fixture button{font-size:11px;padding:8px 8px;min-height:44px!important}
      body .fi-fixture-meta strong{font-size:13px;line-height:1.4}
      body .fi-fixture-meta small{font-size:10px}
      body .fi-score strong{font-size:15px}
      .fi-module-rail{display:flex;flex-direction:column;position:sticky;top:calc(var(--mobile-head) + env(safe-area-inset-top));z-index:39;background:#10101dee;padding:6px 0 9px;margin:0 0 12px;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
      .fi-module-rail .fi-rail-buttons{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;padding:4px;border:1px solid #3d3657;border-radius:15px;background:#1b182c;min-width:0}
      body .fi-module-rail button{border:1px solid transparent;background:transparent;color:#c5bdd7;border-radius:10px;min-height:44px!important;padding:7px 4px;font-size:12px;line-height:1.3;font-weight:720}
      body .fi-module-rail button[aria-pressed=true]{background:#b4a5ff;border-color:#c9baff;color:#211738}
      .fi-module-rail .fi-rail-status:empty{display:none}
      body .fi-module-rail .fi-mini-stop{min-height:32px!important;padding:5px 9px;border:1px solid #6c485b;color:#ffc4ce;background:#39243a;border-radius:9px;font-size:11px;flex-shrink:0}
      #scanner[data-fi-panel=setup] #sbPanel,#scanner[data-fi-panel=setup] #scanResultFilters,#scanner[data-fi-panel=setup] #scanResults{display:none!important}
      #scanner[data-fi-panel=results]>.fi-scan-form,#scanner[data-fi-panel=results] #sbPanel{display:none!important}
      #scanner[data-fi-panel=value]>.fi-scan-form,#scanner[data-fi-panel=value] #scanResultFilters,#scanner[data-fi-panel=value] #scanResults{display:none!important}
      body #scanner[data-fi-panel=results] #scanResults:empty{display:block;padding:24px 18px;background:#171724;border:1px dashed #504466;border-radius:16px;text-align:center;color:#bbb4d2}
      body #scanner[data-fi-panel=results] #scanResults:empty::after{content:'Uruchom skan w zakładce Filtry, aby zobaczyć wyniki.'}
      body #scanner .fi-scan-form{padding:16px}
      body #scanner .fi-scan-form>h2{font-size:24px}
      body #scanner .fi-scan-form>.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:end}
      body #scanner .fi-scan-form>.grid>div:has(#scanLeague),body #scanner .fi-scan-form>.grid>div:has(#scanMarket),body #scanner #scanRosterBox,body #scanner #scanExactScoreBox{grid-column:1/-1}
      body #scanner .fi-scan-form>.grid>div{min-width:0}
      body #scanner .fi-scan-form .actions{display:grid;grid-template-columns:1.6fr 1fr;gap:8px}
      body #scanner .fi-scan-form .actions button{font-size:14px;min-height:50px}
      body #scanResultFilters{padding:13px}
      body .scan-filter-controls{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:9px}
      body .scan-filter-controls>div:first-child{grid-column:1/-1}
      body .scan-filter-controls button{align-self:end;font-size:12px;white-space:normal}
      body #scanResults>.card{padding:12px}
      body #scanResults .scan-summary-grid{gap:7px;margin:12px 0}
      body #scanResults .scan-summary-tile{padding:10px 8px}
      body #scanResults .scan-summary-tile strong{font-size:23px}
      body #scanResults .scan-summary-tile small{font-size:11px;line-height:1.3}
      body #scanResults .scan-match-group{padding:11px;border-radius:14px}
      body #scanResults .scan-match-head{gap:9px}
      body #scanResults .scan-match-head h4{font-size:17px;line-height:1.35}
      body #scanResults .scan-match-head .scan-match-tools{width:100%;justify-content:space-between}
      body #scanResults .scan-match-tools button{min-height:42px;font-size:12px}
      body #scanResults .scan-match-table{display:block;white-space:normal;width:100%}
      body #scanResults .scan-match-table tbody{display:block}
      body #scanResults .scan-match-table tr:first-child:has(th){display:none}
      body #scanResults .scan-match-table tr{display:grid;grid-template-columns:minmax(0,1fr) minmax(75px,.43fr);gap:6px 10px;background:#1b192e;border-color:#39344e;padding:12px 10px;align-items:start}
      body #scanResults .scan-match-table td{background:transparent!important;border:0!important;padding:0!important;text-align:left!important;min-width:0!important;max-width:none!important;overflow-wrap:anywhere;white-space:normal}
      body #scanResults .scan-match-table td:first-child{grid-column:1;grid-row:1}
      body #scanResults .scan-match-table td:nth-child(2){grid-column:2;grid-row:1;text-align:right!important;align-self:center;font-size:17px}
      body #scanResults .scan-match-table td:nth-child(3),body #scanResults .scan-match-table td:nth-child(4){font-size:11px;color:#bdb6d2}
      body #scanResults .scan-match-table td:nth-child(4){text-align:right!important}
      body #scanResults .scan-match-table td:nth-child(5){grid-column:1/-1;font-size:11px;color:#b0a8c8}
      body #scanResults .scan-match-table td[data-label]::before{color:#a6a0c0}
      body #scanResults .scan-match-table .scan-event{font-size:14px;font-weight:720}
      body #scanResults .scan-prob-track{width:65px;height:5px}
      body #scanResults .tablewrap{overflow:visible}
      body #sbPanel{padding:14px}
      body #sbPanel .sb-controls{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      body #sbPanel .sb-controls>div:first-child{grid-column:1/-1}
      body #sbPanel .sb-controls label{font-size:12px}
      body #sbPanel .sb-actions{display:grid;grid-template-columns:1.4fr 1fr;gap:7px}
      body #sbPanel .sb-actions button{font-size:12px;padding:10px 7px;white-space:normal}
      body #sbPanel .sb-value-tiles{gap:6px;margin:14px 0}
      body #sbPanel .sb-value-tile{padding:10px 7px;min-width:0;min-height:104px;gap:5px;border-radius:13px}
      body #sbPanel .sb-value-tile .sb-tile-label{font-size:12px;line-height:1.25;white-space:normal}
      body #sbPanel .sb-value-tile .sb-tile-count{font-size:25px}
      body #sbPanel .sb-value-tile small{font-size:10px}
      body #sbPanel .sb-row{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;padding:13px 12px}
      body #sbPanel .sb-row .sb-event{grid-column:1/-1}
      body #sbPanel .sb-row .sb-event strong{font-size:15px;line-height:1.4;font-weight:720}
      body #sbPanel .sb-row>div:not(.sb-event){background:#211f34;border-radius:10px;padding:8px;min-width:0}
      body #sbPanel .sb-row>div:last-child{background:#28243d}
      body #sbPanel .sb-row small{font-size:11px;line-height:1.3}
      body #sbPanel .sb-row strong{font-size:16px}
      body #sbPanel #sbMore{width:100%}
      body #journal .fi-journal-rail .fi-rail-buttons{grid-template-columns:repeat(4,minmax(0,1fr));gap:3px}
      body #journal .fi-journal-rail button{font-size:11px;padding:7px 2px}
      body #journal .fi-journal-rail .fi-journal-add{background:#b4a5ff;color:#211738;font-weight:800}
      body #journal>.card{scroll-margin-top:8px}
      body #journal>.card:first-of-type{padding:16px}
      body #journal #bjNew{font-size:12px;padding:9px 11px;white-space:normal;flex-shrink:0;max-width:124px}
      body #bjCapitalOverview .grid{grid-template-columns:repeat(2,minmax(0,1fr))}
      body #bjCapitalOverview .grid>.card:first-child{grid-column:1/-1;padding:17px;min-height:108px}
      body #bjCapitalOverview .grid>.card:first-child .metric{font-size:33px}
      body #bjTotals .grid,body #bjMonthStats .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
      body #journal .bj-capital-opening{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
      body #journal .bj-capital-opening>div{min-width:0}
      body #journal .bj-day{min-height:49px;padding:5px 1px;border-radius:9px;font-size:12px}
      body #journal .bj-calendar-grid{gap:4px}
      body #journal .bj-trend-panel{padding:12px}
      body #journal .bj-history-filter{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      body #journal .bj-history-filter>div:has(#bjSearch){grid-column:1/-1}
      body #journal .bj-leg{grid-template-columns:minmax(0,1fr) 68px 42px!important;align-items:stretch;gap:6px;margin:8px 0}
      body #journal .bj-leg textarea{min-height:90px!important;font-size:16px!important;padding:9px;line-height:1.35}
      body #journal .bj-leg input{padding:8px 5px}
      body #journal .bj-leg button{padding:5px}
      body #journal #bjFormCard .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      body #journal #bjFormCard .grid>div:has(#bjBook),body #journal #bjFormCard .grid>div:has(#bjRef){grid-column:1/-1}
      body #journal #bjFormCard #bjAddLeg{width:100%;margin:5px 0 12px}
      body #journal #bjOCRQueue .bj-ocr-file{padding:11px}
      body #journal .bj-ticket{padding:14px}
      body #journal .bj-ticket .actions button{min-height:44px}
      body #journal .bj-ticket .pair{font-size:13px}
      body #journal .bj-ticket .pair>span{max-width:70%}
    }
    @media(max-width:380px){
      body .workspace{padding-left:10px;padding-right:10px}
      body .topbar{padding-left:10px;padding-right:10px;margin-left:-10px;margin-right:-10px}
      body .crumb>span:first-child{font-size:9px}
      body .crumb span:last-child{font-size:16px}
      body .card{padding:13px}
      body .mobile-dock{left:6px;right:6px;gap:2px}
      body .mobile-dock button{font-size:9px}
      body .hero-inner{padding:20px 15px}
      body .hero h1{font-size:31px}
      body .dash-tool{padding:10px 8px;gap:7px}
      body .dash-tool .tool-icon{width:30px;height:30px;flex-basis:30px}
      body .dash-tool strong{font-size:12px}
      body .dash-tool small{font-size:10px}
      body .dash-fixture{grid-template-columns:48px minmax(0,1fr) auto;gap:7px}
      body #sbPanel{padding:12px}
      body #sbPanel .sb-value-tile{padding:9px 5px}
      body #sbPanel .sb-value-tile .sb-tile-label{font-size:11px}
      body #sbPanel .sb-value-tile .sb-tile-count{font-size:23px}
      body #sbPanel .sb-value-tile small{font-size:9.5px}
      body #scanResults .scan-summary-tile{padding:9px 6px}
      body #scanResults .scan-summary-tile strong{font-size:21px}
    }
    @media(prefers-reduced-motion:reduce){body .mobile-dock,body .fi-module-rail{scroll-behavior:auto!important}}
    `;
    document.head.append(css);

    function boot(){
        const mobile=matchMedia('(max-width:800px)');
        // Replace decorative glyphs with clear, consistent labels; the original navigation handlers remain.
        const dock=$('fiMobileDock');
        if(dock){
            const glyphs={dashboard:'⌂',scanner:'⌕',analysis:'◉',journal:'▤'};
            for(const b of dock.querySelectorAll('button[data-fi-go]')){
                const icon=b.querySelector('.dock-icon');
                if(icon&&glyphs[b.dataset.fiGo])icon.textContent=glyphs[b.dataset.fiGo];
            }
        }
        const scanner=$('scanner'),form=scanner?.querySelector(':scope > .card');
        if(scanner&&form&&$('scanStart')&&$('sbPanel')&&$('scanResults')){
            form.classList.add('fi-scan-form');
            const rail=document.createElement('div');rail.className='fi-module-rail fi-scanner-rail';rail.id='fiScannerRail';
            const buttons=document.createElement('div');buttons.className='fi-rail-buttons';buttons.setAttribute('role','group');buttons.setAttribute('aria-label','Widok skanera');
            const statusRow=document.createElement('div');statusRow.className='fi-rail-status-row';
            const status=document.createElement('div');status.className='fi-rail-status';status.setAttribute('role','status');
            const stop=document.createElement('button');stop.type='button';stop.className='fi-mini-stop';stop.textContent='Przerwij';stop.hidden=true;
            stop.onclick=()=>{if(typeof scanBusy!=='undefined'&&scanBusy)$('scanStop')?.click();else if($('sbStop')&&!$('sbStop').disabled)$('sbStop').click();};
            statusRow.append(status,stop);
            const views=[['setup','Filtry'],['results','Wyniki'],['value','Value']];
            const byKey=new Map();
            let autoOpen=false;
            function choose(key,scroll=true){
                if(!byKey.has(key))return;
                scanner.dataset.fiPanel=key;
                for(const [id,b] of byKey)b.setAttribute('aria-pressed',String(id===key));
                if(scroll&&mobile.matches&&document.body.dataset.view==='scanner')window.scrollTo({top:0,behavior:'auto'});
                if(scroll&&typeof scanContext!=='undefined'&&!scanContext&&key!=='setup')status.textContent='Najpierw uruchom skan w zakładce Filtry.';
            }
            for(const [key,label] of views){
                const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.fiScanPanel=key;
                b.setAttribute('aria-controls',key==='setup'?(form.id||'fiScannerForm'):key==='results'?'scanResults':'sbPanel');
                b.onclick=()=>choose(key);byKey.set(key,b);buttons.append(b);
            }
            if(!form.id)form.id='fiScannerForm';
            rail.append(buttons,statusRow);scanner.insertBefore(rail,form);choose('setup',false);
            $('scanStart').addEventListener('click',()=>{if(mobile.matches&&scanner.dataset.fiPanel==='setup')autoOpen=true;});
            $('scanStop')?.addEventListener('click',()=>{autoOpen=false;});
            function sync(){
                const scan=$('scanStatus')?.textContent||'',offer=$('sbStatus')?.textContent||'';
                if(scan.startsWith('Skan zakończony.')&&autoOpen){
                    autoOpen=false;
                    if(mobile.matches&&scanner.dataset.fiPanel==='setup'&&document.body.dataset.view==='scanner')choose('results');
                }
                if(scan.startsWith('Przerwano.'))autoOpen=false;
                const scanning=typeof scanBusy!=='undefined'&&scanBusy;
                const checking=/Weryfikacja oferty Superbet:/.test(offer);
                stop.hidden=!(scanning||checking);
                const verified=offer.match(/(\d+)\/(\d+) meczów sprawdzonych/);
                status.textContent=scanning?'Skanowanie danych ESPN…':checking?'Weryfikacja linii i kursów Superbet…':scan.startsWith('Skan zakończony.')&&verified?'Oferta sprawdzona: '+verified[1]+'/'+verified[2]+' meczów':scan.startsWith('Skan zakończony.')?'Skan danych zakończony · sprawdzanie oferty':scan.startsWith('Przerwano.')?'Skan przerwany':(!scanContext&&scanner.dataset.fiPanel!=='setup')?'Najpierw uruchom skan w zakładce Filtry.':'';
            }
            if(typeof MutationObserver!=='undefined'){
                const obs=new MutationObserver(sync);
                for(const el of [$('scanStatus'),$('sbStatus')])if(el)obs.observe(el,{childList:true,characterData:true,subtree:true});
            }
            sync();
        }
        // Journal shortcuts are scroll targets, not replacement panels, so editing/OCR
        // and existing scrollIntoView handlers continue to work even on phones.
        const journal=$('journal');
        if(journal&&$('bjNew')){
            const cards=[...journal.querySelectorAll(':scope > .card')];
            const overview=$('bjCapitalOverview')?.closest('.card'),capital=$('bjOpening')?.closest('.card'),calendar=$('bjCalendar')?.closest('.card'),history=$('bjList')?.closest('.card');
            if(overview&&capital&&calendar&&history&&cards.length){
                const rail=document.createElement('div');rail.className='fi-module-rail fi-journal-rail';
                const buttons=document.createElement('div');buttons.className='fi-rail-buttons';buttons.setAttribute('role','group');buttons.setAttribute('aria-label','Skróty dziennika');
                for(const [label,target] of [['Saldo',overview],['Kalendarz',calendar],['Kupony',history]]){
                    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{if(target===overview)window.scrollTo({top:0,behavior:'auto'});else target.scrollIntoView({block:'start',behavior:'smooth'});};buttons.append(b);
                }
                const add=document.createElement('button');add.type='button';add.className='fi-journal-add';add.textContent='+ Dodaj';add.onclick=()=>$('bjNew').click();buttons.append(add);
                rail.append(buttons);journal.insertBefore(rail,cards[0]);
                const quickCap=document.createElement('button');quickCap.type='button';quickCap.textContent='Kapitał i operacje';quickCap.className='fi-capital-shortcut';quickCap.onclick=()=>capital.scrollIntoView({block:'start',behavior:'smooth'});quickCap.style.width='100%';
                overview.append(quickCap);
            }
        }
        // Keep the bottom dock out of the way of the native soft keyboard.
        if(window.visualViewport){
            const adjust=()=>{
                const active=document.activeElement,editable=active?.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,[contenteditable=true]');
                document.body.classList.toggle('fi-keyboard-open',Boolean(mobile.matches&&editable&&window.innerHeight-window.visualViewport.height>130));
            };
            window.visualViewport.addEventListener('resize',adjust,{passive:true});
            document.addEventListener('focusin',adjust);document.addEventListener('focusout',()=>setTimeout(adjust,100));mobile.addEventListener('change',adjust);
        }
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
