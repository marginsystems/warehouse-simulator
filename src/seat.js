import {Matrix4,Quaternion as Q,Vector3 as V} from 'three';
import {skinPoint} from './worker.js';
import {TRUCK} from './truck-spec.js';

const X=new V(1,0,0),Y=new V(0,1,0),Z=new V(0,0,1);
const turn=(axis,a)=>new Q().setFromAxisAngle(axis,a);
const pos=b=>b.getWorldPosition(new V());
const rot=b=>b.getWorldQuaternion(new Q()).normalize();
const face=turn(Y,Math.PI);
const column=new V(...TRUCK.wheelNormal).normalize();
const rim=new V(...TRUCK.wheel);
const _rotParent=new Q(),_p=new V(),_from=new V(),_to=new V(),_qTurn=new Q(),_qBone=new Q();
const _origin=new V(),_dir=new V(),_knee=new V();
const _qSpin=new Q(),_qTilt=new Q(),_frame=new Q(),_drive=new Q(),_look=new Q();
const _radial=new V(),_target=new V(),_palm=new Q(),_patch=new V(),_hPos=new V(),_hRot=new Q();
const _wrist=new V(),_pole=new V(),_skin=new V();
const orient=(b,q)=>b.quaternion.copy(b.parent.getWorldQuaternion(_rotParent).normalize().invert().multiply(q));
function pointAt(b,child,target){
  b.getWorldPosition(_p);
  child.getWorldPosition(_from).sub(_p).normalize();
  _to.copy(target).sub(_p).normalize();
  orient(b,_qTurn.setFromUnitVectors(_from,_to).multiply(b.getWorldQuaternion(_qBone).normalize()));
}
// A two-segment IK solve shared by arms and legs. Poles are cab-space
// directions, independent of both the wheel spin and the solved bones.
function reach(a,b,c,goal,pole,rotation){
  a.getWorldPosition(_origin);
  _dir.copy(goal).sub(_origin);
  const u=b.position.length(),v=c.position.length();
  const r=Math.max(Math.abs(u-v)+.00001,Math.min(u+v-.00001,_dir.length()));
  const projection=(u*u-v*v+r*r)/(2*r);
  _dir.normalize();
  pole.addScaledVector(_dir,-pole.dot(_dir)).normalize();
  _knee.copy(_origin).addScaledVector(_dir,projection)
    .addScaledVector(pole,Math.sqrt(Math.max(0,u*u-projection*projection)));
  pointAt(a,b,_knee);
  pointAt(b,c,_origin.addScaledVector(_dir,r));
  orient(c,rotation);
}

function snapshot(nodes){
  const saved=nodes.map(b=>[b,b.position.clone(),b.quaternion.clone()]);
  return ()=>{for(const [bone,p,q] of saved){bone.position.copy(p);bone.quaternion.copy(q)}};
}

