import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Box3,Raycaster,Triangle,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {
  createDrive, warehouseDrive, stepDrive, sampleDrive, canDispatch, dispatch,
  clearFoot, nearTruck, exitPoint, PALLET
} from '../src/driving.js';
import {TRUCK as T} from '../src/truck-spec.js';

const dt=1/120;
const bounds={minX:-10,maxX:10,minZ:-10,maxZ:10};
const floor=(extra={})=>createDrive({truck:{x:0,z:0},bounds,...extra});
function hold(d,input,seconds){
  for(let n=0;n<Math.round(seconds/dt);n++)stepDrive(d,input,dt);
}
function until(d,input,done){
  for(let n=0;n<1800;n++){
    if(done())return;
    stepDrive(d,input,dt);
  }
  const {x,z,yaw,loaded,engaged,ready,blocked,pallets}=d;
  assert.fail(JSON.stringify({input,x,z,yaw,loaded,engaged,ready,blocked,pallets}));
}
const fwd={throttle:1},rev={throttle:-1};

// A shift from the actual start using only driving inputs, with no teleport,
// direct state edits or preattached loads. Back clear before dispatching.
function take(d,index){
  until(d,fwd,()=>d.ready===index);
  hold(d,fwd,.5);
  assert.equal(d.speed,0);
  const p=d.pallets[index],{x,z}=p;
  hold(d,{lift:1},.6);
  assert.equal(d.loaded,index);
  assert.equal(p.y,d.lift-PALLET.deck);
  assert(Math.hypot(p.x-x,p.z-z)<1e-10);
  assert(!dispatch(d,index));
}
function deliver(d,i,x){
  const p=d.pallets[i];
  until(d,fwd,()=>p.z< -2.65);
  hold(d,{brake:true},.6);
  assert(Math.abs(p.x-x)<.4&&Math.abs(p.z+3.18)<.4,JSON.stringify(p));
  hold(d,{lift:-1},.7);
  assert.equal(d.loaded,-1);
  assert.equal(p.y,0);
  assert(!canDispatch(d,i));
  const parked={...p};
  until(d,rev,()=>canDispatch(d,i));
  assert.deepEqual(p,parked);
  assert(dispatch(d,i));
  assert(!dispatch(d,i));
  assert(sampleDrive(d,.25).pallets[i].sent);
  console.log('Dispatch',i,p.x.toFixed(3),p.z.toFixed(3));
}
const d=warehouseDrive();
assert(nearTruck(d,3,3.6));
assert(!nearTruck(d,0,2.07));
assert(clearFoot(d,3,3.6));
assert(!clearFoot(d,4,3.6));
assert(!clearFoot(d,4,.3));
assert(!clearFoot(d,0,3.4));
assert(!clearFoot(d,6.04,2.62));
assert(clearFoot(d,0,2.55,.33,true));
const exit=exitPoint(d);
assert(exit&&clearFoot(d,exit.x,exit.z)&&nearTruck(d,exit.x,exit.z));
take(d,0);
deliver(d,0,4);

// Check reachability of the other two pallets. These low-speed arcs are
// driven by throttle and steering inputs and use axle travel as an odometer.
function drive(distance,radius=Infinity){
  const turn=-Math.atan(T.wheelbase/radius)/T.maxSteer;
  assert(Math.abs(turn)<=1);
  hold(d,{brake:true,turn},.6);
  const from=d.travel,sign=Math.sign(distance);
  for(let i=0;i<5000;i++){
    const left=Math.abs(distance)-sign*(d.travel-from);
    if(left<.0005)break;
    stepDrive(d,{turn,throttle:sign*Math.min(.33,Math.sqrt(left)*.39)},dt);
    assert(!d.blocked,JSON.stringify({distance,radius,x:d.x,z:d.z,yaw:d.yaw}));
    assert.notEqual(d.speed,0);
  }
  assert(Math.abs(d.travel-from-distance)<.01);
  hold(d,{brake:true,turn},.25);
}
const half=Math.PI/2;
hold(d,{brake:true},.6);
drive(d.z-5.83);
drive(half*1.1,1.1);
drive(8-1.1-2.31);
drive(half*2.31,-2.31);
take(d,1);
deliver(d,1,-4);
hold(d,{brake:true},.6);
drive(d.z-.2);
drive(Math.PI*1.10,-1.10);
drive(half*1.10,-1.10);
drive(half*1.10,1.10);
take(d,2);
drive(-.85-d.z);
drive(Math.PI*2,2);
deliver(d,2,0);
assert(d.pallets.every(p=>p.sent));

