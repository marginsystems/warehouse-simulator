export const docks=[
  {x:0,z:2.55,code:'IN',color:'#ffd044',title:'Receiving'},
  {x:-4,z:-4.55,code:'A',color:'#ff753e',title:'Dock A'},
  {x: 0,z:-4.55,code:'B',color:'#4cceff',title:'Dock B'},
  {x: 4,z:-4.55,code:'C',color:'#8ce593',title:'Dock C'}
];
export const top=1.07,height=.226897;
export const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export const turn=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const ease=v=>{v=clamp(v,0,1);return v*v*(3-2*v)};
export function start(random=Math.random,nav=null){
  const order=[1,2,3,1,2,3];
  for(let i=5;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [order[i],order[j]]=[order[j],order[i]];
  }
  return {nav,path:[],boarding:false,notice:'',noticeTime:0,x:0,z:2.07,yaw:0,vx:0,vz:0,order,count:[0,0,0,0],done:0,clock:0,errors:0,started:false,finished:false,
    anim:null,route:null,carrying:false,grip:0,lift:0,warn:0,flash:0,speed:0};
}
export const target=s=>s.carrying?s.order[s.done]:0;
export const dist=(s,i)=>Math.hypot(s.x-docks[i].x,s.z-docks[i].z);
export function nearby(s){
  if(!s.carrying)return dist(s,0)<1.54?0:-1;
  return docks.findIndex((_,i)=>i>0&&dist(s,i)<1.54)
}
export function request(s,i=nearby(s)){
  if(s.finished||s.anim)return;
  if(i===-1&&!s.carrying)i=0;
  if(i===4){
    if(!s.nav||s.carrying)return;
    if(s.nav.atCab(s)){s.boarding=true;return}
  }else if(!docks[i]||s.carrying!==(i!==0))return;
  if(s.nav){
    const path=s.nav.route(s,i);
    if(!path){
      s.notice='Path blocked · Move the forklift or pallet';s.noticeTime=2.5;
      return;
    }
    s.path=path;
  }
  if(i!==4)s.started=true;
  s.warn=s.noticeTime=0;s.route=i;
}
function move(s,x,z,dt){
  const m=Math.min(1,dt*14);
  s.vx+=(x-s.vx)*m;s.vz+=(z-s.vz)*m;
  const oldX=s.x,oldZ=s.z;
  if(s.nav){
    const x=s.x+dt*s.vx,z=s.z+dt*s.vz;
    if(s.nav.clear(s,x,z)){s.x=x;s.z=z}
    else if(s.nav.clear(s,x,s.z))s.x=x;
    else if(s.nav.clear(s,s.x,z))s.z=z;
  }else{
    s.x=clamp(s.x+dt*s.vx,-5.65,5.65);
    s.z=clamp(s.z+dt*s.vz,-4.06,2.1);
  }
  s.speed=Math.hypot(s.x-oldX,s.z-oldZ)/dt;
  if(s.speed>.035)s.yaw+=turn(s.yaw,Math.atan2(s.x-oldX,s.z-oldZ))*Math.min(1,dt*16);
}
function handle(s,dt){
  const a=s.anim,d=docks[a.i],drop=!!a.i;
  const t=a.t+=dt,align=ease(t/.5),back=ease((t-1.43)/.45);
  // Raise the second load before crossing the near edge of the first.
  const approach=drop&&s.count[a.i]?ease((t-.24)/.31):align;
  const z=d.z+(drop?.55:-.55);
  const x0=s.x,z0=s.z;
  s.x=a.x+(d.x-a.x)*align;
  s.z=a.z+(d.z-a.z)*approach+(z-d.z)*back;
  s.speed=Math.hypot(s.x-x0,s.z-z0)/dt;
  s.yaw=a.yaw+turn(a.yaw,drop?Math.PI:0)*align;
  s.grip=drop?1-ease((t-1.04)/.36):ease((t-.50)/.4);
  s.lift=drop?1-ease((t-.57)/.43):ease((t-.94)/.43);
  if(t<1.88)return;
  s.anim=null;s.speed=0;s.carrying=!drop;
  if(drop){
    s.count[a.i]++;s.done++;s.flash=1.2;
    if(s.done===s.order.length)s.finished=true;
  }
}
export function tick(s,dt,x=0,z=0,walk=false){
  if(s.finished)return;
  if(s.started)s.clock+=dt;
  s.noticeTime=Math.max(0,s.noticeTime-dt);
  s.warn=Math.max(0,s.warn-dt);s.flash=Math.max(0,s.flash-dt);
  if(s.anim)return handle(s,dt);
  const power=Math.hypot(x,z);
  if(power>.08){s.route=null;s.started=true}
  let speed=s.carrying||(walk&&s.route===null)?1.55:3.7;
  if(s.route!==null){
    const i=s.route,d=s.nav?s.path[0]:docks[i];
    const dz=d.z+(s.nav?0:i?.56:-.56)-s.z,dx=d.x-s.x,r=Math.hypot(dx,dz);
    if(r<(s.nav ? .018 : .09)){
      if(s.nav){
        s.x=d.x;s.z=d.z;
        if(s.path.length>1){s.path.shift();return}
      }
      s.route=null;s.vx=s.vz=s.speed=0;
      if(i===4){s.boarding=true;return}
      if(i!==target(s)){s.warn=2.2;s.errors++;return}
      s.anim={i,x:s.x,z:s.z,yaw:s.yaw,t:0};return;
    }
    speed=Math.min(speed,r*(s.nav?18:6));x=dx/r;z=dz/r;
    if(s.nav){s.vx=speed*x;s.vz=speed*z}
  }else if(power>1){x/=power;z/=power}
  move(s,x*speed,z*speed,dt);
}
export function loadPose(s){
  const i=s.order[s.done];
  const drop=s.carrying,d=docks[drop?i:0],sign=drop?-1:1;
  const lifted=s.lift;
  const dx=s.x+.356*Math.sin(s.yaw),dz=s.z+.356*Math.cos(s.yaw);
  const base=top+(drop?s.count[i]*height:0);
  const liftOver=drop&&s.anim&&s.count[i] ? .167*ease(s.anim.t/.24) : 0;
  const y=1.16+liftOver+.009*Math.sin(s.clock*11)*Math.min(s.speed,1);
  return {x:d.x+(dx-d.x)*lifted,y:base+(y-base)*lifted,z:d.z+sign*.36+(dz-d.z-sign*.36)*lifted,
    yaw:lifted===1?s.yaw:drop?Math.PI:0};
}
