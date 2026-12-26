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
        float stripLength(vec2 a,vec2 b,float center) {
          vec2 lo = vec2(center-1.5,-11.0);
          vec2 hi = vec2(center+1.5,11.0);
          vec2 inv = 1.0/(b-a+vec2(.00001));
          vec2 p=(lo-a)*inv, q=(hi-a)*inv;
          vec2 t0=min(p,q), t1=max(p,q);
          return max(0.0, min(1.0,min(t1.x,t1.y))-max(0.0,max(t0.x,t0.y)));
        }
        vec2 roofHit(vec3 p) {return p.xz + vec2(-.5,-.32)*(10.0-p.y);}
        uniform sampler2D patina;
        `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 fragmentWorld=cameraPosition-vViewPosition*mat3(viewMatrix);
        vec2 startRoof=roofHit(cameraPosition), endRoof=roofHit(fragmentWorld);
        float shaft=stripLength(startRoof,endRoof,0.0)+stripLength(startRoof,endRoof,-6.0)+stripLength(startRoof,endRoof,6.0);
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
