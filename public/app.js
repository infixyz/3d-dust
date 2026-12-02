import { chooseImageBackdrop, makeEmbed, makeSample, MAX_PARTICLES, mountParticles, PALETTES, sampleImage } from './particles.js';

const defaults = { density: 6400, size: 1.4, flow: 65, palette: 'ember' };
const acceptMime = /^image\/(png|jpeg|webp|gif|avif|svg\+xml)$/i;
const acceptExtension = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const byId = id => document.getElementById(id);
const formatCount = new Intl.NumberFormat();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const coarsePointer = matchMedia('(pointer: coarse)');

const canvas = byId('particle-canvas');
const stage = canvas.closest('.stage');
const upload = byId('upload');
const dropZone = byId('drop-zone');
const uploadStatus = byId('upload-status');
const thumbnail = byId('source-thumbnail');
const restore = byId('restore-sample');
const pause = byId('pause');
const dialog = byId('export-dialog');
const embedCode = byId('embed-code');
const copyButton = byId('copy');
const copyStatus = byId('copy-status');
const slideControls = ['density', 'size', 'flow'];
const paletteChoices = [...document.querySelectorAll('input[name="palette"]')];
const originalChoice = paletteChoices.find(input => input.value === 'original');
const sample = makeSample(MAX_PARTICLES);

let settings = { ...defaults };
let source = null;
let points = sample;
let uploadVersion = 0;
let paused = reducedMotion.matches;

function renderOptions() {
  const palette = PALETTES[settings.palette];
  return {
    shape: source ? 'image' : 'sample',
    count: settings.density,
    size: settings.size,
    flow: settings.flow / 100,
    original: settings.palette === 'original',
    hue: palette.hue ?? 16,
    saturation: palette.saturation ?? 100,
    aspect: source?.aspect,
  };
}

const renderer = mountParticles(canvas, points, renderOptions());

function activeBackdrop() {
  if (settings.palette === 'original') return source?.backdrop;
  if (!source) return undefined;
  const hue = (PALETTES[settings.palette].hue + 180) % 360;
  return { color: `hsl(${hue} 28% 11%)`, light: false };
}

function syncBackdrop() {
  const backdrop = activeBackdrop();
  stage.style.setProperty('--stage-background', backdrop?.color ?? '');
  stage.toggleAttribute('data-adaptive', Boolean(backdrop));
  stage.toggleAttribute('data-light', Boolean(backdrop?.light));
}

function syncControls() {
  const values = {
    density: formatCount.format(settings.density),
    size: settings.size.toFixed(1) + ' px',
    flow: settings.flow + '%',
  };
  for (const name of slideControls) {
    const input = byId(name);
    input.value = settings[name];
    input.setAttribute('aria-valuetext', values[name]);
    const progress = 100 * (input.valueAsNumber - Number(input.min)) /
      (Number(input.max) - Number(input.min));
    input.style.setProperty('--range-progress', progress + '%');
    byId(name + '-value').value = values[name];
  }
  for (const input of paletteChoices) input.checked = input.value === settings.palette;
  byId('palette-name').textContent = PALETTES[settings.palette].name;
  byId('particle-count').textContent = values.density;
}

function updatePause() {
  renderer.play(!paused);
  const label = paused ? 'Play animation' : 'Pause animation';
  pause.setAttribute('aria-label', label);
  pause.setAttribute('aria-pressed', String(paused));
  pause.title = label;
  pause.querySelector('use').setAttribute('href', paused ? '#icon-play' : '#icon-pause');
  canvas.closest('.preview').toggleAttribute('data-paused', paused);
  document.querySelector('.hover-hint span').textContent = paused
    ? 'Animation paused'
    : coarsePointer.matches ? 'Drag to stir the dust' : 'Hover to stir the dust';
}

function applySource(next) {
  if (source) URL.revokeObjectURL(source.url);
  source = next;
  points = source?.points ?? sample;
  if (source) {
    settings.palette = 'original';
    thumbnail.src = source.url;
  } else {
    if (settings.palette === 'original') settings.palette = defaults.palette;
    thumbnail.removeAttribute('src');
  }
  thumbnail.hidden = !source;
  restore.hidden = !source;
  originalChoice.disabled = !source;
  const title = byId('upload-title');
  const subtitle = byId('upload-subtitle');
  title.textContent = source?.name ?? 'Drop an image here';
  title.title = source?.name ?? '';
  subtitle.innerHTML = source ? '<span>Choose another image</span>' : 'or <span>browse files</span>';
  byId('stage-label').textContent = source ? source.name : 'SAMPLE FORM';
  syncBackdrop();
  renderer.replace(points, renderOptions());
  syncControls();
}

