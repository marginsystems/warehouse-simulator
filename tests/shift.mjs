import assert from 'node:assert/strict';
import {start,tick,request,nearby,target,loadPose,top,height} from '../src/shift.js';
const dt=1/120;
const s=start(()=>.745);
const until=(done,limit=1800)=>{
  for(let k=0;k<limit;k++){
    tick(s,dt);
    if(done())return;
  }
  assert.fail(JSON.stringify(s));
};
const stopped=()=>!s.anim&&s.route===null;
assert.equal(nearby(s),0);
tick(s,dt);
assert.equal(s.clock,0);
request(s);
until(stopped);
assert(s.carrying&&s.grip===1);
request(s,target(s)%3+1);
until(stopped);
assert(s.warn>0&&s.errors===1&&s.carrying&&!s.done);
request(s,target(s));tick(s,dt,-1,0);
assert.equal(s.route,null);
for(let k=0;k<360;k++)tick(s,dt,-1,0);
assert(s.x>=-5.65&&s.x<0);
for(let n=0;n<6;n++){
  if(n){request(s,0);until(stopped)}
  const i=target(s),y=top+s.count[i]*height;
  request(s,i);
  if(s.count[i]){
    until(()=>s.anim?.t>.29);
    assert(loadPose(s).y>y);
  }
  until(()=>s.anim?.t>1.1);
  assert.equal(loadPose(s).y,y);
  until(stopped);
  assert.equal(s.done,n+1);
}
assert.deepEqual(s.count,[0,2,2,2]);
assert(s.finished&&s.clock>60);
const end=s.clock;
tick(s,dt);
assert.equal(s.clock,end);
console.log('Shift complete',end,s.count);

for(const walk of [true,false]){
  const test=start();
  for(let n=0;n<80;n++)tick(test,dt,1,-1,walk);
  assert(Math.abs(test.speed-(walk?1.55:3.7))<.001);
}

// A partial stick already scales each velocity component before acceleration.
const analog=start();
for(let n=0;n<120;n++)tick(analog,dt,.24,-.32);
assert(Math.abs(analog.speed-3.7*.4)<.001,'40% stick deflection should walk at 1.48 m/s');
assert(Math.abs(analog.vx-3.7*.24)<.001);
assert(Math.abs(analog.vz+3.7*.32)<.001);
