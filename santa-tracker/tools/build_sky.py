#!/usr/bin/env python3
"""Sky and Moon textures from NASA Scientific Visualization Studio sources.

Stars : SVS 4851 "Deep Star Maps 2020" starmap_2020_8k.exr (Hipparcos-2,
        Tycho-2 and Gaia DR2; celestial coordinates, RA 0h at centre, RA
        increasing to the left). HDR -> filmic curve -> sRGB JPEG.
Moon  : SVS 4720 "CGI Moon Kit" lroc_color_poles_4k.tif (LRO WAC colour) and
        ldem_4.tif (LOLA elevation, km) -> colour JPEG + normal map.

Usage: python3 tools/build_sky.py SRC_DIR
"""
import sys
from pathlib import Path

import numpy as np
import OpenEXR
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
OUT = Path(__file__).resolve().parent.parent / "public" / "tex"


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def save(arr01, path, q=90):
    Image.fromarray((np.clip(arr01, 0, 1) * 255 + 0.5).astype(np.uint8)).save(
        path, quality=q, subsampling=0, optimize=True, progressive=True)
    print(path.name, Path(path).stat().st_size // 1024, "KB")


def stars(src):
    f = OpenEXR.File(str(src / "starmap_2020_8k.exr"))
    rgb = np.nan_to_num(f.parts[0].channels["RGB"].pixels.astype(np.float32), nan=0, posinf=60)
    for w in (4096,):  # 8K is ~10 MB of faint-star grain; 4K reads the same behind the globe
        a = rgb
        if w != rgb.shape[1]:
            k = rgb.shape[1] // w
            a = rgb.reshape(rgb.shape[0] // k, k, rgb.shape[1] // k, k, 3).mean((1, 3))
        a = np.maximum(a - (0.0032 if w == 8192 else 0.0016), 0)  # drop the faint unresolved floor
        mapped = 1 - np.exp(-a * 5.0)           # soft shoulder keeps star colour
        save(srgb(mapped), OUT / f"stars_{w // 1024}k.jpg", q=84)


def moon(src):
    col = Image.open(src / "lroc_color_poles_4k.tif").convert("RGB")
    col.resize((2048, 1024), Image.LANCZOS).save(OUT / "moon_2k.jpg", quality=88, subsampling=0, optimize=True)
    print("moon_2k.jpg")
    h = np.array(Image.open(src / "ldem_4.tif"), dtype=np.float32)  # km, 4 px/deg
    H, W = h.shape
    lat = (0.5 - (np.arange(H) + 0.5) / H) * np.pi
    m_per_px = 1737.4e3 * np.pi / H
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 1000 / (2 * m_per_px * np.maximum(np.cos(lat), 0.05))[:, None]
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 1000 / (2 * m_per_px)
    gy[0], gy[-1] = 0, 0
    s = 3.0
    n = np.stack([-gx * s, -gy * s, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    img = Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).resize((1024, 512), Image.LANCZOS)
    img.save(OUT / "moon_normal_1k.jpg", quality=90, subsampling=0)
    print("moon_normal_1k.jpg")


if __name__ == "__main__":
    src = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    stars(src)
    moon(src)
