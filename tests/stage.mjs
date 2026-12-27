// Shared by the browser checks: a small server, a muted browser, a clock the test moves by hand and a
// count of what the page keeps on the graphics card.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {extname,join} from 'node:path';
import {chromium} from 'playwright';

const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.glb':'model/gltf-binary'};
export async function serve(folder){
  const served=[];
  const server=createServer(async(q,r)=>{
    const path=new URL(q.url,'http://x').pathname,file=path==='/'?'/index.html':path;
    try{
      let data=await readFile(join(folder,file));
      const text=/\.(html|js|css|json)$/.test(file),head={'content-type':types[extname(file)]||'application/octet-stream'};
      if(text){data=gzipSync(data);head['content-encoding']='gzip'}
      served.push([file,data.length]);
      r.writeHead(200,{...head,'content-length':data.length});r.end(data);
    }catch{r.writeHead(404);r.end()}
  });
  await new Promise(done=>server.listen(0,done));
  return {url:`http://localhost:${server.address().port}/`,served,close:()=>server.close()};
}
export async function launch(){
  const args=['--mute-audio','--no-sandbox','--enable-precise-memory-info'];
  if(process.env.MERGESTORM_BOX==='1')args.push('--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist');
  return chromium.launch({args});
}
export const iphone={deviceScaleFactor:3,isMobile:true,hasTouch:true,
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'};

// Runs in the page before the game. step(n) plays n frames and only draws the last one.
export function clock(){
  let now=0,count=0,queue=[],quiet=false;
  // Always about the same value, so the shift has the same order, but never a repeated id.
  Math.random=()=>.347+(count=(count+1)%1e7)*1e-9;
  performance.now=()=>now;
  window.requestAnimationFrame=f=>queue.push(f);
  window.cancelAnimationFrame=()=>{};
  const P=WebGL2RenderingContext.prototype;
  for(const n of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','drawRangeElements']){
    const draw=P[n];P[n]=function(...a){if(!quiet)draw.apply(this,a)};
  }
  window.step=(n=1,look=true)=>{
    for(let i=0;i<n;i++){
      now+=1000/60;quiet=!look||i<n-1;
      const due=queue;queue=[];
      for(const f of due)f(now);
    }
    quiet=false;
  };
  window.picture=()=>document.getElementById('viewport').toDataURL('image/png');
}
export function probe(){
  const M=window.held={maps:new Map(),frames:new Map(),lists:new Map(),now:0,peak:0,programs:0,heap:0};
  const size={0x8058:4,0x8C43:4,0x881A:8,0x8814:16,0x8229:1,0x822B:2,0x822D:2,0x822F:4,0x8C3A:4,0x81A5:2,0x81A6:4,0x88F0:4,0x8CAC:4,0x8CAD:8,0x1908:4,0x1907:3};
  const note=(set,key,bytes,about)=>{M.now+=bytes-(set.get(key)?.bytes??0);set.set(key,{bytes,about});M.peak=Math.max(M.peak,M.now)};
  const drop=(set,key)=>{M.now-=set.get(key)?.bytes??0;set.delete(key)};
  const P=WebGL2RenderingContext.prototype,bound=new Map(),b=new Map();
  let unit=0,buffer=null;
  const watch=(n,f)=>{const old=P[n];P[n]=function(...a){const r=old.apply(this,a);f(...a);return r}};
  const key=t=>unit+':'+(t>=0x8515&&t<=0x851A?0x8513:t);
  watch('activeTexture',u=>unit=u);watch('bindTexture',(t,x)=>bound.set(key(t),x));
  watch('bindRenderbuffer',(t,x)=>buffer=x);watch('bindBuffer',(t,x)=>b.set(t,x));
  const keep=(t,levels,f,w,h,d)=>{
    let texels=0;
    for(let l=0;l<levels;l++)texels+=Math.max(1,w>>l)*Math.max(1,h>>l)*d;
    note(M.maps,bound.get(key(t)),texels*(size[f]??4)*(t===0x8513?6:1),w+'x'+h+(d>1?'x'+d:'')+' '+f.toString(16)+' levels '+levels);
  };
  watch('texStorage2D',(t,l,f,w,h)=>keep(t,l,f,w,h,1));watch('texStorage3D',keep);
  watch('texImage2D',(t,l,f,...a)=>{if(!l){const s=a.length>4?a:[a[2]?.width,a[2]?.height];keep(t,1,f,s[0],s[1],1)}});
  watch('texImage3D',(t,l,f,w,h,d)=>{if(!l)keep(t,1,f,w,h,d)});
  watch('deleteTexture',x=>drop(M.maps,x));
  watch('renderbufferStorage',(t,f,w,h)=>note(M.frames,buffer,w*h*(size[f]??4),w+'x'+h));
  watch('renderbufferStorageMultisample',(t,s,f,w,h)=>note(M.frames,buffer,w*h*(size[f]??4)*Math.max(1,s),w+'x'+h+' x'+s));
  watch('deleteRenderbuffer',x=>drop(M.frames,x));
  watch('bufferData',(t,d)=>note(M.lists,b.get(t),typeof d==='number'?d:d?.byteLength??0,'list'));
  watch('deleteBuffer',x=>drop(M.lists,x));
  // A shader built after the cover has gone stops the picture, so name it.
  M.late=[];
  const link=P.linkProgram;
  P.linkProgram=function(p){
    M.programs++;
    if(M.playing)M.late.push(document.querySelector('#hud').innerText.replace(/\s+/g,' ')+' : '+this.getAttachedShaders(p).map(s=>this.getShaderSource(s).match(/SHADER_NAME \w+|#define (USE|DOUBLE|FLIP|OPAQUE|NUM_\w+LIGHT)\w*( \w+)?/g)?.join(' ')).join(' | '));
    return link.call(this,p);
  };
  setInterval(()=>M.heap=Math.max(M.heap,performance.memory?.usedJSHeapSize??0),20);
  M.tell=(top=0)=>{
    const mb=x=>+(x/1048576).toFixed(1),sum=set=>mb([...set.values()].reduce((n,v)=>n+v.bytes,0)),same={};
    for(const v of [...M.maps.values(),...M.frames.values()]){const e=same[v.about]??=[0,0];e[0]++;e[1]+=v.bytes}
    return {maps:sum(M.maps),frames:sum(M.frames),lists:sum(M.lists),now:mb(M.now),peak:mb(M.peak),programs:M.programs,heapPeak:mb(M.heap),
      heap:mb(performance.memory?.usedJSHeapSize??0),
      biggest:Object.entries(same).sort((a,b)=>b[1][1]-a[1][1]).slice(0,top).map(([k,[n,s]])=>n+' x '+k+' = '+mb(s))};
  };
}
