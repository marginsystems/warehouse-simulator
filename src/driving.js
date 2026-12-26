// Front axle on the floor. Forward is -Z, positive yaw turns toward -X.
// The vehicle and pallet poses are authoritative here, in metres and radians.
import {TRUCK as T} from './truck-spec.js';
import {docks,clamp} from './shift.js';

// NVIDIA warehouse_pallet_a01, with its long dimension aligned to the forks.
// Rotate the GLB +PI/2 under the pallet group.
// Blender export has cross boards at y=.0919878, lower boards at .020534
// and open channels at |x|≈.078–.244. Leave clearance for the bevels.
export const PALLET={w:.80230,d:1.21324,deck:.0919878,inner:.085,outer:.238};
const tick=1/120;
const {sin,cos,abs,min,max}=Math;
const moveToward=(a,b,step)=>a+clamp(b-a,-step,step);

function world(o,x,z){
  return {x:o.x+x*cos(o.yaw)+z*sin(o.yaw),z:o.z-x*sin(o.yaw)+z*cos(o.yaw)};
}
function local(o,p){
  const x=p.x-o.x,z=p.z-o.z;
  return {x:x*cos(o.yaw)-z*sin(o.yaw),z:x*sin(o.yaw)+z*cos(o.yaw)};
}

function box(x,z,w,d,yaw=0){return {x,z,w,d,yaw}}
const loadBox=p=>box(p.x,p.z,PALLET.w,PALLET.d,p.yaw);
function rearTires(o,angle){
  return [-1,1].map(side=>{
    const t=world(o,side*T.rearOffset,T.wheelbase);
    return box(t.x,t.z,T.rearWidth,T.rearRadius*2,o.yaw+angle);
  });
}
function vehicle(o){
  const body=world(o,0,(T.rear+T.face)/2);
  const parts=[box(body.x,body.z,T.width,T.rear-T.face,o.yaw)];
  for(const side of [-1,1]){
    const tine=world(o,side*T.tineOffset,(T.face+T.tip)/2);
    parts.push(box(tine.x,tine.z,T.tineWidth,T.face-T.tip,o.yaw));
  }
  return parts.concat(rearTires(o,o.steer));
}

// Separating axes in each box's basis, including the counterweight swing.
function overlaps(a,b,pad=0){
  const c=abs(cos(a.yaw-b.yaw)),s=abs(sin(a.yaw-b.yaw));
  const r=local(a,b);
  if(2*abs(r.x)>=a.w+b.w*c+b.d*s+2*pad||2*abs(r.z)>=a.d+b.d*c+b.w*s+2*pad)return false;
  const t=local(b,a);
  return 2*abs(t.x)<b.w+a.w*c+a.d*s+2*pad&&2*abs(t.z)<b.d+a.d*c+a.w*s+2*pad;
}
function outside(b,bounds){
  const c=abs(cos(b.yaw)),s=abs(sin(b.yaw));
  const x=(b.w*c+b.d*s)/2,z=(b.d*c+b.w*s)/2;
  return b.x-x<bounds.minX||b.x+x>bounds.maxX||b.z-z<bounds.minZ||b.z+z>bounds.maxZ;
}

export function warehouseDrive(){
  const walls=docks.map(({code,x,z})=>{
    const inbound=code==='IN';
    return {...box(x,z+(inbound?.82:-.82),inbound?1.54:1.30,1.37),dock:true};
  });
  for(const side of [-1,1]){
    for(const z of [-6,4.4])walls.push(box(6.49*side,z,.21,.21));
    for(const z of [-3.6,2.62])walls.push(box(6.04*side,z,.26,.26));
    walls.push(loadBox({x:5.98*side,z:4.25,yaw:Math.PI/2}),
      loadBox({x:5.83*side,z:-6.29,yaw:0}),loadBox({x:1.65*side,z:3.41,yaw:0}));
  }
  return createDrive({
    truck:{x:4,z:2.7,yaw:0},walls,
    pallets:[{x:4,z:.30},{x:-4,z:.30},{x:-4,z:5.98,yaw:Math.PI}],
    bounds:{minX:-6.75,maxX:6.75,minZ:-7.3,maxZ:8.3}
  });
}

export function createDrive({truck,walls=[],pallets=[],bounds}){
  const d={x:truck.x,z:truck.z,yaw:truck.yaw??0,lift:T.minLift,speed:0,steer:0,travel:0,
    loaded:-1,ready:-1,engaged:-1,blocked:false,grip:null,
    walls:walls.map(w=>({yaw:0,...w})),bounds,pallets:pallets.map(p=>({yaw:0,y:0,sent:false,...p}))};
  d.previous=pose(d);
  return d;
}