// Create once, after fitting the outfit and before playing the first gait.
export function createDriver(worker){
  const {root,skin,arms}=worker,actor=root.children[0];
  const get=name=>root.getObjectByName(name);
  const nodes=[root,actor,...skin.skeleton.bones];
  const restoreBind=snapshot(nodes);
  const pelvis=get('pelvis'),spine=get('spine_01'),chest=get('spine_03'),head=get('Head');
  const neutralHip=pos(pelvis).applyQuaternion(face);
  const eyeLevel=rot(head);
  const handFrame=new Q().setFromRotationMatrix(new Matrix4().makeBasis(X,new V(0,0,-1),Y));
  const legs=['l','r'].map((id,i)=>{
    const hip=get('thigh_'+id),knee=get('calf_'+id),foot=get('foot_'+id);
    return {hip,knee,foot,side:i?1:-1,neutral:face.clone().multiply(rot(foot))};
  });
  let resume=null,back=0,time=0;
  function mount(){
    worker.reset();
    resume=snapshot(nodes);
    restoreBind();
    actor.quaternion.copy(face);
    actor.position.set(...TRUCK.seat).sub(neutralHip).add(new V(0,.067,-.015));
    root.updateMatrixWorld(true);
    // Boot-ball targets are calibrated to the two inclined C01 pedals.
    // The wider left knee pole clears the column and dashboard.
    for(const {hip,knee,foot,side,neutral} of legs){
      const [x,y,z]=TRUCK.pedal;
      const left=side<0,pitch=turn(X,left ? .46 : .34);
      const ball=new V(side*x,y-(left ? .013 : .03),z+.098);
      const ankle=ball.add(new V(-side*.012,.089,.141).applyQuaternion(pitch));
      reach(hip,knee,foot,ankle,new V(side*(left ? .66 : .32),.28,-1),pitch.multiply(neutral));
    }
    for(const {fingers,sign} of arms){
      for(const [joint] of fingers){
        if(joint.name.startsWith('thumb_01'))joint.quaternion.premultiply(turn(Z,sign*.25));
        else if(joint.name.includes('_01_'))joint.quaternion.premultiply(turn(Z,-sign*.65));
        else if(/^(index|middle|ring|pinky)_0[23]/.test(joint.name))joint.quaternion.multiply(turn(X,.9));
      }
    }
  }
  const upper=snapshot([spine,chest,head,...arms.flatMap(({u,e,h})=>[u,e,h])]);

  function update(state,dt){
    if(!resume)mount();
    time+=dt;
    back+=((state.speed<-.1?1:0)-back)*(-Math.expm1(-dt*5));
    upper();
    root.position.set(state.x,0,state.z);
    root.rotation.y=state.yaw;
    const yaw=-state.steer;
    spine.quaternion.premultiply(_qSpin.setFromAxisAngle(X,.19+.008*Math.sin(time*2.3)+.08*Math.abs(yaw)));
    chest.quaternion.multiply(_qSpin.setFromAxisAngle(Y,yaw*.32));
    root.getWorldQuaternion(_frame).normalize();
    _drive.setFromAxisAngle(column,yaw);
    const scan=(1-back)*yaw*.49+back*(yaw*.3-1.08);
    const tilt=(.14-.13*state.lift)*(1-back);
    _look.copy(_frame).multiply(_qSpin.setFromAxisAngle(Y,Math.PI+scan))
      .multiply(_qTilt.setFromAxisAngle(X,tilt)).multiply(eyeLevel);
    orient(head,_look);
    root.updateMatrixWorld(true);
    // Follow the turn at nine and three o’clock, correcting the skinned
    // glove in world space after solving each pair of arm segments.
    for(const {u,e,h,sign,index} of arms){
      _radial.set(-sign,0,0).applyQuaternion(_drive);
      _target.copy(rim).addScaledVector(_radial,TRUCK.wheelRadius+TRUCK.wheelTube);
      root.localToWorld(_target);
      _palm.copy(_frame).multiply(_drive).multiply(_qSpin.setFromAxisAngle(X,-.5))
        .multiply(handFrame).multiply(_qTilt.setFromAxisAngle(Z,-sign*.27));
      _patch.copy(skinPoint(skin,index,_skin)).sub(h.getWorldPosition(_hPos))
        .applyQuaternion(h.getWorldQuaternion(_hRot).normalize().invert()).applyQuaternion(_palm);
      _wrist.copy(_target).sub(_patch);
      for(let pass=0;pass<3;pass++){
        reach(u,e,h,_wrist,_pole.set(-sign*.98,-.78,.65).applyQuaternion(_frame),_palm);
        h.updateWorldMatrix(true,true);
        _wrist.add(_target).sub(skinPoint(skin,index,_skin));
      }
    }
    root.updateMatrixWorld(true);
  }
  function release(){
    if(!resume)return;
    resume();resume=null;
    back=time=0;
    worker.reset();
    root.updateMatrixWorld(true);
  }
  return {update,release};
}
