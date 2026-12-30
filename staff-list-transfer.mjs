// Reuse the rows already visible to the signed-in user. Import selects work for
// an existing form, which still requires its normal confirmation and checks.
import {listPdf} from './staff-list-pdf.mjs?v=1';

export function listTransferHtml({importLabel=''}={}){
 return `<div class="actions list-transfer">
  <button type="button" data-list-csv>Export for Excel (CSV)</button>
  <button type="button" data-list-pdf>Download PDF</button>
  ${importLabel?`<label class="file-button">${importLabel}<input type="file" accept=".csv,text/csv" data-list-import aria-describedby="listImportHelp"></label><details class="page-help section-help"><summary aria-label="How the import works" title="How the import works"><span aria-hidden="true">?</span></summary><div class="page-help-body"><p id="listImportHelp">Export the list first. In the exported CSV, keep the rows you want and leave their reference columns intact. Import selects those rows for you to check.</p></div></details>`:''}
 </div>`;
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
 const pdfButton=host.querySelector('[data-list-pdf]');
 let makingPdf=false;
 const refresh=()=>{const empty=!rows().length;buttons.forEach(b=>{b.disabled=empty||(b===pdfButton&&makingPdf);});};
 const download=(file,extension)=>{
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;link.download=title.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.'+extension;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 host.querySelector('[data-list-csv]').onclick=()=>download(new Blob([listCsv(headers,rows())],{type:'text/csv;charset=utf-8'}),'csv');
 pdfButton.onclick=async()=>{
  const selected=rows();
  if(makingPdf||!selected.length)return;
  makingPdf=true;pdfButton.textContent='Preparing PDF…';refresh();
  try{
   const pdf=await listPdf({title,headers,rows:selected,importColumn});
   if(pdfButton.isConnected)download(pdf,'pdf');
  }catch(error){if(pdfButton.isConnected)notice(error.message,true);}
  finally{makingPdf=false;pdfButton.textContent='Download PDF';if(pdfButton.isConnected)refresh();}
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
