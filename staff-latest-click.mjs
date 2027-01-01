// Opening a record takes a moment. A second click in that time used to be dropped, so the page stayed on the client opened first.
// The last record clicked is kept and opened as soon as the one in progress is finished, unless the person chose to stay where they were.
export function createLatestClick({busy,going,move}){
 let next=null;
 return {
  go(hash,options){
   if(!busy())return move(hash,options);
   next=hash===going()?null:{hash,options};
   return Promise.resolve(false);
  },
  finished(stayed=false){const last=next;next=null;if(last&&!stayed)return move(last.hash,last.options);return null;},
 };
}
// A menu link is a plain address link. While a page is opening, its click is kept here before the browser changes the address,
// so no extra Back step is made. At any other time the link works as usual.
export function keepLinkClick(event,{busy,isPage,go}){
 if(!busy()||event.defaultPrevented||event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return false;
 const link=event.target.closest?.('a[href^="#"]');
 if(!link||link.target&&link.target!=='_self'||link.hasAttribute('download')||!isPage(link.hash))return false;
 event.preventDefault();go(link.hash);return true;
}
