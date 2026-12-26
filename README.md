# Warehouse Simulator

![A warehouse worker carrying a labeled SimReady crate between loading docks](evidence/shift.jpg)

Sort a shift of six shipments in a Three.js freight depot. Each crate has a dock label. Stack two at each destination as quickly as you can. A misroute adds five seconds to the clock and leaves the load in your hands.

## Play

Use WASD or the arrows to move relative to the camera. Walk to the front of a station and press E or Space to lift or stack. Select a dock by clicking its marker or pressing 1, 2 or 3 to walk straight there. Moving manually interrupts the walk. A lift or release finishes once it starts. E returns to receiving when empty. The phone layout includes a thumb stick and tap controls.

Drag to orbit, scroll to zoom and press C for the overhead or close camera. Esc pauses, with controls and a restart option. The clock starts on the first action. The game is silent. An isolated arcade iframe may prevent a best time from surviving a reload.

## Build and verify

Use Node 22 and WebGL 2. Source assets are included. No external runtime requests or credentials are needed. Run from the project directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node tests/shift.mjs
node tests/contact.mjs
node build.mjs
node node_modules/playwright/cli.js install chromium --only-shell
python3 -m http.server 8128 --directory dist
```

With the server running, open http://localhost:8128 or run `node tests/smoke.mjs` from a second terminal. The browser test starts muted and covers pickup, carrying, camera changes, pause, routing, stacking and the phone layout. The geometry test stubs image decoding. Run the browser test too, to decode the actual material maps. Deploy the contents of dist with index.html at the ZIP root. The listing fields are in openwebarcade.json.

## How it works

- A 120 Hz fixed simulation in [shift.js](src/shift.js) owns the player and crate transforms. Movement is limited to a clear aisle with reserved working space around each station. Cargo remains kinematic. Tables use stationary rollers.
- [worker.js](src/worker.js) fits the Quaternius animations, blends the gait, plants the feet, then solves two arm chains after locomotion. The controls are on the prop. Each wrist is refined against an actual deformed palm vertex. A second placement raises the crate before advancing. Fingers use authored curls.
- [Contact tests](tests/contact.mjs) raycast the two panel targets and check the worst tracking offset, approximate hand penetration and sleeve clearance. The envelope approximation cannot rule out every triangle intersection. The grip models visual contact and does not simulate forces.
- [Warehouse lighting](tools/lighting/README.md) describes the Blender Cycles proxy scene, 2048² linear atlas, 10,360 six-direction probes and bake steps. Rebuild both after moving a static wall, rack bank, roof or light. [Bake report](evidence/bake.json). The live sun uses a 4096² shadow map. The current station adds a spotlight and matching local bounce. Atmospheric scattering approximates the three roof openings. The room HDR is used for specular light inside the enclosed building.
- The renderer draws directly to a multisampled WebGL canvas at device resolution and requests up to 16× anisotropy. If four samples are unavailable it requests double linear resolution. The full 4K material sets require substantial texture memory. A desktop GPU is recommended.

## Assets and reconstruction

See [credits](CREDITS.md) and the individual [source records](evidence/). This game's MIT license covers code. The original terms of the artwork remain in effect. The delivery pack copies each converted GLB byte for byte, preserving the normal, roughness and color maps.

The [NVIDIA importer](tools/simready.py) checks the package license and files at a pinned revision. To rebuild the environment, run these commands from a clean checkout with uv installed. The Blender scripts require Python 3.11 and a compatible bpy wheel. Each conversion runs in a separate process.

```sh
uv run tools/convert_warehouse.py --output converted pallet carton cone
uv run tools/convert_warehouse.py --png --output converted crate
(cd tools/lighting && uv run surfaces.py && uv run warehouse.py && uv run inspect_bake.py)
cp tools/lighting/ready/* converted/
uv run tools/distribution.py converted
for asset in crate man ranger pallet carton cone; do
  uv run tools/check_glb.py "assets/$asset.glb"
done
```

The web pack preserves the black crate's original 4096² PNG maps. Carton and pallet use 4096² lossless WebP textures, cone 2048². The cone's source normal map is flat. The 4K concrete albedo is encoded to WebP and its original 4K normal and ARM images are kept. The atlas is lossless WebP. The indoor panorama is filtered from the 4K source to 2048 × 1024 for specular sampling. No atmospheric sky is visible.

The player starts from Stride's Quaternius body, outfit and compatible clips. The bundled head has a material pass for eyes and brows, reproducible with tools/face.mjs and sharp 0.34.5 on the original man.glb. Hair is attached to the head and the safety kit follows the skeleton. The [SimReady](https://github.com/marginsystems/threejs-game-rendering/tree/main/skills/threejs-simready) and [contact rigging](https://github.com/marginsystems/threejs-game-rendering/tree/main/skills/threejs-contact-rigging) skills explain how to adapt these techniques to other games.
