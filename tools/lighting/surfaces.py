# /// script
# requires-python = ">=3.11"
# dependencies = ["Pillow>=11", "numpy>=1.26"]
# ///
"""Cache original Poly Haven assets with checksums and produce a local, offline bundle."""
from pathlib import Path
from PIL import Image
import json
import numpy as np
import shutil
import fetch_scan, fetch_sky

dest = Path('ready')
dest.mkdir(exist_ok=True)
for kind, asset in [('floor', 'hangar_concrete_floor'), ('room', 'empty_warehouse_01')]:
    folder = Path('cache') / asset
    provider = fetch_scan if kind == 'floor' else fetch_sky
    metadata = 'scan.json' if kind=='floor' else 'sky.json'
    info = json.loads((folder / metadata).read_text()) if folder.exists() else provider.fetch(asset, folder)
    if kind=='room':
        info['authors'] = fetch_scan.metadata('info',asset)['authors']
        assert fetch_scan.checksum(folder / info['file']) == info['sha256']
        info['local'] = 'room.hdr'
        shutil.copyfile(folder / info['file'], dest / info['local'])
    else:
        Path('preview').mkdir(exist_ok=True)
        for file in info['files']:
            source = folder / file['path']
            assert fetch_scan.checksum(source) == file['sha256']
            assert file['pixels'] == [4096,4096]
            shutil.copyfile(source, dest / file['path'])
            im = Image.open(source)
            preview = im.copy()
            preview.thumbnail((512,512))
            preview.save('preview/'+file['path'])
            p = np.asarray(im, dtype=float)/255
            print(file['path'],np.min(p,axis=(0,1)),np.mean(p,axis=(0,1)),np.max(p,axis=(0,1)))
            if file['role']=='Diffuse':
                print('linear floor mean',np.mean(((p+.055)/1.055)**2.4,axis=(0,1)))
    (dest / (kind+'.json')).write_text(json.dumps(info, indent=2)+'\n')
    print(info)
