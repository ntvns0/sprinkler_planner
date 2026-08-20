import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBboxUrlBuilder,
  buildGeocodeUrl,
  buildTmsUrlBuilder,
  chooseSupersample,
  chooseZoom,
  composeMosaic,
  feetPerPixel,
  findLocalImagery,
  geometryCoversPoint,
  getMapSource,
  hasReusablePublicLicense,
  groundExtentToMercatorBbox,
  groundResolutionMeters,
  lonLatToGlobalPixel,
  mapSources,
  parseGeocodeResponse,
  planMosaic,
  registerDiscoveredSource,
  shortenPlaceLabel
} from '../src/map-import.js';

test('ground resolution matches the Web Mercator scale at known latitudes', () => {
  // At the equator, zoom 0 covers the globe across 256 pixels.
  assert.ok(Math.abs(groundResolutionMeters(0, 0) - 156543.03) < 0.5);
  // Resolution halves with each zoom level.
  assert.ok(Math.abs(groundResolutionMeters(0, 1) - groundResolutionMeters(0, 0) / 2) < 1e-6);
  // Latitude compresses ground distance by cos(latitude).
  const atForty = groundResolutionMeters(40, 20);
  assert.ok(Math.abs(atForty - groundResolutionMeters(0, 20) * Math.cos((40 * Math.PI) / 180)) < 1e-9);
  // A suburban lot at zoom 20 lands near a tenth of a foot per pixel.
  assert.ok(feetPerPixel(40, 20) > 0.3 && feetPerPixel(40, 20) < 0.45);
});

test('projects coordinates into absolute Web Mercator pixel space', () => {
  const origin = lonLatToGlobalPixel(0, 0, 0);
  assert.ok(Math.abs(origin.px - 128) < 1e-9);
  assert.ok(Math.abs(origin.py - 128) < 1e-9);

  // Longitude maps linearly; the antimeridian sits at the right edge.
  assert.ok(Math.abs(lonLatToGlobalPixel(180, 0, 0).px - 256) < 1e-9);
  // Northern latitudes map to smaller y values.
  assert.ok(lonLatToGlobalPixel(0, 45, 10).py < lonLatToGlobalPixel(0, 0, 10).py);
});

test('clamps latitudes beyond the Web Mercator limit instead of returning infinity', () => {
  assert.ok(Number.isFinite(lonLatToGlobalPixel(0, 89.9, 5).py));
  assert.ok(Number.isFinite(groundResolutionMeters(90, 5)));
});

test('chooses the sharpest zoom that fits inside the tile budget', () => {
  const esri = mapSources.esri;
  // A small lot can be served at the source maximum.
  assert.equal(chooseZoom(40, 60, 40, esri), esri.maxZoom);
  // A very large parcel has to back off to a coarser zoom.
  const wideZoom = chooseZoom(40, 1000, 1000, esri);
  assert.ok(wideZoom < esri.maxZoom);
  assert.ok(wideZoom >= esri.minZoom);
});

test('never exceeds the tile budget it was given', () => {
  const plan = planMosaic({
    latitude: 39.68,
    longitude: -104.92,
    widthFeet: 1000,
    depthFeet: 1000,
    sourceId: 'esri',
    tileBudget: 16
  });
  assert.ok(plan.tiles.length <= 16, `expected <= 16 tiles, got ${plan.tiles.length}`);
});

test('plans a mosaic whose crop matches the requested ground extent', () => {
  const widthFeet = 120;
  const depthFeet = 80;
  const plan = planMosaic({ latitude: 39.68, longitude: -104.92, widthFeet, depthFeet, sourceId: 'esri' });

  // The crop is sized from the real ground resolution, so the image scale is exact.
  assert.ok(Math.abs(plan.cropWidth * plan.feetPerPixel - widthFeet) < plan.feetPerPixel);
  assert.ok(Math.abs(plan.cropHeight * plan.feetPerPixel - depthFeet) < plan.feetPerPixel);

  // The crop rectangle must sit inside the fetched tile grid.
  assert.ok(plan.cropX >= 0 && plan.cropY >= 0);
  assert.ok(plan.cropX + plan.cropWidth <= plan.mosaicWidth);
  assert.ok(plan.cropY + plan.cropHeight <= plan.mosaicHeight);
  assert.ok(plan.tiles.length > 0);
});

