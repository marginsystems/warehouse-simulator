// Three.js Y-up metres. Axle centre projected to floor. Forward is -Z.
// Also read by tools/forklift for CAD placement and GLB travel checks.
export const TRUCK = Object.freeze({
  "version": 1,
  "width": 1.16, "rear": 1.811, "face": -0.48, "tip": -1.47,
  "tineOffset": 0.16, "tineWidth": 0.10, "tineThickness": 0.04,
  "wheelbase": 1.399695, "maxSteer": 0.9599310885968813,
  "minLift": 0.08, "maxLift": 1.55,
  "frontRadius": 0.27712, "frontOffset": 0.43243, "frontWidth": 0.276,
  "rearRadius": 0.22016, "rearOffset": 0.48293, "rearWidth": 0.193,
  "seat": [-0.037, 0.96, 0.799], "seatBack": 0.921,
  "wheel": [-0.09515, 1.3135, 0.4081], "wheelRadius": 0.117, "wheelTube": 0.0112,
  "wheelNormal": [0, 0.80497, 0.59332], "pedal": [0.117, 0.67, 0.205],
  "stageTravel": [0.2, 0.46, 1]
});
