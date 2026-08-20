/**
 * Map-sourced site references.
 *
 * Fetches an aerial tile mosaic for a real address and hands back an image whose
 * ground scale is known exactly, so a map underlay never needs the two-point
 * calibration step that imported screenshots require.
 *
 * Provider imagery is always a session-time underlay. Project files retain the
 * georeference and provenance needed to fetch it again, but never embed pixels.
 * The nationwide source is USGS NAIP Plus: public-domain orthophotography whose
 * dynamic service exposes substantially more detail than the cached USGS tiles.
 */

const TILE_SIZE = 256;
const EARTH_CIRCUMFERENCE_METERS = 40075016.686;
const METERS_TO_FEET = 3.280839895;

/** Highest tile count a single import may request, to stay polite to free tile servers. */
const maximumTilesPerImport = 64;

/**
 * Target width for the finished underlay texture.
 *
 * Zoom 20 only yields about 0.38 ft per pixel, so a typical 80 ft lot composes to
 * roughly 210 px of real imagery. Left at that size the GPU magnifies the texture
 * bilinearly across the canvas and it reads as very soft. Upscaling the crop once
 * with high-quality canvas resampling adds no detail, but it replaces that GPU
 * magnification with a better filter and holds up far more cleanly when the user
 * zooms in on the plan.
 */
const targetTextureWidth = 1400;
const maximumSupersample = 4;

export function chooseSupersample(cropWidth) {
  if (!(cropWidth > 0)) return 1;
  return Math.min(maximumSupersample, Math.max(1, Math.round(targetTextureWidth / cropWidth)));
}
/** Extra context drawn around the property so the lot edges are not flush to the border. */
export const mapContextMargin = 1.25;

export const mapSources = {
  usgs: {
    id: 'usgs',
    label: 'USGS NAIP Plus (public domain)',
    minZoom: 12,
    maxZoom: 20,
    kind: 'bbox',
    imageUrl: buildBboxUrlBuilder(
      'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage'
      + '?bbox={bbox}&bboxSR={wkid}&imageSR={wkid}&size={width},{height}'
      + '&format=jpg&interpolation=RSP_BilinearInterpolation&f=image'
    ),
    attribution: 'USGS, USDA, The National Map — public-domain orthoimagery',
    detailDescription: 'Source detail varies by location from about 0.5 to 3.3 ft per pixel.',
    embedInProjectFiles: false
  },
  // Retained only so plans created by older versions can still rehydrate. New
  // imports do not offer or default to this third-party basemap.
  esri: {
    id: 'esri',
    label: 'Esri World Imagery',
    minZoom: 12,
    // Zoom 21 exists in the tiling scheme but most US suburbs answer it with a
    // "Map data not yet available" placeholder, so 20 (~0.38 ft/px) is the
    // highest level that reliably returns real imagery.
    maxZoom: 20,
    // ArcGIS tile paths are ordered {zoom}/{row}/{column}.
    tileUrl: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    // Tracing is licensed; redistributing the raster in an exported file is not.
    embedInProjectFiles: false
  }
};

export const defaultMapSourceId = 'usgs';

/**
 * Layers discovered through the OSM Editor Layer Index for the current address.
 *
 * These are registered at runtime rather than hard-coded because high-resolution
 * orthoimagery in the US is published county by county.
 */
export const discoveredMapSources = new Map();

export function getMapSource(sourceId) {
  return mapSources[sourceId] || discoveredMapSources.get(sourceId) || mapSources[defaultMapSourceId];
}

/**
 * The OSM Editor Layer Index is a discovery catalogue for OpenStreetMap editors.
 * Inclusion alone is not permission for this application, so candidates pass a
 * separate, deliberately conservative public-data check below.
 */
export const editorLayerIndexUrl = 'https://osmlab.github.io/editor-layer-index/imagery.geojson';