// Deterministic replay including reversals and wheel travel.
function replay(rate){
  const state=floor();
  let ticks=0;
  for(let i=0;i<rate*4;i++){
    const limit=Math.floor((i+1)*120/rate);
    while(ticks<limit){
      stepDrive(state,{throttle:ticks<240?1:-1,turn:ticks<350?.65:-.55},dt);
      ticks++;
    }
    const prior=state.x;
    const view=sampleDrive(state,.5);
    assert(Math.abs(view.x-(prior+state.previous.x)/2)<1e-8);
    assert.equal(state.x,prior);
  }
  return state;
}
const sixty=replay(60);
for(const fps of [30,120,144])assert.deepEqual(replay(fps),sixty);

// Contact rejection. A fork cannot raise a shallow or sideways load,
// tunnel through a thin barrier or withdraw the pallet with it on the floor.
const load=[{x:0,z:-2.4}];
const shallow=floor({pallets:load});
hold(shallow,fwd,.65);
assert.equal(shallow.engaged,0);
assert.equal(shallow.ready,-1);
hold(shallow,{lift:1},1);
assert.equal(shallow.loaded,-1);
assert.equal(shallow.pallets[0].y,0);
for(const p of [{x:0,z:-2.4,yaw:Math.PI/2},{x:.42,z:-2.4}]){
  const wrong=floor({pallets:[p]});
  hold(wrong,fwd,3);
  assert(wrong.blocked&&wrong.ready===-1);
  hold(wrong,{lift:1},3);
  assert.equal(wrong.lift,T.maxLift);
  assert.equal(wrong.loaded,-1);
}
const high=floor({pallets:load});
hold(high,{lift:1},3);
hold(high,fwd,2);
assert(high.blocked&&high.ready===-1);
hold(high,{lift:-1},3);
take(high,0);
const offset=floor({pallets:[{x:.175,z:-2.4,yaw:.05}]});
take(offset,0);
assert.equal(exitPoint(floor({walls:[box(-1),box(1)]})),null);
function box(x){return {x,z:.9,w:.4,d:1.5}}
const wall=floor({walls:[{x:0,z:-3.05,w:3,d:.015}]});
stepDrive(wall,fwd,1);
assert(!exitPoint(wall));
stepDrive(wall,fwd,.8);
assert(wall.blocked&&wall.speed===0&&wall.z+T.tip> -3.05);
const stopped=wall.z;
hold(wall,rev,1);
assert(wall.z>stopped);
// A projecting load and a swivelling rear tire reach beyond the chassis.
const cargoWall=floor({pallets:load,walls:[{x:.34,z:-4,w:.10,d:.05}]});
take(cargoWall,0);
hold(cargoWall,fwd,2);
assert(cargoWall.blocked&&cargoWall.pallets[0].z-PALLET.d/2>=-3.975);
assert(cargoWall.z+T.tip> -3.9);
const tight=floor({walls:[{x:.70,z:T.wheelbase+.06,w:.06,d:.21}]});
hold(tight,{turn:1},.5);
assert(tight.steer>0&&tight.steer<T.maxSteer);
hold(tight,{},.3);
assert.equal(tight.steer,0);
console.log('Forklift travel, fit, clearance, replay and dispatch passed');

// Test the actual planks with the same orientation used by fleet.js. The
// geometry check stubs image decoding. The browser test loads the maps.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1});
const bytes=new Uint8Array(readFileSync('assets/pallet.glb'));
const {scene}=await new GLTFLoader().parseAsync(bytes.buffer,'');
scene.rotation.y=Math.PI/2;
scene.updateMatrixWorld(true);
const halfWidth=T.tineWidth/2;
const margin=Math.min(T.tineOffset-halfWidth-PALLET.inner,PALLET.outer-T.tineOffset-halfWidth);
assert(margin>0);
for(const sign of [-1,1]){
  // Sweep the entire channel up to ten microns shy of first contact.
  const minX=sign>0?PALLET.inner:-PALLET.outer;
  const maxX=sign>0?PALLET.outer:-PALLET.inner;
  const sweep=new Box3(new Vector3(minX,T.minLift-T.tineThickness,-PALLET.d/2),
    new Vector3(maxX,PALLET.deck-.00001,PALLET.d/2));
  scene.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const tri=new Triangle(),vertices=[tri.a,tri.b,tri.c];
    const index=mesh.geometry.index;
    for(let i=0;i<index.count;i+=3){
      vertices.forEach((v,j)=>mesh.getVertexPosition(index.getX(i+j),v).applyMatrix4(mesh.matrixWorld));
      assert(!sweep.intersectsTriangle(tri),'Pallet channel obstructed');
    }
  });
  for(const z of [-.51,0,.51]){
    const ray=new Raycaster(new Vector3(sign*T.tineOffset,.06,z),new Vector3(0,1,0));
    const hit=ray.intersectObject(scene,true)[0];
    assert(hit&&Math.abs(hit.point.y-PALLET.deck)<.00001,'Fork misses pallet cross board');
  }
}
console.log('Both pallet channels clear. Nominal steering margin per tine (mm)',Math.round(margin*1000));
