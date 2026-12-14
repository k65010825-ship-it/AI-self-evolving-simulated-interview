/* ABYSS Page Action Router v3. Use existing page functionality for local controls.
 * External actions route through the parent shell, or work in a standalone page.
 * No fabricated network/agent results.
 */
(()=>{'use strict';
if(window.__ABYSS_ACTION_ROUTER__)return;window.__ABYSS_ACTION_ROUTER__=true;
const file=location.pathname.split('/').pop();
const page=(file.match(/^(\d\d)_/)||[])[1]||'';
const destinations={guide:'guide',trial:'trial',report:'report',history:'history',growth:'growth',lab:'lab',training:'training',arena:'arena',rewards:'rewards',map:'guide'};
const canonical={home:'guide',command:'guide',roles:'trial',practice:'trial',startInterview:'trial',tasks:'training',shop:'rewards',zone:'arena'};
const actionButtons={
 '02':{reportGoHome:'guide',reportAgain:'trial',reportStartEmpty:'trial'},
 '03':{home:'guide',drawerReport:'report'},
 '04':{goTasks:'training',goArena:'arena',goHistory:'history',goPractice:'trial',returnHome:'guide'},
 '05':{home:'guide',practiceAgain:'trial'},
 '06':{home:'guide'},
 '07':{home:'guide'},
 '08':{home:'guide'}
};
const map=actionButtons[page]||{};
function target(t){const k=canonical[t]||t;return destinations[k]||null}
function go(t){const k=target(t);if(!k)return false;
 if(window.parent!==window){
   try{if(typeof window.top.ABYSS_SITE?.open==='function'){window.top.ABYSS_SITE.open(k);return true}}catch(_){}
   try{window.top.postMessage({type:'abyss:integration:navigate',page:k},'*');return true}catch(_){}
   return false; // NEVER load a second index.html into an iframe.
 }
 location.href='../index.html?open='+encodeURIComponent(k);
 return true;
}
window.ABYSS_NAV_TO=go;
// Catch native button clicks in capture phase. Avoid double routing from old incomplete handlers.
document.addEventListener('click',e=>{
 const btn=e.target.closest('button[id],a[id]');if(!btn)return;
 const dest=map[btn.id];if(!dest)return;
 if(btn.id==='drawerReport'){
  // Retain page's selected-session event; existing code dispatches report navigation
  // with selected id, handled by the central bridge. Standalone pages need fallback.
  if(window.parent===window){e.preventDefault();e.stopImmediatePropagation();go(dest)}
  return;
 }
 e.preventDefault();e.stopImmediatePropagation();go(dest);
},true);
})();