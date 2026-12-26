import {docks} from './shift.js';
import {dispatch,canDispatch,stepDrive,warehouseDrive} from './driving.js';
import {TRUCK} from './truck-spec.js';

export const loads=[3,1,2].map(k=>({...docks[k],z:-3.18}));
export function newFreight(){
  return {truck:warehouseDrive(),active:false,done:0,time:0,running:false,
    banner:'',remaining:0,braking:false,completed:false};
}
export function notify(f,message,seconds=2){
  f.banner=message;f.remaining=seconds;
}
export function inBay(p,i){
  const goal=loads[i],c=Math.abs(Math.cos(p.yaw)),s=Math.abs(Math.sin(p.yaw));
  // A little tolerance for wheels stopping on the painted border.
  return Math.abs(p.x-goal.x)+.402*c+.607*s<1.15&&Math.abs(p.z-goal.z)+.607*c+.402*s<1.18;
}
export function task(f){
  const d=f.truck;
  if(d.loaded>=0)return d.loaded;
  if(d.engaged>=0)return d.engaged;
  let closest=-1,best=Infinity;
  const x=d.x+Math.sin(d.yaw)*TRUCK.tip,z=d.z+Math.cos(d.yaw)*TRUCK.tip;
  d.pallets.forEach((p,i)=>{
    if(p.sent)return;
    const dist=(p.x-x)**2+(p.z-z)**2;
    if(dist<best){closest=i;best=dist}
  });
  return closest;
}
export function instruction(f){
  const d=f.truck,i=task(f);
  if(i<0)return 'All pallets shipped';
  const p=d.pallets[i];
  if(inBay(p,i))return d.loaded>=0?'Lower onto pad':'Reverse clear';
  if(d.loaded>=0)return d.lift>.75?'Lower for travel':'Drive to '+loads[i].title;
  if(d.ready>=0)return 'Raise forks';
  if(d.lift>TRUCK.minLift+.01)return 'Lower forks';
  if(d.engaged>=0)return 'Ease forward';
  if(d.blocked)return 'Back up to realign';
  return 'Line up with pallet';
}
export function advance(f,input,dt){
  if(!f.active)return;
  const d=f.truck;
  if(input.throttle||input.lift)f.running=true;
  if(f.running&&!f.completed)f.time+=dt;
  f.remaining=Math.max(0,f.remaining-dt);
  const held=d.loaded;
  // Ease to a stop in the marked bay when approaching straight. Release
  // and press again to creep farther, or steer at any time to override.
  if(held<0||!(input.throttle>0)||Math.abs(input.turn)>.12)f.braking=false;
  else {
    const p=d.pallets[held],goal=loads[held];
    const dx=p.x-goal.x,dz=p.z-goal.z;
    const along=dx*Math.sin(d.yaw)+dz*Math.cos(d.yaw);
    const across=dx*Math.cos(d.yaw)-dz*Math.sin(d.yaw);
    if(!f.braking&&Math.abs(across)<.32&&along>0&&along<.035+d.speed*d.speed/(2*6.67))
      f.braking=true;
  }
  stepDrive(d,f.braking?{...input,brake:true}:input,dt);
  if(held<0&&d.loaded>=0)notify(f,'Pallet secured   ·   '+loads[d.loaded].title,1.4);
  if(held>=0&&d.loaded<0){
    notify(f,inBay(d.pallets[held],held)?'Back out to dispatch':'Pallet down   ·   Target '+loads[held].title);
  }
  d.pallets.forEach((p,i)=>{
    if(p.sent||!inBay(p,i)||!canDispatch(d,i)||!dispatch(d,i))return;
    f.done++;
    f.completed=f.done===loads.length;
    notify(f,f.completed?'All three pallets shipped':loads[i].title+'   ·   Pallet shipped',2.3);
  });
}
