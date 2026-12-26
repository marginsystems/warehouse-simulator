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
const orient=(b,q)=>b.quaternion.copy(rot(b.parent).invert().multiply(q));
function pointAt(b,child,target){
  const p=pos(b),from=pos(child).sub(p).normalize(),to=target.clone().sub(p).normalize();
  orient(b,new Q().setFromUnitVectors(from,to).multiply(rot(b)));
}
// A two-segment IK solve shared by arms and legs. Poles are cab-space
// directions, independent of both the wheel spin and the solved bones.
function reach(a,b,c,goal,pole,rotation){
  const origin=pos(a),direction=goal.clone().sub(origin);
  const u=b.position.length(),v=c.position.length();
  const r=Math.max(Math.abs(u-v)+.00001,Math.min(u+v-.00001,direction.length()));
  const projection=(u*u-v*v+r*r)/(2*r);
  direction.normalize();
  pole.addScaledVector(direction,-pole.dot(direction)).normalize();
  const knee=origin.clone().addScaledVector(direction,projection)
    .addScaledVector(pole,Math.sqrt(Math.max(0,u*u-projection*projection)));
  pointAt(a,b,knee);
  pointAt(b,c,origin.addScaledVector(direction,r));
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
    spine.quaternion.premultiply(turn(X,.19+.008*Math.sin(time*2.3)+.08*Math.abs(yaw)));
    chest.quaternion.multiply(turn(Y,yaw*.32));
    const frame=rot(root),drive=turn(column,yaw);
    const scan=(1-back)*yaw*.49+back*(yaw*.3-1.08);
    const look=frame.clone().multiply(turn(Y,Math.PI+scan));
    const tilt=(.14-.13*state.lift)*(1-back);
    orient(head,look.multiply(turn(X,tilt)).multiply(eyeLevel));
    root.updateMatrixWorld(true);
    // Follow the turn at nine and three o’clock, correcting the skinned
    // glove in world space after solving each pair of arm segments.
    for(const {u,e,h,sign,index} of arms){
      const radial=new V(-sign,0,0).applyQuaternion(drive);
      const target=root.localToWorld(rim.clone().addScaledVector(radial,TRUCK.wheelRadius+TRUCK.wheelTube));
      const palm=frame.clone().multiply(drive).multiply(turn(X,-.5)).multiply(handFrame).multiply(turn(Z,-sign*.27));
      const patch=skinPoint(skin,index).sub(pos(h)).applyQuaternion(rot(h).invert()).applyQuaternion(palm);
      const wrist=target.clone().sub(patch);
      for(let pass=0;pass<3;pass++){
        reach(u,e,h,wrist,new V(-sign*.98,-.78,.65).applyQuaternion(frame),palm);
        h.updateWorldMatrix(true,true);
        wrist.add(target).sub(skinPoint(skin,index));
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
