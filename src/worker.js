import {Matrix4, Vector3 as V, Quaternion as Q, Group} from 'three';
import {fitClip} from './fit.js';
const world=b=>b.getWorldPosition(new V()), rot=b=>b.getWorldQuaternion(new Q());
export function skinPoint(mesh,i){return mesh.localToWorld(mesh.getVertexPosition(i,new V()))}
function orient(bone,q) {
  bone.quaternion.copy(rot(bone.parent).invert().multiply(q));
  bone.updateWorldMatrix(false,false);
}
function aim(bone,child,position) {
  const here=world(bone);
  const turn=new Q().setFromUnitVectors(world(child).sub(here).normalize(),position.clone().sub(here).normalize());
  orient(bone,turn.multiply(rot(bone)));
}
function solve(chain,wrist,frame){
  const {u,e,h,sign}=chain;
  const shoulder=world(u), d=wrist.clone().sub(shoulder), r=d.length();
  const a=chain.a,b=chain.b,c=Math.min(a+b-.0001,Math.max(Math.abs(a-b)+.0001,r));
  const along=(a*a-b*b+c*c)/(2*c), off=Math.sqrt(Math.max(0,a*a-along*along));
  const pole=new V(sign*1.6,-.24,-.18).applyQuaternion(frame);
  d.normalize();
  pole.addScaledVector(d,-d.dot(pole)).normalize();
  const elbow=shoulder.clone().addScaledVector(d,along).addScaledVector(pole,off);
  aim(u,e,elbow);
  aim(e,h,shoulder.addScaledVector(d,c));
  orient(h,frame.clone().multiply(chain.turn));
  return Math.abs(r-c);
}

import {characterMotion,strideContact} from './motion/index.js';
import {dress} from './dockhand.js';
import {addHair} from './hair.js';

// One skeleton, one set of actions. Update after integrating root motion and the crate.
export function makeWorker({man,ranger,idle,walk,jog}){
  const actor=man.scene,root=new Group();
  root.name='Dockhand';
  root.add(actor);
  const get=n=>actor.getObjectByName(n);
  const body=get("Eyes"), bones=body.skeleton.bones;
  dress(actor,ranger.scene);
  addHair(actor);
  actor.traverse(m=>{if(m.isMesh){m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;}});
  const skin=get('Ranger_Arms_1');
  if(!skin?.isSkinnedMesh)throw Error('Ranger palms missing');
  const fit=g=>fitClip(g.animations[0],g.scene,actor);
  const play=characterMotion(actor,{
    idle:fit(idle),
    gaits:[{clip:fit(walk),groundSpeed:1.04,shortSpeed:.93},{clip:fit(jog),groundSpeed:6,jog:true}],
    contact:strideContact(actor,1,{feet:['l','r'].map(side=>({foot:'foot_'+side,toe:'ball_'+side,height:.018}))})
  });
  const arms=['l','r'].map((id,k)=>{
    const sign=k===0?1:-1, u=get('upperarm_'+id),e=get('lowerarm_'+id),h=get('hand_'+id);
    const fingers=[];
    h.traverse(b=>{if(b!==h)fingers.push([b,b.quaternion.clone()])});
    const base=new Q().setFromRotationMatrix(new Matrix4().makeBasis(new V(-1,0,0),new V(0,0,1),new V(0,1,0)));
    base.multiply(new Q().setFromAxisAngle(new V(0,1,0),-sign*.21));
    base.premultiply(new Q().setFromAxisAngle(new V(0,1,0),-sign*.266));
    return {sign,u,e,h,fingers,turn:base,a:world(e).distanceTo(world(u)),b:world(h).distanceTo(world(e)),
      index:k?816:288,anchor:new V(sign*.29113415,.050,-.046)};
  });
  
  const spine=get('spine_02'), chest=get('spine_03'), head=get('Head');
  const axis=new V(1,0,0);
  const aligned=[spine,chest,head].map(b=>[b,rot(b)]);
  const rest=bones.filter(b=>/^(spine_0[23]|Head|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(b.name)).map(b=>[b,b.quaternion.clone()]);
  // Support extrema sampled over the fitted clips on this exact boot export.
  // Correct only the render root, leaving simulation and authored airborne arcs intact.
  const boots=get('Ranger_Feet'), solePoint=new V();
  const sole=[9,77,78,92,101,125,127,128,134,233,248,314,393,415,427,428,432,440,525,535,552,7076,7766,7896];
  const previous=new V();
  let posed=false,tracking=false;
  function update({dt,speed=0,grip=0,crate=null}){
    if(posed)for(const [b,q] of rest)b.quaternion.copy(q);
    actor.position.y=0;
    // When stepping away from a dock the body keeps facing its load.
    const dx=root.position.x-previous.x,dz=root.position.z-previous.z;
    const advance=dx*Math.sin(root.rotation.y)+dz*Math.cos(root.rotation.y);
    const backward=tracking && advance<-.8*Math.hypot(dx,dz);
    previous.copy(root.position);
    tracking=true;
    play.update(dt,{speed,backward,floor:root.position.y});
    root.updateMatrixWorld(true);
    let floor=Infinity;
    for(const i of sole)floor=Math.min(floor,boots.getVertexPosition(i,solePoint).applyMatrix4(boots.matrixWorld).y);
    actor.position.y=Math.max(speed>1.9?0:-.009,root.position.y-floor);
    posed=!!crate && grip>0;
    if(!posed){actor.updateMatrixWorld(true);return}
    actor.updateWorldMatrix(true,true);
    crate.updateWorldMatrix(true,false);
    for(const [b,q] of rest)q.copy(b.quaternion);
    const frame=rot(crate), height=world(crate).y-root.position.y;
    const lean=Math.max(.08,.13+(1.16-height)*1.7);
    for(const [b,bind] of aligned) {
      const angle=b===head?Math.max(.06,.20+(1.15-height)*1.5):lean;
      const desired=frame.clone().multiply(new Q().setFromAxisAngle(axis,angle)).multiply(bind);
      b.quaternion.slerp(rot(b.parent).invert().multiply(desired),grip);
    }
    actor.updateMatrixWorld(true);
    for(const chain of arms){
      const {sign,h,fingers,index,anchor,u,e}=chain;
      const before=[u,e,h].map(b=>b.quaternion.clone());
      for(const [b,q] of fingers){
        const f=q.clone();
        if(b.name.startsWith('thumb_01')) f.premultiply(new Q().setFromAxisAngle(new V(0,0,1),sign*.98));
        else if(b.name.includes('_01_')) f.premultiply(new Q().setFromAxisAngle(new V(0,0,1),sign*.22));
        b.quaternion.slerp(f,grip);
      }
      // Solve to a skinned palm sample, including wrist rotation and the cuff weights.
      const targetLocal=anchor.clone();
      targetLocal.x+=sign*.085*Math.sin(Math.PI*grip);
      const desired=crate.localToWorld(targetLocal);
      let target=desired.clone().add(new V(sign*.050,.026,-.079).applyQuaternion(frame));
      for(let i=0;i<3;i++){
        solve(chain,target,frame);
        h.updateWorldMatrix(true,true);
        target.add(desired).sub(skinPoint(skin,index));
      }
      if(grip<1) [u,e,h].forEach((b,i)=>b.quaternion.slerp(before[i],1-grip));
    }
    actor.updateMatrixWorld(true);
  }
  function reset(){tracking=false;play.resetContact()}
  return {root,update,skin,arms,reset,dispose:play.dispose};
}
