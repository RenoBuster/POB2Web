#!/usr/bin/env python3
"""Compares our decoders for the pictures of the passives (app/src/tree/textures.ts) with those of Pillow.

    python web/tests/textures/compare.py

Random blocks for every mode of BC7 and for BC1. Needs Pillow, and Node 23.6 or newer, which reads TypeScript.
"""
import io
import json
import random
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SIDE = 256  # pixels, so 4096 blocks each


def dds(data, dxgi, bytes_per_block):
    """A texture with one layer and one size, with the header that Pillow reads."""
    pitch = SIDE // 4 * SIDE // 4 * bytes_per_block
    header = struct.pack("<4s7I44x", b"DDS ", 124, 0x81007, SIDE, SIDE, pitch, 0, 1)
    header += struct.pack("<2I4s5I", 32, 4, b"DX10", 0, 0, 0, 0, 0) + struct.pack("<5I", 0x1000, 0, 0, 0, 0)
    return header + struct.pack("<5I", dxgi, 3, 0, 1, 0) + data


def blocks(kind, mode):
    random.seed(mode)
    count = (SIDE // 4) ** 2
    if kind == 1:
        return random.randbytes(count * 8)
    out = bytearray()
    for _ in range(count):
        block = bytearray(random.randbytes(16))
        # The mode is the number of zeros before the first one.
        block[0] = (block[0] & ~((2 << mode) - 1) & 255) | (1 << mode)
        out += block
    return bytes(out)


SCRIPT = """
import { readFileSync, writeFileSync } from "node:fs";
const { decodeIcon } = await import(process.argv[1]);
const [, , input, output, format, side] = process.argv;
writeFileSync(output, decodeIcon(new Uint8Array(readFileSync(input)), { format: Number(format), w: Number(side), h: Number(side), offset: 0 }));
"""

failed = 0
module = (HERE / "../../app/src/tree/textures.ts").resolve().as_uri()
with tempfile.TemporaryDirectory() as folder:
    for name, kind, mode, dxgi, size in [("BC1", 1, 0, 71, 8)] + [(f"BC7 mode {mode}", 7, mode, 98, 16) for mode in range(8)]:
        data = blocks(kind, mode)
        source, target = Path(folder, "in"), Path(folder, "out")
        source.write_bytes(data)
        subprocess.run(["node", "--input-type=module", "--eval", SCRIPT, module, str(source), str(target), str(kind), str(SIDE)], check=True)
        ours = target.read_bytes()
        theirs = Image.open(io.BytesIO(dds(data, dxgi, size))).convert("RGBA").tobytes()
        difference = max(abs(a - b) for a, b in zip(ours, theirs))
        fine = len(ours) == len(theirs) and difference == 0
        failed += not fine
        print(f"{'ok  ' if fine else 'FAIL'} {name}: largest difference {difference} of 255 in {SIDE * SIDE} pixels")
sys.exit(1 if failed else 0)
