export const MAX_PARTICLES = 12000;
export const PALETTES = {
  ember: { name: 'Ember', hue: 16, saturation: 100 },
  glacier: { name: 'Glacier', hue: 193, saturation: 92 },
  orchid: { name: 'Orchid', hue: 264, saturation: 95 },
  lime: { name: 'Lime', hue: 84, saturation: 80 },
  original: { name: 'Original' },
};

function makeRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function makeSample(count) {
  const random = makeRandom(8724);
  const tau = 2 * Math.PI;

  return Array.from({ length: count }, () => {
    const t = random() * tau;
    const s = random() * tau;
    const loose = random() > 0.91;
    const tube = 0.31 + 0.105 * Math.sin(3 * t + 0.8) + 0.032 * Math.cos(8 * t + 2 * s);
    const ripple = 0.056 * Math.cos(3 * s + 8 * t);
    const spread = loose ? Math.pow(random(), 1.5) * 0.33 : (random() - 0.5) * 0.11;
    const inner = tube + ripple + spread;
    const radial = 0.78 + 0.11 * Math.sin(3 * t) + inner * Math.cos(s);
    const phase = t + 0.14 * Math.sin(s + 2 * t);
    const x = radial * Math.cos(phase) * 1.30;
    const y = radial * Math.sin(phase) * 0.94;
    const z = inner * Math.sin(s) + 0.20 * Math.cos(2 * t) + 0.09 * Math.sin(3 * t + s);
    const ridge = (Math.cos(s * 4 + t * 14) + 1) / 2;
    const shade = random() * (loose ? 0.48 : 0.72) + 0.25 * ridge;
    return [x, y, z, shade, 255, 125, 69];
  });
}

function weightedIndex(weights, target, start, end) {
  while (start < end) {
    const mid = (start + end) >>> 1;
    if (weights[mid] <= target) start = mid + 1;
    else end = mid;
  }
  return start;
}

export function sampleImage(image, count) {
  const samplingCanvas = document.createElement('canvas');
  const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
  const scale = Math.min(1, 320 / longestSide);
  const width = samplingCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = samplingCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = samplingCanvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const rows = new Float64Array(height);
  const columns = new Float64Array(width * height);
  let total = 0;

  function contrast(a, b) {
    const alpha = Math.min(data[a + 3], data[b + 3]) / 255;
    const color = Math.max(
      Math.abs(data[a] - data[b]),
      Math.abs(data[a + 1] - data[b + 1]),
      Math.abs(data[a + 2] - data[b + 2]),
    );
    return Math.max(color * alpha, Math.abs(data[a + 3] - data[b + 3])) / 255;
  }

  for (let row = 0; row < height; row++) {
    let rowWeight = 0;
    for (let column = 0; column < width; column++) {
      const index = row * width + column;
      const offset = index * 4;
      const alpha = data[offset + 3] / 255;
      if (alpha > 0) {
        const left = column > 0 ? offset - 4 : offset;
        const right = column + 1 < width ? offset + 4 : offset;
        const above = row > 0 ? offset - width * 4 : offset;
        const below = row + 1 < height ? offset + width * 4 : offset;
        const edge = Math.max(contrast(left, right), contrast(above, below));
        rowWeight += alpha * (1 + 0.4 * edge);
      }
      columns[index] = rowWeight;
    }
    total += rowWeight;
    rows[row] = total;
  }
  if (total === 0) throw new Error('This image is fully transparent. Try one with visible pixels.');

  const random = makeRandom(49151);
  const spanX = 2.52 * image.naturalWidth / longestSide;
  const spanY = 2.52 * image.naturalHeight / longestSide;
  const jitter = 0.8 / Math.sqrt(count);
  return Array.from({ length: count }, (_, index) => {
    // A low-discrepancy sequence keeps coverage even when the density slider uses only a prefix.
    const u = (0.5 + (index + 1) * 0.7548776662 + (random() - 0.5) * jitter) % 1;
    const v = (0.5 + (index + 1) * 0.569840291 + (random() - 0.5) * jitter) % 1;
    const row = weightedIndex(rows, v * total, 0, height - 1);
    const start = row * width;
    const end = start + width - 1;
    const pixel = weightedIndex(columns, u * columns[end], start, end);
    const offset = pixel * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const x = ((pixel - start + random()) / width - 0.5) * spanX;
    const y = ((row + random()) / height - 0.5) * spanY;
    const z = (light - 0.5) * 0.12 + (random() - 0.5) * 0.045;
    const shade = 0.42 + 0.36 * light + 0.16 * random();
    return [x, y, z, shade, r, g, b];
  });
}