export function clearFoot(d,x,z,radius=.33,allowDocks=false){
  if(outside(box(x,z,2*radius,2*radius),d.bounds))return false;
  function touches(b){
    const r=local(b,{x,z});
    return Math.hypot(max(0,abs(r.x)-b.w/2),max(0,abs(r.z)-b.d/2))<radius;
  }
  return !vehicle(d).some(touches)&&!d.walls.some(w=>!(allowDocks&&w.dock)&&touches(w))
    &&!d.pallets.some(p=>!p.sent&&touches(loadBox(p)));
}
export function nearTruck(d,x,z){
  const r=local(d,{x,z});
  return Math.hypot(r.x,r.z-T.seat[2])<=1.5;
}
export function exitPoint(d){
  if(abs(d.speed)>.05)return null;
  for(const offset of [0,.30,-.30])for(const side of [-1,1]){
    const p=world(d,side*(T.width/2+.43),T.seat[2]+offset);
    if(clearFoot(d,p.x,p.z,.36))return p;
  }
  return null;
}
export function canDispatch(d,i){
  const p=d.pallets[i];
  return !!p&&!p.sent&&i!==d.loaded&&p.y===0&&!vehicle(d).some(b=>overlaps(b,loadBox(p),.04));
}
export function dispatch(d,i){
  if(!canDispatch(d,i))return false;
  d.pallets[i].sent=true;
  return true;
}

function pose(d){
  const {x,z,yaw,lift,steer,speed,travel}=d;
  return {x,z,yaw,lift,steer,speed,travel,pallets:d.pallets.map(p=>({...p}))};
}
export function sampleDrive(d,alpha){
  const a=clamp(alpha,0,1),out=pose(d),prev=d.previous;
  // Angles stay unwrapped so interpolation also works through multiple turns.
  for(const k of ['x','z','yaw','lift','steer','speed','travel'])
    out[k]=prev[k]+a*(d[k]-prev[k]);
  out.pallets.forEach((p,i)=>{
    const old=prev.pallets[i];
    for(const k of ['x','y','z','yaw'])p[k]=old[k]+a*(p[k]-old[k]);
  });
  return out;
}

// Project each whole tine into a pallet-local slot, not just its centre.
// This rejects a skewed tip that would intersect the far spacer block.
function fits(o,p,tines){
  if(o.lift>PALLET.deck||o.lift-T.tineThickness<.022)return false;
  const angle=o.yaw-p.yaw;
  const half=(T.tineWidth*abs(cos(angle))+(T.face-T.tip)*abs(sin(angle)))/2;
  return tines.every(t=>{
    const x=abs(local(p,t).x);
    return x-half>=PALLET.inner&&x+half<=PALLET.outer;
  });
}
function cargo(o,grip){
  return {...world(o,grip.x,grip.z),yaw:o.yaw+grip.yaw,y:max(0,o.lift-PALLET.deck)};
}
function tryPose(d,o){
  const parts=vehicle(o),tines=parts.slice(1,3);
  const carried=d.grip&&cargo(o,d.grip);
  const solid=[parts[0],...parts.slice(3)];
  if(carried)solid.push(loadBox(carried));
  // Reserve the swept vertical envelope of floor obstacles. A driver cannot
  // raise a load through a conveyor or park the truck straddling a bollard.
  if([...solid,...tines].some(b=>outside(b,d.bounds)||d.walls.some(w=>overlaps(b,w))))return false;
  let engaged=-1,ready=-1;
  for(const [i,p] of d.pallets.entries()){
    if(p.sent||i===d.loaded)continue;
    const b=loadBox(p);
    if(solid.some(s=>overlaps(s,b)))return false;
    if(!tines.some(t=>overlaps(t,b)))continue;
    if(carried||engaged!==-1||!fits(o,p,tines))return false;
    engaged=i;
    // Both forks must support the centre by at least 12 cm before lifting.
    if(local(o,p).z-T.tip>=.12)ready=i;
  }
  d.x=o.x;d.z=o.z;d.yaw=o.yaw;
  d.engaged=engaged;d.ready=ready;
  if(carried)Object.assign(d.pallets[d.loaded],carried);
  return true;
}

