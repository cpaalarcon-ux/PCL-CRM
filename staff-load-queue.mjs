// One workspace read at a time. A request that arrives while a read is running shares a single follow-up read,
// so three quick saves cost two full reads instead of three. A caller always receives a read that started
// after its own call, so it never sees data older than the write it just made. When merge is given, the
// follow-up read covers every queued caller's options (for example each caller's workspace groups).
export function createLoadQueue(run,merge=null){
 let active=null,queued=null,queuedOptions=null;
 function load(options={}){
  if(!active){active=run(options).finally(()=>{active=null;});return active;}
  if(!queued){
   queuedOptions=options;
   queued=active.catch(()=>{}).then(()=>{const next=queuedOptions;queued=null;queuedOptions=null;return load(next);});
  }else if(merge)queuedOptions=merge(queuedOptions,options);
  return queued;
 }
 return load;
}
