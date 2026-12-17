#!/usr/bin/env python3
"""Generate the 1024x1024 AppIcon.png with no third-party dependencies.

Design follows images/favicon.svg (cobalt blue + white mark), extended
with two simple koi shapes circling a ripple. The PNG is written by hand
(zlib + struct) so CI does not need Pillow. The icon is fully opaque and
square, as required for iOS marketing icons.
"""

import math
import struct
import sys
import zlib

SIZE = 1024


def chunk(tag, data):
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def ellipse(px, py, cx, cy, rx, ry, angle_deg):
    a = math.radians(angle_deg)
    dx, dy = px - cx, py - cy
    lx = dx * math.cos(a) + dy * math.sin(a)
    ly = -dx * math.sin(a) + dy * math.cos(a)
    return (lx / rx) ** 2 + (ly / ry) ** 2 <= 1.0


def circle(px, py, cx, cy, r):
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


def ring(px, py, cx, cy, r, width):
    d = math.hypot(px - cx, py - cy)
    return abs(d - r) <= width / 2


def pixel(x, y):
    # Cobalt-blue vertical gradient, close to the favicon's #2563eb.
    t = y / SIZE
    r = int(29 + (37 - 29) * t)
    g = int(78 + (99 - 78) * t)
    b = int(216 + (235 - 216) * t)

    # Soft pond ripples.
    for radius, width in ((330, 14), (420, 10)):
        if ring(x, y, 512, 512, radius, width):
            r, g, b = 147, 197, 253

    # Orange koi (upper right) with a tail fin.
    if ellipse(x, y, 560, 330, 250, 105, -35) or ellipse(x, y, 345, 475, 120, 55, -35):
        r, g, b = 249, 115, 22
    # White koi (lower left), mirrored.
    if ellipse(x, y, 464, 694, 250, 105, -35) or ellipse(x, y, 679, 549, 120, 55, -35):
        r, g, b = 255, 255, 255
    # Orange patch on the white koi.
    if ellipse(x, y, 520, 670, 90, 55, -35):
        r, g, b = 249, 115, 22

    # Eyes.
    if circle(x, y, 710, 240, 26) or circle(x, y, 314, 784, 26):
        r, g, b = 30, 41, 59

    return r, g, b


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else "AppIcon.png"
    raw = bytearray()
    for y in range(SIZE):
        raw.append(0)  # filter type: none
        for x in range(SIZE):
            raw.extend(pixel(x, y))
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )
    with open(out_path, "wb") as fh:
        fh.write(png)
    print(f"wrote {out_path} ({len(png)} bytes)")


if __name__ == "__main__":
    main()
