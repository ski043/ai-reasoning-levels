"""Bake-time materials (approximate albedo for colour bounce) and the GLB
post-process. The real materials are made in world/room with canvas textures."""
import json
import struct

import numpy as np
import bpy

# sRGB albedo of every material name used by the modelling modules
ALBEDO = {
    'parquet': (0.46, 0.29, 0.16), 'walnut': (0.27, 0.15, 0.09), 'walnut_panel': (0.24, 0.135, 0.08),
    'walnut_burl': (0.36, 0.19, 0.09), 'walnut_dark': (0.14, 0.08, 0.05), 'walnut_door': (0.27, 0.15, 0.09),
    'wallpaper': (0.10, 0.27, 0.23), 'ivory': (0.86, 0.81, 0.69), 'ceiling': (0.86, 0.83, 0.74),
    'gold': (0.80, 0.63, 0.34), 'gilt': (0.62, 0.45, 0.19), 'brass': (0.72, 0.55, 0.30), 'brass_horn': (0.72, 0.55, 0.30), 'silver': (0.75, 0.75, 0.77),
    'iron': (0.10, 0.10, 0.11), 'black': (0.05, 0.05, 0.05), 'frame_dark': (0.09, 0.08, 0.07),
    'door_lacquer': (0.80, 0.76, 0.66), 'marble_black': (0.09, 0.08, 0.075),
    'velvet_oxblood': (0.40, 0.07, 0.09), 'velvet_blue': (0.07, 0.11, 0.30), 'velvet_emerald': (0.04, 0.27, 0.21),
    'linen': (0.86, 0.83, 0.77), 'duvet': (0.86, 0.83, 0.77), 'gold_trim': (0.78, 0.60, 0.28), 'ribbon': (0.55, 0.05, 0.08),
    'rug': (0.20, 0.16, 0.24), 'rug_round': (0.30, 0.10, 0.12), 'rug_edge': (0.55, 0.42, 0.22), 'rug_fringe': (0.80, 0.72, 0.55),
    'painting': (0.16, 0.22, 0.36), 'photo': (0.45, 0.36, 0.26), 'leather_green': (0.09, 0.22, 0.14), 'leather_ox': (0.30, 0.06, 0.05),
    'leather_blue': (0.06, 0.10, 0.24), 'paper': (0.90, 0.85, 0.72), 'paper_edge': (0.80, 0.72, 0.54),
    'ledger_page': (0.90, 0.85, 0.72), 'guestcard': (0.92, 0.87, 0.74), 'books': (0.33, 0.16, 0.12),
    'clockface': (0.90, 0.85, 0.72), 'clockface_grand': (0.90, 0.85, 0.72), 'dial': (0.75, 0.68, 0.50), 'record': (0.04, 0.04, 0.045),
    'label': (0.84, 0.78, 0.62), 'foil_gold': (0.80, 0.62, 0.28), 'plate_text': (0.70, 0.54, 0.28),
    'macaron_rose': (0.86, 0.45, 0.50), 'macaron_pist': (0.55, 0.68, 0.34), 'macaron_cream': (0.90, 0.76, 0.50),
    'wax': (0.90, 0.84, 0.66), 'rose': (0.62, 0.03, 0.06), 'foliage': (0.07, 0.17, 0.10), 'snow_tree': (0.90, 0.92, 0.96),
    'firebrick': (0.20, 0.11, 0.08), 'soot': (0.05, 0.04, 0.035), 'logs': (0.14, 0.085, 0.055), 'embers': (0.18, 0.06, 0.03),
    'shade': (0.92, 0.77, 0.52), 'shade_green': (0.10, 0.45, 0.24), 'button_red': (0.75, 0.03, 0.03),
    'globe': (0.45, 0.38, 0.22), 'jade': (0.18, 0.45, 0.34), 'carrot': (0.95, 0.45, 0.08), 'chocolate': (0.20, 0.09, 0.04),
    'facade': (0.60, 0.56, 0.50), 'facade_trim': (0.70, 0.66, 0.58), 'balcony_stone': (0.40, 0.39, 0.38), 'snow': (0.90, 0.92, 0.95),
    'mirror': (0.55, 0.56, 0.58), 'glass_bottle': (0.04, 0.12, 0.06), 'glass_green': (0.08, 0.25, 0.15),
    'whale_glow': (0.62, 0.83, 1.0),
}

