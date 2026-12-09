// Live 2D map: the same NASA day and night imagery on an equirectangular
// canvas, a true day/night terminator, the route flown so far, Santa, your
// stop, the sub-solar and sub-lunar points and the line of local midnight.
// Click or tap to point the globe camera at any spot.

const W = 640;
const H = 320;
const MW = 160; // terminator mask resolution
const MH = 80;

const lonOf = (v) => Math.atan2(-v[2], v[0]) * 180 / Math.PI;
const latOf = (v) => Math.asin(Math.max(-1, Math.min(1, v[1]))) * 180 / Math.PI;
const px = (lon) => ((lon + 180) / 360) * W;
const py = (lat) => ((90 - lat) / 180) * H;

function drawTexImage(ctx, tex, w, h) {
  // textures decoded with imageOrientation 'flipY' are stored upside down
  const img = tex.image;
  ctx.save();
  if (tex.flipY === false) {
    ctx.translate(0, h);
    ctx.scale(1, -1);
  }
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}

export function createMiniMap({ canvas, route, tex, onPick }) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // day layer
  const dayC = mk(W, H);
  drawTexImage(dayC.getContext('2d'), tex.day, W, H);
  // night layer: moonlit ground plus warm city lights
  const nightC = mk(W, H);
  {
    const nctx = nightC.getContext('2d');
    nctx.drawImage(dayC, 0, 0);
    const d = nctx.getImageData(0, 0, W, H);
    const lc = mk(W, H);
    const lctx = lc.getContext('2d');
    drawTexImage(lctx, tex.night, W, H);
    const L = lctx.getImageData(0, 0, W, H).data;
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const l = (L[i] / 255) ** 2;
      p[i] = Math.min(255, p[i] * 0.09 + 4 + 255 * l * 1.1);
      p[i + 1] = Math.min(255, p[i + 1] * 0.1 + 7 + 190 * l * 1.1);
      p[i + 2] = Math.min(255, p[i + 2] * 0.16 + 16 + 110 * l * 1.1);
    }
    nctx.putImageData(d, 0, 0);
  }
  const maskC = mk(MW, MH);
  const mctx = maskC.getContext('2d');
  const maskData = mctx.createImageData(MW, MH);
  const comp = mk(W, H);
  const cctx = comp.getContext('2d');
  const shade = mk(W, H);
  const sctx = shade.getContext('2d');

  // projected stops, with antimeridian breaks precomputed
  const X = new Float32Array(route.n);
  const Y = new Float32Array(route.n);
  const brk = new Uint8Array(route.n);
  for (let i = 0; i < route.n; i++) {
    X[i] = px(route.lon[i]);
    Y[i] = py(route.lat[i]);
    brk[i] = i > 0 && Math.abs(route.lon[i] - route.lon[i - 1]) > 180 ? 1 : 0;
  }

  let lastMask = -1e9;
  function updateShade(sunDir) {
    // cosine of the sun's zenith angle per cell -> night opacity
    const d = maskData.data;
    for (let j = 0; j < MH; j++) {
      const lat = (90 - ((j + 0.5) / MH) * 180) * Math.PI / 180;
      const cl = Math.cos(lat);
      const sl = Math.sin(lat);
      for (let i = 0; i < MW; i++) {
        const lon = (((i + 0.5) / MW) * 360 - 180) * Math.PI / 180;
        const mu = cl * Math.cos(lon) * sunDir.x + sl * sunDir.y - cl * Math.sin(lon) * sunDir.z;
        const night = Math.min(1, Math.max(0, (0.06 - mu) / 0.16));
        const k = (j * MW + i) * 4;
        d[k] = d[k + 1] = d[k + 2] = 0;
        d[k + 3] = night * 255;
      }
    }
    mctx.putImageData(maskData, 0, 0);
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, W, H);
    sctx.drawImage(nightC, 0, 0);
    sctx.globalCompositeOperation = 'destination-in';
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(maskC, 0, 0, W, H);
  }

  function marker(x, y, r, fill, stroke) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }

  /**
   * info: { sunDir, moonDir, santa:[x,y,z], i (last stop index), phase, mine,
   *         s (sim seconds, paces the terminator), t (real seconds, for the pulse), force }
   */
  function draw(info) {
    if (!canvas.offsetParent) return; // hidden: skip the work
    if (info.force || Math.abs(info.s - lastMask) > 90) {
      updateShade(info.sunDir);
      lastMask = info.s;
    }
    cctx.globalCompositeOperation = 'source-over';
    cctx.drawImage(dayC, 0, 0);
    cctx.drawImage(shade, 0, 0);
    ctx.drawImage(comp, 0, 0);

    // local midnight: the meridian opposite the sun
    const sunLon = lonOf([info.sunDir.x, info.sunDir.y, info.sunDir.z]);
    let midLon = sunLon + 180;
    if (midLon > 180) midLon -= 360;
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(180,200,255,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px(midLon), 0);
    ctx.lineTo(px(midLon), H);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(200,215,255,.7)';
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textAlign = px(midLon) > W - 60 ? 'right' : 'left';
    ctx.fillText('midnight', px(midLon) + (ctx.textAlign === 'left' ? 4 : -4), H - 6);

    // route flown so far
    const last = info.phase === 'prep' || info.phase === 'outbound' ? -1 : Math.min(route.n - 1, info.i);
    if (last >= 0) {
      ctx.strokeStyle = 'rgba(255,207,138,.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(X[0], Y[0]);
      for (let i = 1; i <= last; i++) {
        if (brk[i]) ctx.moveTo(X[i], Y[i]);
        else ctx.lineTo(X[i], Y[i]);
      }
      ctx.stroke();
    }

    // sun and moon beneath their positions in the sky
    const sx = px(sunLon);
    const sy = py(latOf([info.sunDir.x, info.sunDir.y, info.sunDir.z]));
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, 16);
    g.addColorStop(0, 'rgba(255,240,200,.95)');
    g.addColorStop(0.35, 'rgba(255,210,120,.45)');
    g.addColorStop(1, 'rgba(255,200,100,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - 16, sy - 16, 32, 32);
    const mv = [info.moonDir.x, info.moonDir.y, info.moonDir.z];
    marker(px(lonOf(mv)), py(latOf(mv)), 4.5, 'rgba(225,230,240,.9)', 'rgba(0,0,0,.4)');

    // your stop
    if (info.mine >= 0) {
      marker(X[info.mine], Y[info.mine], 5, null, '#ff4d4f');
      marker(X[info.mine], Y[info.mine], 1.6, '#ff4d4f');
    }

    // Santa, with a pulse
    const s = info.santa;
    const x = px(lonOf(s));
    const y = py(latOf(s));
    const pulse = (info.t * 0.9) % 1;
    marker(x, y, 4 + pulse * 10, null, `rgba(255,236,200,${(1 - pulse) * 0.8})`);
    marker(x, y, 3.6, '#fff2dc', 'rgba(255,120,60,.9)');
  }

  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const lon = ((e.clientX - r.left) / r.width) * 360 - 180;
    const lat = 90 - ((e.clientY - r.top) / r.height) * 180;
    onPick?.(lat, lon);
  });

  function setDay(t) {
    const c = dayC.getContext('2d');
    c.clearRect(0, 0, W, H);
    drawTexImage(c, t, W, H);
    lastMask = -1e9;
  }

  return { draw, setDay };
}
