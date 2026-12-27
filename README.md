# Warehouse Simulator

![The driver lifting a pallet of cartons for Dock C](evidence/forklift/shift.jpg)

[Play Warehouse Simulator](https://warehouse-simulator.openwebarcade.com/) in your browser. Drive a forklift to move three loaded pallets, or work the six-crate shift on foot.

## Forklift

Press **F** or tap **Forklift** with empty hands. The worker walks to the cab. Use **W/S** to accelerate and reverse, **A/D** to steer the rear wheels, and **Space** to brake. Release the stick or keys to slow down. Drag to orbit. Press **C** for the overhead and fork views.

1. Drive straight toward pallet C. Keep the forks low until both tines are under the pallet and the prompt says **Raise forks**.
2. Hold **E** to raise the load a little. Head for the pad marked **C**. A straight approach slows the truck at the centre of the bay.
3. Hold **Q** until the pallet rests on the floor. Reverse until both forks clear it. The dispatcher removes the load and credits the delivery.
4. Find pallets A and B on the map. The final load starts at the receiving end of the warehouse. Pick it up from the north and reverse into the open aisle before turning.
5. To exit, lower the forks fully, come to a stop, leave space beside the cab and press **F** again. The forklift stays where you park it. Use the pause menu to recover a blocked truck or return a crate.

## On foot

![A warehouse worker carrying a labeled SimReady crate between loading docks](evidence/shift.jpg)

Sort a shift of six shipments in a Three.js freight depot. Each crate has a dock label. Stack two at each destination as quickly as you can. A misroute adds five seconds to the clock and leaves the load in your hands.

Use WASD or the arrows to run relative to the camera. Hold **Shift** while moving to walk. On mobile, push the stick partway to walk or fully to run. Carrying a crate automatically slows you to a walk. Walk to the front of a station and press E or Space to lift or stack. Select a dock by clicking its marker or pressing 1, 2 or 3 to walk straight there. On a phone tap A, B or C, and pinch to zoom. Moving manually interrupts the walk. A lift or release finishes once it starts. E returns to receiving when empty. The phone layout includes a thumb stick and tap controls.

Drag to orbit, scroll to zoom and press C for the overhead or close camera. Esc pauses, with controls and a restart option. The clock starts on the first action. The game is silent. An isolated arcade iframe may prevent a best time from surviving a reload.

## Phones

A touch screen (`pointer: coarse`, never memory or window size) loads its own small files from `assets/phone/`: 4 MB instead of 147, and about a tenth of the graphics memory. A computer keeps the full files and picture. [tools/phone/make.mjs](tools/phone/make.mjs) makes the small files from the full ones. The figure keeps all its vertices, because the hands, boots and gait address single ones. The forklift keeps its nodes and pivots, with a tenth of the triangles and one shared sheet of pictures.

[phone.js](src/phone.js) loads them, sends the pictures to the graphics card and builds every shader behind the loading bar, then frees the decoded copies. The canvas stays below 1.5 million pixels and gets smaller when the phone slows down. Zipped, the whole build must stay below the Arcade's 150 MiB. It has less than 1 MiB to spare.

`node tests/phone.mjs` checks the files, the memory and every control under a finger in four window shapes, with the left thumb on the stick where it would be.

## Build and verify

Use Node 22 and WebGL 2. Source assets are included. No external runtime requests or credentials are needed. Run from the project directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node tests/shift.mjs
node tests/driving.mjs
node tests/freight.mjs
node tests/gait.mjs
node tests/seat.mjs
node tools/forklift/verify.mjs
node tests/contact.mjs
node build.mjs
node node_modules/playwright/cli.js install chromium --only-shell
python3 -m http.server 8128 --directory dist
```

With the server running, open http://localhost:8128 or run `node tests/smoke.mjs` and `node tests/forklift.mjs` from a second terminal. Both browser tests start muted. They cover forklift entry, pickup, steering views, dispatch, exit and recovery as well as crate delivery, pause and the phone layout. The geometry test stubs image decoding. Run the browser test too, to decode the actual material maps. Run `python3 tools/package_build.py` to archive dist with index.html at the ZIP root. It compresses the binary mesh buffers with DEFLATE and checks the extracted files byte for byte. Use the resulting `qa/ship/warehouse.zip` for Arcade. The standard directory uploader stores GLB files without compression and exceeds the portal's size limit. The listing fields are in openwebarcade.json.

## How it works

- A 120 Hz fixed simulation in [shift.js](src/shift.js) owns the player and crate transforms. [Walking routes](src/walk.js) check the aisle and final reach against the parked vehicle and pallets. Cargo remains kinematic. Tables use stationary rollers.
- [Driving](src/driving.js) uses rear steering about a front axle reference, oriented collision boxes, signed wheel travel and a slower loaded speed. The two tines must fit the pallet openings and pass the pallet centre before raising a load. Light steering assistance helps with the last part of a straight approach. The weight and braking model is an arcade approximation. Cargo stays level on the forks and tipping is outside the simulation.
- [worker.js](src/worker.js) uses the [procedural stride](src/motion/procedural-stride.js) from [threejs-skills 0.1.10](https://github.com/marginsystems/threejs-game-rendering/tree/c2d2483a7257f7857663d6fc4c6f85c2c6893cb6/skills/threejs-character-animation). Actual travel drives foot placement at 120 Hz. Rigid boot soles stay planted while the knees bend, then the arms reach for the crate. The controls are on the prop. Each wrist is refined against an actual deformed palm vertex. A second placement raises the crate before advancing. Fingers use authored curls.
- [Contact tests](tests/contact.mjs) raycast the two panel targets and check the worst tracking offset, approximate hand penetration and sleeve clearance. The envelope approximation cannot rule out every triangle intersection. The grip models visual contact and does not simulate forces.
- [Warehouse lighting](tools/lighting/README.md) describes the Blender Cycles proxy scene, 2048² linear atlas, 17,220 six-direction probes and bake steps. Rebuild both after moving a static wall, rack bank, roof or light. [Bake report](evidence/bake.json). The live sun uses a 4096² shadow map. The current station adds a spotlight and matching local bounce. Atmospheric scattering approximates the three roof openings. The room HDR is used for specular light inside the enclosed building.
- The renderer draws directly to a multisampled WebGL canvas at device resolution and requests up to 16× anisotropy. If four samples are unavailable it requests double linear resolution. The full 4K material sets require substantial texture memory. A desktop GPU is recommended.

## Assets and reconstruction

See [credits](CREDITS.md) and the individual [source records](evidence/). This game's MIT license covers code. The original terms of the artwork remain in effect. The delivery pack copies each converted GLB byte for byte, preserving the normal, roughness and color maps.

The [NVIDIA importer](tools/simready.py) checks the package license and files at a pinned revision. To rebuild the environment, run these commands from a clean checkout with uv installed. The Blender scripts require Python 3.11 and a compatible bpy wheel. Each conversion runs in a separate process.

```sh
uv run tools/convert_warehouse.py --output converted pallet carton cone
uv run tools/convert_warehouse.py --output converted crate
(cd tools/lighting && uv run surfaces.py && uv run warehouse.py && uv run inspect_bake.py)
cp tools/lighting/ready/* converted/
uv run tools/distribution.py converted
for asset in crate man ranger pallet carton cone forklift; do
  uv run tools/check_glb.py "assets/$asset.glb"
done
```

The earlier PNG crate measurements are archived in [original-crate](evidence/original-crate). See [the current crate record](evidence/crate.json) for its lossless WebP export.

The [forklift conversion](tools/forklift/README.md) starts from NVIDIA's seated C01. Its [shared dimensions](src/truck-spec.js) drive the CAD checks, truck, collision shapes and steering pose. The game uses the full mesh with safety yellow paint and nine sets of 1024² base color, normal and packed PBR textures. The [seated pose](src/seat.js) solves the feet against the pedals and both hands against the steering rim, then restores the walking rig on exit.

The web pack preserves the 4096² crate, carton and pallet textures in lossless WebP. The cone has 2048² textures. The cone's source normal map is flat. The 4K concrete albedo is encoded to WebP and its original 4K normal and ARM images are kept. The atlas is lossless WebP. The indoor panorama is filtered from the 4K source to 2048 × 1024 for specular sampling. No atmospheric sky is visible.

The player starts from Stride's Quaternius body and outfit. The bundled head has a material pass for eyes and brows, reproducible with tools/face.mjs and sharp 0.34.5 on the original man.glb. Hair is attached to the head and the safety kit follows the skeleton. The [SimReady](https://github.com/marginsystems/threejs-game-rendering/tree/main/skills/threejs-simready) and [contact rigging](https://github.com/marginsystems/threejs-game-rendering/tree/main/skills/threejs-contact-rigging) skills explain how to adapt these techniques to other games.
