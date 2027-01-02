import {BufferGeometry,Color,DataTexture,DoubleSide,Float32BufferAttribute,LinearFilter,LinearMipmapLinearFilter,MeshStandardMaterial,RepeatWrapping,RGBAFormat,RGFormat,SkinnedMesh,SRGBColorSpace,Uint16BufferAttribute} from 'three';
import {phone} from './device.js';

// A 1K swatch supplies the thread pattern. White albedo is dyed by the vertex colors.
// Independent warp/weft relief, scuffs and gloss survive the tool-free offline build.
function fabric(){
  const size=phone?512:1024;
  const albedo=new Uint8Array(size*size*4),normal=new Uint8Array(size*size*4),rough=new Uint8Array(size*size*2);
  let seed=2781;
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5);
  for(let y=0,k=0,r=0;y<size;y++)for(let x=0;x<size;x++,k+=4,r+=2){
    const n=noise(),warp=((x>>1)^(y>>1))&1;
    const tone=235+n*24+warp*7;
    albedo[k]=albedo[k+1]=albedo[k+2]=tone;
    normal[k]=128+(warp?0:(x%2?23:-23))+8*n;
    normal[k+1]=128+(warp?(y%2?23:-23):0)+8*n;
    normal[k+2]=254;
    const v=198+n*64+warp*16;
    rough[r]=rough[r+1]=v;
    albedo[k+3]=normal[k+3]=255;
  }
  const make=(data,format,colorSpace)=>{
    const t=new DataTexture(data,size,size,format);
    t.wrapS=t.wrapT=RepeatWrapping;
    t.generateMipmaps=true;t.magFilter=LinearFilter;t.minFilter=LinearMipmapLinearFilter;
    t.anisotropy=16;
    if(colorSpace)t.colorSpace=colorSpace;
    t.needsUpdate=true;
    return t;
  };
  const map=make(albedo,RGBAFormat,SRGBColorSpace);
  const normalMap=make(normal,RGBAFormat);
  const roughnessMap=make(rough,RGFormat);
  return new MeshStandardMaterial({map,normalMap,roughnessMap,vertexColors:true,side:DoubleSide});
}