test('emits tile coordinates that cover the crop without gaps', () => {
  const plan = planMosaic({ latitude: 39.68, longitude: -104.92, widthFeet: 400, depthFeet: 300, sourceId: 'esri' });
  const columns = new Set(plan.tiles.map((tile) => tile.drawX));
  const rows = new Set(plan.tiles.map((tile) => tile.drawY));
  assert.equal(plan.tiles.length, columns.size * rows.size);
  assert.equal(plan.mosaicWidth, columns.size * 256);
  assert.equal(plan.mosaicHeight, rows.size * 256);
});

test('wraps tile columns across the antimeridian', () => {
  const plan = planMosaic({ latitude: 0, longitude: -179.999, widthFeet: 800, depthFeet: 800, sourceId: 'esri' });
  const span = 2 ** plan.zoom;
  assert.ok(plan.tiles.every((tile) => tile.x >= 0 && tile.x < span));
  assert.ok(plan.tiles.every((tile) => tile.y >= 0 && tile.y < span));
});

test('rejects unusable locations and property sizes', () => {
  assert.throws(() => planMosaic({ latitude: 95, longitude: 0, widthFeet: 60, depthFeet: 40 }), /supported map range/);
  assert.throws(() => planMosaic({ latitude: 40, longitude: 200, widthFeet: 60, depthFeet: 40 }), /supported map range/);
  assert.throws(() => planMosaic({ latitude: 40, longitude: -100, widthFeet: 0, depthFeet: 40 }), /width and depth/);
  assert.throws(() => planMosaic({ latitude: 40, longitude: -100, widthFeet: 60, depthFeet: NaN }), /width and depth/);
});

test('builds tile URLs in ArcGIS row/column order', () => {
  const url = mapSources.esri.tileUrl(20, 218686, 398182);
  assert.ok(url.endsWith('/tile/20/398182/218686'), url);
});

test('falls back to the default source for unknown identifiers', () => {
  assert.equal(getMapSource('nope').id, 'usgs');
  assert.equal(getMapSource('usgs').id, 'usgs');
  // All remotely fetched pixels remain transient, regardless of copyright status.
  assert.equal(mapSources.esri.embedInProjectFiles, false);
  assert.equal(mapSources.usgs.embedInProjectFiles, false);
});

test('builds a geocoder URL with the address encoded', () => {
  const url = buildGeocodeUrl('1600 Pennsylvania Ave NW, Washington DC');
  assert.ok(url.startsWith('https://nominatim.openstreetmap.org/search?'));
  assert.ok(url.includes('q=1600+Pennsylvania+Ave+NW%2C+Washington+DC'));
  assert.ok(url.includes('format=jsonv2'));
  assert.ok(url.includes('countrycodes=us'));
});

test('parses geocoder matches and discards malformed entries', () => {
  const matches = parseGeocodeResponse([
    { lat: '38.8976387', lon: '-77.0365525', display_name: 'White House, Washington, DC' },
    { lat: 'not-a-number', lon: '-77.0', display_name: 'Broken' },
    { lat: '10', lon: '10' },
    { lat: '95', lon: '10', display_name: 'Past the Mercator limit' }
  ]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].label, 'White House, Washington, DC');
  assert.ok(Math.abs(matches[0].latitude - 38.8976387) < 1e-7);
  assert.ok(Math.abs(matches[0].longitude + 77.0365525) < 1e-7);
});

test('tolerates a non-array geocoder payload', () => {
  assert.deepEqual(parseGeocodeResponse(null), []);
  assert.deepEqual(parseGeocodeResponse({ error: 'nope' }), []);
});

test('shortens long place labels for the reference name', () => {
  const label = 'White House, 1600, Pennsylvania Avenue Northwest, Ward 2, Washington, DC, 20500';
  assert.equal(shortenPlaceLabel(label), 'White House, 1600, Pennsylvania Avenue Northwest');
});

/** Minimal 2D canvas stand-in that records the draw calls composeMosaic makes. */
function makeFakeCanvasFactory(calls) {
  return (width, height) => ({
    width,
    height,
    getContext: () => ({
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage: (...args) => calls.push({ canvas: { width, height }, args })
    }),
    toDataURL: () => `data:image/jpeg;base64,fake-${width}x${height}`
  });
}

