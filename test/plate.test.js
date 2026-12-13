const test = require('node:test');
const assert = require('node:assert');
const Plate = require('../public/plate');

test('normalize strips spaces, dashes and case', () => {
  assert.strictEqual(Plate.normalize(' ka-01 ab 1234 '), 'KA01AB1234');
});

test('validates standard and Bharat-series plates', () => {
  for (const p of ['KA01AB1234', 'DL3CAF0001', 'MH12DE1433', 'TN9A1234', '22BH1234AA']) {
    assert.ok(Plate.isValid(p), p);
  }
  assert.ok(!Plate.isValid('HELLO'));
});

test('repairs common OCR confusions by position', () => {
  assert.strictEqual(Plate.repair('KA0IAB1Z34'), 'KA01AB1234');
  assert.strictEqual(Plate.repair('MH12DE143S'), 'MH12DE1435');
  assert.strictEqual(Plate.repair('5H12AB1234'), 'SH12AB1234');
});

test('extracts plates from noisy OCR text', () => {
  const text = 'IND\nKA 01 AB 1234\nSOME DEALER 9876';
  assert.strictEqual(Plate.extractCandidates(text)[0], 'KA01AB1234');
});

test('joins two-line plates', () => {
  assert.ok(Plate.extractCandidates('MH 12\nDE 1433').includes('MH12DE1433'));
});

test('formats with spaces', () => {
  assert.strictEqual(Plate.format('KA01AB1234'), 'KA 01 AB 1234');
  assert.strictEqual(Plate.format('22BH1234AA'), '22 BH 1234 AA');
});
