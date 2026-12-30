// Page pictures for the shared library. The publisher's browser draws each page as a PNG; this rebuilds it from its pixels alone (so nothing
// else in the file is kept) and, when somebody reads a page, burns that person's mark into the pixels before it leaves the server.
import zlib from 'node:zlib';
import {fail} from './validation.mjs';
const SIG=[137,80,78,71,13,10,26,10],MIN=200,MAX=2600,PIXELS=4e6;
const CRC=new Uint32Array(256).map((_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n;});
const crc=b=>{let c=0xffffffff;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;};
const bad=()=>fail(400,'A page picture could not be read. Choose the PDF again.');

// Pixels of an 8-bit grey, RGB or RGBA picture without interlacing, which is what a browser canvas writes. Transparency is laid on white.
export function readPng(bytes){
 if(bytes.length<60||SIG.some((v,i)=>bytes[i]!==v))bad();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts=[];let at=8,width=0,height=0,type=-1,ended=false;
 while(at+12<=bytes.length){
  const size=view.getUint32(at),name=String.fromCharCode(...bytes.subarray(at+4,at+8)),body=at+8;if(body+size+4>bytes.length)bad();
  if(name==='IHDR'){
   if(width||size!==13)bad();
   width=view.getUint32(body);height=view.getUint32(body+4);type=bytes[body+9];
   if(bytes[body+8]!==8||![0,2,6].includes(type)||bytes[body+10]||bytes[body+11]||bytes[body+12])bad();
   if(width<MIN||height<MIN||width>MAX||height>MAX||width*height>PIXELS)fail(400,'A page picture has the wrong size. Choose the PDF again.');
  }else if(name==='IDAT')parts.push(bytes.subarray(body,body+size));else if(name==='IEND'){ended=true;break;}
  at=body+size+4;
 }
 if(!width||!parts.length||!ended)bad();
 const bpp=type===6?4:type===2?3:1,line=width*bpp,need=(line+1)*height;let raw;
 try{raw=zlib.inflateSync(Buffer_(parts),{maxOutputLength:need});}catch{bad();}
 if(raw.length!==need)bad();
 for(let y=0;y<height;y++){
  const s=y*(line+1),f=raw[s],o=s+1,up=o-line-1;if(f>4)bad();
  for(let i=0;i<line&&f;i++){
   const a=i>=bpp?raw[o+i-bpp]:0,b=y?raw[up+i]:0;let v;
   if(f===1)v=a;else if(f===2)v=b;else if(f===3)v=(a+b)>>1;
   else{const c=i>=bpp&&y?raw[up+i-bpp]:0,p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
   raw[o+i]=raw[o+i]+v&255;
  }
 }
 const rgb=new Uint8Array(width*height*3);let grey=true;
 for(let y=0,t=0;y<height;y++)for(let x=0,s=y*(line+1)+1;x<width;x++,s+=bpp,t+=3){
  let r=raw[s],g=bpp===1?r:raw[s+1],b=bpp===1?r:raw[s+2];
  if(bpp===4&&raw[s+3]<255){const k=raw[s+3],w=255-k;r=(r*k/255+w)|0;g=(g*k/255+w)|0;b=(b*k/255+w)|0;}
  rgb[t]=r;rgb[t+1]=g;rgb[t+2]=b;if(grey&&(r!==g||g!==b))grey=false;
 }
 if(!grey)return {width,height,channels:3,pixels:rgb};
 const one=new Uint8Array(width*height);for(let i=0;i<one.length;i++)one[i]=rgb[i*3];
 return {width,height,channels:1,pixels:one};
}
function Buffer_(parts){const n=parts.reduce((s,p)=>s+p.length,0),out=new Uint8Array(n);let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;}
export function writePng({width,height,channels,pixels},level=6){
 const line=width*channels,raw=new Uint8Array((line+1)*height);
 // Filter "up": repeated rows of a text page become zeros.
 for(let y=0;y<height;y++){const o=y*(line+1);raw[o]=2;for(let i=0,s=y*line;i<line;i++)raw[o+1+i]=pixels[s+i]-(y?pixels[s+i-line]:0);}
 const chunk=(name,body)=>{const b=new Uint8Array(body.length+12),v=new DataView(b.buffer);v.setUint32(0,body.length);for(let i=0;i<4;i++)b[4+i]=name.charCodeAt(i);b.set(body,8);v.setUint32(8+body.length,crc(b.subarray(4,8+body.length)));return b;};
 const head=new Uint8Array(13),v=new DataView(head.buffer);v.setUint32(0,width);v.setUint32(4,height);head[8]=8;head[9]=channels===3?2:0;
 return Buffer_([new Uint8Array(SIG),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(raw,{level})),chunk('IEND',new Uint8Array(0))]);
}
export const cleanPage=bytes=>{const p=readPng(bytes);return {width:p.width,height:p.height,bytes:writePng(p)};};

