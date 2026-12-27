// Makes assets/phone/, the light copies that only touch screens load. The files beside it stay as they are.
// npm i --no-save @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0 sharp@0.34.5
// node tools/phone/make.mjs [name ...]
import {mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {Accessor,NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression,EXTTextureWebP} from '@gltf-transform/extensions';
import {clearNodeTransform,dequantize,meshopt,prune} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';
import {FloatType} from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import sharp from 'sharp';

const from='assets/',to='assets/phone/';
await mkdir(to,{recursive:true});
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready,MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures=true;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const small=(image,size,quality,flip=false)=>{
  const s=sharp(image).resize(size,size,{kernel:'lanczos3'});
  return (flip?s.flip():s).webp({quality,alphaQuality:90,effort:6,smartSubsample:true}).toBuffer();
};
async function shrink(texture,size,quality){
  texture.setImage(await small(texture.getImage(),size,quality)).setMimeType('image/webp');
}

// Positions, normals and texture coordinates as one indexed list, in metres. Tangents are left
// out: the shader derives them, which saves memory on every vertex.
function gather(prims,place=(u,v)=>[u,v]){
  const position=[],normal=[],uv=[],index=[],kind=[];
  prims.forEach((p,k)=>{
    const base=position.length/3,at=n=>p.getAttribute(n),e=[];
    for(let i=0;i<at('POSITION').getCount();i++){
      position.push(...at('POSITION').getElement(i,e));
      normal.push(...at('NORMAL').getElement(i,e));
      at('TEXCOORD_0').getElement(i,e);
      uv.push(...place(e[0],e[1],p));kind.push(k);
    }
    for(const i of p.getIndices().getArray())index.push(base+i);
  });
  // Merge exact repeats, or the simplifier sees a border at every one of them.
  const seen=new Map(),remap=[];
  for(let i=0;i<kind.length;i++){
    const key=[kind[i],...position.slice(3*i,3*i+3).map(v=>v.toFixed(6)),
      ...normal.slice(3*i,3*i+3).map(v=>v.toFixed(3)),...uv.slice(2*i,2*i+2).map(v=>v.toFixed(5))].join();
    if(!seen.has(key))seen.set(key,i);
    remap.push(seen.get(key));
  }
  return {position:new Float32Array(position),normal:new Float32Array(normal),uv:new Float32Array(uv),
    index:Uint32Array.from(index,i=>remap[i]),kind};
}
// Error in metres. Weights keep shading and texture seams where they are.
function thin(m,error,least=0){
  const n=m.kind.length,extra=new Float32Array(n*5);
  for(let i=0;i<n;i++){
    extra.set(m.normal.subarray(3*i,3*i+3),5*i);
    extra.set(m.uv.subarray(2*i,2*i+2),5*i+3);
  }
  const [index]=MeshoptSimplifier.simplifyWithAttributes(m.index,m.position,3,extra,5,[.0025,.0025,.0025,.02,.02],null,
    3*least,error,['ErrorAbsolute','Prune']);
  return {...m,index};
}
function write(doc,prim,m,keep=()=>true){
  const map=new Map(),index=[];
  for(let t=0;t<m.index.length;t+=3){
    if(!keep(m.kind[m.index[t]]))continue;
    for(let k=0;k<3;k++){
      const i=m.index[t+k];
      if(!map.has(i))map.set(i,map.size);
      index.push(map.get(i));
    }
  }
  const pick=(data,width)=>{
    const out=new Float32Array(map.size*width);
    for(const [i,j] of map)out.set(data.subarray(width*i,width*i+width),width*j);
    return out;
  };
  const buffer=doc.getRoot().listBuffers()[0];
  const list=(type,array)=>doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  for(const name of prim.listSemantics())prim.setAttribute(name,null);
  prim.setAttribute('POSITION',list(Accessor.Type.VEC3,pick(m.position,3)));
  prim.setAttribute('NORMAL',list(Accessor.Type.VEC3,pick(m.normal,3)));
  prim.setAttribute('TEXCOORD_0',list(Accessor.Type.VEC2,pick(m.uv,2)));
  prim.setIndices(list(Accessor.Type.SCALAR,new Uint32Array(index)));
  return index.length/3;
}
async function save(doc,name){
  for(const ext of doc.getRoot().listExtensionsUsed())if(ext.extensionName==='KHR_texture_transform')ext.dispose();
  // A flat normal map stays: without it the material would need a shader of its own.
  await doc.transform(prune({keepLeaves:true,keepAttributes:true,keepSolidTextures:true}),
    meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:13,quantizeNormal:8,quantizeTexcoord:12}));
  await writeFile(to+name+'.glb',await io.writeBinary(doc));
}

