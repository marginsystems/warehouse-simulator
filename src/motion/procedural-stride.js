import { MathUtils, Quaternion, Vector3 } from "three";

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const point = bone => bone.getWorldPosition(new Vector3());
const rotation = bone => bone.getWorldQuaternion(new Quaternion());
const { lerp, clamp, smoothstep } = MathUtils;
const tau = 2 * Math.PI;

const _qParent = new Quaternion();
const _vBone = new Vector3(), _vChild = new Vector3(), _qDelta = new Quaternion(), _qBone = new Quaternion();
const _vAxis = new Vector3(), _vHip = new Vector3(), _vPole = new Vector3(), _vThigh = new Vector3();
const _vTargetKnee = new Vector3(), _vKnee = new Vector3(), _qAnkle = new Quaternion(), _qPitch = new Quaternion();

function orient(bone, q) {
  bone.quaternion.copy(bone.parent.getWorldQuaternion(_qParent).invert().multiply(q));
  bone.updateWorldMatrix(false, false);
}

function aim(bone, child, direction) {
  bone.getWorldPosition(_vBone);
  child.getWorldPosition(_vChild).sub(_vBone).normalize();
  _qDelta.setFromUnitVectors(_vChild, direction.normalize()).multiply(bone.getWorldQuaternion(_qBone));
  orient(bone, _qDelta);
}

// Solve in world space. Work from rest every time so twist never accumulates.
function bend(leg, heading) {
  const { hip, knee, ankle, a, b, target } = leg;
  _vAxis.copy(target).sub(hip.getWorldPosition(_vHip));
  const distance = clamp(_vAxis.length(), Math.abs(a - b) + a * 1e-5, (a + b) * 0.9999);
  _vAxis.normalize();
  const along = (a * a - b * b + distance * distance) / (2 * distance);
  _vPole.set(0.045 * leg.side, 0, 1).applyQuaternion(heading);
  _vPole.addScaledVector(_vAxis, -_vAxis.dot(_vPole)).normalize();
  _vThigh.copy(_vPole).multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along)))
    .addScaledVector(_vAxis, along);
  aim(hip, knee, _vThigh);
  aim(knee, ankle, _vTargetKnee.copy(target).sub(knee.getWorldPosition(_vKnee)));
  orient(ankle, _qAnkle.copy(leg.facing).multiply(_qPitch.setFromAxisAngle(X, leg.pitch)).multiply(leg.bind));
}

const defaults = ["l", "r"].map(side => ({
  hip: "thigh_" + side, knee: "calf_" + side, ankle: "foot_" + side,
  shoulder: "upperarm_" + side, elbow: "lowerarm_" + side, wrist: "hand_" + side,
}));