function pointInRing(longitude, latitude, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > latitude) !== (yj > latitude)
      && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function geometryCoversPoint(geometry, longitude, latitude) {
  if (!geometry) return false;
  const polygons = geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];
  // Only the outer ring is checked; index coverage polygons do not use holes meaningfully.
  return polygons.some((polygon) => Array.isArray(polygon[0]) && pointInRing(longitude, latitude, polygon[0]));
}

const approvedFederalLicenseHosts = new Set([
  'usda.gov',
  'www.usda.gov',
  'fsa.usda.gov',
  'usgs.gov',
  'www.usgs.gov',
  'noaa.gov',
  'www.noaa.gov',
  'ngs.noaa.gov',
  'oceanservice.noaa.gov'
]);

/**
 * Accept only imagery carrying machine-readable public-domain/CC0 metadata or
 * an official US federal imagery license URL. `permission_osm` is intentionally
 * insufficient: that permission can require all traced work to be given to OSM.
 */
export function hasReusablePublicLicense(properties) {
  const license = String(properties?.license || properties?.license_id || '').toLowerCase();
  if (['public-domain', 'public domain', 'cc0', 'cc-0', 'pddl'].includes(license)) return true;
  if (typeof properties?.license_url !== 'string') return false;
  try {
    const url = new URL(properties.license_url);
    return url.protocol === 'https:' && approvedFederalLicenseHosts.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Convert a ground extent into an EPSG:3857 bounding box.
 *
 * Web Mercator units are not ground metres: one unit covers cos(latitude) metres
 * on the ground, so the requested extent has to be divided by that factor.
 */
export function groundExtentToMercatorBbox(longitude, latitude, widthFeet, depthFeet) {
  const radius = 6378137;
  const latRadians = (latitude * Math.PI) / 180;
  const centerX = radius * ((longitude * Math.PI) / 180);
  const centerY = radius * Math.log(Math.tan(Math.PI / 4 + latRadians / 2));
  const cosLat = Math.cos(latRadians);
  const halfWidth = (widthFeet / METERS_TO_FEET) / 2 / cosLat;
  const halfDepth = (depthFeet / METERS_TO_FEET) / 2 / cosLat;
  return {
    minX: centerX - halfWidth,
    minY: centerY - halfDepth,
    maxX: centerX + halfWidth,
    maxY: centerY + halfDepth
  };
}

/**
 * Fill an index URL template that requests a single image for a bounding box.
 *
 * ArcGIS `exportImage` and OGC WMS endpoints both serve arbitrary pixel sizes
 * straight from the source raster, so they expose the full native detail of county
 * orthoimagery rather than a pre-rendered tile pyramid that stops at some zoom.
 */
export function buildBboxUrlBuilder(template) {
  return (bbox, width, height) => template
    .replace(/\{bbox\}/gi, `${bbox.minX},${bbox.minY},${bbox.maxX},${bbox.maxY}`)
    .replace(/\{width\}/gi, String(width))
    .replace(/\{height\}/gi, String(height))
    .replace(/\{wkid\}/gi, '3857')
    .replace(/\{proj\}/gi, 'EPSG:3857')
    .replace(/\{crs\}/gi, 'EPSG:3857');
}

/** A `{switch:a,b}` style template cannot be resolved deterministically; pick the first option. */
function resolveUrlTemplate(template) {
  return template.replace(/\{switch:([^}]+)\}/g, (_, options) => options.split(',')[0].trim());
}

export function buildTmsUrlBuilder(template) {
  const resolved = resolveUrlTemplate(template);
  return (z, x, y) => resolved
    .replace(/\{zoom\}|\{z\}/g, String(z))
    .replace(/\{x\}/g, String(x))
    .replace(/\{y\}/g, String(y));
}

/**
 * Find imagery in the index that covers a point and beats the built-in sources.
 *
 * Only tile-template layers are returned. WMS and ArcGIS `exportImage` entries are
 * common in the index and often sharper still, but they need a bbox request path
 * rather than the z/x/y mosaic used here.
 */
export function findLocalImagery(indexGeoJson, longitude, latitude, { minZoom = 21 } = {}) {
  const features = Array.isArray(indexGeoJson?.features) ? indexGeoJson.features : [];
  return features
    .filter((feature) => {
      const properties = feature?.properties;
      if (!properties || properties.category !== 'photo' || properties.overlay === true) return false;
      if (!hasReusablePublicLicense(properties)) return false;
      if (typeof properties.url !== 'string') return false;
      if (/\{apikey\}|\{key\}/i.test(properties.url)) return false;
      if (properties.type === 'wms') {
        // A bbox endpoint serves any resolution, so its declared zoom is not a limit.
        return /\{bbox\}/i.test(properties.url)
          && (!Array.isArray(properties.available_projections)
            || properties.available_projections.includes('EPSG:3857'));
      }
      return properties.type === 'tms' && Number(properties.max_zoom) >= minZoom;
    })
    .filter((feature) => geometryCoversPoint(feature.geometry, longitude, latitude))
    .map((feature) => feature.properties)
    // Bbox services render from the source raster, so they outrank any tile cache.
    .sort((a, b) => {
      const kind = (a.type === 'wms' ? 1 : 0) - (b.type === 'wms' ? 1 : 0);
      return kind !== 0 ? -kind : Number(b.max_zoom || 0) - Number(a.max_zoom || 0);
    });
}

/**
 * Turn an index entry into a source this module can fetch from.
 *
 * Tile caches are capped one level below their declared maximum. Index entries
 * routinely advertise a zoom the cache will serve by upscaling — CAPCOG publishes
 * zoom 22 but its real detail stops at 21 — and an upscaled tile looks worse than
 * the honest level below it.
 */
export function registerDiscoveredSource(properties) {
  const id = `eli:${properties.id || properties.name}`;
  const isBbox = properties.type === 'wms';
  const declaredMax = Number(properties.max_zoom) || 20;
  const source = {
    id,
    label: properties.name,
    minZoom: Math.max(12, Number(properties.min_zoom) || 12),
    maxZoom: isBbox ? 22 : Math.min(21, Math.max(12, declaredMax - 1)),
    attribution: properties.attribution?.text || properties.name,
    licenseUrl: properties.license_url || '',
    detailDescription: 'Local public imagery; verify important dimensions in the field.',
    // Remote pixels remain transient even when their underlying data is public.
    embedInProjectFiles: false,
    discovered: true,
    kind: isBbox ? 'bbox' : 'tiles'
  };
  if (isBbox) {
    source.imageUrl = buildBboxUrlBuilder(properties.url);
  } else {
    source.tileUrl = buildTmsUrlBuilder(properties.url);
  }
  discoveredMapSources.set(id, source);
  return source;
}

/** Ground distance covered by one pixel, in meters, at a given latitude and zoom. */
export function groundResolutionMeters(latitude, zoom) {
  const clamped = Math.min(85.05112878, Math.max(-85.05112878, latitude));
  return (EARTH_CIRCUMFERENCE_METERS * Math.cos((clamped * Math.PI) / 180)) / (TILE_SIZE * 2 ** zoom);
}

/** Ground distance covered by one pixel, in feet. This is what replaces manual calibration. */
export function feetPerPixel(latitude, zoom) {
  return groundResolutionMeters(latitude, zoom) * METERS_TO_FEET;
}

/** Project a coordinate to absolute Web Mercator pixel space at the given zoom. */
export function lonLatToGlobalPixel(longitude, latitude, zoom) {
  const clampedLat = Math.min(85.05112878, Math.max(-85.05112878, latitude));
  const scale = TILE_SIZE * 2 ** zoom;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  return {
    px: ((longitude + 180) / 360) * scale,
    py: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale
  };
}

/**
 * Pick the sharpest zoom whose mosaic stays inside the tile budget.
 * Falls back toward coarser imagery rather than refusing the import.
 */
export function chooseZoom(latitude, widthFeet, depthFeet, source, tileBudget = maximumTilesPerImport) {
  for (let zoom = source.maxZoom; zoom > source.minZoom; zoom -= 1) {
    const resolution = feetPerPixel(latitude, zoom);
    const tilesAcross = Math.ceil(widthFeet / resolution / TILE_SIZE) + 1;
    const tilesDown = Math.ceil(depthFeet / resolution / TILE_SIZE) + 1;
    if (tilesAcross * tilesDown <= tileBudget) return zoom;
  }
  return source.minZoom;
}

/**
 * Work out every tile needed to cover a property-sized footprint, plus the crop
 * rectangle that trims the tile grid back to the exact requested extent.
 */
export function planMosaic({
  latitude,
  longitude,
  widthFeet,
  depthFeet,
  sourceId = defaultMapSourceId,
  tileBudget = maximumTilesPerImport
}) {
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 85.05112878) {
    throw new Error('That location is outside the supported map range.');
  }
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new Error('That location is outside the supported map range.');
  }
  if (!(widthFeet > 0) || !(depthFeet > 0)) {
    throw new Error('The property needs a width and depth before importing a map.');
  }

  const source = getMapSource(sourceId);
  const zoom = chooseZoom(latitude, widthFeet, depthFeet, source, tileBudget);
  const resolution = feetPerPixel(latitude, zoom);

  // A bbox service renders the whole extent in one request at whatever size we ask
  // for, so there is no tile grid to assemble and no crop to trim.
  if (source.kind === 'bbox') {
    const nativeWidth = Math.max(1, Math.round(widthFeet / resolution));
    const supersample = chooseSupersample(nativeWidth);
    const requestWidth = Math.min(4096, nativeWidth * supersample);
    const requestHeight = Math.max(1, Math.round(requestWidth * (depthFeet / widthFeet)));
    return {
      sourceId: source.id,
      attribution: source.attribution,
      kind: 'bbox',
      zoom,
      feetPerPixel: widthFeet / requestWidth,
      widthFeet,
      depthFeet,
      tiles: [],
      imageUrl: source.imageUrl(
        groundExtentToMercatorBbox(longitude, latitude, widthFeet, depthFeet),
        requestWidth,
        requestHeight
      ),
      cropWidth: requestWidth,
      cropHeight: requestHeight,
      supersample: 1
    };
  }

  const cropWidth = Math.max(1, Math.round(widthFeet / resolution));
  const cropHeight = Math.max(1, Math.round(depthFeet / resolution));

  const center = lonLatToGlobalPixel(longitude, latitude, zoom);
  const left = center.px - cropWidth / 2;
  const top = center.py - cropHeight / 2;

  const firstTileX = Math.floor(left / TILE_SIZE);
  const firstTileY = Math.floor(top / TILE_SIZE);
  const lastTileX = Math.floor((left + cropWidth - 1) / TILE_SIZE);
  const lastTileY = Math.floor((top + cropHeight - 1) / TILE_SIZE);

  const tileSpan = 2 ** zoom;
  const tiles = [];
  for (let tileY = firstTileY; tileY <= lastTileY; tileY += 1) {
    for (let tileX = firstTileX; tileX <= lastTileX; tileX += 1) {
      // Wrap horizontally at the antimeridian; vertical tiles outside the grid do not exist.
      if (tileY < 0 || tileY >= tileSpan) continue;
      const wrappedX = ((tileX % tileSpan) + tileSpan) % tileSpan;
      tiles.push({
        zoom,
        x: wrappedX,
        y: tileY,
        url: source.tileUrl(zoom, wrappedX, tileY),
        drawX: (tileX - firstTileX) * TILE_SIZE,
        drawY: (tileY - firstTileY) * TILE_SIZE
      });
    }
  }

  return {
    sourceId: source.id,
    attribution: source.attribution,
    zoom,
    feetPerPixel: resolution,
    widthFeet,
    depthFeet,
    tiles,
    mosaicWidth: (lastTileX - firstTileX + 1) * TILE_SIZE,
    mosaicHeight: (lastTileY - firstTileY + 1) * TILE_SIZE,
    cropX: left - firstTileX * TILE_SIZE,
    cropY: top - firstTileY * TILE_SIZE,
    cropWidth,
    cropHeight,
    supersample: chooseSupersample(cropWidth)
  };
}

