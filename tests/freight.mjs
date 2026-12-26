import assert from 'node:assert/strict';
import {start,tick,request,target} from '../src/shift.js';
import {BOARD,floorNavigation} from '../src/walk.js';
import {advance,inBay,task,newFreight,instruction} from '../src/freight.js';
import {exitPoint,clearFoot} from '../src/driving.js';
import {TRUCK} from '../src/truck-spec.js';
const dt=1/120;
const f=newFreight(),d=f.truck,s=start(()=>.39,floorNavigation(d));
function walkTo(i){
  request(s,i);
  let frames=0;
  do {
    tick(s,dt);
    if(++frames>2400)assert.fail('Stalled at '+JSON.stringify([i,s.x,s.z,s.path[0]?.x,s.path[0]?.z]));
  }while(s.route!==null||s.anim);
  assert.equal(s.noticeTime,0,s.notice);
}
function move(input,n=360){
  for(let i=0;i<n;i++)advance(f,input,dt);
}
assert.equal(task(f),0);
walkTo(BOARD);
assert(s.boarding&&s.nav.atCab(s));
s.boarding=false;f.active=true;
move({throttle:1});
assert.equal(d.ready,0);
assert.equal(instruction(f),'Raise forks');
move({lift:1},60);assert.equal(d.loaded,0);
assert(d.pallets[0].y>.2);
move({throttle:1});
assert(inBay(d.pallets[0],0),JSON.stringify(d.pallets[0]));
assert.equal(d.speed,0);
move({lift:-1},100);
assert.equal(f.done,0);assert.equal(d.lift,TRUCK.minLift);
move({throttle:-1},185);
move({brake:true},80);
assert.equal(f.done,1);assert(d.pallets[0].sent);
assert.equal(f.completed,false);
assert(exitPoint(d));
assert(clearFoot(d,exitPoint(d).x,exitPoint(d).z));
Object.assign(s,exitPoint(d));
f.active=false;
// Resume the on-foot job with the truck parked after dispatch.
for(let i=0;i<6;i++){
  walkTo(0);assert(s.carrying);
  const station=target(s);
  if(!s.nav.route(s,station)){
    // A truck parked in a landing cannot be walked through.
    request(s,station);assert(s.noticeTime>0);assert.equal(s.route,null);
    f.active=true; move({throttle:-1},100);move({brake:true},80);f.active=false;
  }
  walkTo(station);assert.equal(s.done,i+1);
}
assert(s.finished);
// Check every station with the truck and all three loads in their home slots.
const other=start(()=>.4,floorNavigation(newFreight().truck));
for(let i=0;i<6;i++){
  for(const dest of [0,other.order[other.done]]){
    request(other,dest);
    for(let frame=0;frame<1800&&(other.anim||other.route!==null);frame++)tick(other,dt);
    assert(!other.anim&&other.route===null&&other.noticeTime===0,'Unreachable '+dest);
  }
}
assert(other.finished);
console.log('Boarding, lift, bay stop, lower, reverse, release, exit and two complete shifts passed.');
