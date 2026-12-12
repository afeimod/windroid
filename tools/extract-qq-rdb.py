#!/usr/bin/env python3
"""Read-only extraction of QQ2009 RDB resources; never loads executable code."""
import argparse
import hashlib
import json
import struct
from pathlib import Path, PurePosixPath


def extract(source: Path, output: Path):
    raw = source.read_bytes()
    if raw[:16] != b'531E98204F8542F0':
        raise ValueError(f'Unsupported RDB signature: {source}')
    count, = struct.unpack_from('<I', raw, 16)
    index_size, = struct.unpack_from('<Q', raw, 28)
    if count > 100000 or 36 + index_size > len(raw):
        raise ValueError('Invalid index boundary')
    position, entries = 36, []
    for _ in range(count):
        start = position
        while position + 2 <= 36 + index_size and raw[position:position + 2] != b'\0\0':
            position += 2
        name = raw[start:position].decode('utf-16le').replace('\\', '/')
        offset, size = struct.unpack_from('<QQ', raw, position + 2)
        position += 18
        path = PurePosixPath(name)
        if path.is_absolute() or any(part in ('..', '.') for part in path.parts) or ':' in name:
            raise ValueError(f'Unsafe resource name: {name}')
        entries.append((name, offset, size))
    if position != 36 + index_size:
        raise ValueError('Index size mismatch')
    manifest = []
    root = output.resolve()
    for name, offset, size in entries:
        start, end = position + offset, position + offset + size
        if start < position or end > len(raw):
            raise ValueError(f'Invalid payload boundary: {name}')
        target = root.joinpath(name)
        if not target.resolve().is_relative_to(root):
            raise ValueError('Extraction escapes output root')
        if target.exists():
            raise FileExistsError(f'Refusing overwrite: {target}')
        target.parent.mkdir(parents=True, exist_ok=True)
        content = raw[start:end]
        target.write_bytes(content)
        manifest.append({'name': name, 'offset': offset, 'size': size, 'sha256': hashlib.sha256(content).hexdigest()})
    record = {'source': str(source), 'sha256': hashlib.sha256(raw).hexdigest(), 'count': count, 'index_end': position, 'entries': manifest}
    (root / '_rdb_manifest.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    print(f'{source}: {count} resources -> {root}')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    extract(args.source, args.output)
