// The sun crosses the roof plane at x - 0.5*(10-y). Intersect the
// eye ray with the three projected roof strips to integrate lit dust.
export function finish(scene,steel,paint,surface){
  const seen=new Set();
  scene.traverse(mesh=>{
    if(!mesh.isMesh)return;
    for(const material of [].concat(mesh.material)){
      if(!material.isMeshStandardMaterial||seen.has(material))continue;
      seen.add(material);
      const industrial=material===steel||material===paint;
      const prior=material.onBeforeCompile,key=material.customProgramCacheKey();
      material.customProgramCacheKey=()=>key+'|shafts|'+industrial;
      material.onBeforeCompile=function(shader,renderer){
        prior.call(this,shader,renderer);
        shader.fragmentShader=`
        float stripLength(vec2 a,vec2 b) {
          vec2 inv = 1.0/(b-a+vec2(.00001));
          float py=(-11.0-a.y)*inv.y, qy=(11.0-a.y)*inv.y;
          float y0=max(0.0,min(py,qy)), y1=min(1.0,max(py,qy));
          if(y1<=y0)return 0.0;
          float p0=(-1.5-a.x)*inv.x, q0=(1.5-a.x)*inv.x;
          float p1=(-7.5-a.x)*inv.x, q1=(-4.5-a.x)*inv.x;
          float p2=(4.5-a.x)*inv.x, q2=(7.5-a.x)*inv.x;
          return max(0.0,min(max(p0,q0),y1)-max(min(p0,q0),y0))
               + max(0.0,min(max(p1,q1),y1)-max(min(p1,q1),y0))
               + max(0.0,min(max(p2,q2),y1)-max(min(p2,q2),y0));
        }
        vec2 roofHit(vec3 p) {return p.xz + vec2(-.5,-.32)*(10.0-p.y);}
        uniform sampler2D patina;
        `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 fragmentWorld=cameraPosition-vViewPosition*mat3(viewMatrix);
        vec2 startRoof=roofHit(cameraPosition), endRoof=roofHit(fragmentWorld);
        float shaft=stripLength(startRoof,endRoof);
        float pathLength=length(vViewPosition)*shaft;
        outgoingLight+=vec3(.005,.0039,.0024)*pathLength;
        #include <opaque_fragment>`);
        if(industrial){
          shader.uniforms.patina={value:surface};
          shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
            #include <roughnessmap_fragment>
            vec3 hit=cameraPosition-vViewPosition*mat3(viewMatrix);
            vec3 worn=texture2D(patina,(hit.xz+vec2(.33,.94)*hit.y)*.52).rgb;
            float grime=clamp(worn.g*16.,0.,1.);
            float ambient=mix(.46,1.,smoothstep(.0,1.1,hit.y));
            diffuseColor.rgb*=mix(.66,1.13,grime)*ambient;
            roughnessFactor=clamp(roughnessFactor+.21*(.6-grime),.18,1.);
          `);
        }
      };
    }
  });
}
