# /// script
# requires-python = ">=3.10"
# dependencies = ["Pillow>=11", "opencv-python-headless"]
# ///
"""Prepare an indoor reflection environment and preserve the converted GLBs."""
from pathlib import Path
import shutil
import sys

import cv2
from PIL import Image


def prepare(src, out):
    dest = out / src.name
    if src.name == 'room.hdr':
        env = cv2.imread(str(src), cv2.IMREAD_UNCHANGED)
        if env is None:
            raise ValueError(f'Cannot decode {src}')
        filtered = cv2.resize(env, (2048, 1024), interpolation=cv2.INTER_AREA)
        if not cv2.imwrite(str(dest), filtered):
            raise OSError(f'Cannot write {dest}')
    elif src.name == 'light.png':
        dest = dest.with_suffix('.webp')
        with Image.open(src) as im:
            im.convert('RGB').save(dest, lossless=True)
    elif src.name == 'Diffuse.jpg':
        dest = dest.with_suffix('.webp')
        with Image.open(src) as im:
            im.save(dest, format='WEBP', quality=94, method=5)
    else:
        # Preserve the USD converter's lossless PBR maps and tape alpha.
        shutil.copyfile(src, dest)
    print(dest, dest.stat().st_size, flush=True)


if __name__ == '__main__':
    source = Path(sys.argv[1])
    out = Path('assets')
    out.mkdir(parents=True, exist_ok=True)
    for name in ['carton.glb', 'pallet.glb', 'cone.glb', 'crate.glb',
                 'Diffuse.jpg', 'nor_gl.jpg', 'arm.jpg', 'room.hdr',
                 'light.png', 'probes.bin', 'grid.json']:
        prepare(source / name, out)