// Root at ground level, +Y up and +Z forward. Calibrate once in standing rest.
// Options use bone names on the same skeleton and world units for soleHeight.
export function proceduralStride(root, {
  legs = defaults, pelvis = "pelvis", chest = "spine_02", head = "Head",
  upperBody = true, soleHeight,
} = {}) {
  if (!Array.isArray(legs) || legs.length !== 2)
    throw new TypeError("Expected a pair of leg mappings");
  if (soleHeight !== undefined && !(Number.isFinite(soleHeight) && soleHeight > 0))
    throw new RangeError("Expected a positive ankle to sole height");
  const rest = new Map();
  function joint(name, parent = root) {
    const bone = parent.getObjectByName(name);
    if (!bone?.isBone || bone === parent || rest.has(bone))
      throw new Error("Missing, misplaced or duplicate joint " + name);
    rest.set(bone, bone.quaternion.clone());
    return bone;
  }
  const scale = root.getWorldScale(new Vector3());
  const inverse = rotation(root).invert();
  if (scale.x <= 0 || Math.max(Math.abs(scale.x - scale.y), Math.abs(scale.x - scale.z)) > 1e-5 * scale.x ||
      new Vector3(0, 1, 0).applyQuaternion(inverse).y < 0.99999)
    throw new Error("Use an upright, uniformly scaled locomotion root");
  const origin = point(root);
  const relative = bone => point(bone).sub(origin).applyQuaternion(inverse);
  const bind = bone => inverse.clone().multiply(rotation(bone));
  const hips = joint(pelvis);
  const home = hips.position.clone();
  const spine = upperBody && joint(chest, hips);
  const neck = upperBody && joint(head, spine);
  const spineBind = spine && bind(spine), headBind = neck && bind(neck);
  const feet = legs.map(names => {
    const hip = joint(names.hip, hips);
    const knee = joint(names.knee, hip);
    const ankle = joint(names.ankle, knee);
    const a = point(hip).distanceTo(point(knee));
    const b = point(knee).distanceTo(point(ankle));
    const base = relative(ankle);
    base.y = soleHeight ?? base.y;
    const side = Math.sign(relative(hip).x);
    base.z = relative(hip).z;
    if (!(a > 0 && b > 0 && base.y > 0 && side))
      throw new Error("Check leg lengths, hip spacing and ankle height");
    const leg = {
      hip, knee, ankle, a, b, base, side, bind: bind(ankle),
      target: new Vector3(), facing: new Quaternion(), pitch: 0,
      _swing: { start: 0, from: new Vector3(), facing: new Quaternion(), pitch: 0, elapsed: 0, landing: new Vector3(), hasLanding: false },
    };
    if (upperBody) {
      leg.arm = joint(names.shoulder, spine);
      leg.elbow = joint(names.elbow, leg.arm);
      leg.wrist = joint(names.wrist, leg.elbow);
      // Start each swing from a hanging arm. Rotating directly from a T
      // pose to the forward reach can roll the palm face down.
      const down = new Vector3(0, -1, 0);
      const hanging = (bone, child) => new Quaternion()
        .setFromUnitVectors(relative(child).sub(relative(bone)).normalize(), down)
        .multiply(bind(bone));
      leg.upper = hanging(leg.arm, leg.elbow);
      leg.lower = hanging(leg.elbow, leg.wrist);
    }
    return leg;
  });
  if (feet[0].side === feet[1].side)
    throw new Error("Hips must straddle the centre line");
  const length = Math.min(...feet.map(f => f.a + f.b));
  const previous = new Vector3(), previousHeading = new Quaternion();
  const here = new Vector3(), heading = new Quaternion(), velocity = new Vector3();
  const homes = feet.map(() => new Vector3());
  const landing = new Vector3(), forward = new Vector3(), offset = new Vector3();
  const hipDelta = new Vector3(), hipPos = new Vector3();
  const qTmp1 = new Quaternion(), qTmp2 = new Quaternion(), qTmp3 = new Quaternion();
  let phase, moving, drive, run, wave, sway, drop;
  const pose = { planted: [true, true], phase: 0, speed: 0 };
  function restore() {
    hips.position.copy(home);
    for (const [bone, q] of rest) bone.quaternion.copy(q);
    root.updateWorldMatrix(true, true);
  }

  function reset() {
    restore();
    root.getWorldPosition(previous);
    root.getWorldQuaternion(previousHeading);
    phase = 0.2;
    drive = run = wave = sway = drop = 0;
    moving = false;
    feet.forEach((foot, i) => {
      foot.target.copy(foot.base).applyQuaternion(previousHeading).add(previous);
      foot.facing.copy(previousHeading);
      foot.pitch = 0;
      foot.hit = -0.5 * i;
      foot.swing = null;
      pose.planted[i] = true;
    });
    pose.phase = phase;
    pose.speed = 0;
  }

  function lift(foot) {
    const s = foot._swing;
    s.start = phase; s.from.copy(foot.target); s.facing.copy(foot.facing);
    s.pitch = foot.pitch; s.elapsed = 0; s.hasLanding = false;
    foot.swing = s;
  }

  // On a stop, redirect swinging feet to rest, then gather any planted foot left behind.
  function settle(homes, heading, dt) {
    if (!feet.some(foot => foot.swing)) {
      const stray = feet.find((foot, i) =>
        foot.target.distanceTo(homes[i]) > length * 1e-5 || foot.facing.angleTo(heading) > 1e-4);
      if (stray) lift(stray);
    }
    feet.forEach((foot, i) => {
      const step = foot.swing;
      if (!step) return;
      const t = Math.min(1, (step.elapsed += dt) / 0.19);
      const u = smoothstep(t, 0, 1);
      foot.target.lerpVectors(step.from, homes[i], u);
      foot.target.y += Math.min(length * 0.06, step.from.distanceTo(homes[i]) * 0.22) * Math.sin(Math.PI * t);
      foot.facing.slerpQuaternions(step.facing, heading, u);
      foot.pitch = step.pitch * (1 - u);
      if (t >= 1) foot.swing = null;
    });
  }

  function step(foot, home, heading, velocity, frequency, duty, dt) {
    const age = phase - foot.hit;
    // At high acceleration the nominal duty cycle may exceed available reach.
    if (!foot.swing && (age >= duty || foot.target.distanceTo(home) > 0.51 * length))
      lift(foot);
    const swing = foot.swing;
    if (!swing) return;
    const remaining = foot.hit + 1 - phase;
    const t = clamp((phase - swing.start) / (foot.hit + 1 - swing.start), 0, 1);
    const u = smoothstep(t, 0.035, 0.99);
    // Predict mid-stance, subtracting any fraction of the frame past touchdown.
    landing.copy(home).addScaledVector(velocity, (remaining + duty / 2) / frequency);
    // Limit course corrections when the controller reverses during flight.
    if (!swing.hasLanding) { swing.landing.copy(landing); swing.hasLanding = true; }
    else swing.landing.add(landing.sub(swing.landing).clampLength(0, length * 4 * dt));
    foot.target.lerpVectors(swing.from, swing.landing, u);
    foot.facing.slerpQuaternions(swing.facing, heading, u);
    // Roll over the forefoot, tuck the heel early and extend for the next step.
    const arc = Math.sin(Math.PI * t);
    const tuck = arc * (1 - t) * 1.6;
    const tip = tuck * lerp(0.51, 1.09, run) - 0.16 * Math.sin(Math.PI * t * t);
    foot.pitch = lerp(swing.pitch, drive * tip, smoothstep(t, 0, 0.07));
    const roll = Math.max(0, foot.pitch);
    const toe = length * 0.26;
    foot.target.y += toe * Math.sin(roll) + length * drive *
      (0.045 * arc + 0.18 * tuck * run + 0.03 * t * arc);
    foot.target.addScaledVector(forward.set(0, 0, 1).applyQuaternion(heading),
      foot.base.y * Math.sin(roll) + toe * (1 - Math.cos(roll)));
    if (remaining <= 0) {
      foot.hit++;
      foot.swing = null;
      foot.pitch = 0;
    }
  }

  function body(heading) {
    const twist = -feet[0].side * wave;
    orient(hips, qTmp1.setFromAxisAngle(Y, 0.13 * twist).multiply(hips.getWorldQuaternion(qTmp2)));
    // Preserve both plants. Lower the pelvis before solving a near-straight knee.
    offset.set(sway, 0, 0).applyQuaternion(heading);
    let lower = drop;
    for (const foot of feet) {
      foot.hip.getWorldPosition(hipDelta).add(offset).sub(foot.target);
      const reach = (foot.a + foot.b) * 0.999;
      const vertical = Math.sqrt(Math.max(0, reach * reach - hipDelta.x * hipDelta.x - hipDelta.z * hipDelta.z));
      lower = Math.max(lower, hipDelta.y - vertical);
    }
    offset.y = -lower;
    hips.position.copy(hips.parent.worldToLocal(hips.getWorldPosition(hipPos).add(offset)));
    hips.updateWorldMatrix(false, true);
    for (const foot of feet) bend(foot, heading);
    if (!upperBody) return;
    const lean = drive * lerp(0.065, 0.22, run);
    orient(spine, qTmp1.copy(heading).multiply(qTmp2.setFromAxisAngle(X, lean)).multiply(qTmp3.setFromAxisAngle(Y, -0.18 * twist)).multiply(spineBind));
    orient(neck, qTmp1.copy(heading).multiply(qTmp2.setFromAxisAngle(X, 0.32 * lean)).multiply(headBind));
    const swingArm = (bone, restPose, pitch, lateral) => orient(bone,
      qTmp1.copy(heading).multiply(qTmp2.setFromAxisAngle(X, -pitch))
        .multiply(qTmp3.setFromAxisAngle(Z, lateral)).multiply(restPose));
    for (const { side, arm, elbow, upper, lower } of feet) {
      const swing = side * twist;
      const angle = -0.08 - 0.32 * run + swing * lerp(0.37, 0.57, run);
      const flex = 0.22 + drive * 0.13 + run * 1.09 + swing * 0.14;
      const spread = side * (0.19 + run * 0.11);
      const inward = side * (0.045 + run * (0.05 + 0.11 * swing));
      swingArm(arm, upper, angle, spread);
      swingArm(elbow, lower, angle + flex, -inward);
    }
  }

  function update(dt) {
    if (!(Number.isFinite(dt) && dt > 0 && dt <= 0.1))
      throw new RangeError("Use a positive simulation step of at most 0.1 seconds");
    restore();
    root.getWorldPosition(here);
    root.getWorldQuaternion(heading);
    for (let i = 0; i < feet.length; i++) homes[i].copy(feet[i].base).applyQuaternion(heading).add(here);
    velocity.copy(here).sub(previous).setY(0).divideScalar(dt);
    const speed = velocity.length();
    const yawRate = heading.angleTo(previousHeading) / dt;
    previous.copy(here);
    previousHeading.copy(heading);
    // Calibrate cadence to leg length. Turning in place alternates short steps.
    const pace = Math.max(speed / length, Math.min(1.35, yawRate * 0.35));
    const walking = pace > 0.001;
    const blend = 1 - Math.exp(-dt * 15);
    drive = lerp(drive, Math.min(1, pace), blend);
    run = lerp(run, smoothstep(pace, 1.95, 3.1), blend);
    const frequency = clamp(0.48 + 0.34 * pace, 0.55, 1.09) +
      run * clamp(0.22 + 0.055 * pace, 0, 0.65);
    const duty = Math.min(lerp(0.55, 0.29, run), 0.94 * frequency / Math.max(0.01, pace));
    if (walking) {
      if (!moving) {
        phase = 0.2;
        feet.forEach((foot, i) => {
          foot.hit = -i * 0.5;
          if (foot.swing) lift(foot);
        });
      }
      phase += dt * frequency;
      feet.forEach((foot, i) => step(foot, homes[i], heading, velocity, frequency, duty, dt));
    } else {
      if (moving) {
        // Start the 190 ms settle from the current pose, discarding the moving landing target.
        for (const foot of feet) if (foot.swing) lift(foot);
      }
      settle(homes, heading, dt);
    }
    moving = walking;
    const support = Math.cos(tau * (phase - duty / 2));
    const compress = lerp(0.093 - 0.058 * support ** 2, 0.042 + 0.077 * support ** 2, run);
    wave = drive * Math.cos(tau * phase);
    sway = length * drive * feet[0].side * support * lerp(0.028, 0.012, run);
    drop = length * (0.016 + compress * drive);
    body(heading);
    hips.updateWorldMatrix(false, true);
    pose.speed = speed;
    pose.phase = phase % 1;
    feet.forEach((foot, i) => { pose.planted[i] = !foot.swing; });
    return pose;
  }

  reset();
  return { update, reset, dispose: restore };
}
