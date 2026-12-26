import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {Vector3 as V} from 'three';
// Geometry-only test. Image decoding is exercised separately in the muted browser.
globalThis.self=globalThis; globalThis.createImageBitmap=async()=>({width:1,height:1});
const load=async n=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(readFileSync('assets/'+n+'.glb')).buffer,'');

import assert from 'node:assert/strict';
import {Raycaster} from 'three';
// The distance and overlap metrics below use millimetres. The envelope is
// a conservative approximation of a recessed panel backed by outer ribs.
import {makeWorker,skinPoint} from '../src/worker.js';
import {start,request,tick,target,loadPose} from '../src/shift.js';
const [man,ranger,idle,walk,jog,tote]=await Promise.all(['man','ranger','Idle_Loop','Walk_Loop','Jog_Fwd_Loop','crate'].map(load));
const w=makeWorker({man,ranger,idle,walk,jog}),crate=tote.scene;
crate.updateMatrixWorld(true);
for(const hand of w.arms){
 const ray=new Raycaster(hand.anchor.clone().add(new V(hand.sign*.1,0,0)),new V(-hand.sign,0,0));
 const hit=ray.intersectObject(crate,true)[0];
 assert(hit && hit.point.distanceTo(hand.anchor)<.0001);
}
// Walk the same route with uncorrected arms for a direct before/after comparison.
const inputs=await Promise.all(['man','ranger','Idle_Loop','Walk_Loop','Jog_Fwd_Loop'].map(load));
const baseline=makeWorker(Object.fromEntries(['man','ranger','idle','walk','jog'].map((key,i)=>[key,inputs[i]])));
const tests=[];
for(let rate of [60,30,120]){
 const dt=1/rate,s=start(()=>.347),v=new V(), err={rate,seconds:0,samples:0,fixedOffsetMm:0,freeOffsetMm:0,gap:0,penetration:0,slip:0,offset:0,envelope:{},transitions:{}};
 let n=0;
 while(!s.finished && n++<100*rate){
  if(!s.anim&&s.route===null)request(s,target(s));
  tick(s,dt);const pose=loadPose(s);
  w.root.position.set(s.x,0,s.z);w.root.rotation.y=s.yaw;
  crate.position.set(pose.x,pose.y,pose.z);crate.rotation.y=pose.yaw;
  w.update({dt,speed:s.speed,crate,grip:s.grip});
  baseline.root.position.copy(w.root.position);
  baseline.root.rotation.copy(w.root.rotation);
  baseline.update({dt,speed:s.speed,grip:0});
  if(!s.grip)continue;
  if(s.grip===1){
   err.samples++;
   for(const arm of w.arms){
    const p=skinPoint(w.skin,arm.index);
    const fixed=w.root.localToWorld(v.copy(arm.anchor).add(new V(0,1.16,.356)));
    const idlePalm=skinPoint(baseline.skin,arm.index);
    err.freeOffsetMm=Math.max(err.freeOffsetMm,1000*crate.worldToLocal(idlePalm).distanceTo(arm.anchor));
    err.fixedOffsetMm=Math.max(err.fixedOffsetMm,1000*crate.localToWorld(arm.anchor.clone()).distanceTo(fixed));
    const gap=crate.worldToLocal(p).sub(arm.anchor).multiplyScalar(1000);
    err.gap=Math.max(err.gap,gap.x*arm.sign);err.penetration=Math.max(err.penetration,-gap.x*arm.sign);
    err.slip=Math.max(err.slip,Math.hypot(gap.y,gap.z));err.offset=Math.max(err.offset,gap.length());
   }
  }
  if(rate===60 && (n%6===0||s.grip<1)){
   for(const name of ['Ranger_Arms_1','Ranger_Arms_2','Safety_Kit']){
    let m=w.root.getObjectByName(name), table=s.grip===1?err.envelope:err.transitions;
    const peak=table[name]??={maxOverlapMm:0,samples:0};
    for(let j=0;j<m.geometry.attributes.position.count;j++){
      const p=crate.worldToLocal(m.getVertexPosition(j,v).applyMatrix4(m.matrixWorld));
      if(Math.abs(p.z)>.200879 || p.y<0 || p.y>.226897)continue;
      const side=Math.abs(p.z)>.125||p.y<.006||p.y>.224?.300725:.29113415;
      const depth=1000*Math.min(side-Math.abs(p.x),.200879-Math.abs(p.z),p.y,.226897-p.y);
      peak.samples++;
      if(depth>peak.maxOverlapMm)Object.assign(peak,{maxOverlapMm:depth,vertex:j,grip:s.grip,frame:n,point:p.toArray()});
    }
   }
  }
 }
 err.seconds=s.clock; console.log(JSON.stringify(err));
 assert(s.finished && err.samples>rate*15);
 tests.push(err);
}
for(const t of tests){
 assert(t.offset<.1 && t.fixedOffsetMm>130 && t.freeOffsetMm>300);
 for(const peak of [...Object.values(t.envelope),...Object.values(t.transitions)])
  assert(peak.maxOverlapMm<.5);
}