/** Nominatim honours CORS and resolves to rooftop coordinates for most US addresses. */
export function buildGeocodeUrl(query, limit = 5) {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    countrycodes: 'us',
    limit: String(limit)
  });
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

export function parseGeocodeResponse(payload) {
  if (!Array.isArray(payload)) return [];
  return payload
    .map((entry) => ({
      latitude: Number(entry?.lat),
      longitude: Number(entry?.lon),
      label: typeof entry?.display_name === 'string' ? entry.display_name : ''
    }))
    .filter((match) => (
      Number.isFinite(match.latitude)
      && Number.isFinite(match.longitude)
      && Math.abs(match.latitude) <= 85.05112878
      && Math.abs(match.longitude) <= 180
      && match.label !== ''
    ));
}

/** Trim a Nominatim display name down to something that fits the reference label. */
export function shortenPlaceLabel(label, maxParts = 3) {
  return label.split(',').slice(0, maxParts).map((part) => part.trim()).filter(Boolean).join(', ');
}

function defaultLoadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load map tile: ${url}`));
    image.src = url;
  });
}

function defaultCreateCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Draw the planned tiles into a single cropped image.
 *
 * Tiles are fetched with `crossOrigin` set so the canvas stays untainted and the
 * result can still be read back with `toDataURL`. Individual tile failures are
 * tolerated: a partial mosaic is more useful than no underlay at all.
 */
export async function composeMosaic(plan, {
  loadImage = defaultLoadImage,
  createCanvas = defaultCreateCanvas,
  // These crops are small, so favour fidelity over bytes; the tiles are already
  // JPEG and a second lossy pass at a low quality shows.
  quality = 0.94
} = {}) {
  if (plan.kind === 'bbox') {
    const image = await loadImage(plan.imageUrl).catch(() => null);
    if (!image) throw new Error('No map imagery is available for that location.');
    const canvas = createCanvas(plan.cropWidth, plan.cropHeight);
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, plan.cropWidth, plan.cropHeight);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', quality),
      loadedTiles: 1,
      totalTiles: 1,
      width: plan.cropWidth,
      height: plan.cropHeight
    };
  }

  const mosaic = createCanvas(plan.mosaicWidth, plan.mosaicHeight);
  const mosaicContext = mosaic.getContext('2d');

  const results = await Promise.allSettled(plan.tiles.map((tile) => loadImage(tile.url)));
  let loadedTiles = 0;
  results.forEach((result, index) => {
    if (result.status !== 'fulfilled') return;
    const tile = plan.tiles[index];
    mosaicContext.drawImage(result.value, tile.drawX, tile.drawY, TILE_SIZE, TILE_SIZE);
    loadedTiles += 1;
  });

  if (loadedTiles === 0) {
    throw new Error('No map imagery is available for that location.');
  }

  const scale = plan.supersample || 1;
  const outputWidth = plan.cropWidth * scale;
  const outputHeight = plan.cropHeight * scale;
  const cropped = createCanvas(outputWidth, outputHeight);
  const croppedContext = cropped.getContext('2d');
  croppedContext.imageSmoothingEnabled = true;
  croppedContext.imageSmoothingQuality = 'high';
  croppedContext.drawImage(
    mosaic,
    plan.cropX,
    plan.cropY,
    plan.cropWidth,
    plan.cropHeight,
    0,
    0,
    outputWidth,
    outputHeight
  );

  return {
    dataUrl: cropped.toDataURL('image/jpeg', quality),
    loadedTiles,
    totalTiles: plan.tiles.length,
    width: outputWidth,
    height: outputHeight
  };
}
