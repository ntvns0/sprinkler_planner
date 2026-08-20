/**
 * Coverage analysis by application rate.
 *
 * The engine samples the property on a grid and accumulates how much water
 * each sample receives, in inches per hour, rather than asking the yes/no
 * question of whether some head reaches it. That distinction is the whole
 * point. Consider full-circle heads of radius r on a square grid spaced r*sqrt2
 * apart: every circle just touches its neighbours, so a yes/no test reports
 * complete coverage with the fewest possible heads. But the point in the middle
 * of four such heads sits exactly at the edge of all four throws, where a real
 * nozzle applies almost nothing. It is the driest spot in the yard, and a
 * yes/no test scores it as the best covered.
 *
 * So heads apply water on a radial taper rather than a flat disc, real nozzles
 * are overlapped roughly head to head to sum flat, and the metric that matters
 * is distribution uniformity. Dry area falls out of the same pass as the region
 * receiving nothing.
 */

import {
  getHeadFootprint,
  getHeadFootprintArea,
  getHeadPeakRate,
  getHeadReach,
  headIrrigatesTurf
} from './catalog.js';
import {
  localToWorld,
  normalizeAngle,
  worldToLocal
} from './planner.js';

const defaultResolution = 1;
const defaultMaximumSamples = 250_000;
const geometryEpsilon = 1e-9;

/**
 * Sample spacings the analysis is allowed to use, in feet.
 *
 * Snapping to a ladder keeps the reported numbers stable: a continuously
 * adapted spacing makes the score twitch whenever the lot is nudged by a foot,
 * which reads as the tool being unsure rather than the plan having changed.
 */
export const resolutionLadder = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12];

/**
 * Radial application profile, as a fraction of the head's peak rate.
 *
 * Real nozzles throw close to evenly across the inner part of their radius and
 * fall away to nothing at the edge. Overlapping two of these at a spacing equal
 * to their radius sums to a near-flat rate, which is exactly why head-to-head
 * spacing is the industry rule.
 */
function taperAtFraction(fraction) {
  if (fraction <= 0.4) return 1;
  if (fraction >= 1) return 0;
  return (1 - fraction) / 0.6;
}

/**
 * Area-weighted mean of the taper, computed once so the profile stays
 * water-conserving. Scaling by its reciprocal means the rate integrated over a
 * head's footprint still equals the water the nozzle actually delivers, no
 * matter how the profile is later reshaped.
 */
const taperNormalization = (() => {
  const steps = 20_000;
  let total = 0;
  for (let index = 0; index < steps; index += 1) {
    const fraction = (index + 0.5) / steps;
    total += taperAtFraction(fraction) * 2 * fraction * (1 / steps);
  }
  return total;
})();

function percentage(count, total) {
  return total ? (count / total) * 100 : 0;
}

function getRectangleCorners(rectangle) {
  const halfWidth = Number(rectangle.width) / 2;
  const halfDepth = Number(rectangle.depth) / 2;
  return [
    { x: -halfWidth, z: -halfDepth },
    { x: halfWidth, z: -halfDepth },
    { x: halfWidth, z: halfDepth },
    { x: -halfWidth, z: halfDepth }
  ].map((point) => localToWorld(point, rectangle));
}

function chooseResolution(bounds, requestedResolution, maximumSamples) {
  const width = Math.max(0, bounds.maxX - bounds.minX);
  const depth = Math.max(0, bounds.maxZ - bounds.minZ);
  const requested = Number(requestedResolution) > 0 ? Number(requestedResolution) : defaultResolution;
  const fits = (spacing) => Math.ceil(width / spacing) * Math.ceil(depth / spacing) <= maximumSamples;

  const candidates = resolutionLadder.filter((spacing) => spacing >= requested - geometryEpsilon);
  const usable = candidates.find(fits);
  if (usable) return usable;

  // Larger than the ladder covers: keep doubling its coarsest rung.
  let spacing = resolutionLadder[resolutionLadder.length - 1];
  while (!fits(spacing) && spacing < 1e6) spacing *= 2;
  return spacing;
}

