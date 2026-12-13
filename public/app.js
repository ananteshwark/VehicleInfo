/* global Tesseract, Plate */
'use strict';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- tabs ----------
document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => (p.hidden = p.id !== `tab-${name}`));
  if (name === 'registry') loadVehicles();
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

// ---------- API ----------
const getToken = () => localStorage.getItem('vi_token') || '';
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}`, ...(opts.headers || {}) },
  });
  if (res.status === 401) {
    showTab('settings');
    throw new Error('Access token missing or invalid. Enter it in Settings.');
  }
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

// ---------- image input ----------
$('camera-input').addEventListener('change', (e) => handleFile(e.target.files[0]));
$('upload-input').addEventListener('change', (e) => handleFile(e.target.files[0]));
const dz = $('drop-zone');
dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
dz.addEventListener('dragleave', () => dz.classList.remove('over'));
dz.addEventListener('drop', (e) => {
  e.preventDefault();
  dz.classList.remove('over');
  handleFile(e.dataTransfer.files[0]);
});
document.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (item) handleFile(item.getAsFile());
});

async function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) return toast('Please choose an image file.');
  const url = URL.createObjectURL(file);
  $('preview').src = url;
  $('preview-wrap').hidden = false;
  $('result').hidden = true;
  $('candidates').innerHTML = '';
  try {
    const img = await loadImage(url);
    const candidates = await scanPlate(img);
    renderCandidates(candidates);
    if (candidates.length) {
      $('plate-input').value = Plate.format(candidates[0]);
      if (getToken()) lookup(candidates[0]);
    } else {
      toast('Could not read a plate. Try a closer, straighter photo or type it in.');
      $('plate-input').focus();
    }
  } catch (err) {
    console.error(err);
    toast(`Scan failed: ${err.message}`);
  } finally {
    $('ocr-status').hidden = true;
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = url;
  });
}

// Grayscale + contrast stretch, scaled to a size Tesseract handles well.
function preprocess(img, maxW = 1600) {
  const scale = Math.min(1, maxW / img.naturalWidth);
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  let min = 255, max = 0;
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < px.length; i += 4) {
    const v = ((px[i] - min) / range) * 255;
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(data, 0, 0);
  return c;
}

let workerPromise;
function getWorker() {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker('eng', 1, {
      logger: (m) => {
        if (m.status) $('ocr-text').textContent = m.status.replace(/^\w/, (c) => c.toUpperCase()) + '…';
        if (typeof m.progress === 'number') $('ocr-progress').value = m.progress;
      },
    });
  }
  return workerPromise;
}

async function scanPlate(img) {
  if (typeof Tesseract === 'undefined') throw new Error('OCR library failed to load (are you offline?)');
  $('ocr-status').hidden = false;
  $('ocr-progress').value = 0;
  const worker = await getWorker();
  const canvas = preprocess(img);
  const raw = [];

  // Pass 1: sparse text, restricted to plate characters.
  await worker.setParameters({
    tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -',
    tessedit_pageseg_mode: '11',
  });
  let { data } = await worker.recognize(canvas);
  raw.push(data.text);
  let candidates = Plate.extractCandidates(data.text);

  // Pass 2: automatic layout on the original image if nothing found.
  if (!candidates.length) {
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    ({ data } = await worker.recognize(img));
    raw.push(data.text);
    candidates = Plate.extractCandidates(data.text);
  }

  $('raw-text').textContent = raw.join('\n-----\n').trim() || '(no text found)';
  $('raw-wrap').hidden = false;
  return candidates;
}

function renderCandidates(list) {
  $('candidates').innerHTML = list.length
    ? '<span class="muted">Detected:</span> ' +
      list.slice(0, 6).map((p) => `<button type="button" class="chip" data-plate="${esc(p)}">${esc(Plate.format(p))}</button>`).join('')
    : '<span class="muted">No plate detected. Type the number below.</span>';
}
$('candidates').addEventListener('click', (e) => {
  const p = e.target.dataset?.plate;
  if (!p) return;
  $('plate-input').value = Plate.format(p);
  lookup(p);
});

// ---------- lookup ----------
$('lookup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  lookup($('plate-input').value);
});

async function lookup(input) {
  const plate = Plate.normalize(input);
  if (!plate) return;
  const box = $('result');
  box.hidden = false;
  box.innerHTML = '<p class="muted">Looking up…</p>';
  try {
    const { ok, body } = await api(`/api/lookup/${encodeURIComponent(plate)}`);
    if (!ok) {
      box.innerHTML = `<h2>Owner details</h2><p class="not-found">${esc(body?.error || 'Lookup failed')}</p>
        <button class="btn" id="register-this">Register this vehicle</button>`;
      $('register-this').onclick = () => {
        showTab('registry');
        document.querySelector('#vehicle-form [name=plate]').value = Plate.format(plate);
        document.querySelector('#vehicle-form [name=name]').focus();
      };
      return;
    }
    const v = body;
    box.innerHTML = `
      <h2>Owner details &nbsp;<span class="plate-badge">${esc(Plate.format(v.plate))}</span></h2>
      <div class="owner"><dl>
        <dt>Name</dt><dd>${esc(v.name)}</dd>
        <dt>Contact</dt><dd>${v.phone ? `<a href="tel:${esc(v.phone.replace(/[^+\d]/g, ''))}">${esc(v.phone)}</a>` : '—'}</dd>
        <dt>Email</dt><dd>${v.email ? `<a href="mailto:${esc(v.email)}">${esc(v.email)}</a>` : '—'}</dd>
        ${v.vehicle ? `<dt>Vehicle</dt><dd>${esc(v.vehicle)}</dd>` : ''}
        ${v.notes ? `<dt>Notes</dt><dd>${esc(v.notes)}</dd>` : ''}
      </dl></div>`;
  } catch (err) {
    box.innerHTML = `<p class="not-found">${esc(err.message)}</p>`;
  }
}

// ---------- registry ----------
let vehicles = [];
async function loadVehicles() {
  try {
    const { ok, body } = await api('/api/vehicles');
    if (ok) { vehicles = body; renderVehicles(); }
  } catch (err) { toast(err.message); }
}

function renderVehicles() {
  const q = Plate.normalize($('filter').value);
  const qText = $('filter').value.trim().toLowerCase();
  const rows = vehicles.filter((v) => !qText || v.plate.includes(q) || v.name.toLowerCase().includes(qText));
  $('count').textContent = `(${vehicles.length})`;
  $('vehicle-rows').innerHTML = rows.map((v) => `
    <tr>
      <td><strong>${esc(Plate.format(v.plate))}</strong></td>
      <td>${esc(v.name)}</td>
      <td>${esc(v.phone || '—')}</td>
      <td>${esc(v.email || '—')}</td>
      <td><button class="btn danger" data-del="${esc(v.plate)}" title="Remove">✕</button></td>
    </tr>`).join('') || '<tr><td colspan="5" class="muted">No vehicles yet.</td></tr>';
}
$('filter').addEventListener('input', renderVehicles);

$('vehicle-rows').addEventListener('click', async (e) => {
  const plate = e.target.dataset?.del;
  if (!plate || !confirm(`Remove ${Plate.format(plate)} and its owner's details?`)) return;
  try {
    const { ok, body } = await api(`/api/vehicles/${encodeURIComponent(plate)}`, { method: 'DELETE' });
    if (!ok) return toast(body?.error || 'Delete failed');
    toast('Removed');
    loadVehicles();
  } catch (err) { toast(err.message); }
});

$('vehicle-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  data.consent = form.consent.checked;
  try {
    const { ok, body } = await api('/api/vehicles', { method: 'POST', body: JSON.stringify(data) });
    if (!ok) return toast(body?.error || 'Save failed');
    toast(`Saved ${Plate.format(body.plate)}`);
    form.reset();
    loadVehicles();
  } catch (err) { toast(err.message); }
});

// ---------- settings ----------
$('token-input').value = getToken();
$('token-form').addEventListener('submit', (e) => {
  e.preventDefault();
  localStorage.setItem('vi_token', $('token-input').value.trim());
  toast('Access token saved');
  showTab('scan');
});
if (!getToken()) toast('Set your access token in Settings to look up owners.');
