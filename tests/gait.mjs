import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {makeWorker,skinPoint} from '../src/worker.js';

// Sample the dressed mesh. The muted browser test covers texture decoding.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1});
const load=name=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(new Uint8Array(readFileSync('assets/'+name+'.glb')).buffer,'');
const [man,ranger]=await Promise.all(['man','ranger'].map(load));
const worker=makeWorker({man,ranger}),boots=worker.root.getObjectByName('Ranger_Feet');
const dt=1/120;
// Five exported vertices per sole, from the heel through the toe.
const soles=[[9,7433,7396,225,7371],[314,8214,8179,528,8152]];
function frame(speed){
  worker.root.translateZ(speed*dt);
  worker.update({dt,speed});
  worker.root.updateMatrixWorld(true);
  return soles.map(ids=>ids.map(i=>skinPoint(boots,i)));
}

for(const speed of [1.55,3.7]){
  const anchors=[null,null],contacts=[0,0],clearance=[0,0];
  let drift=0;
  for(let tick=0;tick<720;tick++){
    const feet=frame(speed);
    if(tick<120)continue;
    feet.forEach((sole,side)=>{
      const height=Math.min(...sole.map(p=>p.y));
      assert.ok(height>=-.002,'boot penetrated the floor');
      clearance[side]=Math.max(clearance[side],height);
      // Infer support from the sole itself, independently of the gait clock.
      if(sole.filter(p=>p.y<=.015).length<3){
        anchors[side]=null;
        return;
      }
      const first=anchors[side]??={tick,sole};
      if(tick-first.tick===10)contacts[side]++;
      sole.forEach((p,i)=>{
        const start=first.sole[i];
        drift=Math.max(drift,Math.hypot(p.x-start.x,p.z-start.z));
      });
    });
  }
  console.log({speed,contacts,clearance,peakSlipMm:drift*1000});
  assert.ok(contacts.every(n=>n>=4),'missing sustained steps on one or both feet');
  assert.ok(clearance.every(h=>h>.025),'boot failed to clear the floor during swing');
  assert.ok(drift<.008,'sole moved more than 8 mm near the floor');

  // Allow the final step to finish, then both feet must stay on the floor.
  for(let tick=0;tick<100;tick++)frame(0);
  const stopped=frame(0).flat();
  for(let tick=0;tick<60;tick++)frame(0).flat().forEach((p,i)=>{
    assert.ok(p.y>=-.002&&p.y<=.015,'boot not grounded at rest');
    assert.ok(p.distanceTo(stopped[i])<.001,'boot drifted after braking');
  });
}

// Leaving the cab can move and rotate the worker in a single tick.
for(let tick=0;tick<60;tick++)frame(3.7);
worker.root.position.set(-3,0,4);
worker.root.rotation.y=1.8;
worker.reset();
for(const p of frame(0).flat()){
  assert.ok(p.distanceTo(worker.root.position)<.4,'old plant persisted after reset');
  assert.ok(p.y>=-.002&&p.y<=.015,'reset left an airborne boot');
}
worker.dispose();