test('composes a mosaic and crops it to the planned rectangle', async () => {
  const plan = planMosaic({ latitude: 39.68, longitude: -104.92, widthFeet: 120, depthFeet: 80, sourceId: 'esri' });
  const calls = [];
  const result = await composeMosaic(plan, {
    loadImage: async (url) => ({ url }),
    createCanvas: makeFakeCanvasFactory(calls)
  });

  assert.equal(result.loadedTiles, plan.tiles.length);
  assert.equal(result.totalTiles, plan.tiles.length);
  const expectedWidth = plan.cropWidth * plan.supersample;
  const expectedHeight = plan.cropHeight * plan.supersample;
  assert.equal(result.width, expectedWidth);
  assert.equal(result.height, expectedHeight);
  assert.equal(result.dataUrl, `data:image/jpeg;base64,fake-${expectedWidth}x${expectedHeight}`);
  // Every tile plus the single crop blit.
  assert.equal(calls.length, plan.tiles.length + 1);
});

test('upscales small crops toward a usable texture size', () => {
  // A typical suburban lot composes to only ~200 px of real imagery at zoom 20.
  assert.equal(chooseSupersample(212), 4);
  assert.equal(chooseSupersample(700), 2);
  // Large parcels already carry enough pixels and are left alone.
  assert.equal(chooseSupersample(1400), 1);
  assert.equal(chooseSupersample(4000), 1);
  // Degenerate input must not produce a zero-sized canvas.
  assert.equal(chooseSupersample(0), 1);
  assert.equal(chooseSupersample(NaN), 1);
});

test('keeps the supersampled texture within a sane size', () => {
  const plan = planMosaic({ latitude: 39.68, longitude: -104.92, widthFeet: 80, depthFeet: 53, sourceId: 'esri' });
  assert.ok(plan.supersample >= 1 && plan.supersample <= 4);
  // Upscaling changes pixel count only; the ground scale it represents is unchanged.
  assert.ok(Math.abs(plan.cropWidth * plan.feetPerPixel - 80) < plan.feetPerPixel);
});

test('keeps a partial mosaic when some tiles fail to load', async () => {
  const plan = planMosaic({ latitude: 39.68, longitude: -104.92, widthFeet: 400, depthFeet: 300, sourceId: 'esri' });
  let attempt = 0;
  const result = await composeMosaic(plan, {
    loadImage: async () => {
      attempt += 1;
      if (attempt % 2 === 0) throw new Error('tile unavailable');
      return { ok: true };
    },
    createCanvas: makeFakeCanvasFactory([])
  });
  assert.ok(result.loadedTiles > 0);
  assert.ok(result.loadedTiles < result.totalTiles);
});

test('fails clearly when no imagery loads at all', async () => {
  const plan = planMosaic({ latitude: 39.68, longitude: -104.92, widthFeet: 120, depthFeet: 80, sourceId: 'esri' });
  await assert.rejects(
    composeMosaic(plan, {
      loadImage: async () => { throw new Error('offline'); },
      createCanvas: makeFakeCanvasFactory([])
    }),
    /No map imagery is available/
  );
});

test('matches coverage polygons against a point', () => {
  const square = {
    type: 'Polygon',
    coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 40], [-105, 39]]]
  };
  assert.equal(geometryCoversPoint(square, -104.5, 39.5), true);
  assert.equal(geometryCoversPoint(square, -103.5, 39.5), false);
  assert.equal(geometryCoversPoint(null, -104.5, 39.5), false);
  assert.equal(geometryCoversPoint({ type: 'Point', coordinates: [0, 0] }, 0, 0), false);

  const multi = { type: 'MultiPolygon', coordinates: [square.coordinates] };
  assert.equal(geometryCoversPoint(multi, -104.5, 39.5), true);
});

test('builds tile URLs from index templates', () => {
  const build = buildTmsUrlBuilder('https://example.org/layer/x/{zoom}/{x}/{y}.jpg');
  assert.equal(build(21, 5, 7), 'https://example.org/layer/x/21/5/7.jpg');
  // Short {z} form and load-balancing switches both resolve.
  const alt = buildTmsUrlBuilder('https://{switch:a,b}.example.org/{z}/{x}/{y}.png');
  assert.equal(alt(19, 1, 2), 'https://a.example.org/19/1/2.png');
});

