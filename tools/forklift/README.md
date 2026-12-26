# SimReady forklift

The source is NVIDIA’s [vehicle_forklift_blue_c01](https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/vehicle_forklift_blue_c01), [CC BY 4.0](../../LICENSE-NVIDIA.txt). This C01 has a seated cab and four mast components. The A01 model has a tiller and small wheel rollers. Searching for `forklift` alone finds both designs. See [conversion.json](../../evidence/forklift/conversion.json) for the exact source revision and bill of materials.

## Rebuild

From the repository root with Node, npm, uv and a Blender-compatible Python 3.11 platform, use the following commands. Blender runs in a fresh Python process. The downloader checks the license, the package manifest and every USD dependency. A populated cache also works with `--offline`.

```sh
npm ci --ignore-scripts --no-audit --no-fund
uv run tools/forklift/fit.py
uv run tools/forklift/convert.py --cache "$HOME/.cache/nvidia-simready"
npx --yes gltfpack@1.3.0 -i qa/truck/bind.glb -o qa/truck/forklift.glb -cc -kn -km -vp 16 -vn 12 -vt 16
uv run tools/check_glb.py qa/truck/forklift.glb
node tools/forklift/verify.mjs qa/truck/forklift.glb
```

Inspect the result in the muted game before replacing `assets/forklift.glb`. Enable MeshoptDecoder on GLTFLoader. The gameplay smoke test decodes the actual maps. The Node geometry audit stubs image decoding.

## Physical fit

The source is Z-up. Rotate the original front into Three.js −Z and use the projected front axle midpoint as the origin. The truck is a compact adaptation at 85% of source size with the cab roof and instrument panel raised for the driver. Wheel centers, rolling radii, handwheel, lift range and tine coordinates are in [truck-spec.js](../../src/truck-spec.js). The source forks keep their tip taper. Their working faces were fitted to the pallet openings, and the carriage and fork hooks move together. Fixed lateral spacing prevents side shift.

The parametric CAD script writes `qa/truck/fit.step` in millimetres, using X, −Z, Y from Three.js. It checks 17 steering angles at four heights. It treats the pallet runners, deck, spacer blocks, tires and fork blades as solids. At pickup the deck touches the blades by design. [CAD measurements](../../evidence/forklift/cad.json) cover the sampled ideal centered fit. The decoded GLB audit checks 102 blade contacts at combined steering, lift and travel and reports wheel pivots and bounds. These tests do not resolve a loaded suspension, flex, stresses or continuous contact across every surface.

## Seated driver

[The driver](../../src/seat.js) uses the same skeleton on foot and in the cab. The hands follow the rim, the feet angle against the two pedal surfaces and the driver turns to look back when reversing. The 36° neutral wheel offset puts the spinner between the gloves. Recheck it after moving the wheel or changing the glove pose.

Run `node tests/seat.mjs` from the project root to sample steering, reversing, lift travel and the transition back to the standing rig at four frame rates. The [measurements](../../evidence/forklift/driver.json) are in millimetres except for the helmet height in metres. The rim test uses the wheel tube and the pedal test uses contact points measured on the mesh. The driver compresses the cushion slightly and the right sleeve can touch a lever at full left lock.

## Material conversion

The original blue body color was a constant shader input. The conversion applies safety yellow to the matching textured panels. It uses each face’s UDIM number to choose an independent glTF texture set and remaps coordinates into the local tile. The eight main sets and the label set preserve original 1024 × 1024 albedo, tangent-space normal and packed occlusion, roughness and metallic pixels. The encoder compares each decoded WebP with its source. Lamp lenses use transparency. Lamps are passive. Secondary UVs are omitted. Named groups keep the original 997,893 triangles through meshopt encoding. The glTF validator reports one informational limitation for meshopt. [verify.mjs](verify.mjs) exercises that decoder in Three.js.