const navy=0x243340, trim=0x192331, glove=0x373c40, orange=0xff6609, stripe=0xcad4cf, yellow=0xffb409;
export function dress(actor,outfit){
  const body=actor.getObjectByName('Eyes'), bones=body.skeleton.bones;
  const uniform=fabric();
  uniform.name='Twilled polyester';
  function wear(m){
    m.bind(body.skeleton,body.bindMatrix);
    body.parent.add(m);
  }
  const color=new Color();
  // Tuck just the lower edge of the original open neck into the ribbed collar.
  const neck=actor.getObjectByName('Head_1').geometry.attributes.position;
  for(let i=0;i<neck.count;i++){
    const y=neck.getY(i);
    if(y>1.58)continue;
    const t=1-.35*Math.min(1,(1.58-y)/.02);
    neck.setXYZ(i,neck.getX(i)*t,y-.013*(1-t)/.35,(neck.getZ(i)+.04)*t-.04);
  }
  neck.needsUpdate=true;
  for(const name of ['Ranger_Arms_1','Ranger_Arms_2','Ranger_Legs','Ranger_Feet']){
    const m=outfit.getObjectByName(name);
    if(!m?.isSkinnedMesh||m.skeleton.bones.length!==bones.length||m.skeleton.bones.some((b,i)=>b.name!==bones[i].name))throw Error('Stride uniform mismatch '+name);
    const p=m.geometry.attributes.position,c=[];
    if(name==='Ranger_Feet'){
      // Keep the original boot shells, soles and toe caps. Exclude the detachable
      // greaves, straps and studs. Reassemble complete connected shells since
      // glTF vertex IDs interleave all the pieces on UV seams.
      const source=m.geometry.index.array,kept=[];
      const roots=Uint32Array.from({length:p.count},(_,i)=>i);
      function component(i){
        while(roots[i]!==i){roots[i]=roots[roots[i]];i=roots[i]}
        return i;
      }
      for(let i=0;i<source.length;i+=3){
        const a=component(source[i]), b=component(source[i+1]), c=component(source[i+2]);
        const first=Math.min(a,b,c);
        roots[a]=roots[b]=roots[c]=first;
      }
      const shells=new Set([0,222,247,258,302,524,549,560,4508,4549,4818,4778,4663,4932,4697,4966,4754,5023]);
      for(let i=0;i<source.length;i+=3){
        const id=component(source[i]);
        if(shells.has(id))kept.push(source[i],source[i+1],source[i+2]);
      }
      m.geometry.setIndex(kept);
    }
    for(let i=0;i<p.count;i++){
      const x=Math.abs(p.getX(i)),y=p.getY(i);
      let dye=navy;
      if(name.includes('Arms'))dye=x>.669?glove:x>.62?trim:navy;
      if(name.includes('Feet'))dye=y>.185?navy:y<.026?0x16171a:0x75452a;
      color.setHex(dye).toArray(c,c.length);
    }
    m.geometry.setAttribute('color',new Float32BufferAttribute(c,3));
    m.material=uniform;
    wear(m);
  }
  const bone=n=>{
    const id=bones.findIndex(b=>b.name===n);
    if(id<0)throw Error('Missing bone '+n);
    return id;
  };
  const head=bone('Head'), columns=['pelvis','spine_01','spine_02','spine_03'].map(bone);
  const pos=[],rgb=[],index=[],uv=[],ids=[],weights=[];
  const {PI,cos,sin}=Math;
  function vertex(x,y,z,s,t,dye,cap){
    pos.push(x*.001,y*.001,z*.001);uv.push(s,t);
    color.setHex(dye).toArray(rgb,rgb.length);
    if(cap){
      ids.push(head,0,0,0);weights.push(1,0,0,0);
    }else{
      const slice=Math.min(3,Math.max(0,(y-949)/123));
      const i=Math.min(2,Math.floor(slice)),f=slice-i;
      ids.push(columns[i],columns[i+1],0,0);weights.push(1-f,f,0,0);
    }
  }
  // Y-up, millimetres in the bind pose, angle zero faces forward.
  function surface(profile,dye,cap=false,from=-PI,to=PI,offset=0,steps=64,crown=false){
    const base=pos.length/3;
    for(let i=0;i<profile.length;i++){
      const [y,w,d,z]=profile[i];
      for(let j=0;j<=steps;j++){
        const a=from+(to-from)*j/steps;
        let radius=offset,top=y;
        if(crown){
          const x=w*sin(a);
          const ridge=Math.max(0,1-Math.abs(Math.abs(x)-43)/10,1-Math.abs(x)/13);
          const rise=Math.min(1,Math.max(0,(y-1784)/15))*ridge;
          radius+=rise*Math.min(7,w*.11);
          top+=rise*Math.min(8,Math.max(0,(y-1800)*.23));
        }
        vertex((w+radius)*sin(a),top,z+(d+radius)*cos(a),a/PI,y/580,dye,cap);
        if(i && j){
          const l=base+i*(steps+1)+j;
          index.push(l-steps-2,l-steps-1,l,l-steps-2,l,l-1);
        }
      }
    }
  }
  const vest=[[964,183,137,-37],[977,189,143,-37],[1002,190,142,-36],[1040,181,136,-30],[1088,174,130,-24],[1137,171,129,-19],[1185,174,129,-16],[1230,182,133,-17],[1260,192,137,-23],[1320,205,142,-28],[1370,214,148,-34],[1430,219,143,-44],[1480,219,130,-49],[1507,203,109,-49],[1533,148,90,-44],[1546,86,73,-39],[1546,53,58,-39]];
  surface(vest,orange);
  surface(vest.slice(0,2),trim,false,-PI,PI,1.6);
  for(const i of [3,6])surface(vest.slice(i,i+2),stripe,false,-PI,PI,1.6);
  for(const sign of [-1,1]){
    for(const a of [sign*.60,sign*(PI-.60)]){
      surface(vest.slice(7,15),stripe,false,a-.122,a+.122,2,6);
    }
    surface(vest.slice(1,7),trim,false,sign*1.5-.024,sign*1.5+.024,2,2);
  }
  // Zip facings, radio pocket and hanging ID badge.
  surface(vest,trim,false,-.072,.072,3.5,4);
  surface(vest,stripe,false,-.009,.009,4,2);
  surface(vest.slice(9,12),navy,false,.136,.51,4,6);
  surface([[1350,214,152,-34],[1410,218,146,-41]],0xe5e9e5,false,.174,.465,5,6);
  surface([[1390,215,148,-35],[1410,218,146,-41]],0x256fab,false,.174,.465,6,6);
  for(const y of [1362,1373])surface([[y,214,153,-34],[y+4,214,153,-34]],navy,false,.21,.398,6,4);
  // Screen-printed parcel emblem across the back, fitted to the curved panel.
  function mark(x1,y1,x2,y2,width=7){
    const length=Math.hypot(x2-x1,y2-y1);
    const dx=(y2-y1)/length,dy=(x1-x2)/length,start=pos.length/3;
    for(let i=0;i<=6;i++)for(const sign of [-1,1]){
      const x=x1+(x2-x1)*i/6+dx*sign*width/2;
      const y=y1+(y2-y1)*i/6+dy*sign*width/2;
      const k=vest.findIndex(row=>row[0]>y);
      const [lo,w,d,z]=vest[k-1],[hi,W,D,Z]=vest[k];
      const t=(y-lo)/(hi-lo);
      const back=z+(Z-z)*t-(d+(D-d)*t)*Math.sqrt(1-(x/(w+(W-w)*t))**2)-3;
      vertex(x,y,back,x/400,y/400,navy,false);
      if(i && sign>0){const j=start+2*i;index.push(j-2,j-1,j,j-1,j+1,j)}
    }
  }
  for(const sign of [-1,1]){
    mark(0,1456,sign*54,1428);mark(sign*54,1428,sign*54,1364);
    mark(sign*54,1364,0,1337);mark(0,1400,sign*54,1428);
  }
  mark(0,1400,0,1337);mark(-27,1442,27,1414,12);mark(27,1414,27,1394,12);
  surface([[1490,83,88,-41],[1540,95,91,-41],[1553,93,90,-41],[1568,82,87,-41],[1570,81,87,-41],[1570,60,59,-40]],trim);
  // A reinforced yoke closes the shoulder seams when both arms rotate out.
  for(const s of [-1,1])surface(vest.slice(10,15),navy,false,s*PI/2-.57,s*PI/2+.57,2,12);

  const split=index.length;
  // Rolled brow, extended peak, domed shell and longitudinal reinforcement ribs.
  surface([[1753,98,132,-10],[1756,106,136,-10],[1774,107,135,-10]],trim,true);
  surface([[1758,104,137,-10],[1754,114,152,3],[1754,119,166,12],[1761,119,166,12],[1763,113,154,4],[1771,109,142,-9],[1784,106,137,-12],[1798,104,133,-12],[1815,98,126,-12],[1827,91,116,-12],[1838,80,105,-12],[1847,65,91,-12],[1852,55,76,-12],[1857,42,61,-12],[1859,31,42,-12],[1860,18,21,-12],[1861,0,0,-12]],yellow,true,-PI,PI,0,128,true);
  surface([[1768,110,143,-9],[1773,110,143,-9]],0xdb7400,true);
  for(const a of [PI/2,-PI/2,PI])surface([[1782,109,140,-12],[1797,106,136,-12]],stripe,true,a-.43,a+.43,0,10);
  const g=new BufferGeometry();
  for(const [key,data,n] of [['position',pos,3],['color',rgb,3],['uv',uv,2],['skinWeight',weights,4]])g.setAttribute(key,new Float32BufferAttribute(data,n));
  g.setAttribute('skinIndex',new Uint16BufferAttribute(ids,4));
  g.setIndex(index);g.computeVertexNormals();
  g.addGroup(0,split,0);g.addGroup(split,index.length-split,1);
  const shell=uniform.clone();
  shell.name='Molded HDPE';shell.roughness=.42;shell.normalScale.setScalar(.15);
  const kit=new SkinnedMesh(g,[uniform,shell]);
  kit.name='Safety_Kit';
  wear(kit);
}
