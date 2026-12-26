# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = ["bpy==4.5.18", "numpy==1.26.4", "Pillow==13.0.0"]
# ///
"""Convert the original NVIDIA SimReady C01 seat truck and retain its moving parts."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import re
import struct
import sys
import tempfile
from types import SimpleNamespace

import bpy
from mathutils import Matrix
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from convert_warehouse import align, fix_tangents
import simready

ASSET = 'vehicle_forklift_blue_c01'
BOM = '14b8926c27b035b5d0757c64122a2298fa5176e1538a2a15dd508f5f2cb27dc2'
SPEC = json.loads((HERE.parents[1] / 'src/truck-spec.js').read_text().split('Object.freeze(')[1].split(');')[0])
GROUPS = {
    'wheel1': 'RearLeft', 'wheel2': 'RearRight', 'wheel3': 'FrontLeft', 'wheel4': 'FrontRight',
    'mast_stage1': 'MastOuter', 'mast_stage2': 'MastInner',
    'mast_stage3': 'Carriage', 'mast_stage4': 'Carriage', 'fork1': 'Carriage', 'fork2': 'Carriage',
    'steering_wheel': 'Handwheel', 'steering_wheel_handle': 'Handwheel',
}
SCALE = .85


def source(cache, offline):
    cache = cache.resolve() / simready.REV
    if ASSET not in simready.catalog(cache, offline):
        raise ValueError('Expected forklift in the verified catalog')
    info = simready.prepare(cache, SimpleNamespace(package=ASSET, action='fetch', offline=offline))
    folder = Path(info['package_dir'])
    if hashlib.sha256((folder / simready.BOM).read_bytes()).hexdigest() != BOM:
        raise ValueError('Unexpected C01 bill of materials')
    entry, = info['root_usds']
    if entry != 'simready_usd/sm_vehicle_forklift_blue_c01_01.usd':
        raise ValueError('Unexpected SimReady root')
    materials = (folder / 'simready_usd/payloads/materials.usda').read_text()
    if set(re.findall(r'bool inputs:flip_tangent_[uv] = (\d)', materials)) != {'0'}:
        raise ValueError('Normal orientation changed')
    return folder / entry, {k: info[k] for k in
        ('asset', 'source', 'revision', 'license', 'creator', 'license_url', 'package_id')}


def texture(path):
    with Image.open(path) as image:
        if min(image.size) < 1024:
            raise ValueError(f'Unexpected map size in {path}')
        extrema = image.getextrema()
        if 'ORM' in path.name and extrema[1][0] == extrema[1][1]:
            raise ValueError(f'Uniform roughness in {path}')
        result = io.BytesIO()
        image.save(result, 'WEBP', lossless=True, quality=90, method=5, exact=True)
        with Image.open(io.BytesIO(result.getvalue())) as decoded:
            if image.tobytes() != decoded.convert(image.mode).tobytes():
                raise ValueError(f'Pixel change in {path}')
        return result.getvalue(), dict(name=path.name, size=image.size, extrema=extrema, bytes=result.tell())


def read_attribute(data, field, width, dtype):
    flat = np.empty(len(data) * width, dtype=dtype)
    data.foreach_get(field, flat)
    return flat.reshape(-1, width) if width > 1 else flat


def map_tiles(mesh, slots):
    """UDIM tile numbers on the original surface determine glTF material slots."""
    layer = mesh.uv_layers.get('st')
    if not layer or not mesh.has_custom_normals:
        raise ValueError(f'Missing UVs or split normals on {mesh.name}')
    uv = read_attribute(layer.data, 'uv', 2, np.float32)
    faces = mesh.polygons
    starts = read_attribute(faces, 'loop_start', 1, np.int32)
    counts = read_attribute(faces, 'loop_total', 1, np.int32)
    tiles = np.floor(np.add.reduceat(uv[:, 0].astype(float), starts) / counts).astype(np.int32)
    if min(tiles) < 0 or max(tiles) > 7:
        raise ValueError(f'Unexpected tile ID on {mesh.name}')
    uv[:, 0] -= np.repeat(tiles, counts)
    if uv.min() < -.01 or uv.max() > 1.01:
        raise ValueError(f'UV seam crosses tiles on {mesh.name} {uv.min()} {uv.max()}')
    layer.data.foreach_set('uv', uv.ravel())
    original = read_attribute(faces, 'material_index', 1, np.int32)
    names = [m.name if m else '' for m in mesh.materials]
    if not names:
        raise ValueError(f'No materials {mesh.name}')
    mesh.materials.clear()
    ids = np.full(len(faces), -1, np.int32)
    for old_id in np.unique(original):
        namestr = names[old_id]
        variant = 'Base'
        if 'opaque__paper' in namestr:
            variant = 'Labels'
        elif 'plastic__blue' in namestr:
            variant = 'Paint'
        elif 'trans__glass' in namestr:
            variant = 'Lenses'
        for tile in np.unique(tiles[original == old_id]):
            name = f'{variant}_{1001 + tile}'
            if name not in slots:
                slots[name] = bpy.data.materials.new(name)
            mask = (original == old_id) & (tiles == tile)
            ids[mask] = len(mesh.materials)
            mesh.materials.append(slots[name])
    if ids.min() < 0:
        raise ValueError('Unmapped material')
    faces.foreach_set('material_index', ids)
    mesh.update()


def adapt(mesh, name):
    """Compact wheelbase with a raised overhead guard and matched fork slots."""
    p = read_attribute(mesh.vertices, 'co', 3, np.float32)
    # Blender X, Y, Z is Three.js X, -Z, Y. Keep round tires at ground height.
    if name in ('wheel1','wheel2','wheel3','wheel4'):
        axle = 'rear' if name in ('wheel1','wheel2') else 'front'
        lo, hi = p.min(0), p.max(0)
        mid = (lo + hi) * .5
        p -= mid
        p[:, 2] *= SPEC[axle+'Radius'] * 2 / (hi[2]-lo[2])
        p += (np.sign(mid[0])*SPEC[axle+'Offset'],
              -SPEC['wheelbase'] if axle == 'rear' else 0, SPEC[axle+'Radius'])
    if name in ('body', 'lightglass') or name.startswith(('steering_', 'controlstick', 'gearstick', 'brake')):
        # Stretch the C01 cowl and guard uprights, preserving the cylindrical
        # rim and controls as rigid components above the instrument panel.
        p[:, 2] += np.interp(p[:, 2], [.91, 1.063, 1.325, 1.473], [0., .15, .15, .32])
    if name.startswith('fork') or name in ('mast_stage3', 'mast_stage4'):
        p[:, 2] += SPEC['minLift'] - .140248 * SCALE
    if name.startswith('fork'):
        x = p[:, 0]
        x -= (x.min()+x.max())*.5
        x *= SPEC['tineWidth'] / np.ptp(x)
        x += (1 if name == 'fork1' else -1) * SPEC['tineOffset']
        # Keep the top flat. Preserve the source tip taper and translate the
        # hooks with the carriage while matching the shipped spacer openings.
        y = p[:, 2]
        bottom = y < SPEC['minLift']
        y[bottom] = SPEC['minLift'] - (SPEC['minLift']-y[bottom]) * (
            SPEC['tineThickness'] / (SPEC['minLift'] - y.min()))
        z = p[:, 1]
        z[:] = np.interp(z, [z.min(), .54289277*SCALE, z.max()],
                         [z.min(), -SPEC['face'], -SPEC['tip']])
    mesh.vertices.foreach_set('co', p.ravel())
    for uv in list(mesh.uv_layers):
        if uv.name != 'st':
            mesh.uv_layers.remove(uv)
    mesh.update()
    return [array.tolist() for array in (p.min(0), p.max(0))]

def prepare_model(usd):
    if not bpy.app.background or bpy.data.filepath:
        raise RuntimeError('Run in a new Python process')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.usd_import(filepath=str(usd), import_materials=True,
                          import_curves=False, support_scene_instancing=False)
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    group = defaultdict(list)
    slots = {}
    bounds = {}
    world = Matrix.Diagonal((-SCALE, -SCALE, SCALE, 1))
    world.translation.y = -.84292 * SCALE
    transforms = {o: world @ o.matrix_world for o in meshes}
    triangles = 0
    for obj in meshes:
        match = re.search('sm_(.+?)_c01_', obj.name)
        if not match:
            raise ValueError(f'Unrecognized forklift component {obj.name}')
        name = match.group(1)
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        obj.data.transform(transforms[obj])
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        bounds[name] = adapt(obj.data, name)
        map_tiles(obj.data, slots)
        group[GROUPS.get(name, 'TruckBody')].append(obj)
        triangles += len(obj.data.loop_triangles)
    if set(group) != set(GROUPS.values()) | {'TruckBody'}:
        raise ValueError(f'Missing machine parts, found {list(group)}')
    for node in list(bpy.data.objects):
        if node not in meshes:
            bpy.data.objects.remove(node, do_unlink=True)
    for name, objects in group.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = obj = objects[0]
        if len(objects) > 1 and bpy.ops.object.join() != {'FINISHED'}:
            raise RuntimeError(f'Cannot combine {name}')
        obj.name = obj.data.name = name
    bpy.context.view_layer.update()
    return triangles, bounds


def geometry(usd, folder):
    count, bounds = prepare_model(usd)
    print('Source triangles', count, flush=True)
    bpy.ops.export_scene.gltf(filepath=str(folder / 'raw.gltf'), export_format='GLTF_SEPARATE',
        export_materials='EXPORT', export_vertex_color='NONE', export_normals=True,
        export_tangents=True, export_texcoords=True, export_yup=True, export_animations=False)
    doc = json.loads((folder / 'raw.gltf').read_text())
    binary = bytearray((folder / doc['buffers'][0].pop('uri')).read_bytes())
    emitted = 0
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            emitted += doc['accessors'][prim['indices']]['count'] // 3
            fix_tangents(doc, binary, prim)
    if emitted != count:
        raise ValueError(f'Export retained {emitted} of {count} triangles')
    return doc, binary, count, bounds


def bake_materials(usd, doc, binary):
    """Preserve the nine texture sets and the MDL paint assignment."""
    directory = usd.parent / 'Textures'
    paths = {}
    for mat in doc['materials']:
        kind, tile = mat['name'].split('_')
        tile = 'Decals_1001' if kind == 'Labels' else tile
        for slot in ('Albedo', 'Normal', 'ORM'):
            prefix = 'Decals_' if kind == 'Labels' else ''
            path = directory / f'T_Forklift_C01_{prefix}{slot}.{tile[-4:]}.png'
            paths[tile, slot] = path
    images, textures = [], []
    info = []
    ids = {}
    with ThreadPoolExecutor(4) as pool:
        for key, (data, report) in zip(paths, pool.map(texture, paths.values())):
            align(binary)
            info.append(report)
            images.append({'name': report['name'], 'mimeType':'image/webp', 'bufferView':len(doc['bufferViews'])})
            doc['bufferViews'].append({'buffer': 0, 'byteOffset':len(binary), 'byteLength':len(data)})
            binary.extend(data)
            ids[key] = len(textures)
            textures.append({'extensions':{'EXT_texture_webp':{'source':len(textures)}}, 'sampler':0})
    doc.update(images=images, textures=textures, samplers=[{'magFilter':9729,'minFilter':9987}])
    doc['extensionsUsed'] = doc['extensionsRequired'] = ['EXT_texture_webp']
    for mat in doc['materials']:
        name = mat['name']
        kind, tile = name.split('_')
        tile = 'Decals_1001' if kind == 'Labels' else tile
        mat.clear()
        pbr = dict(baseColorTexture={'index':ids[tile, 'Albedo']},
                   metallicRoughnessTexture={'index':ids[tile, 'ORM']})
        mat.update(name=name, pbrMetallicRoughness=pbr, normalTexture={'index':ids[tile, 'Normal']},
                   occlusionTexture={'index':ids[tile, 'ORM']})
        if kind == 'Paint':
            pbr['baseColorFactor'] = [1.0, .54, .036, 1.0]
        if kind == 'Lenses':
            mat['alphaMode'] = 'BLEND'
            pbr['baseColorFactor'] = [1.0, 1.0, 1.0, .28]
        if kind == 'Labels':
            mat.update(alphaMode='MASK', alphaCutoff=.5)
    return info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path('.simready-cache'))
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--output', type=Path, default=Path('qa/truck'))
    args = parser.parse_args()
    usd, info = source(args.cache, args.offline)
    with tempfile.TemporaryDirectory() as tmp:
        doc, binary, count, bounds = geometry(usd, Path(tmp))
    textures = bake_materials(usd, doc, binary)
    changes = ('Converted USD to compact Y-up forklift. Refit cab and tines, rigged wheels and mast, '
               'repainted body, losslessly re-encoded UDIM maps to WebP.')
    doc['asset']['copyright'] = f"{ASSET} by NVIDIA, CC BY 4.0. {info['source']}. {changes}"
    doc['buffers'][0]['byteLength'] = len(binary)
    align(binary)
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    args.output.mkdir(parents=True, exist_ok=True)
    output = args.output / 'bind.glb'
    with output.open('wb') as stream:
        stream.write(struct.pack('<4sII', b'glTF', 2, 28 + len(header) + len(binary)))
        stream.write(struct.pack('<I4s', len(header), b'JSON'))
        stream.write(header)
        stream.write(struct.pack('<I4s', len(binary), b'BIN\0'))
        stream.write(binary)
    info.update(changes=changes, triangles=count, textures=textures, source_bom=BOM, bounds_blender=bounds)
    (args.output / 'conversion.json').write_text(json.dumps(info, indent=2) + '\n')
    print('Model bytes', output.stat().st_size, 'WebP bytes', sum(t['bytes'] for t in textures))


if __name__ == '__main__':
    main()