export function isPointInPolygon(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;

  let inside = false;
  for (let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current, current += 1) {
    const start = polygon[current];
    const end = polygon[previous];
    const crossesRay = (start.z > point.z) !== (end.z > point.z)
      && point.x < ((end.x - start.x) * (point.z - start.z)) / (end.z - start.z) + start.x;
    if (crossesRay) inside = !inside;
  }
  return inside;
}

export function isPointInRotatedRectangle(point, rectangle) {
  if (
    !rectangle
    || !Number.isFinite(Number(rectangle.width))
    || !Number.isFinite(Number(rectangle.depth))
    || Number(rectangle.width) <= 0
    || Number(rectangle.depth) <= 0
  ) {
    return false;
  }

  const local = worldToLocal(point, rectangle);
  return Math.abs(local.x) <= Number(rectangle.width) / 2 + geometryEpsilon
    && Math.abs(local.z) <= Number(rectangle.depth) / 2 + geometryEpsilon;
}

export function isPointInDesignatedIrrigationZone(point, { boundary, lawnAreas = [], exclusions = [] }) {
  const boundaryPoints = boundary?.points;
  if (!Array.isArray(boundaryPoints) || boundaryPoints.length < 3) return false;
  if (!isPointInPolygon(point, boundaryPoints)) return false;

  const visibleLawns = (Array.isArray(lawnAreas) ? lawnAreas : []).filter(
    (area) => area?.visible !== false && Number(area.width) > 0 && Number(area.depth) > 0
  );
  if (visibleLawns.length > 0 && !visibleLawns.some((area) => isPointInRotatedRectangle(point, area))) {
    return false;
  }

  const visibleExclusions = (Array.isArray(exclusions) ? exclusions : []).filter(
    (item) => item?.visible !== false
  );
  if (visibleExclusions.some((item) => isPointInRotatedRectangle(point, item))) {
    return false;
  }

  return true;
}

/**
 * Pre-resolve everything about a head that does not change per sample.
 *
 * The sampler evaluates every head against every grid point, so trigonometry
 * and catalog lookups are hoisted out of that loop.
 */
export function prepareSprinkler(sprinkler) {
  const footprint = getHeadFootprint(sprinkler);
  const reach = getHeadReach(sprinkler);
  const peakRate = getHeadPeakRate(sprinkler) / taperNormalization;
  const direction = normalizeAngle(sprinkler?.direction);
  const radians = (direction * Math.PI) / 180;

  return {
    id: sprinkler?.id,
    x: Number(sprinkler?.x) || 0,
    z: Number(sprinkler?.z) || 0,
    reach,
    reachSquared: reach * reach,
    footprint,
    // Strip patterns spray evenly across a rectangle, so they carry no taper
    // and their peak rate is simply flow spread over the pattern.
    peakRate: footprint.kind === 'strip' ? getHeadPeakRate(sprinkler) : peakRate,
    halfArc: footprint.kind === 'sector' ? footprint.arc / 2 : 0,
    direction,
    cos: Math.cos(radians),
    sin: Math.sin(radians),
    irrigatesTurf: headIrrigatesTurf(sprinkler),
    valveId: sprinkler?.valveId ?? null,
    usable: reach > 0 && Number.isFinite(peakRate) && peakRate > 0 && sprinkler?.visible !== false
  };
}

function rateAt(prepared, x, z) {
  if (!prepared.usable) return 0;
  const dx = x - prepared.x;
  const dz = z - prepared.z;
  const distanceSquared = dx * dx + dz * dz;
  if (distanceSquared > prepared.reachSquared + geometryEpsilon) return 0;

  if (prepared.footprint.kind === 'strip') {
    const along = prepared.cos * dx + prepared.sin * dz;
    const across = -prepared.sin * dx + prepared.cos * dz;
    const { alongMin, alongMax, acrossMin, acrossMax } = prepared.footprint;
    const inside = along >= alongMin - geometryEpsilon
      && along <= alongMax + geometryEpsilon
      && across >= acrossMin - geometryEpsilon
      && across <= acrossMax + geometryEpsilon;
    return inside ? prepared.peakRate : 0;
  }

  // A point at the head itself has no bearing from it — atan2(0, 0) is 0, which
  // would put the head's own base outside its arc unless it happened to aim due
  // east. The ground under a nozzle is watered whichever way it points.
  if (prepared.footprint.arc < 360 && distanceSquared > geometryEpsilon) {
    const pointDirection = normalizeAngle((Math.atan2(dz, dx) * 180) / Math.PI);
    const angularDifference = Math.abs(((pointDirection - prepared.direction + 540) % 360) - 180);
    if (angularDifference > prepared.halfArc + geometryEpsilon) return 0;
  }

  const distance = Math.sqrt(distanceSquared);
  return prepared.peakRate * taperAtFraction(prepared.reach > 0 ? distance / prepared.reach : 1);
}