const jobs={
  // One part each. The relief of the pallet and the carton is almost flat, so theirs is the smaller picture.
  async prop(name,{error,sizes:[albedo,normal,orm],quality=[86,82,78],flat=false}){
    const doc=await io.read(from+name+'.glb');
    await doc.transform(dequantize());
    for(const node of doc.getRoot().listNodes())if(node.getMesh())clearNodeTransform(node);
    let count=0;
    for(const mesh of doc.getRoot().listMeshes())for(const prim of mesh.listPrimitives()){
      const m=thin(gather([prim]),error);
      count+=write(doc,prim,m);
    }
    const mat=doc.getRoot().listMaterials()[0];
    await shrink(mat.getBaseColorTexture(),albedo,quality[0]);
    await shrink(mat.getNormalTexture(),flat?4:normal,quality[1]);
    await shrink(mat.getMetallicRoughnessTexture(),orm,quality[2]);
    await save(doc,name);
    return count+' triangles';
  },
  pallet:()=>jobs.prop('pallet',{error:.0001,sizes:[1024,512,512]}),
  carton:()=>jobs.prop('carton',{error:.0012,sizes:[1024,256,256]}),
  crate:()=>jobs.prop('crate',{error:.001,sizes:[1024,1024,512]}),
  cone:()=>jobs.prop('cone',{error:.0015,sizes:[512,4,256],flat:true}),

  // Eight tiles and the decals share one 3 by 3 sheet, so a part needs two draws instead of up to sixteen.
  async forklift(){
    const doc=await io.read(from+'forklift.glb'),root=doc.getRoot();
    const sheets={},byName=new Map(root.listMaterials().map(m=>[m.getName(),m]));
    const slot=m=>m.getName().startsWith('Labels')?8:+m.getName().slice(-4)-1001;
    const shift=new Map(),kinds=new Map();
    for(const m of byName.values()){
      const t=m.getBaseColorTextureInfo().getExtension('KHR_texture_transform');
      shift.set(m,{offset:t?.getOffset()??[0,0],scale:t?.getScale()??[1,1]});
      kinds.set(m,m.getName().split('_')[0].replace('Labels','Base'));
    }
    const tile=512,wide=tile*3;
    for(const [key,get,size,quality] of [['albedo','getBaseColorTexture',wide,84],['normal','getNormalTexture',512,86],['orm','getMetallicRoughnessTexture',1024,72]]){
      const parts=[];
      for(const m of byName.values()){
        const k=slot(m);
        if(parts.some(p=>p.k===k))continue;
        parts.push({k,left:k%3*tile,top:Math.floor(k/3)*tile,input:await sharp(m[get]().getImage()).resize(tile,tile,{kernel:'lanczos3'}).png().toBuffer()});
      }
      const back=key==='normal'?{r:128,g:128,b:255,alpha:1}:{r:90,g:90,b:90,alpha:1};
      const whole=await sharp({create:{width:wide,height:wide,channels:4,background:back}})
        .composite(parts.map(({left,top,input})=>({left,top,input}))).png().toBuffer();
      const alpha=key==='albedo'&&!(await sharp(whole).stats()).isOpaque;
      let picture=sharp(whole).resize(size,size);
      if(!alpha)picture=picture.removeAlpha();
      sheets[key]=doc.createTexture(key).setMimeType('image/webp')
        .setImage(await picture.webp({quality,alphaQuality:90,effort:6,smartSubsample:true}).toBuffer());
    }
    const shared={};
    for(const kind of ['Paint','Base','Lenses']){
      const old=[...byName.values()].find(m=>kinds.get(m)===kind);
      shared[kind]=doc.createMaterial(kind).setBaseColorFactor(old.getBaseColorFactor()).setAlphaMode(old.getAlphaMode())
        .setMetallicFactor(old.getMetallicFactor()).setRoughnessFactor(old.getRoughnessFactor())
        .setBaseColorTexture(sheets.albedo).setNormalTexture(sheets.normal)
        .setMetallicRoughnessTexture(sheets.orm).setOcclusionTexture(sheets.orm);
    }
    await doc.transform(dequantize());
    const report=[];
    for(const node of root.listNodes()){
      const mesh=node.getMesh();
      if(!mesh)continue;
      clearNodeTransform(node);
      const prims=mesh.listPrimitives(),inset=1/tile;
      const m=gather(prims,(u,v,p)=>{
        const old=p.getMaterial(),{offset,scale}=shift.get(old),k=slot(old);
        const fit=x=>Math.min(1-inset,Math.max(inset,x));
        return [(k%3+fit(u*scale[0]+offset[0]))/3,(Math.floor(k/3)+fit(v*scale[1]+offset[1]))/3];
      });
      const kindOf=prims.map(p=>kinds.get(p.getMaterial()));
      const part=node.getName()||node.listParents().find(p=>p.getName?.())?.getName();
      const error=part==='Handwheel'?.0008:/Left|Right/.test(part)?.0026:.003;
      const less=thin(m,error);
      for(let t=0;t<less.index.length;t+=3){
        const [a,b,c]=[0,1,2].map(k=>kindOf[less.kind[less.index[t+k]]]);
        if(a!==b||b!==c)throw Error('A triangle of '+part+' crosses materials');
      }
      let count=0;
      for(const kind of new Set(kindOf)){
        const prim=doc.createPrimitive().setMaterial(shared[kind]);
        const n=write(doc,prim,less,k=>kindOf[k]===kind);
        if(n){mesh.addPrimitive(prim);count+=n}
      }
      for(const p of prims){mesh.removePrimitive(p);p.dispose()}
      report.push(part+' '+m.index.length/3+' > '+count);
    }
    await save(doc,'forklift');
    return report.join(', ');
  },

  // Hands, boots and gait address single vertices, so the figure keeps every vertex and its order.
  async ranger(){
    const doc=await io.read(from+'ranger.glb'),root=doc.getRoot();
    const worn=new Set(['Ranger_Arms','Ranger_Legs','Ranger_Feet']);
    for(const node of root.listNodes()){
      if(node.getMesh()&&!worn.has(node.getMesh().getName())){node.getMesh().dispose();node.dispose()}
    }
    for(const t of root.listTextures())t.dispose();
    await pack(doc,'ranger');
    return root.listMeshes().map(m=>m.getName()).join(', ');
  },
  async man(){
    const doc=await io.read(from+'man.glb');
    for(const m of doc.getRoot().listMaterials()){
      const size=m.getName()==='MI_Eyes'?256:512;
      await shrink(m.getBaseColorTexture(),size,86);
      await shrink(m.getNormalTexture(),size,80);
      await shrink(m.getMetallicRoughnessTexture(),256,76);
    }
    await pack(doc,'man');
    return 'same vertices';
  },

  // Stored upside down: a decoded bitmap then goes to the graphics card as it is.
  async floor(){
    const list=[['Diffuse.webp','diffuse',1024,88],['nor_gl.jpg','normal',1024,82],['arm.jpg','arm',1024,78],['light.webp','light',1024,92]];
    await Promise.all(list.map(async([file,name,size,quality])=>
      writeFile(to+name+'.webp',await small(from+file,size,quality,true))));
    return list.length+' pictures';
  },
  async room(){
    const file=await readFile(from+'room.hdr');
    const {width,height,data}=new HDRLoader().setDataType(FloatType).parse(file.buffer.slice(file.byteOffset,file.byteOffset+file.length));
    const step=4,w=width/step,h=height/step,rows=[];
    for(let y=0;y<h;y++){
      const line=Array.from({length:4},()=>new Uint8Array(w));
      for(let x=0;x<w;x++){
        const c=[0,0,0];
        for(let j=0;j<step;j++)for(let i=0;i<step;i++)for(let k=0;k<3;k++)c[k]+=data[4*((y*step+j)*width+x*step+i)+k]/step**2;
        const top=Math.max(...c);
        if(top<1e-32)continue;
        const e=Math.ceil(Math.log2(top)+1e-9),f=256/2**e;
        for(let k=0;k<3;k++)line[k][x]=Math.min(255,c[k]*f);
        line[3][x]=e+128;
      }
      rows.push(Buffer.from([2,2,w>>8,w&255]),...line.map(runs));
    }
    await writeFile(to+'room.hdr',Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`),...rows]));
    return w+' x '+h;
  }
};
async function pack(doc,name){
  await doc.transform(prune({keepLeaves:true,keepAttributes:true,keepSolidTextures:true}));
  doc.createExtension(EXTTextureWebP).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  await writeFile(to+name+'.glb',await io.writeBinary(doc));
}
// Run lengths of a Radiance scanline channel.
function runs(line){
  const out=[];
  for(let i=0;i<line.length;){
    let n=1;
    while(i+n<line.length&&n<127&&line[i+n]===line[i])n++;
    if(n>3){out.push(128+n,line[i]);i+=n;continue}
    const start=i;
    while(i<line.length&&i-start<128){
      if(line[i]===line[i+1]&&line[i]===line[i+2]&&line[i]===line[i+3])break;
      i++;
    }
    out.push(i-start,...line.subarray(start,i));
  }
  return Buffer.from(out);
}

const names=process.argv.length>2?process.argv.slice(2):['forklift','pallet','carton','crate','cone','ranger','man','floor','room'];
await Promise.all(names.map(async name=>console.log(name+':',await jobs[name]())));
// The loading bar counts bytes, so the game needs to know them beforehand.
const sizes={};
for(const file of (await readdir(to)).sort())if(file!=='files.json')sizes[file]=(await stat(to+file)).size;
await writeFile(to+'files.json',JSON.stringify(sizes,null,1)+'\n');
console.log(sizes,Object.values(sizes).reduce((a,b)=>a+b));
