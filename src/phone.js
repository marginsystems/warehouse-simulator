import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createProbes} from './probes.js';
import files from '../assets/phone/files.json' with {type:'json'};

// Safari ends a page long before the full files fit. These copies hold about a tenth of the
// graphics memory. tools/phone/make.mjs makes them and notes their sizes for the bar.
const breathe=()=>new Promise(done=>setTimeout(done));

function concat(parts,size){
  if(parts.length===1&&parts[0].byteOffset===0&&parts[0].buffer.byteLength===size)return parts[0];
  const out=new Uint8Array(size);
  for(let i=0,off=0;i<parts.length;i++){out.set(parts[i],off);off+=parts[i].byteLength}
  return out;
}

export async function loadPhone(show){
  const list=Object.entries({...files,'../grid.json':505,'../probes.bin':137760});
  const total=list.reduce((sum,[,size])=>sum+size,0);
  let got=0;
  async function read(name,again=true){
    let mine=0;
    try{
      const response=await fetch('./assets/phone/'+name);
      if(!response.ok)throw Error(name+' '+response.status);
      const parts=[],stream=response.body.getReader();
      for(let step;!(step=await stream.read()).done;){
        parts.push(step.value);mine+=step.value.length;got+=step.value.length;
        show(Math.min(1,got/total),'Loading the warehouse');
      }
      return {parts,size:mine};
    }catch(error){
      got-=mine;
      if(!again)throw error;
      return read(name,false);
    }
  }
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),a={};
  const decoder=new TextDecoder();
  const grid=read('../grid.json').then(({parts,size})=>a.grid=JSON.parse(decoder.decode(concat(parts,size))));
  await Promise.all([grid,
    read('../probes.bin').then(async({parts,size})=>a.field=createProbes(concat(parts,size).buffer,await grid)),
    ...Object.keys(files).map(async file=>{
      const [name,type]=file.split('.'),{parts,size}=await read(file);
      if(type==='glb')a[name]=await loader.parseAsync(concat(parts,size).buffer,'');
      else if(type==='webp')a[name]=await picture(new Blob(parts,{type:'image/webp'}));
      else{
        const url=URL.createObjectURL(new Blob(parts));
        a[name]=await new HDRLoader().loadAsync(url);
        URL.revokeObjectURL(url);
      }
    })]);
  return a;
}
// The files are stored upside down, so the bitmap needs no turning on its way to the graphics card.
async function picture(blob){
  const map=new T.Texture(await createImageBitmap(blob));
  map.flipY=false;map.needsUpdate=true;
  return map;
}

// Filter the room once and keep only the result.
export function reflect(renderer,room){
  const maker=new T.PMREMGenerator(renderer),target=maker.fromEquirectangular(room);
  if(room.image&&'data' in room.image)room.image.data=null;
  room.dispose();maker.dispose();
  return target;
}

// Send every picture and build every shader behind the cover, a few at a time, so the bar keeps moving.
export async function warm(renderer,scene,camera,extra,show){
  const maps=new Set(extra),looks=new Map();
  scene.traverse(o=>{
    if(!o.isMesh)return;
    for(const m of [].concat(o.material)){
      // One side for all shadows. Otherwise three.js builds another shader when the drawing order changes.
      if(m.side===T.DoubleSide)m.shadowSide=T.BackSide;
      for(const v of Object.values(m))if(v?.isTexture)maps.add(v);
      const kind=[m.uuid,!!o.isInstancedMesh,!!o.isSkinnedMesh].join();
      if(!looks.has(kind))looks.set(kind,o);
    }
  });
  maps.delete(scene.environment);
  let n=0;
  for(const map of maps){
    renderer.initTexture(map);
    if(++n%3===0){show(.35*n/maps.size,'Unpacking the cargo');await breathe()}
  }
  // The graphics card has its own copy now.
  for(const map of maps){
    const {image}=map;
    if(image?.close)image.close();
    else if(image?.getContext)image.width=image.height=0;
    else if((map.isDataTexture||map.isData3DTexture)&&image?.data)image.data=null;
  }
  n=0;
  const objects=new Set(looks.values());
  for(const object of objects){
    const children=object.children;
    object.children=[];
    renderer.compile(object,camera,scene);
    object.children=children;
    if(++n%3===0){show(.35+.25*n/objects.size,'Switching on the lights');await breathe()}
  }
  const programs=renderer.info.programs,until=performance.now()+45000;
  for(let ready=0;ready<programs.length&&performance.now()<until;){
    ready=programs.filter(p=>p.isReady()).length;
    show(.6+.4*ready/programs.length,'Switching on the lights');
    if(ready>=programs.length)break;
    await new Promise(done=>setTimeout(done,40));
  }
  // One frame with everything in it, still behind the cover. It builds the last shadow shaders and sends
  // every shape, so neither happens the first time a crate or a pad comes into view.
  await breathe();
  const before=[];
  scene.traverse(o=>{before.push([o,o.visible,o.frustumCulled]);o.visible=true;o.frustumCulled=false});
  renderer.render(scene,camera);
  for(const [o,visible,culled] of before)Object.assign(o,{visible,frustumCulled:culled});
  await breathe();
}

// A warm phone slows down. Draw fewer pixels before the game starts to stutter. An iPhone that saves
// power never goes above 30 frames a second, so only less than that counts as slow.
export function pace(apply){
  let time=0,frames=0,share=1,skip=true;
  return {
    get share(){return share},
    rest(){time=frames=0;skip=true},
    beat(dt){
      time+=dt;frames++;
      if(time<2)return;
      const slow=time/frames>1/27;
      time=frames=0;
      if(skip){skip=false;return}
      if(slow&&share>.72){share=Math.max(.72,share*.88);apply()}
    }
  };
}
