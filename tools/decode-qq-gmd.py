#!/usr/bin/env python3
"""Decode QQ's TD 1.1 typed dictionaries, preserving unknown property types."""
import argparse
import json
import struct
from pathlib import Path


def decode(raw):
    if raw[:4] != b'TD\x01\x01':
        raise ValueError('Unsupported GMD signature')
    count = int.from_bytes(raw[4:6], 'little')
    pos = 6
    entries = []
    for _ in range(count):
        kind = raw[pos]
        size = int.from_bytes(raw[pos + 1:pos + 3], 'little')
        pos += 3
        key = bytes(v ^ ((255 - size) & 255) for v in raw[pos:pos + size]).decode('utf-16le')
        pos += size
        length = int.from_bytes(raw[pos:pos + 4], 'little')
        pos += 4
        encoded = raw[pos:pos + length]
        if len(encoded) != length:
            raise ValueError('Truncated property')
        pos += length
        if kind == 11:
            value = decode(encoded)
        else:
            value_bytes = bytes(v ^ ((255 - length) & 255) for v in encoded) if kind in (8, 9) else encoded
            if kind == 8:
                value = value_bytes.decode('utf-16le')
            else:
                value = {'hex': value_bytes.hex()}
                if length % 4 == 0:
                    value['ints'] = list(struct.unpack('<' + 'i' * (length // 4), value_bytes))
        entries.append({'key': key, 'type': kind, 'value': value})
    if pos != len(raw):
        raise ValueError(f'Trailing bytes: {pos}/{len(raw)}')
    return entries

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.output.exists():
        raise FileExistsError(args.output)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(decode(args.source.read_bytes()), ensure_ascii=False, indent=2) + '\n')
    print(args.output)