/** Water a single head puts on a point, in inches per hour. */
export function getSprinklerRateAtPoint(point, sprinkler) {
  return rateAt(prepareSprinkler(sprinkler), Number(point?.x) || 0, Number(point?.z) || 0);
}

/**
 * The same rate, for a head already run through `prepareSprinkler`.
 *
 * Callers that evaluate one head against many points — the sampler here, and the
 * layout generator deciding where the ground is thinnest — would otherwise redo
 * the catalog lookups and trigonometry per point.
 */
export function getPreparedSprinklerRate(prepared, x, z) {
  return rateAt(prepared, x, z);
}

/**
 * Whether a head reaches a point at all.
 *
 * Retained for the 3D overspray overlay, which needs the footprint outline
 * rather than the rate. Scoring deliberately does not use this.
 */
export function isPointCoveredBySprinkler(point, sprinkler) {
  return getSprinklerRateAtPoint(point, sprinkler) > 0;
}

/**
 * Total sprayed footprint divided by the ground that needs water.
 *
 * A cheap under-heading signal that needs no sampling, but it counts water
 * thrown past the lawn edge, so perimeter heads inflate it. The sampled
 * `overlapIndex` is the figure to judge a layout by; this one is for quick
 * feedback while the plan is still being sketched.
 */
export function calculateSprayedAreaRatio(sprinklers, irrigatedArea) {
  if (!(irrigatedArea > 0)) return 0;
  const sprayed = (Array.isArray(sprinklers) ? sprinklers : [])
    .filter((head) => head?.visible !== false && headIrrigatesTurf(head))
    .reduce((total, head) => total + getHeadFootprintArea(head), 0);
  return sprayed / irrigatedArea;
}

/**
 * Distribution uniformity of the low quarter, the industry measure.
 *
 * The mean of the driest 25% of the yard divided by the mean overall. Run times
 * are set by the driest area, so this is what decides how much the rest is
 * overwatered to keep that part alive. Roughly: 0.70 and up is good, 0.55 to
 * 0.70 is acceptable, below 0.50 is poor.
 */
export function calculateUniformity(rates) {
  if (!rates.length) return { du: 0, cu: 0, mean: 0, lowQuarterMean: 0 };

  const mean = rates.reduce((total, rate) => total + rate, 0) / rates.length;
  if (mean <= 0) return { du: 0, cu: 0, mean: 0, lowQuarterMean: 0 };

  const sorted = Float64Array.from(rates).sort();
  const quarterCount = Math.max(1, Math.floor(sorted.length / 4));
  let lowQuarterTotal = 0;
  for (let index = 0; index < quarterCount; index += 1) lowQuarterTotal += sorted[index];
  const lowQuarterMean = lowQuarterTotal / quarterCount;

  let absoluteDeviation = 0;
  for (let index = 0; index < rates.length; index += 1) absoluteDeviation += Math.abs(rates[index] - mean);

  return {
    du: lowQuarterMean / mean,
    cu: Math.max(0, 1 - absoluteDeviation / rates.length / mean),
    mean,
    lowQuarterMean
  };
}

/**
 * Largest connected run of dry ground, found by flood fill over the sample grid.
 *
 * A dry percentage on its own is not actionable: three percent spread as thin
 * seams between well-overlapped heads is invisible on the lawn, while the same
 * three percent gathered in one corner is a patch that browns out in July.
 */
