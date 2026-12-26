// Geometry audit of the decoded delivery file. Browser tests exercise WebP.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Box3, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { TRUCK as s } from '../../src/truck-spec.js';
import { createTruck } from '../../src/truck-art.js';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const buf = readFileSync(process.argv[2] || 'assets/forklift.glb');
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const truck = createTruck(gltf), { root } = truck;
const stats = {
  sha256: createHash('sha256').update(buf).digest('hex'),
  bytes: buf.length, triangles: 0, meshes: 0, samples: 0,
  worstForkDrift: 0, worstAxleDrift: 0, widestRearSweep: 0,
  bind: {}
};
function pose(lift, steer, travel) {
  truck.update({ lift, steer, travel });
  root.updateMatrixWorld(true);
}
pose(s.minLift, 0, 0);
root.traverse(obj => {
  if (!obj.isMesh) return;
  assert(obj.geometry.attributes.uv && obj.geometry.attributes.tangent);
  assert(obj.material.map && obj.material.normalMap && obj.material.roughnessMap);
  stats.meshes++;
  stats.triangles += obj.geometry.index.count / 3;
});
const names = ['TruckBody','FrontLeft','FrontRight','RearLeft','RearRight',
               'MastOuter','MastInner','Carriage','Handwheel'];
function bounds(name) {
  return new Box3().setFromObject(root.getObjectByName(name), true);
}
for (const name of names) {
  const box = bounds(name);
  stats.bind[name] = [box.min.toArray(), box.max.toArray()];
}
const carriage = root.getObjectByName('Carriage');
const down = new Vector3(0,-1,0), ray = new Raycaster();
const sweep = 16;
for (let i = 0; i <= sweep; i++) {
  const t = i / sweep;
  const height = s.minLift + (s.maxLift - s.minLift) * t;
  pose(height, s.maxSteer * (2*t - 1), 2.3*t);
  for (const sign of [-1,1]) {
    const side = sign < 0 ? 'Left' : 'Right';
    for (const [name, center] of [
      ['Front'+side, [sign*s.frontOffset,s.frontRadius,0]],
      ['Rear'+side, [sign*s.rearOffset,s.rearRadius,s.wheelbase]]
    ]) {
      const p = root.getObjectByName(name+'Pivot').getWorldPosition(new Vector3());
      stats.worstAxleDrift = Math.max(stats.worstAxleDrift,p.distanceTo(new Vector3(...center)));
      if (name.startsWith('Rear')) {
        const box = bounds(name);
        stats.widestRearSweep = Math.max(stats.widestRearSweep,Math.abs(box.min.x),Math.abs(box.max.x));
      }
    }
    for (const f of [.18,.48,.78]) {
      const z = s.face + (s.tip - s.face)*f;
      ray.set(new Vector3(sign*s.tineOffset, height+.13,z),down);
      const [hit] = ray.intersectObject(carriage,true);
      assert(hit, 'Missing fork under pallet');
      stats.worstForkDrift = Math.max(stats.worstForkDrift,Math.abs(hit.point.y - height));
      stats.samples++;
    }
  }
}
console.log(JSON.stringify(stats,null,2));
assert(stats.worstAxleDrift < .0001 && stats.worstForkDrift < .001);
assert(Math.abs(stats.bind.Carriage[0][2] - s.tip) < .001);
