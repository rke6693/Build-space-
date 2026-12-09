#!/usr/bin/env bash
# Download every source used to build Sleighline's textures and route, then run
# the build scripts. All sources are public domain (NASA, NOAA, Natural Earth)
# or OpenStreetMap-derived (ODbL, used only as a land/water mask).
#
#   tools/fetch_assets.sh /path/to/workdir
#
# Needs: curl, unzip, python3 with numpy, pillow, pyshp, tifffile, OpenEXR
# (or imageio), tzdata. Large: about 2.5 GB of downloads.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
W="${1:?work directory}"
mkdir -p "$W/raw" "$W/ne"
cd "$W"

# NASA GIBS (WMTS, EPSG:4326). gibs_fetch.py LAYER MATRIXSET LEVEL EXT OUT [TIME]
G="python3 $HERE/gibs_fetch.py"
$G BlueMarble_NextGeneration                     500m 5 jpeg raw/bmng_l5.png
$G VIIRS_CityLights_2012                         500m 5 jpeg raw/lights_l5.png
$G OSM_Land_Water_Map                            250m 5 png  raw/water_l5.png
$G MODIS_Terra_L3_Snow_Cover_Monthly_Average_Pct 2km  4 png  raw/snow_dec2025.png     2025-12-01
$G GHRSST_L4_MUR25_Sea_Ice_Concentration         2km  4 png  raw/seaice_20251224.png  2025-12-24
$G VIIRS_NOAA20_CorrectedReflectance_TrueColor   250m 4 jpeg raw/viirs_20251224.png   2025-12-24
$G VIIRS_SNPP_CorrectedReflectance_TrueColor     250m 4 jpeg raw/viirs_snpp_20251224.png 2025-12-24

# NASA Scientific Visualization Studio: Deep Star Maps 2020 (4851), CGI Moon Kit (4720)
curl -fsSLO https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/starmap_2020_8k.exr
curl -fsSLO https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_poles_4k.tif
curl -fsSLO https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/ldem_4.tif

# NOAA NCEI ETOPO1 (ice surface, grid registered)
curl -fsSL -o raw_etopo1.zip https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO1/data/ice_surface/grid_registered/georeferenced_tiff/ETOPO1_Ice_g_geotiff.zip
unzip -o raw_etopo1.zip -d raw

# Natural Earth 1:10m populated places
curl -fsSL -o ne_10m_populated_places.zip https://naciscdn.org/naturalearth/10m/cultural/ne_10m_populated_places.zip
unzip -o ne_10m_populated_places.zip -d ne

# Build (writes into ../public)
cd "$HERE/.."
python3 tools/build_route.py "$W/ne/ne_10m_populated_places.shp"
python3 tools/build_earth.py "$W/raw"
python3 tools/build_sky.py "$W"
