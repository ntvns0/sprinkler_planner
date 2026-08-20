import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeReferenceGeo,
  shouldEmbedReferencePixels
} from '../src/plan-state.js';

test('embeds pixels for imported local images', () => {
  assert.equal(shouldEmbedReferencePixels({ source: 'local' }), true);
  // References saved before the map feature existed have no source field.
  assert.equal(shouldEmbedReferencePixels({}), true);
});

test('keeps provider imagery out of portable project files', () => {
  assert.equal(shouldEmbedReferencePixels({ source: 'esri' }), false);
  // Public-domain status permits reuse, but remote pixels are still transient.
  assert.equal(shouldEmbedReferencePixels({ source: 'usgs' }), false);
});

test('treats a missing reference as nothing to embed', () => {
  assert.equal(shouldEmbedReferencePixels(null), false);
  assert.equal(shouldEmbedReferencePixels(undefined), false);
});

test('keeps a well-formed georeference', () => {
  const geo = normalizeReferenceGeo({
    latitude: 38.8976387,
    longitude: -77.0365525,
    zoom: 20,
    feetPerPixel: 0.38,
    label: 'White House, Washington, DC'
  });
  assert.equal(geo.zoom, 20);
  assert.equal(geo.label, 'White House, Washington, DC');
  assert.ok(Math.abs(geo.latitude - 38.8976387) < 1e-7);
});

test('drops malformed georeferences so the underlay degrades to a plain image', () => {
  assert.equal(normalizeReferenceGeo(null), null);
  assert.equal(normalizeReferenceGeo({ latitude: 95, longitude: 0, zoom: 20, feetPerPixel: 1 }), null);
  assert.equal(normalizeReferenceGeo({ latitude: 40, longitude: 200, zoom: 20, feetPerPixel: 1 }), null);
  assert.equal(normalizeReferenceGeo({ latitude: 40, longitude: -100, zoom: 20.5, feetPerPixel: 1 }), null);
  assert.equal(normalizeReferenceGeo({ latitude: 40, longitude: -100, zoom: 20, feetPerPixel: 0 }), null);
  assert.equal(normalizeReferenceGeo({ latitude: 40, longitude: -100, zoom: 20 }), null);
});

test('defaults a missing label to an empty string', () => {
  const geo = normalizeReferenceGeo({ latitude: 40, longitude: -100, zoom: 18, feetPerPixel: 1.5 });
  assert.equal(geo.label, '');
});
