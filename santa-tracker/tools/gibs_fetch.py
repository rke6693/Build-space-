#!/usr/bin/env python3
"""Assemble a seamless equirectangular image from a NASA GIBS WMTS layer.

GIBS (Global Imagery Browse Services) serves NASA imagery as public tiles in
EPSG:4326. Level n of the 250m/500m/1km/2km matrix sets has a pixel size of
0.5625 / 2**n degrees with the origin at (-180, 90).

Usage:
  python3 tools/gibs_fetch.py LAYER MATRIXSET LEVEL EXT OUT.png [TIME]
Example:
  python3 tools/gibs_fetch.py BlueMarble_NextGeneration 500m 5 jpeg bmng_l5.png
"""
import io
import math
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
BASE = "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best"


def fetch(url, tries=5):
    for k in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001 - retry any transient failure
            if k == tries - 1:
                raise RuntimeError(f"{url}: {e}") from e
            time.sleep(1.5 * (k + 1))


def assemble(layer, tms, level, ext, time_="default", mode="RGB"):
    px_deg = 0.5625 / 2 ** level
    width = round(360 / px_deg)
    height = round(180 / px_deg)
    cols = math.ceil(width / 512)
    rows = math.ceil(height / 512)
    canvas = Image.new(mode, (cols * 512, rows * 512))
    jobs = [(r, c) for r in range(rows) for c in range(cols)]

    def get(rc):
        r, c = rc
        url = f"{BASE}/{layer}/default/{time_}/{tms}/{level}/{r}/{c}.{ext}"
        im = Image.open(io.BytesIO(fetch(url)))
        if mode == "RGB":
            im = im.convert("RGB")
        elif mode == "P":
            im = im if im.mode == "P" else im.convert("P")
        else:
            im = im.convert(mode)
        return r, c, im

    done = 0
    with ThreadPoolExecutor(8) as ex:
        for r, c, im in ex.map(get, jobs):
            if mode == "P" and done == 0:
                canvas.putpalette(im.getpalette())
            canvas.paste(im, (c * 512, r * 512))
            done += 1
            if done % 50 == 0:
                print(f"  {layer}: {done}/{len(jobs)} tiles", flush=True)
    return canvas.crop((0, 0, width, height))


if __name__ == "__main__":
    layer, tms, level, ext, out = sys.argv[1:6]
    t = sys.argv[6] if len(sys.argv) > 6 else "default"
    mode = "P" if ext == "png" and len(sys.argv) > 7 and sys.argv[7] == "P" else ("RGBA" if ext == "png" else "RGB")
    img = assemble(layer, tms, int(level), ext, t, mode)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    img.save(out)
    print(out, img.size, img.mode)
