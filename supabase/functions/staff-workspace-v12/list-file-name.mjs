// The name of an Excel list: what it holds and its day or days. Every list used to download as "CLIENT_PCL.xlsx", so two files could not be told apart.
export function listFileName(title,from,to=from){
 const part=v=>String(v??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80);
 return ['PCL',part(title)||'List',part(from),from===to?'':part(to)].filter(Boolean).join('_')+'.xlsx';
}