async function loadImage(file) {
  if (!file) return;
  const version = ++uploadVersion;
  uploadStatus.textContent = '';
  if (!acceptMime.test(file.type) && (file.type || !acceptExtension.test(file.name))) {
    uploadStatus.textContent = 'Choose a PNG, JPG, WebP, GIF, AVIF or SVG image.';
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    uploadStatus.textContent = 'Choose an image smaller than 20 MB.';
    return;
  }

  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  uploadStatus.textContent = 'Converting image…';
  try {
    await image.decode();
    if (version !== uploadVersion) return;
    const nextPoints = sampleImage(image, MAX_PARTICLES);
    applySource({
      name: file.name,
      url,
      points: nextPoints,
      aspect: image.naturalWidth / image.naturalHeight,
      backdrop: chooseImageBackdrop(nextPoints),
    });
    uploadStatus.textContent = '';
  } catch (error) {
    if (version === uploadVersion) {
      uploadStatus.textContent = error.message.includes('fully transparent')
        ? error.message
        : 'This image could not be read. Try a different file.';
    }
  } finally {
    if (source?.url !== url) URL.revokeObjectURL(url);
  }
}

for (const name of slideControls) {
  byId(name).addEventListener('input', event => {
    settings[name] = event.currentTarget.valueAsNumber;
    syncControls();
    renderer.configure(name === 'density' ? { count: settings.density }
      : name === 'flow' ? { flow: settings.flow / 100 } : { size: settings.size });
  });
}

for (const input of paletteChoices) {
  input.addEventListener('change', () => {
    settings.palette = input.value;
    syncBackdrop();
    renderer.configure(renderOptions());
    syncControls();
  });
}

dropZone.addEventListener('click', () => upload.click());
upload.addEventListener('change', () => {
  loadImage(upload.files[0]);
  upload.value = '';
});

for (const eventName of ['dragenter', 'dragover']) {
  dropZone.addEventListener(eventName, event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dropZone.classList.add('is-dragging');
  });
}
dropZone.addEventListener('dragleave', event => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-dragging');
});
dropZone.addEventListener('drop', event => {
  event.preventDefault();
  dropZone.classList.remove('is-dragging');
  loadImage(event.dataTransfer.files[0]);
});

restore.addEventListener('click', () => {
  ++uploadVersion;
  uploadStatus.textContent = '';
  applySource(null);
  dropZone.focus();
});
byId('reset').addEventListener('click', () => {
  settings = { ...defaults, palette: source ? 'original' : defaults.palette };
  syncBackdrop();
  renderer.replace(points, renderOptions());
  syncControls();
});
pause.addEventListener('click', () => {
  paused = !paused;
  updatePause();
});
reducedMotion.addEventListener('change', event => {
  paused = event.matches;
  updatePause();
});
coarsePointer.addEventListener('change', updatePause);

for (const button of document.querySelectorAll('.export-open')) {
  button.addEventListener('click', () => {
    embedCode.value = makeEmbed(points, renderOptions(), activeBackdrop()?.color);
    embedCode.setSelectionRange(0, 0);
    embedCode.scrollTop = 0;
    copyStatus.textContent = '';
    copyButton.querySelector('span').textContent = 'Copy code';
    dialog.showModal();
  });
}

copyButton.addEventListener('click', async () => {
  let copied = false;
  try {
    await navigator.clipboard.writeText(embedCode.value);
    copied = true;
  } catch {
    embedCode.select();
    copied = document.execCommand('copy');
    if (copied) copyButton.focus();
  }
  copyButton.querySelector('span').textContent = copied ? 'Copied!' : 'Copy code';
  copyStatus.textContent = copied ? 'Embed code copied.' : 'Code selected. Use your device’s copy command.';
});

byId('download').addEventListener('click', () => {
  const html = [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Dustform embed</title></head>',
    '<body style="margin:0;background:#100f14">',
    embedCode.value,
    '</body></html>',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'dustform-embed.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

syncControls();
updatePause();
