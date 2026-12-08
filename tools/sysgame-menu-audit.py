#!/usr/bin/env python3
"""Read supplied PE menus and disassemble verified Minesweeper rule blocks.

Analysis dependencies: pefile and capstone. No executable is run or modified.
"""
from pathlib import Path
import hashlib
import json
import struct

import capstone
import pefile

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'sysGame'
DOCS = ROOT / 'docs'


class MenuReader:
    def __init__(self, data):
        self.data = data
        self.version, offset = struct.unpack_from('<HH', data)
        if self.version not in (0, 1):
            raise ValueError(f'Unsupported menu version {self.version}')
        self.position = 4 + offset

    def number(self, width):
        value = int.from_bytes(self.data[self.position:self.position + width], 'little')
        self.position += width
        return value

    def string(self):
        start = self.position
        while self.data[self.position:self.position + 2] != b'\0\0':
            if self.position + 2 > len(self.data):
                raise ValueError('Unterminated menu string')
            self.position += 2
        value = self.data[start:self.position].decode('utf-16le')
        self.position += 2
        return value

    def align(self):
        self.position = (self.position + 3) & ~3

    def items(self):
        result = []
        while self.position < len(self.data):
            if self.version == 0:
                flags = self.number(2)
                identifier = None if flags & 16 else self.number(2)
                entry = {'label': self.string(), 'id': identifier, 'flags': flags}
                if flags & 16:
                    entry['items'] = self.items()
            else:
                self.align()
                kind, state, identifier = self.number(4), self.number(4), self.number(4)
                flags = self.number(2)
                entry = {'label': self.string(), 'id': identifier, 'type': kind, 'state': state, 'flags': flags}
                self.align()
                if flags & 1:
                    entry['help_id'] = self.number(4)
                    entry['items'] = self.items()
            result.append(entry)
            if flags & 128:
                break
        return result


def save(path, text):
    if not path.exists() or path.read_text() != text:
        path.write_text(text)


def main():
    records = []
    for path in sorted(INPUT.rglob('*')):
        if path.suffix.lower() not in ('.exe', '.dll'):
            continue
        pe = pefile.PE(str(path))
        menus = []
        for typ in pe.DIRECTORY_ENTRY_RESOURCE.entries:
            if typ.id != 4:
                continue
            for item in typ.directory.entries:
                for language in item.directory.entries:
                    resource = language.data.struct
                    reader = MenuReader(pe.get_data(resource.OffsetToData, resource.Size))
                    menus.append({'id': str(item.name) if item.name else item.id,
                                  'language': language.id, 'version': reader.version,
                                  'items': reader.items()})
        records.append({'source': str(path.relative_to(INPUT)),
                        'bytes': path.stat().st_size,
                        'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                        'menus': menus})
    save(DOCS / 'SYSGAME_MENU_RESOURCES.json', json.dumps(records, ensure_ascii=False, indent=2) + '\n')

    path = INPUT / '扫雷.exe'
    expected = '504177279992377c3c2c435c9340b9529e8060d1f09966defb5bf425aacfae20'
    assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, 'Minesweeper binary changed: review rule block addresses'
    pe = pefile.PE(str(path))
    assert pe.FILE_HEADER.Machine == 0x14c and pe.OPTIONAL_HEADER.ImageBase == 0x1000000
    decoder = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    blocks = [
        ('Custom field bounds: height 9..24, width 9..30; mines 10..min(999,(height-1)*(width-1))', 0x10015ed, 0x100163e),
        ('GetDlgItemInt clamp helper: arguments hwnd, controlId, lower, upper', 0x1003df6, 0x1003e21),
        ('New board: random row/column, retry occupied locations, set mine bit 0x80', 0x100367a, 0x100374f),
        ('Reveal: first mine is moved to first eligible non-mine; later mine loses', 0x1003512, 0x10035b7),
        ('Win/loss: argument 1 wins, argument 0 loses; sound argument 2 wins, 3 loses', 0x100347c, 0x1003512),
        ('Timer: initial/periodic ticking uses sound argument 1', 0x1002fe0, 0x1003008),
        ('Sound routing: argument 1 -> WAV 432, argument 2 -> WAV 433, argument 3 -> WAV 434', 0x10038ed, 0x1003940),
    ]
    output = [f'Source: sysGame/扫雷.exe\nSHA-256: {expected}\nMachine: x86; ImageBase: 0x01000000\n',
              'These bounded rule blocks are actual disassembly, not recovered C/C++ source.\n',
              'Only the listed rule interpretations are asserted; this is not a complete game decompilation.\n']
    for label, start, end in blocks:
        instructions = list(decoder.disasm(pe.get_data(start - pe.OPTIONAL_HEADER.ImageBase, end - start), start))
        assert instructions and instructions[0].address == start
        assert instructions[-1].address + instructions[-1].size == end, label
        output.append(f'\n; {label}\n; VA 0x{start:08x}..0x{end:08x} (exclusive)\n')
        output.extend(f'{op.address:08x}  {op.mnemonic:8s} {op.op_str}\n' for op in instructions)
    save(DOCS / 'SYSGAME_MINES_RULES.asm.txt', ''.join(output))
    print(f'Decoded menus for {len(records)} original PE files and {len(blocks)} verified Minesweeper rule blocks.')


if __name__ == '__main__':
    main()
