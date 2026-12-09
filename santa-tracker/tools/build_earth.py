#!/usr/bin/env python3
"""Christmas Eve Earth textures from NASA / NOAA public-domain data.

Sources (fetched with tools/gibs_fetch.py and tools/fetch_assets.sh):
  bmng_l5.png          NASA Blue Marble: Next Generation, 500 m (GIBS)
  snow_dec2025.png     MODIS Terra monthly snow cover, December 2025 (GIBS)
  seaice_20251224.png  GHRSST MUR 0.25 deg sea-ice concentration, 24 Dec 2025 (GIBS)
  lights_l5.png        Suomi NPP VIIRS City Lights 2012 (GIBS)
  water_l5.png         OSM land/water map, 250 m (GIBS)
  ETOPO1_Ice_g_geotiff.tif  NOAA ETOPO1 ice-surface relief, 1 arc-minute
  viirs_20251224.png   NOAA-20 VIIRS true colour, 24 Dec 2025 (GIBS) -> clouds

Outputs in public/tex:
  earth_day_{8k,4k}.jpg     colour, with December snow and Christmas Eve sea ice
  earth_night_{8k,4k}.jpg   city-light radiance (sqrt-encoded grey)
  earth_normal_4k.jpg       terrain normals (tangent space, x east, y north)
  earth_mask_4k.jpg         R: open water (ocean glint), G: snow/ice, B: land height
  clouds_{8k,4k}.jpg        cloud opacity (grey)

Usage: python3 tools/build_earth.py RAW_DIR
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
OUT = Path(__file__).resolve().parent.parent / "public" / "tex"
CMAPS = Path(__file__).resolve().parent / "colormaps"
W8, H8 = 8192, 4096
W4, H4 = 4096, 2048


def save_rgb(a, name, q=90, sub=0):
    Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)).save(
        OUT / name, quality=q, subsampling=sub, optimize=True, progressive=True)
    print(f"  {name}: {(OUT / name).stat().st_size // 1024} KB", flush=True)


def resized(img, w, h, f=Image.LANCZOS):
    return np.asarray(img.resize((w, h), f), dtype=np.float32) / 255.0


def lat_grid(h):
    return (0.5 - (np.arange(h) + 0.5) / h) * 180.0


def colormap_lookup(xml_path, rgba):
    """Invert a GIBS palette: exact RGB -> numeric value (NaN if no value)."""
    lut = {}
    for ent in re.findall(r"<ColorMapEntry[^>]*>", Path(xml_path).read_text()):
        rgb = re.search(r'rgb="(\d+),(\d+),(\d+)"', ent)
        val = re.search(r'value="\[([\d.]+)', ent)
        if rgb and val:
            r, g, b = map(int, rgb.groups())
            lut[(r << 16) | (g << 8) | b] = float(val.group(1))
    key = (rgba[..., 0].astype(np.int64) << 16) | (rgba[..., 1].astype(np.int64) << 8) | rgba[..., 2]
    keys = np.array(list(lut.keys()))
    vals = np.array(list(lut.values()), dtype=np.float32)
    order = np.argsort(keys)
    keys, vals = keys[order], vals[order]
    idx = np.clip(np.searchsorted(keys, key), 0, len(keys) - 1)
    out = np.where(keys[idx] == key, vals[idx], np.nan).astype(np.float32)
    out[rgba[..., 3] == 0] = np.nan
    return out


def srgb_to_lin(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def main(raw):
    raw = Path(raw)
    OUT.mkdir(parents=True, exist_ok=True)

    print("water mask")
    wm = resized(Image.open(raw / "water_l5.png").convert("L"), W8, H8, Image.BOX)
    water = np.clip((wm - 75 / 255) / ((128 - 75) / 255), 0, 1)  # 1 = water
    land = 1 - water

    print("snow (December 2025 monthly mean)")
    snow_img = Image.open(raw / "snow_dec2025.png").convert("RGBA").resize((W8, H8), Image.NEAREST)
    snow = colormap_lookup(CMAPS / "MODIS_NDSI_Snow_Cover.xml", np.asarray(snow_img)) / 100.0
    lat = lat_grid(H8)[:, None]
    valid = ~np.isnan(snow)
    # Polar night: MODIS sees nothing up there in December. Land north of the
    # last valid row in each column is snow covered at Christmas.
    north_edge = np.argmax(valid, axis=0)  # first valid row from the top
    rows = np.arange(H8)[:, None]
    polar = (rows < north_edge[None, :]) & (lat > 45)
    snow = np.where(valid, snow, 0.0)
    # Low-sun retrievals near the polar-night edge under-count snow: ramp in a
    # climatological floor from 54N to 63N so there is no seam.
    ramp = np.clip((lat - 50) / 10, 0, 1)
    snow = np.maximum(snow, np.where(polar, 1.0, ramp)) * land
    snow = np.asarray(Image.fromarray((snow * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)),
                      dtype=np.float32) / 255

    print("sea ice (24 Dec 2025)")
    ice_img = Image.open(raw / "seaice_20251224.png").convert("RGBA").resize((W8, H8), Image.NEAREST)
    ice = colormap_lookup(CMAPS / "GHRSST_Sea_Ice_Concentration.xml", np.asarray(ice_img)) / 100.0
    ice = np.nan_to_num(ice, nan=0.0)
    ice = np.asarray(Image.fromarray((ice * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.0)),
                     dtype=np.float32) / 255 * water

    print("day colour")
    day = srgb_to_lin(resized(Image.open(raw / "bmng_l5.png").convert("RGB"), W8, H8))
    lum = day @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # snow keeps a little of the ground texture (forest canopy shows through)
    veg = (land > 0.5) & (lum < 0.2) & (np.abs(lat) > 40) & (np.abs(lat) < 70)
    tex = np.clip(lum / (np.median(lum[veg]) + 1e-4), 0.25, 1.8)
    # dark (forested) ground keeps its canopy: snow sits under the trees
    canopy = np.clip(1.1 - 0.8 * tex, 0, 1) * np.clip((lat - 40) / 15, 0, 1) * (lat < 72)
    snow = snow * (1 - 0.55 * canopy)
    snow_col = np.array([0.80, 0.84, 0.90], np.float32) * np.clip(0.55 + 0.3 * tex[..., None], 0.6, 1.0)
    s = (np.clip(snow, 0, 1) ** 0.85 * 0.94)[..., None]
    day = day * (1 - s) + snow_col * s
    ice_col = np.array([0.74, 0.80, 0.88], np.float32)
    i = (np.clip(ice, 0, 1) ** 1.3 * 0.9)[..., None]
    day = day * (1 - i) + ice_col * i
    day_srgb = lin_to_srgb(day)
    save_rgb(day_srgb, "earth_day_8k.jpg", q=88)
    Image.open(OUT / "earth_day_8k.jpg").resize((W4, H4), Image.LANCZOS).save(
        OUT / "earth_day_4k.jpg", quality=90, subsampling=0, optimize=True, progressive=True)
    print("  earth_day_4k.jpg")
    del day, day_srgb, lum, tex

    print("night lights")
    li = np.asarray(Image.open(raw / "lights_l5.png").convert("RGB"), dtype=np.float32)
    r, b = li[..., 0], li[..., 2]
    L = np.clip((r - 0.55 * b - 4) / 172.0, 0, 1)   # warm excess over the blue night ground
    del li, r, b
    Limg = Image.fromarray((L * 65535).astype(np.uint16).astype(np.int32), mode="I")
    for w, h, name in ((W8, H8, "earth_night_8k.jpg"), (W4, H4, "earth_night_4k.jpg")):
        a = np.asarray(Limg.resize((w, h), Image.BOX), dtype=np.float32) / 65535
        g = np.sqrt(np.clip(a * 1.6, 0, 1))
        Image.fromarray((g * 255 + 0.5).astype(np.uint8), "L").save(OUT / name, quality=90, optimize=True)
        print(f"  {name}: {(OUT / name).stat().st_size // 1024} KB")
    del L, Limg

    print("relief")
    et = Image.open(raw / "ETOPO1_Ice_g_geotiff.tif")
    et = et.crop((0, 0, et.size[0] - 1, et.size[1]))  # drop duplicated 180 deg column
    hgt = np.asarray(et.resize((W4, H4), Image.BOX), dtype=np.float32)  # metres
    land4 = resized(Image.fromarray((land * 255).astype(np.uint8)), W4, H4, Image.BOX)
    hgt = np.where(land4 > 0.5, np.maximum(hgt, 0), 0)
    lat4 = np.radians(lat_grid(H4))[:, None]
    m_px = 6371e3 * np.pi / H4
    gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) / (2 * m_px * np.maximum(np.cos(lat4), 0.08))
    gy = (np.roll(hgt, 1, 0) - np.roll(hgt, -1, 0)) / (2 * m_px)
    gy[0], gy[-1] = 0, 0
    k = 9.0  # exaggeration baked in; the shader can scale further
    n = np.stack([-gx * k, -gy * k, np.ones_like(hgt)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    save_rgb(n * 0.5 + 0.5, "earth_normal_4k.jpg", q=92)

    print("mask")
    w4 = resized(Image.fromarray((water * (1 - ice) * 255).astype(np.uint8)), W4, H4, Image.BOX)
    sn4 = resized(Image.fromarray((np.clip(snow + ice, 0, 1) * 255).astype(np.uint8)), W4, H4, Image.BOX)
    h4 = np.clip(hgt / 6000.0, 0, 1) ** 0.5
    save_rgb(np.stack([w4, sn4, h4], -1), "earth_mask_4k.jpg", q=92)

    clouds = raw / "viirs_20251224.png"
    if clouds.exists():
        print("clouds")
        build_clouds(clouds, raw)


def wavy(w, amp_deg, seed):
    """Smooth periodic wobble (degrees) along longitude, to keep blend lines
    from following a parallel."""
    rng = np.random.default_rng(seed)
    x = np.arange(w) / w * 2 * np.pi
    y = sum(rng.uniform(0.4, 1) / k * np.sin(k * x + rng.uniform(0, 6.3)) for k in (2, 3, 5, 8, 13, 21))
    return (y / np.abs(y).max() * amp_deg).astype(np.float32)


def blotch(h, w, sigma, seed):
    """Smooth random field in [0, 1] (uniform by rank), cloud-sized blobs, used
    to switch between two cloud sources along an organic edge instead of a
    linear cross-fade, which would leave smooth grey gradients."""
    rng = np.random.default_rng(seed)
    f = rng.random((h, w), dtype=np.float32)
    f = np.asarray(Image.fromarray((f * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(sigma)), dtype=np.float32)
    order = np.argsort(f, axis=None)
    r = np.empty(f.size, dtype=np.float32)
    r[order] = np.linspace(0, 1, f.size, dtype=np.float32)
    return r.reshape(h, w)


def switch(weight, noise, soft=0.06):
    return np.clip((weight - noise) / soft * 0.5 + 0.5, 0, 1)


def polar_fill(c, edge_lat):
    """VIIRS sees nothing in the December polar night, north of about 57N.
    Fill that gap with real cloud texture borrowed from the Southern Ocean storm
    belt (40-64S, at true scale so features stay round), thinned toward typical
    winter Arctic cover. A mirrored second copy is cross-faded in near 67N, the
    blend lines wander in latitude, and the result relaxes to the row mean at
    the pole so it does not pinch. It is a visual stand-in, not an observation
    of the Arctic."""
    h, w = c.shape
    deg = h / 180
    lat = 90 - (np.arange(h) + 0.5) * 180 / h
    rows = np.where(lat > edge_lat - 12)[0]
    L = lat[rows][:, None] + wavy(w, 2.5, 1)[None, :]  # warped latitude
    cols = np.arange(w)[None, :]
    thin = lambda x: np.clip((x - 0.3) / 0.7, 0, 1) ** 1.4

    def take(src_lat, mirror):
        r = np.clip(((90 - src_lat) * deg).astype(int), 0, h - 1)
        img = c[:, ::-1] if mirror else c
        return thin(img[r, np.broadcast_to(cols, r.shape)])

    a = take(-40 - np.clip(L - (edge_lat - 12), 0, 24), False)
    b = take(-40 - np.clip(L - 64, 0, 24), True)
    x = np.clip((L - 64 - wavy(w, 2.0, 2)) / 6, 0, 1)
    x = switch(x, blotch(len(rows), w, 10, 4))
    band = a * (1 - x) + b * x
    pole = np.clip((lat[rows] - 82) / 8, 0, 1)[:, None] ** 1.5
    band = band * (1 - pole) + band.mean(1, keepdims=True) * pole
    out = np.zeros_like(c)
    out[rows] = band
    return out


def build_clouds(path, raw):
    """Clouds = what is brighter and whiter on a real day (24 Dec 2025) than the
    cloud-free Blue Marble reference carrying this December's snow. NOAA-20 and
    Suomi NPP pass ~50 min apart, so their sun-glint strips do not overlap:
    the per-pixel minimum keeps clouds and drops glint."""
    ref = np.asarray(Image.open(OUT / "earth_day_8k.jpg").convert("RGB"), dtype=np.float32) / 255
    lr = ref.mean(-1)
    del ref

    def estimate(p):
        v = np.asarray(Image.open(p).convert("RGB").resize((W8, H8), Image.BOX), dtype=np.float32) / 255
        ok = v.max(-1) > 0.02
        sat = v.max(-1) - v.min(-1)
        c = np.clip((v.mean(-1) - lr - 0.10) / 0.6, 0, 1) * np.clip(1.25 - sat * 3.2, 0, 1)
        return np.where(ok, c, np.nan)

    est = [estimate(path)]
    snpp = raw / "viirs_snpp_20251224.png"
    if snpp.exists():
        est.append(estimate(snpp))
    st = np.stack(est)
    c = np.nanmin(st, 0) if len(est) > 1 else st[0]
    valid = ~np.isnan(c)
    c = np.nan_to_num(c, nan=0.0)
    c = np.clip(c * 1.2, 0, 1) ** 1.1
    # feather the edge of the polar-night gap, a little inside the data so the
    # low-sun rim (bright, side-lit cloud edges) is dropped
    vm = Image.fromarray((valid * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(24))
    fade = np.clip((np.asarray(vm, dtype=np.float32) / 255 - 0.8) * 5.0, 0, 1)
    # the gap edge is close to a parallel; within ~8 degrees of it the sun is too
    # low for a reliable estimate, so ramp from fill to data 6-11 degrees south of it
    frac = valid[: H8 // 2].mean(1)
    edge_row = int(np.argmax(frac > 0.9))
    edge_lat = 90 - edge_row * 180 / H8
    lat = 90 - (np.arange(H8, dtype=np.float32)[:, None] + 0.5) * 180 / H8
    fade = fade * np.clip(((edge_lat - 6) - lat - wavy(W8, 2.0, 3)[None, :]) / 5, 0, 1)
    print(f"  polar-night edge at {edge_lat:.1f}N")
    top = int((90 - (edge_lat - 14)) * H8 / 180)  # rows that hold any blend
    fade[:top] = switch(fade[:top], blotch(top, W8, 10, 5))
    c = c * fade + polar_fill(c, edge_lat) * (1 - fade)
    img = Image.fromarray((c * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(0.7))
    img.save(OUT / "clouds_8k.jpg", quality=84, optimize=True)
    img.resize((W4, H4), Image.LANCZOS).save(OUT / "clouds_4k.jpg", quality=86, optimize=True)
    print("  clouds_8k.jpg / clouds_4k.jpg", (OUT / "clouds_8k.jpg").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(sys.argv[1])