# never part of the bake: transparent things and the emitters themselves
NO_BAKE = {'glass_window', 'glass_cloche', 'glass_crystal', 'glass_blue', 'ice', 'champagne', 'bulb', 'bulb_dim',
           'sconce_glass', 'lantern_glow', 'whale_glow'}
# not lightmapped (lit by the environment probe at runtime) but they cast shadows
PROBE_LIT = {'foliage', 'snow_tree', 'glass_bottle', 'mirror'}


def lin(c):
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


_EMIT = []


def make_blender_material(name, atlas):
    m = bpy.data.materials.new(f'{name}__a{atlas}')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    col = (*lin(ALBEDO[name]), 1.0)
    dif = nt.nodes.new('ShaderNodeBsdfDiffuse')
    dif.inputs['Color'].default_value = col
    last = dif.outputs[0]
    if name in ('shade', 'shade_green'):
        tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
        tr.inputs['Color'].default_value = col
        mix = nt.nodes.new('ShaderNodeMixShader')
        mix.inputs['Fac'].default_value = 0.45 if name == 'shade' else 0.2
        nt.links.new(dif.outputs[0], mix.inputs[1])
        nt.links.new(tr.outputs[0], mix.inputs[2])
        last = mix.outputs[0]
    if name == 'embers':
        em = nt.nodes.new('ShaderNodeEmission')
        em.inputs['Color'].default_value = (1.0, 0.22, 0.04, 1)
        em.inputs['Strength'].default_value = 0.0
        add = nt.nodes.new('ShaderNodeAddShader')
        nt.links.new(last, add.inputs[0])
        nt.links.new(em.outputs[0], add.inputs[1])
        last = add.outputs[0]
        _EMIT.append(('fire', em, 5.0))
    nt.links.new(last, out.inputs['Surface'])
    return m


def set_emission(group):
    for g, node, strength in _EMIT:
        node.inputs['Strength'].default_value = strength if g == group else 0.0


def set_bake_image(mat, img):
    nt = mat.node_tree
    node = nt.nodes.get('BakeTarget')
    if node is None:
        node = nt.nodes.new('ShaderNodeTexImage')
        node.name = 'BakeTarget'
    node.image = img
    for n in nt.nodes:
        n.select = False
    node.select = True
    nt.nodes.active = node


# --------------------------------------------------------------------------- GLB quantisation
# materials whose real shader needs no texture coordinates
NO_UV0 = {'gold', 'gilt', 'brass', 'brass_horn', 'silver', 'iron', 'black', 'frame_dark', 'gold_trim', 'ivory', 'door_lacquer', 'ribbon',
          'rug_edge', 'rug_fringe', 'leather_ox', 'leather_blue', 'paper', 'foil_gold', 'macaron_rose', 'macaron_pist',
          'macaron_cream', 'wax', 'rose', 'foliage', 'snow_tree', 'soot', 'jade', 'carrot', 'chocolate', 'facade_trim',
          'glass_crystal', 'glass_cloche', 'glass_blue', 'glass_bottle', 'glass_green', 'ice', 'champagne', 'bulb', 'bulb_dim',
          'sconce_glass', 'lantern_glow', 'whale_glow', 'mirror', 'button_red'}
POS_SCALE = 16.0


