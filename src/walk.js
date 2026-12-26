import {clearFoot,exitPoint,nearTruck} from './driving.js';
import {docks} from './shift.js';

// Only plan on click. All obstacles stay parked while walking.
function path(from,to,clear){
  const span=(a,b)=>{
    const n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.075);
    for(let i=1;i<=n;i++)
      if(!clear(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false;
    return true;
  };
  if(!clear(to.x,to.z))return null;
  if(span(from,to))return [to];
  const q=[{x:from.x,z:from.z}],seen=new Set([0]);
  const neighbors=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  for(let k=0;k<q.length;k++){
    const p=q[k];
    if(Math.hypot(p.x-to.x,p.z-to.z)<.36&&span(p,to)){
      const steps=[to];
      let last=to;
      for(let node=p;node.parent;node=node.parent){
        if(!span(node.parent,last)){steps.unshift(node);last=node}
      }
      return steps;
    }
    for(const [u,v] of neighbors){
      const x=p.x+u*.19,z=p.z+v*.19;
      if(Math.abs(x)>6.6||z < -7.3||z>8.25)continue;
      const id=Math.round((x-from.x)/.19)*128+Math.round((z-from.z)/.19);
      if(seen.has(id))continue;
      if(!clear(x,z)){seen.add(id);continue}
      if(!span(p,{x,z}))continue;
      seen.add(id);q.push({x,z,parent:p});
    }
  }
  return null;
}

export const BOARD=4;
export function floorNavigation(d){
  const clear=(s,x,z)=>clearFoot(d,x,z,s.carrying ? .51 : .32);
  return {
    clear,
    route(s,i){
      if(i===BOARD){
        const p=exitPoint(d);
        return p&&path(s,p,(x,z)=>clear(s,x,z));
      }
      const dock=docks[i],sign=i?1:-1;
      // Check the final reach too, in case the forklift blocks the table.
      for(let n=0;n<=6;n++)
        if(!clearFoot(d,dock.x,dock.z+sign*n*.094,.32,true))return null;
      return path(s,{x:dock.x,z:dock.z+sign*.56},(x,z)=>clear(s,x,z));
    },
    atCab:s=>nearTruck(d,s.x,s.z)
  };
}
