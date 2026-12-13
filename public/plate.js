/*
 * Number-plate helpers shared by the browser and the server.
 * Tuned for Indian plates (e.g. KA01AB1234, DL3CAF0001, 22BH1234AA)
 * with a generic fallback for other formats.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Plate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Characters OCR commonly confuses, mapped in both directions.
  const TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6', T: '7' };
  const TO_LETTER = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '7': 'T', '4': 'A' };

  const STANDARD = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/; // KA01AB1234
  const BHARAT = /^\d{2}BH\d{4}[A-Z]{1,2}$/;          // 22BH1234AA

  function normalize(text) {
    return String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function isValid(plate) {
    const p = normalize(plate);
    return STANDARD.test(p) || BHARAT.test(p);
  }

  const fix = (s, map) => s.split('').map((c) => map[c] || c).join('');

  // Try to coerce a noisy OCR token into a standard plate by fixing
  // letters/digits according to their expected position.
  function repair(token) {
    const t = normalize(token);
    if (isValid(t)) return t;

    // Bharat series: NN BH NNNN L(L)
    if (t.length >= 9 && t.length <= 10) {
      const b = fix(t.slice(0, 2), TO_DIGIT) + fix(t.slice(2, 4), TO_LETTER) +
        fix(t.slice(4, 8), TO_DIGIT) + fix(t.slice(8), TO_LETTER);
      if (BHARAT.test(b)) return b;
    }

    // Standard: LL N(N) L{0,3} NNNN — try each split of the middle part.
    if (t.length >= 7 && t.length <= 11) {
      const state = fix(t.slice(0, 2), TO_LETTER);
      const last4 = fix(t.slice(-4), TO_DIGIT);
      const middle = t.slice(2, -4);
      for (let d = Math.min(2, middle.length); d >= 1; d--) {
        const series = middle.slice(d);
        if (series.length > 3) continue;
        const cand = state + fix(middle.slice(0, d), TO_DIGIT) + fix(series, TO_LETTER) + last4;
        if (STANDARD.test(cand)) return cand;
      }
    }
    return null;
  }

  // Extract likely plate numbers from raw OCR text, best first.
  function extractCandidates(text) {
    const upper = String(text || '').toUpperCase();
    const found = [];
    const add = (p) => { if (p && !found.includes(p)) found.push(p); };

    const lines = upper.split(/\n+/);
    // 1) each line squashed (plates are often split by spaces/dashes)
    for (const line of lines) add(repair(line));
    // 2) adjacent lines joined (two-row plates on bikes/trucks)
    for (let i = 0; i < lines.length - 1; i++) add(repair(lines[i] + lines[i + 1]));
    // 3) sliding windows over the whole squashed text
    const all = normalize(upper);
    for (let len = 11; len >= 7; len--) {
      for (let i = 0; i + len <= all.length; i++) {
        const s = all.slice(i, i + len);
        if (isValid(s)) add(s);
      }
    }
    // 4) generic fallback: any alphanumeric token of plausible length with digits
    if (!found.length) {
      for (const tok of upper.split(/\s+/).map(normalize)) {
        if (tok.length >= 5 && tok.length <= 10 && /\d/.test(tok) && /[A-Z]/.test(tok)) add(tok);
      }
    }
    return found;
  }

  function format(plate) {
    const p = normalize(plate);
    let m = p.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/);
    if (m) return [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ');
    m = p.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/);
    if (m) return [m[1], m[2], m[3], m[4]].join(' ');
    return p;
  }

  return { normalize, isValid, repair, extractCandidates, format };
});
