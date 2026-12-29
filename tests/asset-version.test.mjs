import test from 'node:test';
import assert from 'node:assert/strict';
import { assetVersion } from '../scripts/asset-version.mjs';

test('a later build only changes the asset version when the content changes', () => {
  const prior = '2026-11-01-7654321';
  const date = '2026-11-02';
  assert.equal(assetVersion('7654321', prior, date), prior);
  assert.equal(assetVersion('7654322', prior, date), date + '-7654322');
  assert.equal(assetVersion('7654322', undefined, date), date + '-7654322');
  assert.equal(assetVersion('7654322', 'invalid-7654322', date), date + '-7654322');
});
