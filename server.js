'use strict';

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Plate = require('./public/plate');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const REGISTRY_FILE = path.join(DATA_DIR, 'vehicles.json');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.log');

// Lookups expose personal data, so every API call needs this token.
let ACCESS_TOKEN = process.env.ACCESS_TOKEN;
if (!ACCESS_TOKEN) {
  ACCESS_TOKEN = crypto.randomBytes(12).toString('hex');
  console.warn(`ACCESS_TOKEN not set. Generated one for this run: ${ACCESS_TOKEN}`);
}

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadRegistry() {
  try {
    return JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}

function saveRegistry(reg) {
  const tmp = REGISTRY_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(reg, null, 2));
  fs.renameSync(tmp, REGISTRY_FILE);
}

function audit(req, action, plate, result) {
  const line = JSON.stringify({ at: new Date().toISOString(), ip: req.ip, action, plate, result }) + '\n';
  fs.appendFile(AUDIT_FILE, line, () => {});
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

function validateOwner(body) {
  const errors = [];
  const plate = Plate.normalize(body.plate);
  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').trim();
  const email = String(body.email || '').trim();
  if (plate.length < 4 || plate.length > 12) errors.push('Plate number looks invalid');
  if (!name || name.length > 100) errors.push('Owner name is required (max 100 chars)');
  if (phone && !PHONE_RE.test(phone)) errors.push('Contact number looks invalid');
  if (email && !EMAIL_RE.test(email)) errors.push('Email address looks invalid');
  if (!body.consent) errors.push('Owner consent must be confirmed before storing their details');
  return {
    errors,
    record: {
      plate, name, phone, email,
      vehicle: String(body.vehicle || '').trim().slice(0, 100),
      notes: String(body.notes || '').trim().slice(0, 300),
    },
  };
}

const app = express();
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// --- auth + simple rate limit for the API ---
const hits = new Map();
app.use('/api', (req, res, next) => {
  const now = Date.now();
  const h = hits.get(req.ip) || { n: 0, t: now };
  if (now - h.t > 60_000) { h.n = 0; h.t = now; }
  h.n++;
  hits.set(req.ip, h);
  if (h.n > 60) return res.status(429).json({ error: 'Too many requests, slow down.' });

  const auth = req.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!safeEqual(token, ACCESS_TOKEN)) return res.status(401).json({ error: 'Invalid access token' });
  next();
});

app.get('/api/lookup/:plate', (req, res) => {
  const plate = Plate.normalize(req.params.plate);
  const record = loadRegistry()[plate];
  audit(req, 'lookup', plate, record ? 'found' : 'not_found');
  if (!record) return res.status(404).json({ error: `No owner registered for ${Plate.format(plate)}`, plate });
  res.json(record);
});

app.get('/api/vehicles', (req, res) => {
  res.json(Object.values(loadRegistry()).sort((a, b) => a.plate.localeCompare(b.plate)));
});

app.post('/api/vehicles', (req, res) => {
  const { errors, record } = validateOwner(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join('. ') });
  const reg = loadRegistry();
  const existing = reg[record.plate];
  reg[record.plate] = {
    ...record,
    consentAt: existing?.consentAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  saveRegistry(reg);
  audit(req, existing ? 'update' : 'create', record.plate, 'ok');
  res.status(existing ? 200 : 201).json(reg[record.plate]);
});

app.delete('/api/vehicles/:plate', (req, res) => {
  const plate = Plate.normalize(req.params.plate);
  const reg = loadRegistry();
  if (!reg[plate]) return res.status(404).json({ error: 'Not found' });
  delete reg[plate];
  saveRegistry(reg);
  audit(req, 'delete', plate, 'ok');
  res.status(204).end();
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`VehicleInfo running on http://localhost:${PORT}`));
}

module.exports = { app, ACCESS_TOKEN };
