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
