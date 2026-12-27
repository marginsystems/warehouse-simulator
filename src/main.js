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
import {loadProbes} from './probes.js';
import {buildWarehouse} from './warehouse.js';
import {start,tick,docks,request,nearby,clamp,turn} from './shift.js';
import {phone} from './device.js';
import {loadPhone,pace,reflect,warm} from './phone.js';
import {say,tap} from './ease.js';
const $=s=>document.querySelector(s),on=(e,k,f)=>e.addEventListener(k,f);
let failed=false;
const progress=(share,text)=>{if(failed)return;$('#rail i').style.transform='scaleX('+(.03+.97*share)+')';say($('#progress'),text)};
async function assets(){
  if(phone)return loadPhone((share,text)=>progress(.7*share,text));
  const dir='./assets/',loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textures=new T.TextureLoader();
  const a={},grid=a.grid=await fetch(dir+'grid.json').then(r=>r.json());
  let count=0;
  const list={forklift:'forklift',ranger:'ranger',man:'man',pallet:'pallet',carton:'carton',cone:'cone',crate:'crate'};
  const jobs=Object.entries(list).map(([k,n])=>[k,loader.loadAsync(dir+n+'.glb')]);
  for(const [k,n] of Object.entries({diffuse:'Diffuse',normal:'nor_gl',arm:'arm',light:'light'}))
    jobs.push([k,textures.loadAsync(dir+n+(['normal','arm'].includes(k)?'.jpg':'.webp'))]);
  jobs.push(['field',loadProbes(dir+'probes.bin',grid)],['room',new HDRLoader().loadAsync(dir+'room.hdr')]);
  await Promise.all(jobs.map(async([key,job])=>{
    a[key]=await job;count++;
    if(failed)return;
    $('#rail i').style.width=95*count/jobs.length+'%';
    $('#progress').textContent=count===jobs.length?'Lighting the floor…':'Loading cargo and materials   '+count+' / '+jobs.length;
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
    if(shown)renderer.render(scene,camera);
  }
  let shown=null;
  const speed=pace(resize);
  resize();on(window,'resize',()=>{speed.rest();resize()});
  const a=await assets(),worker=makeWorker(a);
  a.room.mapping=T.EquirectangularReflectionMapping;
  scene.environment=phone?reflect(renderer,a.room):a.room;scene.environmentIntensity=.38;
  const {update,stepWorker}=buildWarehouse(scene,a,worker);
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
  let moving=null,pinch=null,stick=null,sx=0,sz=0;
  const dash=createDashboard(),buttons=new Set();
  const keys=new Set(),pad=$('#pad'),dialog=$('#dialog');
  const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0');
  const score=()=>s.clock+s.errors*5;
  const missed=()=>s.errors+(s.errors===1?' misroute':' misroutes');
  let best=Infinity;
  try{best=+localStorage.getItem('ws-best-1')||Infinity}catch{}
  function view(i){
    mode=i;
    if(phone){from={...seen,focus:seen.focus.clone()};glide=0}
    if(f.active){[yaw,pitch,zoom]=[[-.53,.55,5.95],[0,1.22,7.3],[-1.10,.27,3.9]][mode];return}
    [yaw,pitch,zoom]=[onFoot,[0,.51,5.4],[1.12,.085,1.87]][mode];
  }
  function clear(){
    keys.clear();buttons.clear();$('#raise').classList.remove('pressed');$('#lower').classList.remove('pressed');moving=pinch=stick=null;sx=sz=0;pad.classList.remove('held');$('#pad i').style.transform='';
  }
  function pause(value){
    clear();paused=value;last=performance.now();accum=0;speed.rest();dialog.hidden=!value;
    if(!value)return;
    $('#resetTruck').hidden=s.finished||!!s.anim||s.route!==null;
    $('#resetTruck').textContent=s.carrying?'Return crate':'Reset forklift';
    $('#truckHelp').hidden=s.finished;
    if(s.finished){
      if(score()<best){best=score();try{localStorage.setItem('ws-best-1',best)}catch{}}
      $('#heading').textContent='Shift complete';
      $('#stats').textContent='6 shipments   ·   '+missed()+'   ·   '+clock(score())+' total   ·   Best '+clock(best);
    }else{
      $('#heading').textContent='Shift paused';
      $('#stats').textContent=f.done+' / 3 pallets   ·   '+s.done+' / 6 crates   ·   '+missed();
    }
    $('#resume').hidden=s.finished;
    $('#help').hidden=f.active||s.finished;
    $('#restart').textContent=s.finished?'New shift':'Restart';
  }
  tap($('#restart'),()=>{
    if(lost){location.reload();return}
    f=newFreight();s=start(Math.random,floorNavigation(f.truck));view(0);pause(false);stepWorker(s,1/120,true);
  });
  tap($('#resetTruck'),()=>{
    if(s.carrying){
      s.carrying=false;s.lift=s.grip=s.warn=0;pause(false);return;
    }
    f=newFreight();s.nav=floorNavigation(f.truck);enter();pause(false);
  });
  tap($('#pause'),()=>pause(true));
  tap($('#resume'),()=>pause(false));
  tap($('#cam'),()=>view((mode+1)%3));
  // The pictures live only on the graphics card, so a phone cannot refill a lost one by itself.
  let lost=false;
  if(phone)on(canvas,'webglcontextlost',()=>{
    pause(true);lost=true;
    $('#heading').textContent='The picture was lost';
    $('#stats').textContent='The phone took the graphics memory back. Load the game again to go on.';
    $('#resume').hidden=$('#resetTruck').hidden=$('#help').hidden=$('#truckHelp').hidden=true;
    $('#restart').textContent='Load again';
  });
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
  tap($('#mount'),toggleTruck);
  for(const id of ['raise','lower']){
    const b=$('#'+id);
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
  tap($('#action'),()=>go(nearby(s)));
  docks.slice(1).forEach((d,k)=>{
    const b=document.createElement('button');
    b.textContent=d.code;
    b.style.background=d.color;
    b.title='Route to '+d.title+' ('+(k+1)+')';
    b.setAttribute('aria-label',b.title);tap(b,()=>go(k+1));
    $('#choices').appendChild(b);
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
      if($('#action').hidden)view(1);
      else $('#action').click();
    }
    if(k.startsWith('Digit')&&s.carrying)go(+k[5]);
  });
  on(window,'keyup',e=>keys.delete(e.code));
  on(window,'blur',clear);
  on(document,'visibilitychange',()=>{if(document.hidden&&(s.started||f.active||s.route!==null)&&!s.finished)pause(true)});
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
    if(e.pointerId!==stick)return;
    const b=pad.getBoundingClientRect(),dx=e.clientX-b.left-b.width/2,dz=e.clientY-b.top-b.height/2;
    const m=Math.max(b.width*.32,Math.hypot(dx,dz));
    sx=dx/m;sz=dz/m;$('#pad i').style.transform='translate('+sx*b.width*.26+'px,'+sz*b.width*.26+'px)';
  }
  on(pad,'pointerdown',e=>{if(stick!==null)return;pad.setPointerCapture(e.pointerId);stick=e.pointerId;pad.classList.add('held');drag(e)});
  on(pad,'pointermove',drag);
  on(pad,'lostpointercapture',e=>{if(e.pointerId!==stick)return;stick=null;sx=sz=0;pad.classList.remove('held');$('#pad i').style.transform=''});

  const tags=docks.map((d,i)=>{
    const b=document.createElement('button');b.className='tag';
    b.style.setProperty('--t',d.color);b.textContent=d.title;
    tap(b,()=>go(i));$('#tags').appendChild(b);return b;
  });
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
  function hud(truck){
    if(s.finished)return;
    dash.mode(f.active);
    $('#mount').disabled=!!s.anim||s.route!==null;
    if(f.active){
      for(const b of tags)b.hidden=true;
      dash.render(f,truck,point,camera,clock(f.time));return;
    }
    const i=s.order[s.done],d=docks[i],station=nearby(s);
    const action=$('#action');
    $('#timer').textContent=clock(score());
    $('#score').textContent=s.done+' / 6';
    [...$('#bars').children].forEach((v,k)=>v.classList.toggle('sent',k<s.done));
    say($('#stamp'),d.code);$('#stamp').style.background=d.color;
    say($('#detail'),'SHIPMENT 0'+(s.done+1)+'  /  06');
    // Without number keys the signs are the only way on from a wrong dock.
    const choose=s.carrying&&(station<0||phone&&station!==i)&&!s.anim&&s.route===null;
    $('#choices').hidden=!choose;
    action.hidden=choose;
    say($('#task'),s.route===BOARD?'Go to forklift':choose?'Select dock':s.carrying?'Deliver to '+d.code:'Pick up crate');
    const text=s.anim?(s.carrying?'Stacking…':'Lifting…'):s.route!==null?'Walking…':
      s.carrying?(station<0?'Go to '+d.code:'Stack'):(station===0?'Lift':'Return');
    action.disabled=!!s.anim||s.route!==null;
    action.firstElementChild.hidden=action.disabled;
    say(action.lastElementChild,text);
    dash.call(s.noticeTime>0?s.notice:s.warn?'Wrong dock   +5 s   ·   Find '+d.title:s.flash?'Shipment accepted':'');
    tags.forEach((b,k)=>{
      const dest=docks[k];
      point.set(dest.x,1.9,dest.z+(k?-.5:.5)).project(camera);
      b.hidden=!s.carrying||k===0||s.route!==null||!!s.anim||Math.abs(point.x)>.89||Math.abs(point.y)>.73||Math.abs(point.z)>1||station===k||phone&&!dash.free(point,64,34);
      b.style.left=(point.x+1)*50+'%';b.style.top=(1-point.y)*50+'%';
    });
  }
  const pressed=(a,b)=>Number(keys.has(a)||keys.has(b));
  let last=performance.now();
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
      if(f.active){
        advance(f,input,1/120);
        if(s.started)s.clock+=1/120;
      }else{
        tick(s,1/120,u*cs+v*sn,v*cs-u*sn,keys.has('ShiftLeft')||keys.has('ShiftRight'));
        if(s.boarding){enter();accum=0;break}
        stepWorker(s,1/120);
      }
      accum-=1/120;
    }
    shown=sampleDrive(f.truck,f.active?accum*120:1);
    update(s,elapsed,dt,f,shown);
    orbit(shown,dt);hud(shown);renderer.render(scene,camera);
    if(s.finished)pause(true);
  }
  if(phone){
    await warm(renderer,scene,camera,[a.light,...['streetDirection','streetColor'].map(k=>a.field.uniforms[k].value)],
      (share,text)=>progress(.7+.3*share,text));
    last=performance.now();
  }
  $('#hud').hidden=false;
  frame(last);
  $('#boot').hidden=true;
  console.info('Warehouse ready',JSON.stringify({samples,aniso,shadow:keySize(),width:canvas.width,height:canvas.height,...renderer.info.render}));
  function keySize(){return scene.children.find(t=>t.isDirectionalLight).shadow.mapSize.width}
  renderer.setAnimationLoop(frame);
}
tap($('#again'),()=>location.reload());
boot().catch(error=>{
  // The other downloads go on for a moment and must not write over this.
  failed=true;console.error(error);
  if(!phone){$('#progress').textContent='Unable to load this shift. Check your WebGL 2 support and reload.';return}
  say($('#progress'),'Could not load. Check your connection.');
  $('#again').hidden=false;
});
