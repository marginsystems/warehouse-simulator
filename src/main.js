import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {exitPoint,sampleDrive} from './driving.js';
import {TRUCK} from './truck-spec.js';
import {advance,newFreight,notify} from './freight.js';
import {floorNavigation,BOARD} from './walk.js';
import {createDashboard} from './dashboard.js';
import {makeWorker} from './worker.js';
import {createProbes} from './probes.js';
import {buildWarehouse} from './warehouse.js';
import {start,tick,docks,request,nearby,clamp,turn} from './shift.js';
import {phone} from './device.js';
import {loadPhone,pace,reflect,warm} from './phone.js';
import {say,tap} from './ease.js';
const $=s=>document.querySelector(s),on=(e,k,f)=>e.addEventListener(k,f);
const railEl=$('#rail i'),progEl=$('#progress');
let failed=false;
const progress=(share,text)=>{if(failed)return;railEl.style.transform='scaleX('+(.03+.97*share)+')';say(progEl,text)};
async function assets(){
  if(phone)return loadPhone((share,text)=>progress(.7*share,text));
  const dir='./assets/',loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textures=new T.TextureLoader();
  const a={};
  const gridJob=fetch(dir+'grid.json').then(r=>{if(!r.ok)throw Error('grid.json '+r.status);return r.json()}).then(g=>a.grid=g);
  const probesJob=fetch(dir+'probes.bin').then(r=>{if(!r.ok)throw Error('probes.bin '+r.status);return r.arrayBuffer()});
  let count=0;
  const list={forklift:'forklift',ranger:'ranger',man:'man',pallet:'pallet',carton:'carton',cone:'cone',crate:'crate'};
  const jobs=Object.entries(list).map(([k,n])=>[k,loader.loadAsync(dir+n+'.glb')]);
  for(const [k,n] of Object.entries({diffuse:'Diffuse',normal:'nor_gl',arm:'arm',light:'light'}))
    jobs.push([k,textures.loadAsync(dir+n+(['normal','arm'].includes(k)?'.jpg':'.webp'))]);
  jobs.push(
    ['field',Promise.all([probesJob,gridJob]).then(([buf,grid])=>createProbes(buf,grid))],
    ['room',new HDRLoader().loadAsync(dir+'room.hdr')]
  );
  await Promise.all(jobs.map(async([key,job])=>{
    a[key]=await job;count++;
    if(failed)return;
    railEl.style.width=95*count/jobs.length+'%';
    progEl.textContent=count===jobs.length?'Lighting the floor…':'Loading cargo and materials   '+count+' / '+jobs.length;
  }));
  return a;
}
async function boot(){
  const canvas=$('#viewport'),renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  const gl=renderer.getContext(),samples=gl.getParameter(gl.SAMPLES);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.18;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(46,1,.035,64);
  scene.background=new T.Color(0x83949f);scene.fog=new T.FogExp2(0x93a7b4,.027);
  let shown=null,lost=false,stick=null,padBox=null;
  const pad=$('#pad'),knob=$('#pad i');
  function resize(){
    camera.aspect=innerWidth/Math.max(1,innerHeight);
    camera.fov=camera.aspect<.8?62:51;
    camera.updateProjectionMatrix();
    // A phone draws at most 1.5 million pixels, and fewer when it runs warm.
    renderer.setPixelRatio(phone
      ? Math.min(devicePixelRatio,Math.sqrt(1.5e6/Math.max(1,innerWidth*innerHeight)))*speed.share
      : devicePixelRatio*(samples<4?2:1));
    renderer.setSize(innerWidth,innerHeight,false);
    // A new size empties the canvas. Behind the pause panel no frame would fill it again.
    if(shown&&!lost)renderer.render(scene,camera);
  }
  const speed=pace(resize);
  resize();on(window,'resize',()=>{speed.rest();resize();if(stick!==null)padBox=pad.getBoundingClientRect()});
  let a=await assets();
  const worker=makeWorker(a);
  a.room.mapping=T.EquirectangularReflectionMapping;
  const envTarget=phone?reflect(renderer,a.room):null;
  scene.environment=envTarget?envTarget.texture:a.room;scene.environmentIntensity=.38;
  const {update,stepWorker,dispose:disposeWarehouse}=buildWarehouse(scene,a,worker);
  const probes=a.field,lightAtlas=a.light;
  if(!phone){
    const used=new Set();
    scene.traverse(o=>{
      if(o.geometry)used.add(o.geometry);
      if(o.material)for(const m of [].concat(o.material)){
        used.add(m);
        for(const v of Object.values(m))if(v?.isTexture)used.add(v);
      }
    });
    const geos=new Set(),mats=new Set(),texs=new Set();
    a.ranger.scene.traverse(o=>{
      if(o.geometry&&!used.has(o.geometry))geos.add(o.geometry);
      if(o.material)for(const m of [].concat(o.material)){
        if(!used.has(m))mats.add(m);
        for(const v of Object.values(m))if(v?.isTexture&&!used.has(v))texs.add(v);
      }
    });
    for(const g of geos)g.dispose();
    for(const m of mats)m.dispose();
    for(const t of texs){if(t.image?.close)t.image.close();t.dispose()}
  }
  a=null;
  const aniso=Math.min(phone?8:16,renderer.capabilities.getMaxAnisotropy());
  scene.traverse(o=>{if(o.isMesh)for(const m of [].concat(o.material))
    for(const t of Object.values(m))if(t?.isTexture&&!t.isData3DTexture)t.anisotropy=aniso});
  // Keep the boots above the shipment panel throughout a full stride.
  const onFoot=[.22,.20,3.95];
  let f=newFreight(),s=start(Math.random,floorNavigation(f.truck)),paused=false,elapsed=0,accum=0,mode=0;
  let [yaw,pitch,zoom]=onFoot;
  // On a phone the camera travels to a new view instead of cutting to it.
  const seen={angle:yaw,pitch,zoom,focus:new T.Vector3()};
  let from=seen,glide=1;
  stepWorker(s,1/120,true);
  let moving=null,pinch=null,sx=0,sz=0;
  const dash=createDashboard(),buttons=new Set();
  const keys=new Set(),dialog=$('#dialog');
  const hudEl=$('#hud'),bootEl=$('#boot'),mountEl=$('#mount'),actionEl=$('#action'),choicesEl=$('#choices');
  const timerEl=$('#timer'),scoreEl=$('#score'),barsEl=$('#bars'),stampEl=$('#stamp');
  const detailEl=$('#detail'),taskEl=$('#task'),raiseEl=$('#raise'),lowerEl=$('#lower');
  const actionKbd=actionEl.firstElementChild,actionLabel=actionEl.lastElementChild;
  const headingEl=$('#heading'),statsEl=$('#stats'),resumeEl=$('#resume'),restartEl=$('#restart');
  const resetTruckEl=$('#resetTruck'),helpEl=$('#help'),truckHelpEl=$('#truckHelp');
  const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0');
  const score=()=>s.clock+s.errors*5;
  const missed=()=>s.errors+(s.errors===1?' misroute':' misroutes');
  let best=Infinity;
  try{best=+localStorage.getItem('ws-best-1')||Infinity}catch{}
  let raf=0,loopId=0,booted=false,last=performance.now();
  function stopLoop(){
    loopId++;
    if(raf){cancelAnimationFrame(raf);raf=0}
  }
  function startLoop(){
    if(!booted||raf||paused||document.hidden||lost)return;
    last=performance.now();accum=0;speed.rest();
    const id=++loopId;
    const run=now=>{
      if(id!==loopId)return;
      raf=0;
      frame(now);
      if(id===loopId&&!paused&&!document.hidden&&!lost)raf=requestAnimationFrame(run);
    };
    raf=requestAnimationFrame(run);
  }
  function view(i){
    mode=i;
    if(phone){from={...seen,focus:seen.focus.clone()};glide=0}
    if(f.active){[yaw,pitch,zoom]=[[-.53,.55,5.95],[0,1.22,7.3],[-1.10,.27,3.9]][mode];return}
    [yaw,pitch,zoom]=[onFoot,[0,.51,5.4],[1.12,.085,1.87]][mode];
  }
  function clear(){
    keys.clear();buttons.clear();raiseEl.classList.remove('pressed');lowerEl.classList.remove('pressed');moving=pinch=stick=padBox=null;sx=sz=0;pad.classList.remove('held');knob.style.transform='';
  }
  function pause(value){
    if(!value&&lost)return;
    clear();paused=value;last=performance.now();accum=0;speed.rest();dialog.hidden=!value;
    if(!value){startLoop();return}
    stopLoop();
    resetTruckEl.hidden=s.finished||!!s.anim||s.route!==null;
    resetTruckEl.textContent=s.carrying?'Return crate':'Reset forklift';
    truckHelpEl.hidden=s.finished;
    if(s.finished){
      if(score()<best){best=score();try{localStorage.setItem('ws-best-1',best)}catch{}}
      headingEl.textContent='Shift complete';
      statsEl.textContent='6 shipments   ·   '+missed()+'   ·   '+clock(score())+' total   ·   Best '+clock(best);
    }else{
      headingEl.textContent='Shift paused';
      statsEl.textContent=f.done+' / 3 pallets   ·   '+s.done+' / 6 crates   ·   '+missed();
    }
    resumeEl.hidden=s.finished;
    helpEl.hidden=f.active||s.finished;
    restartEl.textContent=s.finished?'New shift':'Restart';
  }
  tap(restartEl,()=>{
    if(lost){location.reload();return}
    f=newFreight();s=start(Math.random,floorNavigation(f.truck));dash.reset();view(0);pause(false);stepWorker(s,1/120,true);
  });
  tap(resetTruckEl,()=>{
    if(s.carrying){
      s.carrying=false;s.lift=s.grip=s.warn=0;pause(false);return;
    }
    f=newFreight();s.nav=floorNavigation(f.truck);dash.reset();enter();pause(false);
  });
  tap($('#pause'),()=>pause(true));
  tap(resumeEl,()=>pause(false));
  tap($('#cam'),()=>view((mode+1)%3));
  // The pictures live only on the graphics card, so a phone cannot refill a lost one by itself.
  if(phone)on(canvas,'webglcontextlost',()=>{
    lost=true;pause(true);
    headingEl.textContent='The picture was lost';
    statsEl.textContent='The phone took the graphics memory back. Load the game again to go on.';
    resumeEl.hidden=resetTruckEl.hidden=helpEl.hidden=truckHelpEl.hidden=true;
    restartEl.textContent='Load again';
  });
  else{
    on(canvas,'webglcontextlost',e=>{e.preventDefault();lost=true;clear();stopLoop()});
    on(canvas,'webglcontextrestored',()=>{lost=false;resize();startLoop()});
  }
  function enter(){
    s.boarding=false;s.route=null;s.speed=s.vx=s.vz=0;
    f.active=true;clear();view(0);
    if(!f.running)notify(f,'Drive forward with low forks');
  }
  function toggleTruck(){
    if(paused||s.anim||s.route!==null)return;
    if(!f.active){
      if(s.carrying){s.notice='Stack your crate first';s.noticeTime=1.8;return}
      request(s,BOARD);
      if(s.route===BOARD){view(1);yaw=-.6;pitch=.63}
      return;
    }
    const d=f.truck;
    if(Math.abs(d.speed)>.05){notify(f,'Stop before exiting');return}
    if(d.loaded>=0||d.lift>TRUCK.minLift+.01){notify(f,'Lower the forks fully');return}
    const p=exitPoint(d);
    if(!p){notify(f,'Leave space beside the cab');return}
    d.speed=0;
    s.x=p.x;s.z=p.z;s.yaw=d.yaw+Math.PI;f.active=false;
    stepWorker(s,1/120,true);
    s.noticeTime=s.warn=s.flash=0;
    clear();view(1);yaw=d.yaw+(Math.cos(d.yaw)*(p.x-d.x)-Math.sin(d.yaw)*(p.z-d.z)>0 ? .78 : -.78);
  }
  tap(mountEl,toggleTruck);
  for(const [id,b] of [['raise',raiseEl],['lower',lowerEl]]){
    on(b,'pointerdown',e=>{
      if(!f.active||paused)return;
      b.setPointerCapture(e.pointerId);buttons.add(id);b.classList.add('pressed');
    });
    on(b,'lostpointercapture',()=>{buttons.delete(id);b.classList.remove('pressed')});
  }
  function go(i){
    if(paused||f.active||s.anim||s.route!==null)return;
    request(s,i);
  }
  tap(actionEl,()=>go(nearby(s)));
  docks.slice(1).forEach((d,k)=>{
    const b=document.createElement('button');
    b.textContent=d.code;
    b.style.background=d.color;
    b.title='Route to '+d.title+' ('+(k+1)+')';
    b.setAttribute('aria-label',b.title);tap(b,()=>go(k+1));
    choicesEl.appendChild(b);
  });
  on(window,'keydown',e=>{
    const k=e.code;
    if(!/^(Key[WASDCEQF]|ShiftLeft|ShiftRight|Digit[123]|Arrow(Up|Down|Left|Right)|Escape|Space)$/.test(k))return;
    if(k==='Space'&&paused)return;
    e.preventDefault();
    if(e.repeat)return;
    if(k==='Escape'&&!s.finished&&!lost){pause(!paused);return}
    if(paused)return;
    keys.add(k);
    if(k==='KeyC')view((mode+1)%3);
    if(k==='KeyF'){toggleTruck();return}
    if(f.active)return;
    if(k==='KeyE'||k==='Space'){
      if(actionEl.hidden)view(1);
      else actionEl.click();
    }
    if(k.startsWith('Digit')&&s.carrying)go(+k[5]);
  });
  on(window,'keyup',e=>keys.delete(e.code));
  on(window,'blur',clear);
  on(document,'visibilitychange',()=>{
    if(document.hidden){
      clear();speed.rest();stopLoop();
      if((s.started||f.active||s.route!==null)&&!s.finished)pause(true);
    }else startLoop();
  });
  let disposed=false;
  on(window,'pagehide',e=>{
    clear();speed.rest();stopLoop();
    if(e.persisted||disposed)return;
    disposed=true;
    dash.dispose();worker.dispose();disposeWarehouse();probes.dispose();lightAtlas.dispose();
    envTarget?.dispose();
    if(!phone&&scene.environment?.dispose)scene.environment.dispose();
    const geos=new Set(),mats=new Set(),texs=new Set();
    scene.traverse(o=>{
      if(o.geometry)geos.add(o.geometry);
      if(o.material)for(const m of [].concat(o.material))mats.add(m);
    });
    for(const m of mats){
      for(const v of Object.values(m))if(v?.isTexture)texs.add(v);
      m.dispose();
    }
    for(const t of texs)t.dispose();
    for(const g of geos)g.dispose();
    renderer.dispose();
  });
  on(window,'pageshow',e=>{if(e.persisted&&!lost&&!paused)startLoop()});
  on(canvas,'pointerdown',e=>{
    if(paused||moving&&(pinch||e.pointerType!=='touch'))return;
    canvas.setPointerCapture(e.pointerId);
    if(moving)pinch=e;else moving=e;
  });
  const near=()=>f.active?3.35:1.32,far=()=>f.active?8.2:6.6;
  const apart=()=>Math.max(20,Math.hypot(moving.clientX-pinch.clientX,moving.clientY-pinch.clientY));
  on(canvas,'pointermove',e=>{
    if(pinch){
      const before=apart();
      if(e.pointerId===moving.pointerId)moving=e;else if(e.pointerId===pinch.pointerId)pinch=e;
      zoom=clamp(zoom*before/apart(),near(),far());return;
    }
    if(e.pointerId!==moving?.pointerId)return;
    yaw-=(e.clientX-moving.clientX)*.006;
    pitch=clamp(pitch+(e.clientY-moving.clientY)*.005,f.active?.08:-.04,f.active?1.4:1.13);
    moving=e;
  });
  on(canvas,'lostpointercapture',e=>{
    if(e.pointerId===moving?.pointerId){moving=pinch;pinch=null}
    else if(e.pointerId===pinch?.pointerId)pinch=null;
  });
  on(canvas,'wheel',e=>{zoom=clamp(zoom+e.deltaY*.004,near(),far())});
  function drag(e){
    if(e.pointerId!==stick||!padBox)return;
    const b=padBox,dx=e.clientX-b.left-b.width/2,dz=e.clientY-b.top-b.height/2;
    const m=Math.max(b.width*.32,Math.hypot(dx,dz));
    sx=dx/m;sz=dz/m;knob.style.transform='translate('+sx*b.width*.26+'px,'+sz*b.width*.26+'px)';
  }
  on(pad,'pointerdown',e=>{if(stick!==null)return;pad.setPointerCapture(e.pointerId);stick=e.pointerId;padBox=pad.getBoundingClientRect();pad.classList.add('held');drag(e)});
  on(pad,'pointermove',drag);
  on(pad,'lostpointercapture',e=>{if(e.pointerId!==stick)return;stick=null;padBox=null;sx=sz=0;pad.classList.remove('held');knob.style.transform=''});

  const tagsEl=$('#tags');
  const tags=docks.map((d,i)=>{
    const b=document.createElement('button');b.className='tag';b.hidden=true;
    b.style.setProperty('--t',d.color);b.textContent=d.title;
    tap(b,()=>go(i));tagsEl.appendChild(b);return b;
  });
  const tagState=docks.map(()=>({hidden:true,left:'',top:''}));
  const point=new T.Vector3(),focus=new T.Vector3();
  function orbit(d,dt){
    const truck=f.active;
    let angle=truck?d.yaw+yaw:yaw,tilt=pitch,back=zoom;
    const ahead=mode===2?1.04:.43;
    if(truck)focus.set(d.x-Math.sin(d.yaw)*ahead,mode===2?.64:.92,d.z-Math.cos(d.yaw)*ahead);
    else focus.set(s.x,mode===2?1.32:mode===1?1.13:1.015,s.z);
    if(!truck&&s.route===BOARD){
      focus.x+=(d.x-s.x)*.43;
      focus.z+=(d.z-s.z)*.43;
    }
    if(phone){
      if(glide<1){
        glide=Math.min(1,glide+dt/.6);
        const k=1-(1-glide)**3*(1+2*glide);
        angle=from.angle+turn(from.angle,angle)*k;
        tilt=from.pitch+(tilt-from.pitch)*k;back=from.zoom+(back-from.zoom)*k;
        focus.lerpVectors(from.focus,focus,k);
      }
      Object.assign(seen,{angle,pitch:tilt,zoom:back}).focus.copy(focus);
    }
    const dx=Math.sin(angle),dz=Math.cos(angle);
    // Climb instead of zooming through the counterweight against a wall.
    const reach=back*Math.cos(tilt);
    const horizontal=Math.min(reach,
      (6.77-focus.x*Math.sign(dx))/Math.max(.001,Math.abs(dx)),
      ((dz>0?8.15:7.14)-focus.z*Math.sign(dz))/Math.max(.001,Math.abs(dz)));
    const r=Math.max(.02,horizontal);
    const height=Math.sin(tilt)*back;
    const up=truck?Math.sqrt(Math.max(0,back*back-r*r)):height+Math.max(0,1.65-r);
    camera.position.set(focus.x+dx*r,focus.y+up,focus.z+dz*r);
    camera.lookAt(focus);camera.updateMatrixWorld();
  }
  let lastMountDisabled,lastTimer,lastScore,lastBarsDone=-1,lastStampBg,lastChoose,lastActionHidden,lastActionDisabled,tagsHidden=true;
  function hud(truck){
    if(s.finished)return;
    if(dash.mode(f.active)){
      lastTimer=lastScore=lastStampBg=lastChoose=lastActionHidden=lastActionDisabled=undefined;
      lastBarsDone=-1;
    }
    const mountDis=!!s.anim||s.route!==null;
    if(mountDis!==lastMountDisabled){lastMountDisabled=mountDis;mountEl.disabled=mountDis}
    if(f.active){
      if(!tagsHidden){
        tagsHidden=true;
        for(let k=0;k<tags.length;k++){
          if(!tagState[k].hidden){tagState[k].hidden=true;tags[k].hidden=true}
        }
      }
      dash.render(f,truck,point,camera,clock(f.time));return;
    }
    tagsHidden=false;
    const i=s.order[s.done],d=docks[i],station=nearby(s);
    const tm=clock(score());
    if(tm!==lastTimer){lastTimer=tm;timerEl.textContent=tm}
    const sc=s.done+' / 6';
    if(sc!==lastScore){lastScore=sc;scoreEl.textContent=sc}
    if(s.done!==lastBarsDone){
      lastBarsDone=s.done;
      const kids=barsEl.children;
      for(let k=0;k<kids.length;k++)kids[k].classList.toggle('sent',k<s.done);
    }
    say(stampEl,d.code);
    if(d.color!==lastStampBg){lastStampBg=d.color;stampEl.style.background=d.color}
    say(detailEl,'SHIPMENT 0'+(s.done+1)+'  /  06');
    // Without number keys the signs are the only way on from a wrong dock.
    const choose=s.carrying&&(station<0||phone&&station!==i)&&!s.anim&&s.route===null;
    if(choose!==lastChoose){lastChoose=choose;choicesEl.hidden=!choose}
    if(choose!==lastActionHidden){lastActionHidden=choose;actionEl.hidden=choose}
    say(taskEl,s.route===BOARD?'Go to forklift':choose?'Select dock':s.carrying?'Deliver to '+d.code:'Pick up crate');
    const text=s.anim?(s.carrying?'Stacking…':'Lifting…'):s.route!==null?'Walking…':
      s.carrying?(station<0?'Go to '+d.code:'Stack'):(station===0?'Lift':'Return');
    const actDis=!!s.anim||s.route!==null;
    if(actDis!==lastActionDisabled){lastActionDisabled=actDis;actionEl.disabled=actDis;actionKbd.hidden=actDis}
    say(actionLabel,text);
    dash.call(s.noticeTime>0?s.notice:s.warn?'Wrong dock   +5 s   ·   Find '+d.title:s.flash?'Shipment accepted':'');
    const showAny=s.carrying&&s.route===null&&!s.anim;
    for(let k=0;k<tags.length;k++){
      const b=tags[k],st=tagState[k];
      if(!showAny||k===0||station===k){
        if(!st.hidden){st.hidden=true;b.hidden=true}
        continue;
      }
      const dest=docks[k];
      point.set(dest.x,1.9,dest.z-.5).project(camera);
      if(Math.abs(point.x)>.89||Math.abs(point.y)>.73||Math.abs(point.z)>1||phone&&!dash.free(point,64,34)){
        if(!st.hidden){st.hidden=true;b.hidden=true}
        continue;
      }
      if(st.hidden){st.hidden=false;b.hidden=false}
      const left=(point.x+1)*50+'%',top=(1-point.y)*50+'%';
      if(left!==st.left){st.left=left;b.style.left=left}
      if(top!==st.top){st.top=top;b.style.top=top}
    }
  }
  const pressed=(a,b)=>Number(keys.has(a)||keys.has(b));
  function frame(now){
    if(!paused&&phone)speed.beat((now-last)/1000);
    const dt=clamp((now-last)/1000,0,.1);
    last=now;
    if(paused)return;
    const u=pressed('KeyD','ArrowRight')-pressed('KeyA','ArrowLeft')+sx;
    const v=pressed('KeyS','ArrowDown')-pressed('KeyW','ArrowUp')+sz;
    const sn=Math.sin(yaw),cs=Math.cos(yaw);
    const input={turn:u,throttle:-v,brake:keys.has('Space'),
      lift:Number(keys.has('KeyE')||buttons.has('raise'))-Number(keys.has('KeyQ')||buttons.has('lower'))};
    accum=Math.min(.1,accum+dt);elapsed+=dt;
    while(accum>=1/120){
      const next=accum-1/120;
      if(f.active){
        advance(f,input,1/120);
        if(s.started)s.clock+=1/120;
      }else{
        tick(s,1/120,u*cs+v*sn,v*cs-u*sn,keys.has('ShiftLeft')||keys.has('ShiftRight'));
        if(s.boarding){enter();accum=0;break}
        stepWorker(s,1/120,false,next<1/120);
      }
      accum=next;
    }
    shown=sampleDrive(f.truck,f.active?accum*120:1);
    update(s,elapsed,dt,f,shown);
    orbit(shown,dt);hud(shown);renderer.render(scene,camera);
    if(s.finished)pause(true);
  }
  if(phone){
    await warm(renderer,scene,camera,[lightAtlas,...['streetDirection','streetColor'].map(k=>probes.uniforms[k].value)],
      (share,text)=>progress(.7+.3*share,text));
    last=performance.now();
  }
  hudEl.hidden=false;
  frame(last);
  bootEl.hidden=true;
  console.info('Warehouse ready',JSON.stringify({samples,aniso,shadow:keySize(),width:canvas.width,height:canvas.height,...renderer.info.render}));
  function keySize(){return scene.children.find(t=>t.isDirectionalLight).shadow.mapSize.width}
  booted=true;
  startLoop();
}
tap($('#again'),()=>location.reload());
boot().catch(error=>{
  // The other downloads go on for a moment and must not write over this.
  failed=true;console.error(error);
  if(!phone){progEl.textContent='Unable to load this shift. Check your WebGL 2 support and reload.';return}
  say(progEl,'Could not load. Check your connection.');
  $('#again').hidden=false;
});
