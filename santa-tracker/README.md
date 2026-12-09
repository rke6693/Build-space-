# Sleighline: a photorealistic Santa tracker

Follow Santa's sleigh across a photoreal Earth on Christmas Eve. The globe is built
from real NASA and NOAA data, processed into custom textures for 24 December. A
3D sleigh and nine reindeer fly a 7,342-stop route that reaches every time zone
near local midnight.

- **Live tracking** from 08:30 UTC on 24 December. Before then the tracker shows a
  countdown and a full preview of the flight. A timeline lets you scrub, replay or
  speed up to 600×.
- **Your stop**: it guesses your town from your time zone, or you can search 7,342
  places. It shows when Santa arrives in local time and in yours, and "Watch Santa
  arrive" flies the camera there.
- **Cameras**: Follow (a chase camera behind the team), Cinematic (a slow orbit) and
  Globe. **Director mode** cuts between them by itself when you leave the view alone.
- **Windows you control**: every window (Now, Your stop, Up next, Journey, Live map
  and the timeline) has a minimise button. Minimised windows wait in a dock above the
  timeline as chips that keep showing a live value; the timeline folds into a slim
  bar. **Consolidated** layout folds every window into one tabbed window (phones
  always use it). **Immersive view** hides everything but the picture, with an
  optional large caption; the way back appears when you move the pointer or tap.
- **Live map**: the same NASA imagery on a 2D map with the real day/night line, the
  meridian where it is midnight, the points beneath the Sun and Moon, the route flown
  so far, Santa and your stop. Click anywhere to swing the globe camera there.
- **Journey**: progress through the night, countries visited (with flags), gifts a
  second, the sleigh's heading, the Sun's altitude at the sleigh, and the most recent
  deliveries.
- **Alerts**: a notice and a chime 30, 10 and 1 minutes before Santa reaches your
  stop and when he arrives, plus milestones (takeoff, every 500 million gifts, the
  last stop, landing). "Copy" puts your stop's arrival time on the clipboard.
- **Aurora**: curtains of oxygen green with a faint red-violet crown around both
  geomagnetic poles (IGRF 2025). The ovals sit further from the pole on the night
  side, only glow over dark ground, and fill with a soft glow when seen from orbit.
- **Sound** (opt-in): synthesised sleigh bells and wind that follow the sleigh's
  speed, and a music box that plays three traditional carols, with a volume control.
- **Settings**: layers (route, stops, labels, stardust, clouds, aurora, airglow),
  picture quality (adaptive, sharpest, battery saver at about 30 fps), units, alerts
  and layout. Everything is remembered on the device.
- **Keyboard**: Space play/pause, ←/→ five minutes (Shift: an hour), 1/2/3 cameras,
  L live, I immersive, M minimise or restore all, C consolidate, B bells, J carols,
  F full screen, S settings, ? the full list, Esc to close or leave immersive view.
- Works on desktop and phones. The single-column layout keeps Santa in view below
  the open window. Respects reduced-motion settings.

## What makes it look real

| Layer | Source | Processing (`tools/`) |
|---|---|---|
| Surface colour | NASA Blue Marble Next Generation (GIBS, 500 m) | Linear-light recolour with the real **December 2025 MODIS snow cover**, a canopy-aware snow tint (forests stay dark under snow) and the **sea ice measured on 24 Dec 2025** (GHRSST MUR) |
| Water mask | OpenStreetMap land/water (GIBS) | Ocean specular mask |
| Clouds | **NOAA-20 and Suomi NPP VIIRS true colour, 24 Dec 2025** | Cloud opacity = brighter and whiter than the cloud-free reference. The per-pixel minimum of the two satellites removes sun-glint strips. North of 56.6°N (no daylight picture) a stand-in made from real Southern Ocean cloud texture is blended in along a noisy edge |
| City lights | Suomi NPP VIIRS 2012 night-light composite | Light-only extraction, stored perceptually |
| Relief | NOAA ETOPO1 (ice surface) | Normal map, 9× exaggeration |
| Stars | NASA SVS Deep Star Maps 2020 (Hipparcos, Tycho-2, Gaia) | HDR to display: tone-mapped and black-levelled |
| Moon | NASA SVS CGI Moon Kit (LRO colour and LOLA elevation) | Colour map plus a normal map from elevation |
| Route | Natural Earth 1:10m populated places | Grouped by the UTC offset each place uses on 24 Dec (IANA tz). Each group is flown around its midnight, in a nearest-neighbour + 2-opt tour |

The renderer (three.js, custom GLSL) does the following:

- **Earth**: day and night blend through a real solar terminator. The sun colour comes
  from air mass (Kasten–Young), with a GGX ocean glint and Fresnel sky reflection.
  Clouds cast shadows along the sun ray. Moonlight is set from the true lunar phase
  (Christmas Eve 2026 is a full Moon). City lights are dimmed under clouds, and the
  maps use per-pixel spherical UVs so nothing pinches at the poles.
- **Atmosphere**: ray-marched single scattering, Rayleigh and Mie, with the planet's
  shadow, plus the green 95 km oxygen **airglow** on the night limb.
- **Aurora**: vertex-shader curtains 100–320 km high, built on the geomagnetic poles
  and shaped by the Sun's direction. Ray detail fades to its mean where it would
  alias, so the curtains stay clean from orbit.
- **Sky**: the Sun, Moon and stars are placed from a low-precision ephemeris and
  sidereal time for the exact moment shown.
- **Sleigh and team**: physically based materials (clearcoat lacquer, gold, velvet,
  fur sheen). There is a lantern, and Rudolph's nose is a real light. Reindeer
  gallop, and a stardust ribbon and sparkles trail behind. The team is drawn far
  larger than life so it reads against a whole planet.
- **Post-processing**: HDR, ACES tone mapping and selective bloom. Pixel ratio adapts
  to the frame rate, and 8K day, night and cloud maps load on desktops that support
  them.

## Run

```sh
npm install
npm run build        # bundles src/ into public/app.js
npm run serve        # http://localhost:8080
```

`public/` is the whole site: `index.html`, `app.js`, `data/route.json` and `tex/`.

## Rebuild the assets

```sh
pip install numpy pillow pyshp tifffile OpenEXR tzdata
tools/fetch_assets.sh /path/to/workdir   # ~2.5 GB of downloads, then builds into public/
```

## Credits

- NASA Earth Observatory / Blue Marble Next Generation; NASA GIBS (EOSDIS).
- NOAA-20 and Suomi NPP VIIRS (NASA/NOAA); MODIS (NASA); GHRSST MUR (NASA JPL).
- NASA Scientific Visualization Studio: Deep Star Maps 2020, CGI Moon Kit.
- NOAA NCEI ETOPO1.
- Natural Earth.
- OpenStreetMap contributors (land/water mask, ODbL).
- three.js (MIT).

NASA and NOAA imagery is in the public domain. NASA, NOAA and NORAD are not
affiliated with this project.

Gift counts are estimates: about two billion gifts shared across the stops in
proportion to population.