function makeIndex(entries) {
  const coverage = {
    type: 'Polygon',
    coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 40], [-105, 39]]]
  };
  return { features: entries.map((properties) => ({ geometry: coverage, properties })) };
}

test('selects the sharpest traceable local imagery for a point', () => {
  const index = makeIndex([
    { id: 'a', name: 'County 2023', license: 'public-domain', category: 'photo', type: 'tms', max_zoom: 22, url: 'https://a/{z}/{x}/{y}.jpg' },
    { id: 'b', name: 'County 2019', license: 'cc0', category: 'photo', type: 'tms', max_zoom: 21, url: 'https://b/{z}/{x}/{y}.jpg' },
    { id: 'c', name: 'Roads', category: 'map', type: 'tms', max_zoom: 22, url: 'https://c/{z}/{x}/{y}.png' },
    { id: 'd', name: 'Coarse', category: 'photo', type: 'tms', max_zoom: 19, url: 'https://d/{z}/{x}/{y}.jpg' },
    { id: 'e', name: 'Keyed', category: 'photo', type: 'tms', max_zoom: 22, url: 'https://e/{z}/{x}/{y}.jpg?k={apikey}' },
    { id: 'f', name: 'Overlay', category: 'photo', type: 'tms', max_zoom: 22, overlay: true, url: 'https://f/{z}/{x}/{y}.jpg' },
    { id: 'g', name: 'Wms', license: 'pddl', category: 'photo', type: 'wms', max_zoom: 23, url: 'https://g?bbox={bbox}' }
  ]);
  const found = findLocalImagery(index, -104.5, 39.5);
  // Non-photo, coarse, keyed, and overlay entries drop out. The bbox service ranks
  // first because it renders from the source raster at any resolution.
  assert.deepEqual(found.map((item) => item.id), ['g', 'a', 'b']);
});

test('returns nothing when the point falls outside every coverage area', () => {
  const index = makeIndex([
    { id: 'a', name: 'County', category: 'photo', type: 'tms', max_zoom: 22, url: 'https://a/{z}/{x}/{y}.jpg' }
  ]);
  assert.deepEqual(findLocalImagery(index, -90, 39.5), []);
  assert.deepEqual(findLocalImagery(null, -104.5, 39.5), []);
});

test('requires reusable public-data permission rather than OSM-only permission', () => {
  assert.equal(hasReusablePublicLicense({ license: 'public-domain' }), true);
  assert.equal(hasReusablePublicLicense({ license: 'CC0' }), true);
  assert.equal(hasReusablePublicLicense({ license_url: 'https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits' }), true);
  assert.equal(hasReusablePublicLicense({ permission_osm: 'explicit' }), false);
  assert.equal(hasReusablePublicLicense({ license_url: 'https://example.com/public-domain' }), false);
});

test('registers a discovered layer as a usable, non-embeddable source', () => {
  const source = registerDiscoveredSource({
    id: 'capcog-2022',
    name: 'CAPCOG Imagery (2022)',
    max_zoom: 22,
    min_zoom: 10,
    url: 'https://us-imagery.openstreetmap.org/layer/capcog-2022/{zoom}/{x}/{y}.jpg',
    attribution: { text: 'CAPCOG' }
  });
  // Declared zoom 22 is served by upscaling, so the usable ceiling is one below.
  assert.equal(source.maxZoom, 21);
  assert.equal(source.minZoom, 12, 'clamped to a sane floor');
  assert.equal(source.attribution, 'CAPCOG');
  // Third-party licences vary, so discovered imagery never embeds in a project file.
  assert.equal(source.embedInProjectFiles, false);
  assert.equal(getMapSource(source.id).id, source.id);
  assert.ok(source.tileUrl(21, 3, 4).endsWith('/capcog-2022/21/3/4.jpg'));
});

test('converts a ground extent into a Web Mercator bbox', () => {
  const latitude = 38.8976387;
  const bbox = groundExtentToMercatorBbox(-77.0365525, latitude, 80, 53);
  // Mercator units are inflated by 1/cos(latitude) relative to ground distance.
  const widthUnits = bbox.maxX - bbox.minX;
  const expected = (80 / 3.280839895) / Math.cos((latitude * Math.PI) / 180);
  assert.ok(Math.abs(widthUnits - expected) < 1e-6);
  assert.ok(bbox.maxY > bbox.minY && bbox.maxX > bbox.minX);
});