function findDryPatches(dryGrid, columns, rows, bounds, resolution) {
  const visited = new Uint8Array(dryGrid.length);
  const patches = [];
  const queue = new Int32Array(dryGrid.length);

  for (let start = 0; start < dryGrid.length; start += 1) {
    if (!dryGrid[start] || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail] = start;
    tail += 1;
    visited[start] = 1;
    let cells = 0;
    let sumColumn = 0;
    let sumRow = 0;

    while (head < tail) {
      const index = queue[head];
      head += 1;
      const column = index % columns;
      const row = (index - column) / columns;
      cells += 1;
      sumColumn += column;
      sumRow += row;

      const neighbors = [
        column > 0 ? index - 1 : -1,
        column < columns - 1 ? index + 1 : -1,
        row > 0 ? index - columns : -1,
        row < rows - 1 ? index + columns : -1
      ];
      for (const neighbor of neighbors) {
        if (neighbor < 0 || visited[neighbor] || !dryGrid[neighbor]) continue;
        visited[neighbor] = 1;
        queue[tail] = neighbor;
        tail += 1;
      }
    }

    patches.push({
      cells,
      area: cells * resolution ** 2,
      centroid: {
        x: bounds.minX + (sumColumn / cells + 0.5) * resolution,
        z: bounds.minZ + (sumRow / cells + 0.5) * resolution
      }
    });
  }

  patches.sort((first, second) => second.area - first.area);
  return patches;
}

function emptyResult(status, resolution) {
  return {
    status,
    resolution: Number(resolution) || defaultResolution,
    sampleArea: 0,
    turfArea: 0,
    sampleCount: 0,
    counts: { dry: 0, single: 0, overlap: 0 },
    percentages: { dry: 0, single: 0, overlap: 0 },
    uniformity: { du: 0, cu: 0, mean: 0, lowQuarterMean: 0 },
    dryPatches: { count: 0, largestArea: 0, largest: null, list: [] },
    overspray: { area: 0, gpm: 0, fraction: 0, byHead: [] },
    overlapIndex: 0,
    sprayedAreaRatio: 0,
    samples: undefined
  };
}

