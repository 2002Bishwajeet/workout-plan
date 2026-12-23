import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia = () => ({ matches: true });
const { clampRest, fmtRest } = await import('../js/ui/rest-timer.js');

test('rest length stays in 15s steps between 0:15 and 5:00', () => {
  assert.equal(clampRest(90), 90);
  assert.equal(clampRest(0), 15);
  assert.equal(clampRest(400), 300);
});

test('rest is shown as m:ss', () => {
  assert.equal(fmtRest(90), '1:30');
  assert.equal(fmtRest(5), '0:05');
});
