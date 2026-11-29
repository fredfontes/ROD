#!/usr/bin/env python3
"""Downscale embedded GLB textures so the shipped car models stay light.

The generated source GLBs carry 4096² textures (~8-10 MB each). For the web we keep
the geometry untouched and rebuild the binary chunk with 1024² textures: opaque
images become JPEG, images with alpha stay PNG.

Usage: python3 scripts/optimize-glb.py <in.glb> <out.glb> [--size 1024]
"""
from __future__ import annotations

import io
import json
import struct
import sys

from PIL import Image

JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def read_glb(path: str) -> tuple[dict, bytes]:
    data = open(path, 'rb').read()
    magic, version, _length = struct.unpack('<III', data[:12])
    if magic != 0x46546C67 or version != 2:
        raise SystemExit(f'{path}: not a glTF 2.0 binary')
    off, js, binary = 12, None, b''
    while off < len(data):
        clen, ctype = struct.unpack('<II', data[off:off + 8])
        chunk = data[off + 8:off + 8 + clen]
        if ctype == JSON_CHUNK:
            js = json.loads(chunk)
        elif ctype == BIN_CHUNK:
            binary = chunk
        off += 8 + clen
    if js is None:
        raise SystemExit(f'{path}: missing JSON chunk')
    return js, binary


def shrink(blob: bytes, size: int) -> tuple[bytes, str]:
    img = Image.open(io.BytesIO(blob))
    has_alpha = img.mode in ('RGBA', 'LA') or (img.mode == 'P' and 'transparency' in img.info)
    if img.mode not in ('RGB', 'RGBA'):
        img = img.convert('RGBA' if has_alpha else 'RGB')
    if max(img.size) > size:
        img = img.resize((size, size), Image.LANCZOS)
    out = io.BytesIO()
    if has_alpha:
        img.save(out, format='PNG', optimize=True)
        return out.getvalue(), 'image/png'
    img.convert('RGB').save(out, format='JPEG', quality=86, optimize=True, progressive=True)
    return out.getvalue(), 'image/jpeg'


def pad4(blob: bytes, fill: bytes) -> bytes:
    rem = (-len(blob)) % 4
    return blob + fill * rem


def build(js: dict, binary: bytes, size: int) -> bytes:
    views = js.get('bufferViews', [])
    replaced: dict[int, tuple[bytes, str]] = {}
    for image in js.get('images', []):
        idx = image.get('bufferView')
        if idx is None:
            continue  # external or data-URI texture, leave alone
        bv = views[idx]
        start = bv.get('byteOffset', 0)
        blob = binary[start:start + bv['byteLength']]
        new_blob, mime = shrink(blob, size)
        replaced[idx] = (new_blob, mime)
        image['mimeType'] = mime

    out = bytearray()
    for i, bv in enumerate(views):
        if i in replaced:
            blob = replaced[i][0]
        else:
            start = bv.get('byteOffset', 0)
            blob = binary[start:start + bv['byteLength']]
        bv['byteOffset'] = len(out)
        bv['byteLength'] = len(blob)
        out += blob
        out += b'\x00' * ((-len(out)) % 4)
    if js.get('buffers'):
        js['buffers'][0]['byteLength'] = len(out)

    json_bytes = pad4(json.dumps(js, separators=(',', ':')).encode('utf-8'), b' ')
    bin_bytes = pad4(bytes(out), b'\x00')
    total = 12 + 8 + len(json_bytes) + (8 + len(bin_bytes) if bin_bytes else 0)
    glb = bytearray()
    glb += struct.pack('<III', 0x46546C67, 2, total)
    glb += struct.pack('<II', len(json_bytes), JSON_CHUNK) + json_bytes
    if bin_bytes:
        glb += struct.pack('<II', len(bin_bytes), BIN_CHUNK) + bin_bytes
    return bytes(glb)


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    size = 1024
    for a in sys.argv[1:]:
        if a.startswith('--size'):
            size = int(a.split('=', 1)[1]) if '=' in a else size
    if len(args) < 2:
        raise SystemExit(__doc__)
    src, dst = args[0], args[1]
    js, binary = read_glb(src)
    glb = build(js, binary, size)
    open(dst, 'wb').write(glb)
    print(f'{src} -> {dst}: {len(glb) / 1e6:.2f} MB (textures {size}px)')


if __name__ == '__main__':
    main()
