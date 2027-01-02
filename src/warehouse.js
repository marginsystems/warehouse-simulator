import * as T from 'three';
import {docks,top,height,loadPose,target} from './shift.js';
import {lightActors} from './probes.js';
import {fleet} from './fleet.js';
import {createDriver} from './seat.js';
import {task,loads} from './freight.js';
import {finish} from './finish.js';
import {phone} from './device.js';
const V=T.Vector3;
const _euler=new T.Euler(0,0,0,'YXZ'),_quat=new T.Quaternion(),_pos=new V(),_norm=new V();
function mergePlanes(quads){
  const n=quads.length;
  const pos=new Float32Array(n*12),norm=new Float32Array(n*12),uv=new Float32Array(n*8);
  const idx=new Uint16Array(n*6);
  for(let i=0;i<n;i++){
    const {x,y,z,w,h,yaw=0,pitch=0}=quads[i];
    _quat.setFromEuler(_euler.set(pitch,yaw,0,'YXZ'));
    _norm.set(0,0,1).applyQuaternion(_quat);
    const hw=w*.5,hh=h*.5,v=i*4,p0=v*3,u0=v*2,k0=i*6;
    const corners=[[-hw,hh,0,1],[hw,hh,1,1],[-hw,-hh,0,0],[hw,-hh,1,0]];
    for(let j=0;j<4;j++){
      const [lx,ly,u,vv]=corners[j];
      _pos.set(lx,ly,0).applyQuaternion(_quat);
      const o=p0+j*3;
      pos[o]=_pos.x+x;pos[o+1]=_pos.y+y;pos[o+2]=_pos.z+z;
      norm[o]=_norm.x;norm[o+1]=_norm.y;norm[o+2]=_norm.z;
      uv[u0+j*2]=u;uv[u0+j*2+1]=vv;
    }
    idx[k0]=v;idx[k0+1]=v+2;idx[k0+2]=v+1;
    idx[k0+3]=v+2;idx[k0+4]=v+3;idx[k0+5]=v+1;
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setAttribute('normal',new T.BufferAttribute(norm,3));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  geo.setIndex(new T.BufferAttribute(idx,1));
  geo.computeBoundingSphere();
  return geo;
}
function canvas(w,h,paint){
  const el=document.createElement('canvas'),c=el.getContext('2d'),k=phone?.5:1;
  el.width=w*k;el.height=h*k;
  if(phone)c.scale(k,k);
  paint(c,w,h);
  const map=new T.CanvasTexture(el);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}
function plate(parent,map,x,y,z,w,h,yaw=0,pitch=0,geo=null){
  const m=new T.Mesh(geo||new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map,roughness:.64}));
  m.receiveShadow=true;m.position.set(x,y,z);m.rotation.set(pitch,yaw,0,'YXZ');
  parent.add(m);return m;
}
function sign(text,color='#f9cb48',bg='#17202a',width=1024){
  return canvas(width,256,(c,w,h)=>{
    c.fillStyle=bg;c.fillRect(0,0,w,h);
    c.fillStyle=color;c.fillRect(0,0,w*.025,h);
    c.textAlign='center';c.textBaseline='middle';c.font='900 188px Arial';
    c.fillText(text,w*.51,h*.54,w*.87);
  });
}
function label(d){
  return canvas(1024,384,c=>{
    c.fillStyle='#fff9e8';c.fillRect(0,0,1024,384);
    c.fillStyle=d.color;c.fillRect(14,14,340,356);
    c.fillStyle='#11181f';c.font='900 310px Arial';c.fillText(d.code,70,305);
    c.font='bold 60px Arial';c.fillText('EXPRESS    /   0'+docks.indexOf(d),393,86);
    for(let i=395;i<985;i+=9)c.fillRect(i,130,1+(i*43%8),137);
    c.font='bold 41px monospace';c.fillText('WS   7412    39-'+d.code+'    ↑↑',396,337);
  });
}
const shadeMap=canvas(256,256,c=>{
  const g=c.createRadialGradient(128,128,0,128,128,128);
  g.addColorStop(0,'#000e');g.addColorStop(.4,'#0008');g.addColorStop(1,'#0000');
  c.fillStyle=g;c.fillRect(0,0,256,256);
});
function floor(scene,a){
  for(const m of [a.diffuse,a.normal,a.arm]){
    m.wrapS=m.wrapT=T.RepeatWrapping;m.repeat.set(12,16);
  }
  a.diffuse.colorSpace=T.SRGBColorSpace;
  const atlas=a.light,range=a.grid.range;
  const mat=new T.MeshStandardMaterial({color:new T.Color(3,3,3),map:a.diffuse,roughness:.78,roughnessMap:a.arm,
    normalMap:a.normal,normalScale:new T.Vector2(.8,.8),aoMap:a.arm});
  mat.onBeforeCompile=s=>{
    s.uniforms.atlas={value:atlas};s.uniforms.scaleDiffuse={value:range};
    s.fragmentShader='uniform sampler2D atlas; uniform float scaleDiffuse;\n'+s.fragmentShader.replace('#include <lights_fragment_end>',`
    #include <lights_fragment_end>
    vec3 p = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec2 uvFloor = p.xz * vec2(1./24.,-1./32.) + 0.5;
    reflectedLight.indirectDiffuse = material.diffuseColor * texture2D(atlas,uvFloor).rgb * scaleDiffuse;`);
  };
  const ground=new T.Mesh(new T.PlaneGeometry(24,32),mat);
  ground.receiveShadow=true;ground.rotation.x=-Math.PI/2;scene.add(ground);
  return ground;
}
export function buildWarehouse(scene,a,worker){
  const ground=floor(scene,a);
  const hall=new T.Group(),cargo=new T.Group();scene.add(hall,cargo);
  const unitPlane=new T.PlaneGeometry(1,1);
  const shadeMats=new Map();
  const makeShadeMat=opacity=>new T.MeshBasicMaterial({map:shadeMap,transparent:true,depthWrite:false,opacity});
  function shade(group,x,y,z,w,h,opacity=.7,unique=false){
    let mat;
    if(unique)mat=makeShadeMat(opacity);
    else{
      mat=shadeMats.get(opacity);
      if(!mat){mat=makeShadeMat(opacity);shadeMats.set(opacity,mat)}
    }
    const m=new T.Mesh(unitPlane,mat);
    m.scale.set(w,h,1);m.rotation.x=-Math.PI/2;m.position.set(x,y+.004,z);group.add(m);return m;
  }
  const floorShades70=[],floorShades96=[];
  const unit=new T.BoxGeometry(),rod=new T.CylinderGeometry(1,1,1,20);
  const steel=new T.MeshStandardMaterial({metalness:.42,roughness:.38});
  const paint=new T.MeshStandardMaterial({roughness:.75});
  const bright=new T.MeshBasicMaterial({color:0xffffff,toneMapped:false});
  const batches=new Map(),tmp=new T.Object3D();
  const frame=0x344353,orange=0xe85c19,blue=0x1b4773,alum=0x95a4af,yellow=0xf9af20,rubber=0x20282d;
  function put(geo,mat,cast,x,y,z,w,h,l,col,rx=0,ry=0,rz=0){
    const key=geo.uuid+mat.uuid+cast;
    if(!batches.has(key))batches.set(key,{geo,mat,cast,items:[]});
    tmp.position.set(x,y,z);tmp.scale.set(w,h,l);tmp.rotation.set(rx,ry,rz,'YXZ');tmp.updateMatrix();
    batches.get(key).items.push([tmp.matrix.clone(),new T.Color(col)]);
  }
  const box=(x,y,z,w,h,l,col,mat=steel,cast=true,rx=0,ry=0,rz=0)=>put(unit,mat,cast,x,y,z,w,h,l,col,rx,ry,rz);
  const pole=(x,y,z,r,h,col,rz=0,rx=0)=>put(rod,steel,true,x,y,z,r,h,r,col,rx,0,rz);
  const stripe=(x,z,w,l,col,angle=0)=>box(x,.001,z,w,.002,l,col,paint,false,0,angle);
  const placements={pallet:[],carton:[],cone:[]};
  function stock(x,y,z,ry,n){
    placements.pallet.push([x,y,z,ry]);
    for(let k=0;k<n;k++)for(const dx of [-.297,.297])for(const dz of [-.197,.197])
      placements.carton.push([x+dx*Math.cos(ry)+dz*Math.sin(ry),y+.142506+k*.229671,z+dz*Math.cos(ry)-dx*Math.sin(ry),ry+(k%2)*Math.PI]);
    if(y===0)floorShades70.push({x,y:.004,z,w:1.9,h:1.6,pitch:-Math.PI/2});
  }
  // Ribbed wall panels, roof skin and translucent roof lights.
  for(const s of [-1,1]){
    box(s*12,5,0,.18,10,32,0x87949b);
    box(0,5,16*s,24,10,.2,0x77828b);
    box(s*9.75,9.99,0,4.5,.15,32,frame);
    box(s*3,9.99,0,3,.15,32,frame);
    box(0,9.99,13.5*s,15,.15,5,frame);
  }
  for(const x of [-6,0,6]){
    box(x,10,0,3,.05,22,0xdceeff,bright,false);
    box(x,9.86,0,.08,.18,22,frame);
    for(let z=-9;z<=9;z+=2)box(x,9.86,z,3,.18,.1,frame);
  }
  for(const z of [-8,-4,0,4,8]){
    for(const y of [8.45,9.57])box(0,y,z,24,.16,.18,frame);
    for(let i=-10;i<10;i++)box(i+.5,9,z,.085,1.52,.1,frame,steel,true,0,0,i%2?.74:-.74);
    pole(0,8.23,z,.055,24,0xa43628,Math.PI/2);
  }
  for(const x of [-3,3])for(const z of [-6,0,6]){
    box(x,8.1,z,.43,.14,2.5,alum);box(x,8,z,.38,.06,2.4,0xf7fbff,bright,false);
    for(const k of [-1,1])pole(x,8.96,z+k,.014,1.62,frame);
  }

  for(const side of [-1,1]){
    // Long reach-truck aisles. The near bays hold individual SimReady loads.
    for(let i=-4;i<=4;i++){
      const z=i*3;
      for(const dx of [7.04,9.52]){
        box(side*dx,3.3,z,.14,6.6,.16,blue);
        box(side*dx,.32,z,.23,.64,.23,yellow);
        box(side*dx,.06,z,.34,.12,.3,rubber);
      }
      for(let j=0;j<4;j++){
        box(side*8.28,.84+j*1.6,z,2.84,.08,.08,blue,steel,true,0,0,(j%2?.51:-.51));
        box(side*8.28,1.59+j*1.6,z,2.5,.08,.08,blue);
      }
      if(i===4)continue;
      for(let j=0;j<4;j++){
        const y=j*1.61+.16;
        box(side*8.3,y-.075,z+1.5,2.46,.14,2.93,frame);
        box(side*7.04,y-.08,z+1.5,.145,.16,2.88,orange);
        for(const f of [.3,1.8])box(side*6.961,y-.08,z+f,.017,.092,.29,0xefeed9,paint,false);
        for(let k=0;k<2;k++){
          const cz=z+.76+k*1.48,n=(19+i*3+j*7+k+side)%5;
          if(j===0&&Math.abs(cz)<6&&k===0)stock(side*7.57,y,cz,Math.PI/2,2+n%3);
          else if(n!==1){
            const h=.63+.13*n;
            placements.pallet.push([side*7.62,y,cz,Math.PI/2]);
            box(side*7.62,y+.142+h/2,cz,.77,h,1.155,[0xc59259,0xa29080,0xc4caca,0x826243,0xb59066][n],paint);
            for(const dp of [-.42,.42])box(side*7.62,y+.143+h/2,cz+dp,.78,h+.006,.044,rubber);
            box(side*7.227,y+.34,cz+.16,.02,.16,.29,0xebe6cd,paint,false);
          }
        }
      }
    }
    stripe(6.18*side,0,.105,14,yellow);
    for(let z=-6;z<=6;z+=.7)stripe(6.54*side,z,.095,.61,yellow,side*.65);
    for(let z=-6;z<=6;z+=3)floorShades96.push({x:side*6.98,y:.004,z,w:2.8,h:4.6,pitch:-Math.PI/2});
    for(const z of [-6,4.4]){
      pole(6.49*side,.5,z,.1,1,yellow);
      for(const y of [.37,.73])pole(6.49*side,y,z,.102,.14,rubber);
    }
    stock(side*5.98,0,4.25,0,4);
    stock(side*5.83,0,-6.29,Math.PI/2,3);
    for(const z of [-3.6,2.62]){placements.cone.push([side*6.04,0,z,0]);floorShades70.push({x:side*6.04,y:.004,z,w:.65,h:.65,pitch:-Math.PI/2})}
  }
  // Three freight doors at the north partition, receiving at the south wall.
  const northSignGeo=new T.PlaneGeometry(2.6,.65);
  const recvQuads=[];
  for(const back of [false,true]){
    const z=back?9:-8,dir=back?-1:1;
    box(0,3.5,z,14,7,.22,0x77858d,paint);
    for(let i=-68;i<=68;i++)box(i*.1,3.5,z+dir*.121,.022,7,.03,0x89969b,steel,false);
    box(0,.82,z+dir*.17,14,1.64,.16,0x344958,paint);
    box(0,1.66,z+dir*.17,14,.09,.16,yellow);
    for(const x of [-4,0,4]){
      const d=docks[back?0:x/4+2];
      box(x,2.23,z+dir*.25,3.62,4.46,.24,rubber);
      box(x,2.07,z+dir*.38,3.04,4.14,.06,0x8b999f);
      for(let j=1;j<=25;j++)box(x,j*.161,z+dir*.42,3.05,.018,.052,0x596976);
      for(const t of [-1,1]){
        box(x+t*1.58,2.16,z+dir*.44,.096,4.32,.21,alum);
        box(x+t*1.54,.62,z+dir*.56,.18,1.24,.27,yellow);
        box(x+t*.65,2.32,z+dir*.447,.93,.39,.034,rubber);
        box(x+t*.65,2.32,z+dir*.47,.85,.31,.023,0x354754);
        box(x+t*1.36,1.14,z+dir*.44,.12,1.85,.12,frame);
      }
      box(x,4.27,z+dir*.42,3.3,.29,.51,frame);
      box(x,4.06,z+dir*.65,2.67,.045,.075,0xfff2d9,bright,false);
      if(back)recvQuads.push({x,y:4.99,z:z+dir*.27,w:2.6,h:.65,yaw:Math.PI});
      else plate(hall,sign('DOCK   '+d.code,'#111c24',d.color),x,4.99,z+dir*.27,2.6,.65,0,0,northSignGeo);
      box(x,5.83,z+dir*.35,3.94,.08,.1,orange);
    }
  }
  const recvSign=new T.Mesh(mergePlanes(recvQuads),new T.MeshStandardMaterial({map:sign('RECEIVING','#111c24',docks[0].color),roughness:.64}));
  recvSign.receiveShadow=true;hall.add(recvSign);
  // Sort tables. The near roller sits under the front lip of the crate.
  const tableSignGeo=new T.PlaneGeometry(.89,.22);
  for(const d of docks){
    const {x,color:col}=d,dir=d.code==='IN'?1:-1,z=d.z+dir*.82;
    const n=dir===1?2.18:.73;
    const span=dir===1?.77:.65;
    for(const t of [-1,1]){
      box(x+t*(span-.055),.965,z,.11,.16,1.3,frame);
      box(x+t*(span-.055),1.049,z,.11,.008,1.3,yellow);
      for(const q of [-1,1]){
        const tx=x+t*(span-.075),tz=z+q*.48;
        box(tx,.46,tz,.085,.92,.085,alum);
        box(tx,.053,tz,.155,.106,.155,rubber);
        floorShades70.push({x:tx,y:.004,z:tz,w:.56,h:.56,pitch:-Math.PI/2});
        box(tx,.37,tz,.1,.36,.1,yellow);
      }
      box(x,.27,z+t*.48,span*2-.14,.07,.08,frame);
      box(x,.97,z+t*.612,span*2,.145,.084,frame);
      for(const offset of [-.35,.35])pole(x+span*offset,.968,z+t*.659,.022,.02,alum,0,Math.PI/2);
      if(dir===1)stock(t*1.65,0,d.z+.86,Math.PI/2,4);
    }
    for(let i=-5;i<=5;i++)pole(x,1.02,z+i*.103,.05,span*2-.22,alum,Math.PI/2);
    plate(hall,sign(dir===1?'INBOUND    /    01':'BAY   '+d.code,'#17202a',col),x,.803,z-dir*.66,.89,.22,dir===1?Math.PI:0,0,tableSignGeo);
    shade(hall,x,0,z,4.5*span,2.92,1);
    for(const t of [-1,1])stripe(x+t*n,z-dir*.55,.069,2.67,col);
    stripe(x,z-dir*1.86,n*2,.069,col);
    for(let i=-5;i<=5;i++)stripe(x+i*.14,z-dir*1.66,.059,.245,col,.55);
  }
  for(const [quads,opacity] of [[floorShades70,.7],[floorShades96,.96]]){
    const m=new T.Mesh(mergePlanes(quads),makeShadeMat(opacity));
    m.renderOrder=-1;hall.add(m);
  }
  for(const x of [-2,2])for(let i=-4;i<4;i++)stripe(x,i*.76,.05,.37,0xfff3ce);
  // Floor freight uses live meshes and contact shadows in fleet.js.
  for(const [name,poses] of Object.entries(placements)){
    const g=a[name].scene;g.updateMatrixWorld(true);
    g.traverse(m=>{
      if(!m.isMesh)return;
      const b=new T.InstancedMesh(m.geometry,m.material,poses.length);
      poses.forEach(([x,y,z,angle],i)=>b.setMatrixAt(i,new T.Matrix4().makeRotationY(angle).setPosition(x,y,z).multiply(m.matrixWorld)));
      b.receiveShadow=true;b.castShadow=true;hall.add(b);
    });
  }
  for(const {geo,mat,cast,items} of batches.values()){
    const batch=new T.InstancedMesh(geo,mat,items.length);
    items.forEach(([m,c],i)=>{batch.setMatrixAt(i,m);batch.setColorAt(i,c)});
    batch.receiveShadow=true;batch.castShadow=cast;hall.add(batch);
  }

  const labelMats=[null,...docks.slice(1).map(d=>new T.MeshStandardMaterial({map:label(d),roughness:.64}))];
  const crateDecalGeo=mergePlanes([
    {x:0,y:.118,z:-.202,w:.217,h:.081,yaw:Math.PI},
    {x:0,y:.118,z:.202,w:.217,h:.081,yaw:0}
  ]);
  const crates=Array.from({length:6},(_,k)=>{
    const g=a.crate.scene.clone(true);
    const decal=new T.Mesh(crateDecalGeo,labelMats[1+k%3]);
    decal.receiveShadow=true;decal.updateMatrix();decal.matrixAutoUpdate=false;
    g.add(decal);cargo.add(g);
    return {g,decal,shadow:shade(scene,0,top,0,1.06,.66,.88)};
  });
  const driver=createDriver(worker);

  cargo.add(worker.root);
  const foot=shade(scene,0,0,0,1.25,.8,.75);
  cargo.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true});
  const updateFleet=fleet(scene,cargo,a,{shade,plate,canvas,sign,mergePlanes});
  lightActors(cargo,a.field);
  finish(scene,steel,paint,a.diffuse);
  const key=new T.DirectionalLight(new T.Color(...a.grid.sun.color),a.grid.sun.energy);
  key.position.set(...a.grid.sun.direction).multiplyScalar(21);key.castShadow=true;
  Object.assign(key.shadow.camera,{left:-12,right:12,bottom:-11,top:11,near:.5,far:46});
  key.shadow.mapSize.setScalar(phone?2048:4096);key.shadow.bias=-.00014;key.shadow.normalBias=phone?.02:.012;
  scene.add(key,key.target);
  const beacon=new T.SpotLight(0xffcc44,2.5,4.2,.83,.76);
  beacon.castShadow=true;beacon.shadow.mapSize.set(512,512);
  beacon.shadow.camera.near=.12;beacon.shadow.camera.far=4.2;
  beacon.shadow.bias=-.001;beacon.shadow.normalBias=.009;
  const bounce=new T.PointLight(0xffd86a,.45,2.1);
  scene.add(beacon,beacon.target,bounce);
  ground.updateMatrixWorld(true);ground.matrixAutoUpdate=ground.matrixWorldAutoUpdate=false;
  hall.updateMatrixWorld(true);hall.traverse(o=>{o.matrixAutoUpdate=false});hall.matrixWorldAutoUpdate=false;
  key.updateMatrixWorld(true);key.target.updateMatrixWorld(true);
  key.matrixAutoUpdate=key.matrixWorldAutoUpdate=key.target.matrixAutoUpdate=key.target.matrixWorldAutoUpdate=false;
  const tmpColor=new T.Color(),levels=[0,0,0,0];
  // Sample travel and grip on the same tick, even when a frame spans several ticks.
  function stepWorker(s,dt,reset=false,solveHands=true){
    if(reset)driver.release();
    worker.root.position.set(s.x,0,s.z);worker.root.rotation.y=s.yaw;
    if(reset)worker.reset();
    const crate=crates[s.done]?.g;
    if(solveHands&&s.grip>0&&crate){
      const pose=loadPose(s);
      crate.position.set(pose.x,pose.y,pose.z);crate.rotation.y=pose.yaw;
    }
    worker.update({dt,grip:solveHands?s.grip:0,crate:solveHands?crate:null});
  }
  function update(s,time,dt,f,truck){
    updateFleet(f,truck,time);
    const active=task(f);
    const driving=f.active&&active>=0;
    const src=driving?loads[active]:docks[target(s)??0];
    const pos=driving&&f.truck.loaded<0?truck.pallets[active]:src;
    beacon.position.set(pos.x-1,f.active?3.1:2.48,pos.z+(src.code==='IN'?1.35:-1.35));
    beacon.target.position.set(pos.x,f.active?.32:1.05,pos.z);
    bounce.position.set(pos.x,.22,pos.z);
    beacon.color.set(0xffefd9).lerp(tmpColor.set(src.color),.19);bounce.color.set(src.color);
    beacon.intensity=(s.finished||f.active&&active<0)?0:9.2+.45*Math.sin(time*3);
    bounce.intensity=beacon.intensity*.11;
    levels.fill(0);
    for(const [k,{g,decal,shadow}] of crates.entries()){
      const i=s.order[k],d=docks[i];
      g.visible=shadow.visible=k<=s.done;
      if(!g.visible)continue;
      const mat=labelMats[i];
      if(decal.material!==mat)decal.material=mat;
      const pose=k===s.done?loadPose(s):{x:d.x,y:top+levels[i]++*height,z:d.z-.36,yaw:Math.PI};
      g.position.set(pose.x,pose.y,pose.z);g.rotation.y=pose.yaw;
      shadow.position.copy(g.position);shadow.position.y+=.003;
      shadow.visible=k<s.done||!s.lift;
    }
    foot.visible=!f.active;
    if(f.active)driver.update(truck,dt);
    else {foot.position.set(s.x,.005,s.z);foot.rotation.z=s.yaw}
  }
  function dispose(){
    for(const m of labelMats){if(!m)continue;m.map?.dispose();m.dispose()}
    shadeMap.dispose();unitPlane.dispose();
  }
  return {update,stepWorker,dispose};
}
