// Smart Back: where a detail screen was opened from, and the list state to put back when the person returns.
// A returnTo value is only ever one of this app's own in-page routes; anything else is dropped, so it can never send a person to another site.
import {readToolPage,TOOL_PAGES} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
const VIEW=/^[a-z][a-z_]{1,29}$/,ID=/^[A-Za-z0-9_-]{1,64}$/,TAB=/^[A-Za-z0-9 &\/-]{1,60}$/;
export function safeReturnHash(raw){
 const text=String(raw||'').trim().replace(/^#/,'');
 if(!text||text.length>120||/[^\w\-=&%.+]/.test(text))return '';
 let params;try{params=new URLSearchParams(text);}catch{return '';}
 const keys=[...params.keys()];
 // A list opened from a section's front page carries its tab, for example view=clients&tab=register. Back must open that list, not Home.
 if(keys.length===2&&keys[0]==='view'&&keys[1]==='tab'&&VIEW.test(params.get('view'))&&TAB.test(params.get('tab')))return '#'+params;
 // A tool page: view=documents&page=incoming, with &item= when it shows one record.
 if(keys[0]==='view'&&keys[1]==='page'&&(keys.length===2||keys.length===3&&keys[2]==='item'))return readToolPage(params.get('view'),params.get('page'),params.get('item')||'')?.page===params.get('page')?'#'+params:'';
 if(keys.length!==1)return '';
 const key=keys[0],value=params.get(key)||'';
 if(key==='view')return VIEW.test(value)?'#view='+value:'';
 if(['task','client','project'].includes(key))return ID.test(value)?'#'+key+'='+value:'';
 return '';
}
export function returnLabel(hash){
 const h=safeReturnHash(hash);
 if(h==='#view=home'||!h)return 'Back to Home';
 if(h.startsWith('#project='))return 'Back to the project';
 if(h.startsWith('#task='))return 'Back to the task';
 if(h.startsWith('#client='))return 'Back to the client';
 const page=new URLSearchParams(h.slice(1)).get('page');
 if(page)return 'Back to '+TOOL_PAGES[page].title;
 if(/^#view=clients(&|$)/.test(h))return 'Back to Clients';
 if(/^#view=projects(&|$)/.test(h))return 'Back to Projects & Tasks';
 return 'Back to the list';
}
// A list screen becomes a "from" only when the person is going deeper; detail to detail keeps the original place.
export function chooseReturn({currentHash,currentIsDetail,carried,nextIsDetail}){
 if(!nextIsDetail)return '';
 if(currentIsDetail)return safeReturnHash(carried);
 return safeReturnHash(currentHash)||'#view=home';
}
export function createReturnStore(storage,{max=20,key='pcl-return-state-v1'}={}){
 const read=()=>{try{const v=JSON.parse(storage?.getItem(key)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}};
 const write=v=>{try{storage?.setItem(key,JSON.stringify(v));}catch{}};
 return {
  save(hash,state){const h=safeReturnHash(hash);if(!h)return false;const all=read();delete all[h];all[h]={state,at:Date.now()};const names=Object.keys(all);for(const old of names.slice(0,Math.max(0,names.length-max)))delete all[old];write(all);return true;},
  peek(hash){const h=safeReturnHash(hash);return h?read()[h]?.state||null:null;},
  take(hash){const h=safeReturnHash(hash);if(!h)return null;const all=read(),found=all[h]?.state||null;if(found){delete all[h];write(all);}return found;},
  clear(){write({});}
 };
}