export function analyzeLawnCoverage({
  boundary,
  lawnAreas,
  sprinklers,
  exclusions = [],
  resolution = defaultResolution,
  maximumSamples = defaultMaximumSamples,
  includeSamples = false,
  includeOverspray = true
}) {
  const visibleLawns = (Array.isArray(lawnAreas) ? lawnAreas : []).filter(
    (area) => area?.visible !== false && Number(area.width) > 0 && Number(area.depth) > 0
  );
  const boundaryPoints = boundary?.points;
  if (!visibleLawns.length) return emptyResult('no-lawn-areas', resolution);
  if (!Array.isArray(boundaryPoints) || boundaryPoints.length < 3) {
    return emptyResult('invalid-boundary', resolution);
  }

  // Only heads that water turf take part in coverage scoring. Drip and bubblers
  // irrigate plants, so counting their footprint as lawn coverage would credit
  // a plan for turf that nothing is actually watering.
  const prepared = (Array.isArray(sprinklers) ? sprinklers : [])
    .map(prepareSprinkler)
    .filter((head) => head.usable && head.irrigatesTurf);

  const visibleExclusions = (Array.isArray(exclusions) ? exclusions : []).filter(
    (item) => item?.visible !== false
  );

  // Sampling spans the turf plus anywhere a head can throw, so water landing on
  // hardscape or past the lot line is measured rather than ignored.
  const lawnCorners = visibleLawns.flatMap(getRectangleCorners);
  const sprayCorners = includeOverspray
    ? prepared.flatMap((head) => [
        { x: head.x - head.reach, z: head.z - head.reach },
        { x: head.x + head.reach, z: head.z + head.reach }
      ])
    : [];
  const allCorners = [...lawnCorners, ...sprayCorners];
  const bounds = {
    minX: Math.min(...allCorners.map((point) => point.x)),
    maxX: Math.max(...allCorners.map((point) => point.x)),
    minZ: Math.min(...allCorners.map((point) => point.z)),
    maxZ: Math.max(...allCorners.map((point) => point.z))
  };

  const safeMaximumSamples = Number(maximumSamples) > 0
    ? Math.max(1, Math.floor(Number(maximumSamples)))
    : defaultMaximumSamples;
  const effectiveResolution = chooseResolution(bounds, resolution, safeMaximumSamples);
  const columns = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / effectiveResolution));
  const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / effectiveResolution));
  const sampleArea = effectiveResolution ** 2;

  const counts = { dry: 0, single: 0, overlap: 0 };
  const samples = includeSamples ? [] : undefined;
  const turfRates = [];
  const dryGrid = new Uint8Array(columns * rows);
  const oversprayByHead = new Map();
  let oversprayCells = 0;
  let oversprayRateTotal = 0;
  let turfCoverageTotal = 0;

  for (let row = 0; row < rows; row += 1) {
    const z = bounds.minZ + (row + 0.5) * effectiveResolution;
    for (let column = 0; column < columns; column += 1) {
      const x = bounds.minX + (column + 0.5) * effectiveResolution;
      const point = { x, z };

      const isTurf = isPointInPolygon(point, boundaryPoints)
        && visibleLawns.some((area) => isPointInRotatedRectangle(point, area))
        && !visibleExclusions.some((item) => isPointInRotatedRectangle(point, item));

      let rate = 0;
      let coverageCount = 0;
      for (let index = 0; index < prepared.length; index += 1) {
        const contribution = rateAt(prepared[index], x, z);
        if (contribution <= 0) continue;
        rate += contribution;
        coverageCount += 1;
        if (!isTurf && includeOverspray) {
          const head = prepared[index];
          oversprayByHead.set(head.id, (oversprayByHead.get(head.id) || 0) + contribution);
        }
      }

      if (isTurf) {
        turfRates.push(rate);
        turfCoverageTotal += coverageCount;
        if (coverageCount === 0) {
          counts.dry += 1;
          dryGrid[row * columns + column] = 1;
        } else if (coverageCount === 1) counts.single += 1;
        else counts.overlap += 1;
        if (samples) samples.push({ x, z, rate, coverageCount });
      } else if (rate > 0 && includeOverspray) {
        oversprayCells += 1;
        oversprayRateTotal += rate;
      }
    }
  }

  if (!turfRates.length) return emptyResult('no-turf-samples', effectiveResolution);

  const turfArea = turfRates.length * sampleArea;
  const uniformity = calculateUniformity(turfRates);
  const dryPatches = findDryPatches(dryGrid, columns, rows, bounds, effectiveResolution);

  // Rate over an area converts straight back to flow: gpm = in/hr * sq ft / 96.3.
  const oversprayGpm = (oversprayRateTotal * sampleArea) / 96.3;
  const totalGpm = (Array.isArray(sprinklers) ? sprinklers : [])
    .filter((head) => head?.visible !== false && headIrrigatesTurf(head))
    .reduce((total, head) => total + (Number(head.flow) || 0), 0);

  return {
    status: 'ready',
    resolution: effectiveResolution,
    sampleArea,
    turfArea,
    sampleCount: turfRates.length,
    counts,
    percentages: {
      dry: percentage(counts.dry, turfRates.length),
      single: percentage(counts.single, turfRates.length),
      overlap: percentage(counts.overlap, turfRates.length)
    },
    uniformity,
    dryPatches: {
      count: dryPatches.length,
      largestArea: dryPatches[0]?.area || 0,
      largest: dryPatches[0] || null,
      // Bounded so a shredded layout cannot return thousands of specks; the
      // layout generator repairs the worst patches first anyway.
      list: dryPatches.slice(0, 24)
    },
    overspray: {
      area: oversprayCells * sampleArea,
      gpm: oversprayGpm,
      fraction: totalGpm > 0 ? Math.min(1, oversprayGpm / totalGpm) : 0,
      byHead: [...oversprayByHead.entries()]
        .map(([headId, rateTotal]) => ({ headId, gpm: (rateTotal * sampleArea) / 96.3 }))
        .sort((first, second) => second.gpm - first.gpm)
    },
    // Mean number of heads reaching each point of turf.
    //
    // Measuring overlap on the ground rather than from footprint areas makes it
    // independent of how much water is thrown past the lawn edge, so it matches
    // the lattice geometry it is judged against: full-circle heads at
    // head-to-head spacing give pi on a square grid and about 3.6 on a
    // triangular one, while the tangent-packed layout a naive "fewest heads"
    // objective converges on gives 1.57.
    overlapIndex: turfCoverageTotal / turfRates.length,
    sprayedAreaRatio: calculateSprayedAreaRatio(sprinklers, turfArea),
    samples
  };
}
