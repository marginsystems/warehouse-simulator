# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26","Pillow>=11"]
# ///
"""Validate linear atlas and kit-compatible probes against measured world bounds."""
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

root = Path(sys.argv[1] if len(sys.argv) > 1 else "ready")
grid = json.loads((root / "grid.json").read_text())
nx, ny, nz = grid["counts"]
data = np.fromfile(root / "probes.bin", dtype="uint8").reshape(2, nz, ny, nx, 4)
field, hue = data.astype(float) / 255
normal = field[..., :3] * 2 - 1
assert np.max(abs(np.linalg.norm(normal, axis=-1) - 1)) < .008
strength = field[..., 3] * 2
ambient = hue[..., 3]
assert np.percentile(strength, 50) > .01
assert np.percentile(ambient, 50) > .005
assert np.median(normal[..., 1]) > 0
assert np.max(hue) < 1

def summary(label, data):
    print(label, np.percentile(data, [0, 5, 50, 95, 100]).round(4))

summary("Toward source Y", normal[..., 1])
summary("Directional", strength)
summary("Ambient", ambient)
atlas = Image.open(root / "light.png").convert("RGB")
assert atlas.size == (grid["resolution"],) * 2
pixels = np.asarray(atlas, dtype=float) * grid["range"] / 255
x, z, width, depth = grid["atlas"]
assert (x, z) == (0, 0)
xs = (np.arange(atlas.width) + .5) / atlas.width - .5
zs = (np.arange(atlas.height) + .5) / atlas.height - .5
region = ((zs[:, None] * depth >= -7.3) & (zs[:, None] * depth <= 8.3)) & (abs(xs * width) <= 6.6)
playable = pixels[region]
summary("Playable floor", playable)
assert playable.min() > .001
spread = np.percentile(playable, 90) - np.percentile(playable, 10)
assert spread > .025
print("Playable floor mean RGB", playable.mean(axis=0).round(4))
print("Atlas peak", grid["range"], "probes", nx * ny * nz, "tiles", nx * ny * nz * 6)


def stats(values):
    return np.percentile(values, [0, 50, 100]).round(4).tolist()


report = {
    "tool": "Blender Cycles 4.5.18 LTS",
    "script": "warehouse.py",
    "lighting": {
        "passes": ["DIFFUSE, DIRECT, sun disabled", "DIFFUSE, INDIRECT, sun enabled"],
        "maxBounces": 4,
        "liveDirectSunOnly": True,
    },
    "atlas": {
        "path": "light.png",
        "width": atlas.width,
        "height": atlas.height,
        "samplesPerPass": grid["samples"],
        "range": grid["range"],
        "playableBoundsXZ": [[-6.6, 6.6], [-7.3, 8.3]],
        "playableMeanLinearRGB": playable.mean(axis=0).round(4).tolist(),
    },
    "probes": {
        "path": "probes.bin",
        "format": "RGBA8 × 2",
        "count": nx * ny * nz,
        "hemispheres": nx * ny * nz * 6,
        "texelsPerHemisphere": 4,
        "samplesPerTexelPerPass": grid["probeSamples"],
        "clippedColorChannels": grid["clippedColorChannels"],
        "directionYMinMedianMax": stats(normal[..., 1]),
        "strengthMinMedianMax": stats(strength),
        "ambientMinMedianMax": stats(ambient),
    },
}
(root / "bake.json").write_text(json.dumps(report, indent=2) + "\n")
preview = Path("preview")
preview.mkdir(exist_ok=True)
atlas.thumbnail((512, 512))
atlas.save(preview / "atlas.png")
