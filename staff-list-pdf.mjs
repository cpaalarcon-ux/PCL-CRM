let pdfRenderer;

function loadScript(path){
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=new URL(path,import.meta.url).href;
  script.onload=resolve;
  script.onerror=()=>{script.remove();reject(new Error('The PDF tools could not load. Please try again.'));};
  document.head.append(script);
 });
}

function loadRenderer(){
 if(!pdfRenderer){
  pdfRenderer=(async()=>{
   if(!globalThis.pdfMake)await loadScript('./vendor/pdfmake-0.2.20.min.js');
   await loadScript('./vendor/pdfmake-0.2.20-fonts.js');
   return globalThis.pdfMake;
  })().catch(error=>{pdfRenderer=null;throw error;});
 }
 return pdfRenderer;
}

export function listPdfDefinition({title,headers,rows,importColumn}){
 const columns=headers.map((label,index)=>({label,index})).filter(c=>c.label!==importColumn);
 const widths=columns.map(({label})=>{
  if(label==='Items')return 32;
  if(label==='Your part'||label==='Submitted on')return 60;
  if(label==='Client')return 155;
  if(label==='What is not finished'||label==='Next step')return 150;
  return '*';
 });
 const heading=columns.map(({label})=>({text:label,bold:true,fillColor:'#edf3f0',color:'#123f31'}));
 const body=[heading,...rows.map((row,index)=>columns.map(({index:column})=>({
  text:String(row[column]??''),fillColor:index%2?'#f5f7f8':'#ffffff'
 })))];
 return {
  info:{title},
  pageSize:'A4',
  pageOrientation:'landscape',
  pageMargins:[30,32,30,38],
  defaultStyle:{fontSize:9,color:'#18232c'},
  content:[
   {text:title,bold:true,fontSize:20,color:'#123f31',margin:[0,0,0,6]},
   {text:`${rows.length} ${rows.length===1?'row':'rows'}`,margin:[0,0,0,14]},
   {layout:'lightHorizontalLines',table:{headerRows:1,widths,body}}
  ],
  footer:(page,total)=>({text:`Page ${page} of ${total}`,alignment:'right',margin:[30,10,30,0],fontSize:8})
 };
}

export async function listPdf(options){
 const renderer=await loadRenderer();
 const document=renderer.createPdf(listPdfDefinition(options));
 const pdf=await new Promise(resolve=>document.getBlob(resolve));
 if(!pdf.size||await pdf.slice(0,5).text()!=='%PDF-')throw new Error('The PDF could not be generated. Please try again.');
 return pdf;
}

// Any other browser-built PDF (Finance receipts) uses the same renderer and checks.
export async function pdfFromDefinition(definition){
 const renderer=await loadRenderer();
 const pdf=await new Promise(resolve=>renderer.createPdf(definition).getBlob(resolve));
 if(!pdf.size||await pdf.slice(0,5).text()!=='%PDF-')throw new Error('The PDF could not be generated. Please try again.');
 return pdf;
}
