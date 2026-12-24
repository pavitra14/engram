"""Reads a raw `adb exec-out screencap` on stdin and says which test colour fills more than 1% of it."""
import struct
import sys

data = sys.stdin.buffer.read()
w, h = struct.unpack("<II", data[:8])
pixels = data[len(data) - w * h * 4 :]
red = blue = total = 0
for i in range(0, len(pixels) - 4, 4 * 7):
    r, g, b = pixels[i], pixels[i + 1], pixels[i + 2]
    total += 1
    red += r > 180 and g < 80 and b < 80
    blue += b > 180 and g < 80 and r < 80
print("red" if red > total / 100 else "blue" if blue > total / 100 else "none")
