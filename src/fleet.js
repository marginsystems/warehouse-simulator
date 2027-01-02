import * as T from 'three';
import {loads,inBay,task} from './freight.js';
import {createTruck} from './truck-art.js';
import {TRUCK} from './truck-spec.js';

// Keep the crate stock and the movable load instances on the same materials.
// Each load needs its own transform so the forks can lift all eight cartons.
function load(parent,assets,dock,decalGeo,sign){
  const group=new T.Group(),timber=assets.pallet.scene.clone();
  timber.rotation.y+=Math.PI/2;
  group.add(timber);parent.add(group);
  assets.carton.scene.updateMatrixWorld(true);
  const pose=new T.Matrix4();
  assets.carton.scene.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const boxes=new T.InstancedMesh(mesh.geometry,mesh.material,8);
    let n=0;
    for(let k=0;k<2;k++)for(const x of [-.197,.197])for(const z of [-.297,.297]){
      pose.makeRotationY((k+.5)*Math.PI).setPosition(x,.142506+k*.229671,z);
      boxes.setMatrixAt(n++,pose.multiply(mesh.matrixWorld));
    }
    group.add(boxes);
  });
  const decal=sign('DOCK  '+dock.code,'#11202c',dock.color,768);
  const decals=new T.Mesh(decalGeo,new T.MeshStandardMaterial({map:decal,roughness:.64}));
  decals.updateMatrix();decals.matrixAutoUpdate=false;
  group.add(decals);
  group.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true});
  return group;
}
function dropZone(scene,dock,canvas,plate,geo){
  const ink=canvas(1024,1024,(c,w,h)=>{
    c.fillStyle=dock.color;
    c.fillRect(0,0,w,h);c.clearRect(26,26,w-52,h-52);
    for(let i=0;i<4;i++){
      c.fillRect(0,0,175,48);c.fillRect(0,0,48,175);
      c.translate(w,0);c.rotate(Math.PI/2);
    }
    c.font='900 365px Arial';c.textAlign='center';c.fillText(dock.code,512,560);
    c.font='bold 66px Arial';c.fillText('P A L L E T',512,671);
    for(let i=0;i<3;i++){
      c.beginPath();c.moveTo(421,803+i*45);c.lineTo(512,770+i*45);
      c.lineTo(603,803+i*45);c.lineTo(603,826+i*45);
      c.lineTo(512,793+i*45);c.lineTo(421,826+i*45);c.fill();
    }
  });
  const plane=plate(scene,ink,dock.x,.007,dock.z,2.2,2.25,0,-Math.PI/2,geo);
  plane.material.transparent=true;plane.material.depthWrite=false;plane.material.roughness=.67;
  plane.updateMatrixWorld(true);plane.matrixAutoUpdate=plane.matrixWorldAutoUpdate=false;
  return plane;
}
export function fleet(scene,cargo,a,helpers){
  const {shade,plate,canvas,sign,mergePlanes}=helpers;
  const art=createTruck(a.forklift);
  cargo.add(art.root);
  const shadow=new T.Group();scene.add(shadow);
  shade(shadow,0,0,(TRUCK.face+TRUCK.rear)/2,TRUCK.width*2,3.85,.95);
  for(const side of [-1,1]){
    shade(shadow,side*TRUCK.frontOffset,0,0,.58,.78,.98);
    shade(shadow,side*TRUCK.rearOffset,0,TRUCK.wheelbase,.54,.74,.98);
  }
  for(const child of shadow.children){child.updateMatrix();child.matrixAutoUpdate=false}
  const palletDecalGeo=mergePlanes([
    {x:0,y:.42,z:-.596,w:.32,h:.108,yaw:Math.PI},
    {x:-.396,y:.42,z:0,w:.32,h:.108,yaw:-Math.PI/2},
    {x:0,y:.42,z:.596,w:.32,h:.108,yaw:0},
    {x:.396,y:.42,z:0,w:.32,h:.108,yaw:Math.PI/2},
    {x:0,y:.606,z:0,w:.58,h:.196,yaw:0,pitch:-Math.PI/2}
  ]);
  const dropZoneGeo=new T.PlaneGeometry(2.2,2.25);
  const goods=loads.map(dock=>({
    mesh:load(cargo,a,dock,palletDecalGeo,sign),
    zone:dropZone(scene,dock,canvas,plate,dropZoneGeo),
    contact:shade(scene,0,0,0,1.47,1.9,.7,true)
  }));
  return function present(f,d,time){
    art.root.position.set(d.x,0,d.z);
    art.root.rotation.y=d.yaw;
    shadow.position.copy(art.root.position);shadow.rotation.y=d.yaw;
    art.update(d);
    const current=task(f);
    goods.forEach(({mesh,zone,contact},i)=>{
      const p=d.pallets[i];
      mesh.visible=contact.visible=!p.sent;
      zone.visible=f.active&&!p.sent;
      if(p.sent)return;
      mesh.position.set(p.x,p.y,p.z);mesh.rotation.y=p.yaw;
      contact.position.set(p.x,.009,p.z);contact.rotation.z=p.yaw;
      contact.material.opacity=.95/(1+3*p.y);
      zone.material.opacity=i===current ? .83+.13*Math.sin(time*5) : .42;
      zone.material.emissive.set(inBay(p,i)?0x93ff92:0x000000);
      zone.material.emissiveIntensity=.5;
    });
  };
}
