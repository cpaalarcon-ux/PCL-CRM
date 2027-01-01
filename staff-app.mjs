// PCL Nexus as an installed app (Chrome and Edge on Windows, Mac and Android), and the connection notice for every browser.
// Nothing about a client, a task or a tax record is kept on the device: the worker stores only the "You are offline" screen.
// Registering the worker asks the person for nothing. Notification permission is still asked only from the Messenger's settings.
export const SW_URL='staff-sw.js';
export const OFFLINE_TEXT='You are offline. Keep this page open. Anything not yet saved has not reached Nexus.';
export const ONLINE_TEXT='You are back online. If something was not saved, save it again now.';
export const BACK_ONLINE_MS=8000;

// Buttons marked data-install-app stay hidden until the browser says this site can be installed here.
export function installButtons(win){
 const doc=win.document,buttons=()=>[...doc.querySelectorAll('[data-install-app]')];
 let offer=null;
 const show=()=>{for(const b of buttons())b.hidden=!offer;};
 win.addEventListener('beforeinstallprompt',event=>{event.preventDefault();offer=event;show();});
 win.addEventListener('appinstalled',()=>{offer=null;show();});
 // The account menu draws its button later, so presses are heard on the page and a new button is shown or hidden as soon as it is drawn.
 doc.addEventListener('pcl-account-menu',show);
 doc.addEventListener('click',async e=>{
  if(!e.target.closest?.('[data-install-app]'))return;
  // The browser accepts one prompt per offer. If the person says no, the browser decides when to offer again.
  const current=offer;if(!current)return;
  offer=null;show();
  try{await current.prompt();}catch{ /* The browser withdrew the offer. */ }
 });
}

export function connectionNotice(win){
 const doc=win.document;let bar=null,timer=0;
 // An open form covers the page, so the notice moves into it.
 const home=()=>doc.querySelector('#editor[open]')||doc.body;
 function show(text,offline){
  win.clearTimeout(timer);
  if(!bar){bar=doc.createElement('div');bar.id='connectionBar';bar.setAttribute('role','status');}
  bar.className='connection-bar'+(offline?' offline':'');
  if(bar.parentElement!==home())home().append(bar);
  bar.textContent=text;
 }
 const offline=()=>show(OFFLINE_TEXT,true);
 win.addEventListener('offline',offline);
 win.addEventListener('online',()=>{if(!bar)return;show(ONLINE_TEXT,false);timer=win.setTimeout(()=>{bar?.remove();bar=null;},BACK_ONLINE_MS);});
 const editor=doc.querySelector('#editor');
 if(editor&&win.MutationObserver)new win.MutationObserver(()=>{if(bar&&bar.parentElement!==home())home().append(bar);}).observe(editor,{attributes:true,attributeFilter:['open']});
 if(win.navigator.onLine===false)offline();
}

export async function registerWorker(win){
 try{await win.navigator.serviceWorker?.register(SW_URL);}catch{ /* Nexus works the same without it; only the offline screen is missing. */ }
}

export function startApp(win){installButtons(win);connectionNotice(win);void registerWorker(win);}
if(globalThis.window?.document)startApp(globalThis.window);
