import { Group, Vector3 } from 'three';
import { TRUCK } from './truck-spec.js';

// The source is an articulated SimReady rig. The GLB bakes bind transforms
// into vertices before compression. Pivot groups stay outside any transforms
// introduced by KHR_mesh_quantization.
export function createTruck(gltf) {
  const root = gltf.scene.clone();
  root.name = 'Forklift';
  root.traverse(node => {
    if (node.isMesh) {
      node.castShadow = !node.material.transparent;
      node.receiveShadow = true;
    }
  });

  function part(name) {
    const node = root.getObjectByName(name);
    if (!node) throw new Error('Missing forklift part ' + name);
    return node;
  }
  function pivot(name, point) {
    const joint = new Group();
    joint.name = name + 'Pivot';
    joint.position.fromArray(point);
    root.add(joint);
    joint.attach(part(name));
    return joint;
  }

  const tires = [];
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'Left' : 'Right';
    const front = pivot('Front' + suffix, [side * TRUCK.frontOffset, TRUCK.frontRadius, 0]);
    const rear = pivot('Rear' + suffix, [side * TRUCK.rearOffset, TRUCK.rearRadius, TRUCK.wheelbase]);
    rear.rotation.order = 'YXZ'; // spin in the steered frame
    tires.push({ front, rear });
  }
  const wheel = pivot('Handwheel', TRUCK.wheel);
  const axis = new Vector3(...TRUCK.wheelNormal).normalize();
  const stages = ['MastOuter', 'MastInner', 'Carriage'].map(name => {
    const node = part(name);
    return { node, y: node.position.y };
  });

  function update({ lift, steer, travel }) {
    const height = lift - TRUCK.minLift;
    // Three prismatic links share the travel. The fork hooks and side-shift
    // frame are bolted to the carriage at a fixed spacing for these pallets.
    stages.forEach(({ node, y }, i) => {
      node.position.y = y + height * TRUCK.stageTravel[i];
    });
    // Centre the spinner between the gloves at neutral steering.
    wheel.quaternion.setFromAxisAngle(axis, Math.PI / 5 - steer);
    for (const { front, rear } of tires) {
      front.rotation.x = -travel / TRUCK.frontRadius;
      rear.rotation.x = -travel / TRUCK.rearRadius;
      rear.rotation.y = steer;
    }
  }
  return { root, update };
}