// A 5 by 7 dot alphabet, so the mark needs no font file. Each number is one row, five dots wide.
const DOTS={A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[14,17,16,16,16,17,14],D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],G:[14,17,16,23,17,17,15],H:[17,17,17,31,17,17,17],I:[14,4,4,4,4,4,14],J:[7,2,2,2,2,18,12],K:[17,18,20,24,20,18,17],L:[16,16,16,16,16,16,31],M:[17,27,21,21,17,17,17],N:[17,25,21,19,17,17,17],O:[14,17,17,17,17,17,14],P:[30,17,17,30,16,16,16],Q:[14,17,17,17,21,18,13],R:[30,17,17,30,20,18,17],S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],U:[17,17,17,17,17,17,14],V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,27,17],X:[17,17,10,4,10,17,17],Y:[17,17,10,4,4,4,4],Z:[31,1,2,4,8,16,31],
 0:[14,17,19,21,25,17,14],1:[4,12,4,4,4,4,14],2:[14,17,1,2,4,8,31],3:[31,2,4,2,1,17,14],4:[2,6,10,18,31,2,2],5:[31,16,30,1,1,17,14],6:[6,8,16,30,17,17,14],7:[31,1,2,4,8,8,8],8:[14,17,17,14,17,17,14],9:[14,17,17,15,1,2,12],':':[0,4,0,0,0,4,0],'-':[0,0,0,31,0,0,0],'/':[1,1,2,4,8,16,16],'.':[0,0,0,0,0,0,4]};
export function watermark(page,label){
 const words=String(label).toUpperCase().replace(/[^A-Z0-9:\-/. ]/g,' ').slice(0,60),dot=Math.max(2,Math.round(page.width/420)),tw=(words.length*6+14)*dot,th=dot*44,mask=new Uint8Array(tw*th);
 [...words].forEach((c,n)=>(DOTS[c]||[]).forEach((bits,r)=>{for(let k=0;k<5;k++)if(bits>>(4-k)&1)for(let dy=0;dy<dot;dy++)mask.fill(1,(r*dot+dy)*tw+(n*6+k)*dot,(r*dot+dy)*tw+(n*6+k+1)*dot);}));
 // Slanted lines of text across the whole page. Every other line is moved half a label, so cropping leaves at least part of one.
 const {width,height,channels,pixels}=page,cos=Math.cos(.42),sin=Math.sin(.42),off=height;
 for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=channels){
  const v=(x*sin+y*cos+off)|0,row=(v/th)|0,u=((x*cos-y*sin+off*2+(row&1?tw>>1:0))|0)%tw;
  if(mask[(v%th)*tw+u])for(let c=0;c<channels;c++)pixels[i+c]=(pixels[i+c]*200+128*56)>>8;
 }
 return page;
}
export const markedPage=(bytes,label)=>writePng(watermark(readPng(bytes),label),3);
