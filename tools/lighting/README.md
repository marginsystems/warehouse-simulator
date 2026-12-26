# Warehouse lighting and surface sources

Run these commands in this folder on a Mergestorm CPU machine with uv. Blender runs headless through its Python module.

```sh
uv run surfaces.py
uv run warehouse.py
uv run inspect_bake.py
```

Copy the contents of `ready` alongside the game's lighting assets. The verification script also writes a small linear-light preview in `preview/atlas.png`. The game reads the local files at runtime. The MIT license covers the scripts, including the adapted Margin Systems [Three.js game rendering kit](https://github.com/marginsystems/threejs-game-rendering) helpers. The two sourced assets retain the separate terms below.

## Lighting

The proxy scene uses metres. The floor covers 24 × 32 m at Y = 0. It is centred on the origin, with +X right and −Z north. Blender receives (X, −Z, Y). A directional key at (−0.5, 1, −0.32) shines through three 3 × 22 m roof openings with steel bars. Cool sky illumination and six 0.38 × 2.4 m ceiling strips provide diffuse fill. The racks and dock walls are simplified opaque occluders. The bake covers the floor and the playable volume. Props, people and other movable objects use live shadows.

The atlas adds two linear diffuse passes. The direct pass disables the sun. The indirect pass restores it, preserving reflected sunlight. Both passes include the ceiling lights and sky. Apply the sun as a live shadow-casting directional light and use the indoor panorama for specular reflections. The three roof openings pass the sun without attenuation, so only the surrounding roof and bars should cast its shadows. Rebuild the bake after changes to the static geometry, material reflectance or lighting.

- `light.png` uses a single 2048² linear RGB atlas. With the normal Three.js TextureLoader Y flip, read UV = (X / 24 + 0.5, −Z / 32 + 0.5). Multiply by `grid.range` to recover linear diffuse lighting. Keep the albedo and light texture UVs separate.
- `grid.json` describes 35 × 12 × 41 samples at 40 × 35 × 40 cm spacing. The volume covers X ±6.8, Z −7.6 to 8.4 and Y 0.025 through 3.875 m. Each probe records opposing ±X, ±Y, ±Z diffuse hemispheres with 2 × 2 texels per face. Denoising is disabled for the probe passes to keep adjacent tiles independent.
- `probes.bin` packs two consecutive RGBA8 3D textures, X advancing first. The first holds direction remapped to [0, 1] and half the directional strength. The second holds half the dominant RGB contribution and the scalar ambient term. Interpolate both in world space per fragment using the kit's probe bindings. Keep live direct illumination separate.

## Sources

[Hangar Concrete Floor](https://polyhaven.com/a/hangar_concrete_floor) by Dimitrios Savva and [Empty Warehouse 01](https://polyhaven.com/a/empty_warehouse_01) by Sergej Majboroda are [CC0 via Poly Haven](https://polyhaven.com/license). `floor.json` and `room.json` contain the original URLs, dimensions and SHA-256 checksums.

Use the sRGB `Diffuse.jpg`, linear OpenGL tangent-space `nor_gl.jpg` and linear `arm.jpg` (R ambient occlusion, G roughness, B metalness) as a set. Each is 4096² for a 2 m tile. The floor proxy uses the measured linear albedo multiplied by three. `room.hdr` is a 4096 × 2048 Radiance indoor panorama for the environment map.
