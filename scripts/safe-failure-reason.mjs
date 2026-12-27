// A failed hosted check says which step stopped without printing the raw error object, which may carry
// login or response details. Only messages the script throws itself, or the first line of a Playwright
// timeout, are printed; anything else is reported by its error type alone.
export function failureReasonFor(source){
 const own=new Set([...String(source).matchAll(/Error\('([^'\\]{1,200})'\)/g)].map(m=>m[1]));
 return e=>{
  const message=String(e?.message||'');
  if(own.has(message))return message;
  const timeout=message.split('\n')[0].match(/^([\w.]+): Timeout (\d+)ms exceeded\.?$/);
  if(timeout)return timeout[1]+' timed out after '+timeout[2]+' ms';
  return 'unclassified '+String(e?.name||'error').replace(/\W/g,'').slice(0,40);
 };
}
