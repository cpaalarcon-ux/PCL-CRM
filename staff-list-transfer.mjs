// Reuse the rows already visible to the signed-in user. Import selects work for
// an existing form, which still requires its normal confirmation and checks.
export function listTransferHtml({importLabel=''}={}){
 return `<div class="actions">
  <button type="button" data-list-csv>Export for Excel (CSV)</button>
  <button type="button" data-list-pdf>Print / save PDF</button>
  ${importLabel?`<label>${importLabel}<input type="file" accept=".csv,text/csv" data-list-import aria-describedby="listImportHelp"></label>`:''}
 </div>${importLabel?'<p class="muted" id="listImportHelp">In the exported CSV, keep the rows you want and leave their reference columns intact. Import selects those rows for you to check.</p>':''}`;
}

export function listCsv(headers,rows){
 const cell=value=>{
  let text=String(value??'');
  if(typeof value!=='number'&&/^(?:\s*[=+\-@]|[\t\r\n])/.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
 };
 return '\uFEFF'+[headers,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}

export function readListKeys(csv,column){
 const text=String(csv).replace(/^\uFEFF/,'');
 const field=/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/y;
 const rows=[];
 let row=[];
 while(field.lastIndex<text.length||row.length){
  const match=field.exec(text);
  if(!match)throw new Error('The CSV contains an invalid row.');
  row.push(match[1]===undefined?match[2]:match[1].replaceAll('""','"'));
  if(match[3]===',')continue;
  rows.push(row);row=[];
 }
 const headers=rows.shift()||[];
 const index=headers.indexOf(column);
 if(index<0||headers.lastIndexOf(column)!==index)throw new Error('Use a CSV exported from this list.');
 const keys=new Set();
 for(const fields of rows){
  if(fields.every(field=>!field.trim()))continue;
  if(fields.length!==headers.length||!fields[index]?.trim())throw new Error('Every retained row needs its original reference.');
  keys.add(fields[index].trim());
 }
 if(!keys.size)throw new Error('Keep at least one row to import.');
 return [...keys];
}

export function bindListTransfer(host,{title,headers,rows,importColumn,onImport,notice}){
 const buttons=[...host.querySelectorAll('[data-list-csv], [data-list-pdf]')];
 const refresh=()=>buttons.forEach(b=>{b.disabled=!rows().length;});
 host.querySelector('[data-list-csv]').onclick=()=>{
  const file=new Blob([listCsv(headers,rows())],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;link.download=title.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.csv';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 host.querySelector('[data-list-pdf]').onclick=()=>{
  const report=window.open('','_blank');
  if(!report){notice('Allow pop-ups to print this list.',true);return;}
  report.opener=null;
  const doc=report.document;
  doc.title=title;
  const add=(parent,tag,value)=>{const node=doc.createElement(tag);node.textContent=value;parent.append(node);return node;};
  add(doc.head,'style','body{font:12pt system-ui;margin:1.5rem}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #999;padding:.5rem;text-align:left;vertical-align:top}tr{break-inside:avoid}');
  add(doc.body,'h1',title);
  const table=doc.createElement('table');doc.body.append(table);
  const header=table.createTHead().insertRow();
  const columns=headers.map((_,index)=>index).filter(index=>headers[index]!==importColumn);
  for(const index of columns)add(header,'th',headers[index]);
  const body=table.createTBody();
  for(const row of rows()){
   const tr=body.insertRow();
   for(const index of columns)add(tr,'td',row[index]??'');
  }
  report.print();
 };
 const input=host.querySelector('[data-list-import]');
 if(input)input.onchange=async()=>{
  const file=input.files[0];input.value='';
  if(!file)return;
  try{
   if(file.size>2_000_000)throw new Error('Choose a CSV smaller than 2 MB.');
   const keys=readListKeys(await file.text(),importColumn);
   if(!input.isConnected)return;
   await onImport(keys);
  }catch(error){notice(error.message,true);}
 };
 refresh();
 return refresh;
}
