"""Exclude only direct sun, retaining its bounce and the fixtures' total diffuse."""

import bpy
import numpy as np


def capture_diffuse(image, margin):
    scene = bpy.context.scene
    sun = bpy.data.lights["Sun"]
    energy = sun.energy
    pixels = np.zeros(image.size[0] * image.size[1] * 4, dtype=np.float32)
    try:
        for kind, power in [("DIRECT", 0), ("INDIRECT", energy)]:
            sun.energy = power
            result = bpy.ops.object.bake(type="DIFFUSE", pass_filter={kind}, margin=margin)
            if "FINISHED" not in result:
                raise RuntimeError(f"{image.name} {kind} failed")
            sample = np.empty_like(pixels)
            image.pixels.foreach_get(sample)
            print(image.name, kind, np.mean(sample.reshape(-1, 4)[:, :3], axis=0),
                  flush=True)
            pixels += sample
    finally:
        sun.energy = energy
    return pixels
