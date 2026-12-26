import {BufferGeometry, Float32BufferAttribute, Mesh, Vector3 as V, CubicBezierCurve3, DoubleSide} from 'three';

// Quaternius Universal Base Characters, male Stride rig. Dimensions in bind-space mm.
export function addHair(actor) {
  const brows=actor.getObjectByName('Eyebrows'), sk=brows.skeleton;
  const head=sk.bones.findIndex(b=>b.name==='Head');
  if(head<0 || !brows.material.roughnessMap)throw Error('Expected Stride head and textured brows');
  const xyz=[],uv=[],rgb=[],index=[];
  function grid(n,m,sample){
    const start=xyz.length/3;
    for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
      const [p,u,v,c]=sample(i/n,j/m);
      p.multiplyScalar(.001).applyMatrix4(sk.boneInverses[head]).toArray(xyz,xyz.length);
      uv.push(u,v);rgb.push(c,c,c);
      if(i&&j){const a=start+i*(m+1)+j;index.push(a-m-2,a-m-1,a,a-m-2,a,a-1)}
    }
  }
  const {sin,cos,PI,pow}=Math;
  // Scalp under the hood, with a lower temple line and high front hairline.
  grid(16,64,(t,s)=>{
    const a=(s-.5)*2*PI, side=Math.abs(a);
    const bottom=1747-86*Math.min(1,Math.max(0,(side-.64)/.83))-38*Math.max(0,side-1.7);
    const h=t*Math.acos((bottom-1700)/122);
    return [new V(82*sin(h)*sin(a),1700+122*cos(h),-12+117*sin(h)*cos(a)),s,t,.73];
  });
  // Flattened tapered clumps swept around the skull. Keep the outer edge of
  // each cross-section normal to the head so the fringe has a soft ridge.
  function lock(p,q,r,end,width,depth,tone){
    const line=new CubicBezierCurve3(...[p,q,r,end].map(v=>new V(...v)));
    grid(16,10,(t,s)=>{
      const pos=line.getPoint(t), tangent=line.getTangent(t);
      const across=new V().crossVectors(tangent,new V(pos.x*1.65,pos.y-1700,pos.z+12)).normalize();
      const out=new V().crossVectors(across,tangent).normalize();
      const f=.018+pow(sin((.19+.81*t)*PI),.69);
      const a=2*PI*s;
      pos.addScaledVector(across,cos(a)*width*f).addScaledVector(out,sin(a)*depth*f);
      return [pos,.045+.042*cos(a),.1+.21*t,tone*(.92+.08*sin(a))];
    });
  }
  lock([-53,1780,44],[-28,1805,78],[24,1760,112],[65,1721,62],24,10,1.15);
  lock([-54,1770,54],[-29,1803,97],[16,1740,119],[56,1732,77],18,10,1.34);
  lock([-49,1765,66],[-31,1786,99],[4,1736,109],[38,1729,91],14,8,.97);
  lock([-48,1760,70],[-30,1774,103],[-4,1741,104],[3,1726,98],11,7,1.18);
  lock([-49,1772,55],[-21,1802,98],[2,1758,117],[30,1745,104],8,5,1.48);
  lock([-43,1770,72],[-62,1779,74],[-71,1744,60],[-65,1712,58],16,9,1.1);
  lock([-41,1763,73],[-53,1769,85],[-64,1744,80],[-57,1727,73],10,6,1.3);
  lock([6,1794,50],[34,1790,86],[58,1749,81],[66,1716,57],20,9,.94);
  for(const d of [-1,1]){
    lock([44*d,1783,49],[72*d,1770,59],[82*d,1722,32],[74*d,1670,30],19,10,1.1);
    lock([40*d,1775,68],[74*d,1759,66],[76*d,1722,45],[70*d,1690,47],14,7,1.28);
    lock([69*d,1746,36],[83*d,1725,38],[81*d,1672,22],[70*d,1648,23],11,6,.91);
    lock([71*d,1720,28],[80*d,1714,24],[79*d,1675,19],[70*d,1638,12],9,5,.85);
  }
  const geometry=new BufferGeometry();
  for(const [name,array,n] of [['position',xyz,3],['uv',uv,2],['color',rgb,3]])geometry.setAttribute(name,new Float32BufferAttribute(array,n));
  geometry.setIndex(index);geometry.computeVertexNormals();
  const mat=brows.material.clone();
  mat.name='Chestnut'; mat.color.setRGB(.17,.068,.031);mat.vertexColors=true;
  mat.side=DoubleSide;mat.normalScale.setScalar(.24);mat.roughness=.86;
  const hair=new Mesh(geometry,mat);hair.name='Ranger_Hair';
  sk.bones[head].add(hair);return hair;
}
