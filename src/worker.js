import {rangerWorkBoots} from './motion/ranger-soles.js';
import {Matrix4, Vector3 as V, Quaternion as Q, Group} from 'three';

const world=(b,out=new V())=>b.getWorldPosition(out), rot=(b,out=new Q())=>b.getWorldQuaternion(out);
export function skinPoint(mesh,i,out=new V()){return mesh.localToWorld(mesh.getVertexPosition(i,out))}
const _rotParent=new Q(),_here=new V(),_child=new V(),_to=new V(),_turn=new Q(),_boneRot=new Q();
const _shoulder=new V(),_d=new V(),_pole=new V(),_elbow=new V(),_handRot=new Q();
const _frame=new Q(),_cratePos=new V(),_axisQ=new Q(),_desiredQ=new Q(),_parentQ=new Q();
const _before=[new Q(),new Q(),new Q()],_fingerQ=new Q(),_fingerTurn=new Q(),_Z=new V(0,0,1);
const _targetLocal=new V(),_desired=new V(),_target=new V(),_offset=new V(),_skin=new V();
function orient(bone,q) {
  bone.quaternion.copy(bone.parent.getWorldQuaternion(_rotParent).invert().multiply(q));
  bone.updateWorldMatrix(false,false);
}
function aim(bone,child,position) {
  bone.getWorldPosition(_here);
  child.getWorldPosition(_child).sub(_here).normalize();
  _to.copy(position).sub(_here).normalize();
  _turn.setFromUnitVectors(_child,_to).multiply(bone.getWorldQuaternion(_boneRot));
  orient(bone,_turn);
}
function solve(chain,wrist,frame){
  const {u,e,h,sign}=chain;
  u.getWorldPosition(_shoulder);
  _d.copy(wrist).sub(_shoulder);
  const r=_d.length();
  const a=chain.a,b=chain.b,c=Math.min(a+b-.0001,Math.max(Math.abs(a-b)+.0001,r));
  const along=(a*a-b*b+c*c)/(2*c), off=Math.sqrt(Math.max(0,a*a-along*along));
  _pole.set(sign*1.6,-.24,-.18).applyQuaternion(frame);
  _d.normalize();
  _pole.addScaledVector(_d,-_d.dot(_pole)).normalize();
  _elbow.copy(_shoulder).addScaledVector(_d,along).addScaledVector(_pole,off);
  aim(u,e,_elbow);
  aim(e,h,_shoulder.addScaledVector(_d,c));
  orient(h,_handRot.copy(frame).multiply(chain.turn));
  return Math.abs(r-c);
}

import {proceduralStride} from './motion/procedural-stride.js';
import {dress} from './dockhand.js';
import {addHair} from './hair.js';

// One skeleton. Apply locomotion before solving the hands against the moving crate.
export function makeWorker({man,ranger}){
  const actor=man.scene,root=new Group();
  root.name='Dockhand';
  root.add(actor);
  const get=n=>actor.getObjectByName(n);
  const body=get("Eyes"), bones=body.skeleton.bones;
  dress(actor,ranger.scene);
  addHair(actor);
  const skinned=[];
  actor.traverse(m=>{if(m.isMesh){m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;if(m.isSkinnedMesh)skinned.push(m)}});
  const skin=get('Ranger_Arms_1');
  if(!skin?.isSkinnedMesh)throw Error('Ranger palms missing');
  // These work boots have rigid soles. Preserve the cuff weights above the welt.
  const boots=get('Ranger_Feet');
  boots.geometry=rangerWorkBoots(boots);
  const play=proceduralStride(root,{soleHeight:.09});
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
  // Preserve each hand's bind rotations for the seated and carrying poses.
  const relax=[];
  for(const {fingers,sign} of arms){
    for(const [joint,bind] of fingers){
      const q=bind.clone();
      if(joint.name.startsWith('thumb_01'))q.premultiply(new Q().setFromAxisAngle(new V(0,0,1),sign*.2));
      else if(joint.name.includes('_01_'))q.premultiply(new Q().setFromAxisAngle(new V(0,0,1),-sign*.38));
      else if(/^(index|middle|ring|pinky)_0[23]/.test(joint.name))q.multiply(new Q().setFromAxisAngle(axis,.62));
      relax.push([joint,q]);
    }
  }
  function update({dt,grip=0,crate=null}){
    for(const [b,q] of rest)b.quaternion.copy(q);
    for(const [joint,q] of relax)joint.quaternion.copy(q);
    play.update(dt);
    for(const m of skinned)m.bindMatrixInverse.copy(m.matrixWorld).invert();
    if(!crate||grip<=0)return;
    crate.updateWorldMatrix(true,false);

    crate.getWorldQuaternion(_frame);
    const height=crate.getWorldPosition(_cratePos).y-root.position.y;
    const lean=Math.max(.045,.096+(1.16-height)*1.62);
    for(const [b,bind] of aligned) {
      const angle=b===head?Math.max(.06,.20+(1.15-height)*1.5):lean;
      _desiredQ.copy(_frame).multiply(_axisQ.setFromAxisAngle(axis,angle)).multiply(bind);
      b.quaternion.slerp(b.parent.getWorldQuaternion(_parentQ).invert().multiply(_desiredQ),grip);
    }
    spine.updateWorldMatrix(false,true);
    for(const chain of arms){
      const {sign,h,fingers,index,anchor,u,e}=chain;
      _before[0].copy(u.quaternion);_before[1].copy(e.quaternion);_before[2].copy(h.quaternion);
      for(const [b,q] of fingers){
        _fingerQ.copy(q);
        if(b.name.startsWith('thumb_01')) _fingerQ.premultiply(_fingerTurn.setFromAxisAngle(_Z,sign*.98));
        else if(b.name.includes('_01_')) _fingerQ.premultiply(_fingerTurn.setFromAxisAngle(_Z,sign*.22));
        b.quaternion.slerp(_fingerQ,grip);
      }
      // Solve to a skinned palm sample, including wrist rotation and the cuff weights.
      _targetLocal.copy(anchor);
      _targetLocal.x+=sign*.085*Math.sin(Math.PI*grip);
      crate.localToWorld(_desired.copy(_targetLocal));
      _target.copy(_desired).add(_offset.set(sign*.050,.026,-.079).applyQuaternion(_frame));
      for(let i=0;i<3;i++){
        solve(chain,_target,_frame);
        h.updateWorldMatrix(true,true);
        _target.add(_desired).sub(skinPoint(skin,index,_skin));
      }
      if(grip<1){
        u.quaternion.slerp(_before[0],1-grip);
        e.quaternion.slerp(_before[1],1-grip);
        h.quaternion.slerp(_before[2],1-grip);
      }
    }
    spine.updateWorldMatrix(false,true);
  }
  function reset(){
    for(const [b,q] of rest)b.quaternion.copy(q);
    play.reset();
  }
  function dispose(){play.dispose();boots.geometry.dispose()}
  return {root,update,skin,arms,reset,dispose};
}