def quantize_glb(path):
    """Compact the exported GLB (KHR_mesh_quantization, read natively by
    three's GLTFLoader): int16 positions (node scale POS_SCALE), int8 normals,
    uint16 lightmap UVs, uint16 indices, and no UV0 where no texture is used."""
    data = open(path, 'rb').read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    js = json.loads(data[20:20 + jlen])
    blob = data[20 + jlen + 8:]
    views = js['bufferViews']
    accs = js['accessors']
    kinds = {}
    for mesh in js['meshes']:
        for prim in mesh['primitives']:
            at = prim['attributes']
            mat = js['materials'][prim['material']]['name'].split('__')[0]
            if mat in NO_UV0:
                at.pop('TEXCOORD_0', None)
            kinds[at['POSITION']] = 'p'
            kinds[at['NORMAL']] = 'n'
            if 'TEXCOORD_0' in at:
                kinds[at['TEXCOORD_0']] = 't'
            if 'TEXCOORD_1' in at:
                kinds[at['TEXCOORD_1']] = 'u'
            kinds[prim['indices']] = 'i'
    out = bytearray()
    new_views, remap, new_accs = [], {}, []
    for i, acc in enumerate(accs):
        kind = kinds.get(i)
        if kind is None:
            continue
        acc = dict(acc)
        view = views[acc['bufferView']]
        off = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        comps = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[acc['type']]
        csize = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[acc['componentType']]
        n = acc['count']
        raw = blob[off:off + n * comps * csize]
        stride = None
        if kind == 'p':
            a = np.frombuffer(raw, '<f4').reshape(n, 3)
            q = np.zeros((n, 4), '<i2')
            q[:, :3] = np.round(a / POS_SCALE * 32767)
            raw, stride = q.tobytes(), 8
            acc['componentType'], acc['normalized'] = 5122, True
            acc['min'] = (q[:, :3].min(0) / 32767).tolist()
            acc['max'] = (q[:, :3].max(0) / 32767).tolist()
        elif kind == 'n':
            a = np.frombuffer(raw, '<f4').reshape(n, 3)
            q = np.zeros((n, 4), np.int8)
            q[:, :3] = np.clip(np.round(a * 127), -127, 127)
            raw, stride = q.tobytes(), 4
            acc['componentType'], acc['normalized'] = 5120, True
        elif kind == 'u':
            a = np.frombuffer(raw, '<f4').reshape(n, 2)
            q = np.clip(np.round(a * 65535), 0, 65535).astype('<u2')
            raw, stride = q.tobytes(), 4
            acc['componentType'], acc['normalized'] = 5123, True
            acc.pop('min', None)
            acc.pop('max', None)
        elif kind == 'i' and acc['componentType'] == 5125:
            a = np.frombuffer(raw, '<u4')
            if a.max() < 65535:
                raw = a.astype('<u2').tobytes()
                acc['componentType'] = 5123
        while len(out) % 4:
            out.append(0)
        nv = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw)}
        if stride:
            nv['byteStride'] = stride
        if 'target' in view:
            nv['target'] = view['target']
        out += raw
        acc['bufferView'] = len(new_views)
        acc.pop('byteOffset', None)
        new_views.append(nv)
        remap[i] = len(new_accs)
        new_accs.append(acc)
    for mesh in js['meshes']:
        for prim in mesh['primitives']:
            prim['attributes'] = {k: remap[v] for k, v in prim['attributes'].items()}
            prim['indices'] = remap[prim['indices']]
    for node in js['nodes']:
        if 'mesh' in node:
            node['scale'] = [POS_SCALE] * 3
    js['accessors'], js['bufferViews'] = new_accs, new_views
    while len(out) % 4:
        out.append(0)
    js['buffers'] = [{'byteLength': len(out)}]
    js['extensionsUsed'] = sorted(set(js.get('extensionsUsed', []) + ['KHR_mesh_quantization']))
    js['extensionsRequired'] = sorted(set(js.get('extensionsRequired', []) + ['KHR_mesh_quantization']))
    jb = json.dumps(js, separators=(',', ':')).encode()
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(out)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A))
        f.write(jb)
        f.write(struct.pack('<II', len(out), 0x004E4942))
        f.write(out)