test('fills bbox templates for ArcGIS and WMS endpoints', () => {
  const arcgis = buildBboxUrlBuilder('https://x/ImageServer/exportImage?bbox={bbox}&imageSR={wkid}&bboxSR={wkid}&size={width},{height}');
  const url = arcgis({ minX: 1, minY: 2, maxX: 3, maxY: 4 }, 800, 600);
  assert.ok(url.includes('bbox=1,2,3,4'));
  assert.ok(url.includes('imageSR=3857'));
  assert.ok(url.includes('size=800,600'));

  const wms = buildBboxUrlBuilder('https://y/wms?BBOX={bbox}&WIDTH={width}&HEIGHT={height}&CRS={crs}');
  assert.ok(wms({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, 256, 128).includes('CRS=EPSG:3857'));
});

test('prefers a bbox service over a tile cache and caps cache zoom', () => {
  const coverage = {
    type: 'Polygon',
    coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 40], [-105, 39]]]
  };
  const index = {
    features: [
      { geometry: coverage, properties: { id: 'tiles', name: 'Tiles', license: 'cc0', category: 'photo', type: 'tms', max_zoom: 22, url: 'https://t/{z}/{x}/{y}.jpg' } },
      { geometry: coverage, properties: { id: 'county', name: 'County', license: 'public-domain', category: 'photo', type: 'wms', url: 'https://c?bbox={bbox}&width={width}&height={height}', available_projections: ['EPSG:3857'] } }
    ]
  };
  const found = findLocalImagery(index, -104.5, 39.5);
  assert.equal(found[0].id, 'county', 'bbox service ranks first');

  const bbox = registerDiscoveredSource(found[0]);
  assert.equal(bbox.kind, 'bbox');
  const cache = registerDiscoveredSource(found[1]);
  // Declared zoom 22 is upscaled in practice, so the cache is capped one level below.
  assert.equal(cache.kind, 'tiles');
  assert.equal(cache.maxZoom, 21);
});

test('drops WMS entries that cannot serve Web Mercator', () => {
  const coverage = {
    type: 'Polygon',
    coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 40], [-105, 39]]]
  };
  const index = {
    features: [{
      geometry: coverage,
      properties: { id: 'x', name: 'X', category: 'photo', type: 'wms', url: 'https://x?bbox={bbox}', available_projections: ['EPSG:4326'] }
    }]
  };
  assert.deepEqual(findLocalImagery(index, -104.5, 39.5), []);
});

test('plans a single request for a bbox source', () => {
  registerDiscoveredSource({
    id: 'county-test',
    name: 'County Test',
    type: 'wms',
    url: 'https://c?bbox={bbox}&width={width}&height={height}',
    available_projections: ['EPSG:3857']
  });
  const plan = planMosaic({
    latitude: 38.8976387,
    longitude: -77.0365525,
    widthFeet: 80,
    depthFeet: 53,
    sourceId: 'eli:county-test'
  });
  assert.equal(plan.kind, 'bbox');
  assert.equal(plan.tiles.length, 0);
  assert.ok(plan.imageUrl.includes('bbox='));
  // The requested pixel size is what sets the scale, and it beats a zoom-20 tile crop.
  assert.ok(plan.cropWidth > 800, `expected a large request, got ${plan.cropWidth}`);
  assert.ok(plan.feetPerPixel < 0.15);
});

test('composes a bbox source from its single image', async () => {
  registerDiscoveredSource({
    id: 'county-compose',
    name: 'County Compose',
    type: 'wms',
    url: 'https://c?bbox={bbox}&width={width}&height={height}',
    available_projections: ['EPSG:3857']
  });
  const plan = planMosaic({
    latitude: 39.6, longitude: -104.9, widthFeet: 80, depthFeet: 53, sourceId: 'eli:county-compose'
  });
  const result = await composeMosaic(plan, {
    loadImage: async () => ({ ok: true }),
    createCanvas: makeFakeCanvasFactory([])
  });
  assert.equal(result.totalTiles, 1);
  assert.equal(result.width, plan.cropWidth);

  await assert.rejects(
    composeMosaic(plan, {
      loadImage: async () => { throw new Error('down'); },
      createCanvas: makeFakeCanvasFactory([])
    }),
    /No map imagery is available/
  );
});
