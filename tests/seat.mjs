import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {Vector3 as V} from 'three';
import assert from 'node:assert/strict';
import {makeWorker,skinPoint} from '../src/worker.js';
// Geometry-only audit. The muted browser test loads textures and covers the UI.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1});
const load=async n=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(readFileSync('assets/'+n+'.glb')).buffer,'');
const [man,ranger,idle,walk,jog]=await Promise.all(['man','ranger','Idle_Loop','Walk_Loop','Jog_Fwd_Loop'].map(load));
const worker=makeWorker({man,ranger,idle,walk,jog}),get=name=>worker.root.getObjectByName(name);

import {createDriver} from '../src/seat.js';
import {TRUCK} from '../src/truck-spec.js';

const driver=createDriver(worker);
const column=new V(...TRUCK.wheelNormal).normalize(),rim=new V(...TRUCK.wheel);
const leg=get('Ranger_Legs'),boots=get('Ranger_Feet'),shell=get('Safety_Kit');
const metrics={poses:0,palmMm:[0,0],pedalMm:[0,0],fingerMm:0,torsoMm:0,helmet:0};
const cab=world=>worker.root.worldToLocal(world);
function wheelOverlap(v){
  const p=v.sub(rim),axial=p.dot(column);
  const radial=p.addScaledVector(column,-axial).length();
  return Math.max(0,TRUCK.wheelTube-Math.hypot(radial-TRUCK.wheelRadius,axial));
}
function measure(s,full){
  metrics.poses++;
  for(const [i,hand] of worker.arms.entries()){
    const radius=TRUCK.wheelRadius+TRUCK.wheelTube;
    const intent=new V(-hand.sign*radius,0,0).applyAxisAngle(column,-s.steer).add(rim);
    const contact=cab(skinPoint(worker.skin,hand.index));
    metrics.palmMm[i]=Math.max(metrics.palmMm[i],contact.distanceTo(intent)*1000);
  }
  if(!full)return;
  for(const m of [worker.skin,get('Ranger_Arms_2'),shell,leg]){
    const arms=m.name.startsWith('Ranger_Arms'),key=arms?'fingerMm':'torsoMm';
    for(let i=0;i<m.geometry.attributes.position.count;i++){
      const p=cab(skinPoint(m,i));
      metrics.helmet=Math.max(metrics.helmet,p.y);
      metrics[key]=Math.max(metrics[key],1000*wheelOverlap(p));
    }
  }
  for(const [i,side] of [-1,1].entries()){
    // Measured contact patches on the angled C01 pedal surfaces.
    const pedal=side<0 ? new V(-.1118,.6741,.2578) : new V(.0993,.6862,.1928);
    let nearest=Infinity;
    for(const id of new Set(boots.geometry.index.array)){
      nearest=Math.min(nearest,cab(skinPoint(boots,id)).distanceTo(pedal));
    }
    metrics.pedalMm[i]=Math.max(metrics.pedalMm[i],nearest*1000);
  }
}
const all=[worker.root,man.scene,...worker.skin.skeleton.bones];
for(const rate of [30,60,120,144]){
  const dt=1/rate;
  worker.root.position.set(3,0,-2);
  worker.root.rotation.y=-1.3;
  worker.update({dt,speed:0});
  worker.reset();
  const last=all.map(b=>[b.position.clone(),b.quaternion.clone()]);
  for(let i=0;i<=rate*4;i++){
    const t=i*dt,wave=Math.cos(Math.PI*t);
    const s={x:3*Math.sin(t),z:-4*Math.cos(t),yaw:2*t-Math.PI,
      steer:TRUCK.maxSteer*wave,speed:t<2?1:-1,lift:TRUCK.minLift+(TRUCK.maxLift-TRUCK.minLift)*t/4};
    driver.update(s,dt);
    measure(s,rate===60&&i%10===0);
  }
  driver.release();
  driver.release();
  all.forEach((b,i)=>{
    assert(b.position.distanceTo(last[i][0])<1e-7,b.name+' moved after dismount');
    assert(b.quaternion.equals(last[i][1]),b.name+' rotated after dismount');
  });
}
console.log(JSON.stringify(metrics));
assert(Math.max(...metrics.palmMm)<.05);
assert(Math.max(...metrics.pedalMm)<10);
assert(metrics.helmet<2.01);
assert(metrics.torsoMm===0);
assert(metrics.fingerMm<3);
