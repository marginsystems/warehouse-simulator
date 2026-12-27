# Warehouse Simulator

Code by Margin Systems, MIT. This game includes third-party artwork under separate terms. No endorsement by the suppliers is implied.

NVIDIA SimReady, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Original packages by NVIDIA, revision c87614185fef57102b9c9dc1d44b5fa7a2a5d844.

- https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/vehicle_forklift_blue_c01
- https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/storage_crate_plasticBlack_a01
- https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/warehouse_pallet_a01
- https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/warehouse_cardboardBox_sealed_d01
- https://huggingface.co/datasets/nvidia/simready-assets/tree/c87614185fef57102b9c9dc1d44b5fa7a2a5d844/construction_trafficCone_18inch_a01

Converted from USD to glTF, triangulated, aligned Y-up in metres and centered at the base. Adapted normal channels, tangents and PBR packing. Pallet, carton and cone textures encoded as WebP. Added route labels to the crate in game. The Blue C forklift uses a compact chassis, fitted cab and forks, new paint, individual wheel and mast pivots, and lossless WebP versions of the original texture tiles. Original license in LICENSE-NVIDIA.txt.

The files in assets/phone are smaller versions for phones, made from the files above with tools/phone/make.mjs. The SimReady forklift, crate, pallet, carton and cone there are simplified, without tangents, and their textures are reduced and encoded as lossy WebP. The forklift textures share one sheet. They stay under CC BY 4.0 with NVIDIA as the original author. The figure and the Poly Haven surfaces there have smaller textures and stay CC0.

Quaternius, CC0. Universal Base Characters and Modular Character Outfits Fantasy via The Lost Storm and Stride. Fitted rigid boot soles and added eye and brow detail, hair and workwear.
https://quaternius.com/packs/universalbasecharacters.html
https://quaternius.com/packs/modularcharacteroutfitsfantasy.html
https://github.com/marginsystems/the-lost-storm/tree/44ccbdc8c5e66158aaaadaabe0af34ec99ba02e6/public/models

Poly Haven, CC0. Hangar Concrete Floor by Dimitrios Savva and Empty Warehouse 01 by Sergej Majboroda.
https://polyhaven.com/a/hangar_concrete_floor
https://polyhaven.com/a/empty_warehouse_01

Three.js r180 (MIT) and Margin Systems Three.js skills (MIT, including procedural motion, boot fitting and lighting).
https://github.com/marginsystems/threejs-game-rendering/tree/c2d2483a7257f7857663d6fc4c6f85c2c6893cb6/skills/threejs-character-animation
https://github.com/mrdoob/three.js
https://github.com/marginsystems/threejs-game-rendering

Gökay’s Conceptual Smooth Rigging project inspired the moving contact experiment. This game uses an independent runtime implementation.
https://github.com/gokayfem/conceptual-smooth-rigging