export function chooseImageBackdrop(points) {
  function linearChannel(channel) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }

  function contrast(luminance, background) {
    return (Math.max(luminance, background) + 0.05) / (Math.min(luminance, background) + 0.05);
  }

  let darkScore = 0;
  let lightScore = 0;
  let hueX = 0;
  let hueY = 0;
  for (const [, , , , r, g, b] of points) {
    const luminance = 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
    // Cap the scores so highly contrasting accents cannot outweigh the rest of the image.
    darkScore += Math.min(6, contrast(luminance, 0.012));
    lightScore += Math.min(6, contrast(luminance, 0.82));
    hueX += r - (g + b) / 2;
    hueY += (g - b) * Math.sqrt(3) / 2;
  }

  const light = lightScore > darkScore * 1.045;
  const hasDominantHue = Math.hypot(hueX, hueY) > points.length * 12;
  const hue = hasDominantHue ? (Math.round(Math.atan2(hueY, hueX) * 180 / Math.PI) + 180) % 360 : 246;
  const saturation = hasDominantHue ? 28 : 10;
  return { color: `hsl(${hue} ${saturation}% ${light ? 92 : 11}%)`, light };
}

// Keep this runtime self-contained. The HTML export serializes the same function.
export function mountParticles(canvas, initialPoints, initialOptions) {
  const context = canvas.getContext('2d', { alpha: true });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { x: -10000, y: -10000, vx: 0, vy: 0, active: false };
  let points = initialPoints;
  let options = { ...initialOptions };
  let offsets = new Float32Array(points.length * 4);
  let originalInk = [];
  let paletteInk = [];
  let width = 0;
  let height = 0;
  let ratio = 1;
  let time = 0;
  let last = 0;
  let frame = 0;
  let playing = !motion.matches;

  function prepareInk() {
    originalInk = options.original ? points.map(([, , , shade, r, g, b]) => {
      const lift = (1 - Math.max(r, g, b) / 255) * 24;
      return 'rgba(' + Math.round(r + lift) + ',' + Math.round(g + lift) + ',' +
        Math.round(b + lift) + ',' + (0.76 + shade * 0.24).toFixed(2) + ')';
    }) : [];
    paletteInk = Array.from({ length: 32 }, (_, index) => {
      const tone = index / 31;
      const hue = options.hue - 17 + tone * 21;
      const saturation = options.saturation - Math.max(0, tone - 0.83) * 100;
      return 'hsla(' + hue + ',' + saturation + '%,' +
        (46 + 34 * tone) + '%,' + (0.24 + 0.76 * tone) + ')';
    });
  }

  function render(step) {
    if (!width || !height) return;
    const count = Math.min(options.count, points.length);
    const isImage = options.shape === 'image';
    const orbit = motion.matches ? 0 : time;
    const yaw = isImage ? 0 : -0.23 + Math.sin(orbit * 0.29) * 0.31;
    const pitch = isImage ? 0 : 0.44 + Math.sin(orbit * 0.23) * 0.23;
    const roll = isImage ? 0 : -0.36;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cx = Math.cos(pitch);
    const sx = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const aspect = options.aspect ?? 1;
    const scale = isImage
      ? Math.min(width * 0.82 / Math.min(1, aspect), height * 0.79 / Math.min(1, 1 / aspect)) / 2.52
      : Math.min(width * 0.245, height * 0.35);
    const reach = Math.min(116, Math.max(49, Math.min(width, height) * 0.21));
    const reachSquared = reach * reach;
    const flow = options.flow;
    const damping = Math.pow(0.865, step);
    const pointerSpeed = Math.min(26, Math.hypot(pointer.vx, pointer.vy));

    context.clearRect(0, 0, width, height);
    for (let i = 0; i < count; i++) {
      const [x, y, z, shade] = points[i];
      const tiltedX = x * cy - z * sy;
      const tiltedZ = x * sy + z * cy;
      const tiltedY = y * cx - tiltedZ * sx;
      const depth = y * sx + tiltedZ * cx;
      const perspective = isImage ? 1 : 3.65 / (3.65 - depth);
      const homeX = width / 2 + (tiltedX * cr - tiltedY * sr) * perspective * scale;
      const homeY = height * (isImage ? 0.5 : 0.48) + (tiltedX * sr + tiltedY * cr) * perspective * scale;
      const offset = i * 4;
      let dx = offsets[offset];
      let dy = offsets[offset + 1];
      let vx = offsets[offset + 2];
      let vy = offsets[offset + 3];

      if (step) {
        vx -= dx * 0.025 * step;
        vy -= dy * 0.025 * step;
        if (pointer.active && flow > 0) {
          const px = homeX + dx - pointer.x;
          const py = homeY + dy - pointer.y;
          const distanceSquared = px * px + py * py;
          if (distanceSquared < reachSquared) {
            const distance = Math.sqrt(distanceSquared);
            const falloff = (1 - distance / reach) ** 2;
            const force = falloff * flow * (3.3 + pointerSpeed * 0.065) * step;
            const inverse = 1 / Math.max(6, distance);
            const swirl = 0.9 + depth * (isImage ? 2.4 : 0.4) + Math.sin(shade * 20 + time * 3) * 0.27;
            vx += (px - py * swirl) * inverse * force + pointer.vx * 0.025 * falloff * flow * step;
            vy += (py + px * swirl) * inverse * force + pointer.vy * 0.025 * falloff * flow * step;
          }
        }
        vx *= damping;
        vy *= damping;
        dx += vx * step;
        dy += vy * step;
        offsets[offset] = dx;
        offsets[offset + 1] = dy;
        offsets[offset + 2] = vx;
        offsets[offset + 3] = vy;
      }

      const nudge = Math.min(0.12, (Math.abs(dx) + Math.abs(dy)) * 0.002);
      const brightness = Math.min(31, Math.max(0, Math.round((shade * 0.69 + depth * 0.36 + 0.17 + nudge) * 31)));
      const size = Math.max(0.48, options.size * (0.47 + shade * 0.88) * perspective);
      const drawX = homeX + dx - size / 2;
      const drawY = homeY + dy - size / 2;
      context.fillStyle = options.original ? originalInk[i] : paletteInk[brightness];
      context.fillRect(drawX, drawY, size, size);
      if (i % 53 === 0 && brightness > 20 && !options.original) {
        context.globalAlpha = 0.19;
        context.fillRect(drawX - size, drawY - size, size * 3, size * 3);
        context.globalAlpha = 1;
      }
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextRatio = Math.min(devicePixelRatio || 1, 2);
    if (rect.width === width && rect.height === height && nextRatio === ratio) return;
    width = rect.width;
    height = rect.height;
    ratio = nextRatio;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    offsets.fill(0);
    render(0);
  }

  function animate(now) {
    frame = 0;
    if (!playing) return;
    const elapsed = last ? Math.min(now - last, 38) : 1000 / 60;
    const step = elapsed / (1000 / 60);
    last = now;
    time += elapsed / 1000;
    if (width && height) render(step);
    pointer.vx *= 0.80;
    pointer.vy *= 0.80;
    frame = requestAnimationFrame(animate);
  }

  function move(event) {
    if (event.pointerType === 'touch' && event.type === 'pointermove' && !pointer.active) return;
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    pointer.vx = pointer.active ? Math.max(-35, Math.min(35, x - pointer.x)) : 0;
    pointer.vy = pointer.active ? Math.max(-35, Math.min(35, y - pointer.y)) : 0;
    pointer.x = x;
    pointer.y = y;
    pointer.active = true;
  }

  function leave() {
    pointer.active = false;
    pointer.vx = 0;
    pointer.vy = 0;
  }

  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerdown', move);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('pointercancel', leave);
  canvas.addEventListener('pointerup', event => {
    if (event.pointerType !== 'mouse') leave();
  });

  prepareInk();
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  if (playing) frame = requestAnimationFrame(animate);

  return {
    configure(changes) {
      const refreshInk = 'original' in changes || 'hue' in changes || 'saturation' in changes;
      options = { ...options, ...changes };
      if (refreshInk) prepareInk();
      render(0);
    },
    replace(nextPoints, nextOptions) {
      points = nextPoints;
      options = { ...nextOptions };
      offsets = new Float32Array(points.length * 4);
      time = 0;
      prepareInk();
      render(0);
    },
    play(next) {
      playing = next;
      last = 0;
      if (frame) cancelAnimationFrame(frame);
      frame = playing ? requestAnimationFrame(animate) : 0;
      if (!playing) leave();
    },
  };
}

export function makeEmbed(points, options, background = '#100f14') {
  const bytesPerPoint = 10;
  const activePoints = points.slice(0, options.count);
  const buffer = new ArrayBuffer(activePoints.length * bytesPerPoint);
  const data = new DataView(buffer);
  activePoints.forEach(([x, y, z, shade, r, g, b], index) => {
    const offset = index * bytesPerPoint;
    data.setInt16(offset, Math.round(x * 10000), true);
    data.setInt16(offset + 2, Math.round(y * 10000), true);
    data.setInt16(offset + 4, Math.round(z * 10000), true);
    data.setUint8(offset + 6, Math.round(shade * 255));
    data.setUint8(offset + 7, r);
    data.setUint8(offset + 8, g);
    data.setUint8(offset + 9, b);
  });

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  const chunks = btoa(binary).match(/.{1,100}/g);

  return [
    '<!-- Dustform • Interactive 3D particles -->',
    '<!-- Set --dustform-background on a parent element to change the canvas background. -->',
    '<canvas role="img" aria-label="Interactive 3D particle art"',
    '  style="display:block;width:100%;height:clamp(240px,55vw,540px);touch-action:none;background:var(--dustform-background,' + background + ')"></canvas>',
    '<script>',
    '(() => {',
    '  const canvas = document.currentScript.previousElementSibling;',
    '  const options = ' + JSON.stringify(options) + ';',
    '  ' + mountParticles.toString(),
    '  const packed = atob([',
    ...chunks.map(chunk => '    "' + chunk + '",'),
    '  ].join(""));',
    '  const bytes = Uint8Array.from(packed, character => character.charCodeAt(0));',
    '  const data = new DataView(bytes.buffer);',
    '  const points = Array.from({ length: bytes.length / 10 }, (_, index) => {',
    '    const offset = index * 10;',
    '    return [data.getInt16(offset, true) / 10000, data.getInt16(offset + 2, true) / 10000,',
    '      data.getInt16(offset + 4, true) / 10000, data.getUint8(offset + 6) / 255,',
    '      data.getUint8(offset + 7), data.getUint8(offset + 8), data.getUint8(offset + 9)];',
    '  });',
    '  mountParticles(canvas, points, options);',
    '})();',
    '</script>',
  ].join('\n');
}