// Modest lateral and angular assistance while creeping into the nearest
// compatible pair of slots. Reverse and deliberate steering never attract.
function approach(d){
  if(d.loaded!==-1||d.lift>PALLET.deck)return null;
  let best=null;
  for(const [i,p] of d.pallets.entries()){
    if(p.sent||(d.engaged>=0&&d.engaged!==i))continue;
    const r=local(d,p),range=-r.z;
    if(range<0||range>PALLET.d/2-T.tip+.85||abs(r.x)>.34)continue;
    const delta=p.yaw-d.yaw,angle=Math.atan2(sin(2*delta),cos(2*delta))/2;
    if(abs(angle)>.25||abs(local(p,d).x)>.37)continue;
    if(!best||range<best.range)best={p,angle,range};
  }
  return best;
}
function liftForks(d,axis,dt){
  const next=clamp(d.lift+axis*dt*(axis>0?.55:.74),T.minLift,T.maxLift);
  if(d.engaged!==-1&&next>PALLET.deck){
    if(d.ready===-1){d.lift=PALLET.deck;return}
    d.loaded=d.ready;
    const p=d.pallets[d.loaded];
    d.grip={...local(d,p),yaw:p.yaw-d.yaw};
    d.ready=d.engaged=-1;
  }
  d.lift=next;
  if(d.loaded!==-1){
    Object.assign(d.pallets[d.loaded],cargo(d,d.grip));
    if(next<=PALLET.deck){
      d.ready=d.engaged=d.loaded;
      d.loaded=-1;d.grip=null;
    }
  }
}

function advance(d,input,dt){
  const throttle=clamp(input.throttle??0,-1,1),turn=clamp(input.turn??0,-1,1);
  liftForks(d,clamp(input.lift??0,-1,1),dt);
  const guide=throttle>0&&abs(turn)<.18?approach(d):null;
  const captured=d.engaged!==-1;
  const steering=captured||guide?0:turn*T.maxSteer;
  const steer=moveToward(d.steer,steering,(steering?3.4:5.8)*dt);
  if(steer!==d.steer&&!rearTires(d,steer).some(b=>outside(b,d.bounds)||
    d.walls.some(w=>overlaps(b,w))||d.pallets.some(p=>!p.sent&&overlaps(b,loadBox(p))))){
    d.steer=steer;
  }

  // Rear-steered bicycle model at the unsteered axle. Arcade motor and
  // brake force estimates for a 3.1 t truck and a 350 kg pallet of cartons.
  const loaded=d.loaded!==-1;
  const mass=3100+(loaded?350:0);
  const curvature=captured||guide?0:-Math.tan(d.steer)/T.wheelbase;
  const turnLimit=Math.sqrt((loaded?1.9:2.7)/max(.001,abs(curvature)));
  const high=clamp((d.lift-.4)/(T.maxLift-.4),0,1);
  const speedLimit=min(turnLimit,loaded?2.65-1.45*high:3.6-.9*high,throttle<0?2.4:Infinity);
  const target=input.brake?0:throttle*min(speedLimit,guide||captured?1.25:Infinity);
  const force=input.brake?23000:target*d.speed<0?19000:abs(target)<abs(d.speed)?16500:8800;
  d.speed=moveToward(d.speed,target,force*dt/mass);
  d.blocked=false;
  const travel=d.speed*dt;
  if(!travel)return;
  const delta=travel*curvature;
  const candidate={
    x:d.x-travel*sin(d.yaw+delta/2),z:d.z-travel*cos(d.yaw+delta/2),
    yaw:d.yaw+delta,lift:d.lift,steer:d.steer
  };
  if(guide&&travel>0){
    const yaw=d.yaw+guide.angle;
    const side=local({...guide.p,yaw},candidate).x;
    const shift=clamp(-side,-.76*dt,.76*dt);
    const nudged={...candidate,x:candidate.x+shift*cos(yaw),z:candidate.z-shift*sin(yaw),
      yaw:d.yaw+clamp(guide.angle,-.8*dt,.8*dt)};
    if(tryPose(d,nudged)){d.travel+=travel;return}
  }
  if(tryPose(d,candidate)){d.travel+=travel;return}
  d.blocked=true;
  d.speed=0;
}

export function stepDrive(d,input={},dt=tick){
  d.previous=pose(d);
  // Even the moving outer corners at full lock advance in small increments.
  const count=Math.ceil(dt/tick);
  for(let i=0;i<count;i++)advance(d,input,dt/count);
}
