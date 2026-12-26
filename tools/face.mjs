// Material pass for Quaternius man.glb from the Three.js skills Stride example.
// Use Node 22 and sharp@0.34.5. Run node face.mjs man-source.glb man.glb.
import fs from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import sharp from "sharp";

const [, , source, target] = process.argv;
if (!source || !target || fs.existsSync(target)) throw Error("Supply source GLB and a fresh destination");
const digest = b => createHash("sha256").update(b).digest("hex");
function read(b) {
  assert.equal(b.toString("ascii",0,4),"glTF");
  assert.equal(b.readUInt32LE(4),2);
  assert.equal(b.readUInt32LE(8),b.length);
  const end=20+b.readUInt32LE(12);
  assert.equal(b.toString("ascii",16,20),"JSON");
  assert.equal(b.toString("ascii",end+4,end+8),"BIN\0");
  return [JSON.parse(b.subarray(20,end)),b.subarray(end+8)];
}
const input = fs.readFileSync(source);
const [doc,payload] = read(input);
const original = structuredClone(doc);
const [skin,brows,eyes]=doc.materials;
assert.deepEqual(doc.materials.map(m=>m.name),["skin","brows","MI_Eyes"]);
const N=1024, raw={width:N,height:N,channels:3};
function imageData(i,binary=payload,model=doc) {
  const im=model.images[i], v=model.bufferViews[im.bufferView];
  assert.equal(v.buffer,0);
  return binary.subarray(v.byteOffset,v.byteOffset+v.byteLength);
}
const imageID = (binding,model=doc) => model.textures[binding.index].extensions.EXT_texture_webp.source;
const base=m=>imageID(m.pbrMetallicRoughness.baseColorTexture), normal=m=>imageID(m.normalTexture);
const eyeBase=base(eyes), eyeNormal=normal(eyes);
assert.equal(doc.images[eyeBase].name,"T_Eye_Brown");
async function raster(i,width) {
  const img=sharp(imageData(i)), info=await img.metadata();
  assert.equal(info.width,width); assert.equal(info.height,width);
  return img.resize(N,N,{kernel:"cubic"}).removeAlpha().raw().toBuffer();
}
const [rgb,nrm,hair,hairNormal]=await Promise.all([
  raster(eyeBase,256),raster(eyeNormal,256),raster(base(brows),N),raster(normal(brows),N)
]);
const eyeMR=Buffer.alloc(N*N*3), browMR=Buffer.alloc(N*N*3);
const clamp=x=>Math.max(0,Math.min(1,x)), channel=x=>Math.round(255*clamp(x));
function smooth(a,b,x){const f=clamp((x-a)/(b-a));return f*f*(3-2*f)}
const {sin,cos}=Math;
const eyeR=eyes.pbrMetallicRoughness.roughnessFactor;
const browR=brows.pbrMetallicRoughness.roughnessFactor;
// UV-specific iris field. Phase modulation and radial taper keep the pupil
// clear and prevent high frequencies at the polar singularity.
for(let y=0;y<N;y++) for(let x=0;x<N;x++) {
  const k=3*(y*N+x), u=x+.5-N/2, v=y+.5-N/2;
  const r=Math.hypot(u,v)/107, a=Math.atan2(v,u);
  const iris=smooth(.37,.44,r)*(1-smooth(.88,.985,r))*(1-smooth(140,200,rgb[k+1]));
  const cornea=1-smooth(.92,1.12,r);
  const phase=a+.011*sin(17*a+8*r)+.004*sin(31*a-19*r);
  const fiber=.42*sin(104*phase+sin(14*r))+.25*sin(73*phase-9*r)
              +.22*sin(46*phase+8*r)+.11*cos(126*phase-23*r);
  const collar=sin(63*r+1.35*sin(16*a)+.72*sin(43*a))*Math.exp(-((r-.57)**2)/.013);
  const contrast=(.38*fiber+.12*collar)*iris;
  for(let j=0;j<3;j++) rgb[k+j]=channel(rgb[k+j]/255*(1+contrast));
  // Shallow radial folds. glTF tangent +Y runs against raster rows.
  const rise=iris*(.021*cos(104*phase+sin(14*r))+.012*cos(73*phase-9*r));
  const nx=nrm[k]/127.5-1+rise*sin(a), ny=nrm[k+1]/127.5-1+rise*cos(a);
  const nz=nrm[k+2]/127.5-1, length=Math.hypot(nx,ny,nz);
  nrm[k]=channel(.5+.5*nx/length); nrm[k+1]=channel(.5+.5*ny/length); nrm[k+2]=channel(.5+.5*nz/length);
  // Green holds perceptual roughness. Blue stays zero on both dielectrics.
  eyeMR[k]=browMR[k]=255;
  eyeMR[k+1]=channel(eyeR-.123*cornea+.025*(1-cornea)*smooth(115,232,rgb[k+1])+.012*fiber*iris);
  const browL=(hair[k]+hair[k+1]+hair[k+2])/3;
  const slope=1-hairNormal[k+2]/255;
  browMR[k+1]=channel(browR+.00175*(144-browL)+.15*slope);
}
// Retain every original geometry and compression byte offset. Place
// replacement texture payloads on aligned boundaries at the end of BIN.
let binary=payload;
async function append(data,name,id) {
  const bytes=await sharp(data,{raw}).webp({lossless:true,effort:5}).toBuffer();
  const view={buffer:0,byteOffset:binary.length,byteLength:bytes.length};
  binary=Buffer.concat([binary,bytes,Buffer.alloc((4-bytes.length%4)%4)]);
  if(id!==undefined){
    doc.bufferViews[doc.images[id].bufferView]=view;
    return;
  }
  const src=doc.images.length;
  doc.images.push({name,mimeType:"image/webp",bufferView:doc.bufferViews.push(view)-1});
  return {index:doc.textures.push({sampler:doc.textures[0].sampler,extensions:{EXT_texture_webp:{source:src}}})-1};
}
await append(rgb,null,eyeBase);
await append(nrm,null,eyeNormal);
for(const [m,b] of [[eyes,eyeMR],[brows,browMR]]) {
  const p=m.pbrMetallicRoughness;
  p.metallicRoughnessTexture=await append(b,m.name+"_MR");
  p.roughnessFactor=1;
}
doc.buffers[0].byteLength=binary.length;
const meta=Buffer.from(JSON.stringify(doc));
const json=Buffer.concat([meta,Buffer.alloc((4-meta.length%4)%4,32)]);
const word=x=>{const b=Buffer.alloc(4);b.writeUInt32LE(x);return b};
const out=Buffer.concat([Buffer.from("glTF"),word(2),word(28+json.length+binary.length),
  word(json.length),Buffer.from("JSON"),json,word(binary.length),Buffer.from("BIN\0"),binary]);
const [checked,bdata]=read(out);
assert.ok(bdata.subarray(0,payload.length).equals(payload));
for(const name of ["nodes","skins","meshes","accessors","animations","scenes","samplers","extensionsRequired"]) {
  assert.deepEqual(checked[name],original[name]);
}
for(const [i,view] of original.bufferViews.entries()){
  if(![original.images[eyeBase].bufferView,original.images[eyeNormal].bufferView].includes(i))assert.deepEqual(checked.bufferViews[i],view);
}
assert.deepEqual(checked.materials[0],original.materials[0]);
for(const m of checked.materials){
  const mr=imageData(imageID(m.pbrMetallicRoughness.metallicRoughnessTexture,checked),bdata,checked);
  const {min,max,mean}= (await sharp(mr).stats()).channels[1];
  assert.ok(max>min);
  console.log(m.name,"roughness G",min,max,mean.toFixed(2));
}
console.log("Unchanged geometry, nodes, skins, accessors and meshopt payload. Joints",checked.skins[0].joints.length);
console.log("Input",input.length,digest(input),"output",out.length,digest(out));
fs.writeFileSync(target,out,{flag:"wx"});
