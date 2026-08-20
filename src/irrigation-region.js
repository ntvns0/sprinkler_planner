/**
 * The irrigated region.
 *
 * Every decision a layout makes — head size, arc, spacing, zoning — follows from
 * the ground that actually needs water: the property boundary, intersected with
 * the visible lawn sections, minus the hardscape. Reasoning about the lawn
 * rectangles instead is what makes a head beside a patio face the wrong way. It
 * is interior to its rectangle, so a grid-index test calls it interior, while on
 * the ground it sits on the region's border and should be throwing away from the
 * stone.
 *
 * Two representations are kept, because they answer different questions:
 *
 *   The exact predicate. `contains` is the real geometry, so placement, arcs,
 *   and pipe routing never inherit a raster's staircase edges.
 *
 *   A raster. Questions about shape rather than membership — how wide is this
 *   piece of lawn, is the side yard connected to the back — have no closed form
 *   over a union of rotated rectangles, so they are answered on a grid.
 */

import { isPointInDesignatedIrrigationZone } from './coverage-analysis.js';
import { localToWorld, normalizeAngle } from './planner.js';

const defaultCellSize = 1;
const maximumCells = 150_000;
const borderEpsilon = 0.05;

/** Chamfer weights approximating Euclidean distance on a square grid. */
const orthogonalStep = 0.9539;
const diagonalStep = 1.3459;

function rectangleCorners(rectangle) {
  const halfWidth = Number(rectangle.width) / 2;
  const halfDepth = Number(rectangle.depth) / 2;
  return [
    { x: -halfWidth, z: -halfDepth },
    { x: halfWidth, z: -halfDepth },
    { x: halfWidth, z: halfDepth },
    { x: -halfWidth, z: halfDepth }
  ].map((point) => localToWorld(point, rectangle));
}

function toEdges(points) {
  return points.map((start, index) => ({ start, end: points[(index + 1) % points.length] }));
}

function chooseCellSize(bounds, requested) {
  const width = Math.max(0, bounds.maxX - bounds.minX);
  const depth = Math.max(0, bounds.maxZ - bounds.minZ);
  let size = Number(requested) > 0 ? Number(requested) : defaultCellSize;
  while (Math.ceil(width / size) * Math.ceil(depth / size) > maximumCells && size < 1e6) size *= 2;
  return size;
}

/**
 * Distance from every region cell to the nearest cell outside it, in feet.
 *
 * Two chamfer passes rather than an exact transform: the result feeds a head-size
 * choice made in discrete nozzle steps, so a fraction of a foot cannot change
 * the answer.
 */
function distanceTransform(mask, columns, rows, cellSize) {
  const distance = new Float32Array(mask.length);
  const far = columns + rows + 2;
  for (let index = 0; index < mask.length; index += 1) distance[index] = mask[index] ? far : 0;

  const relax = (index, neighbor, step) => {
    const candidate = distance[neighbor] + step;
    if (candidate < distance[index]) distance[index] = candidate;
  };

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      if (!mask[index]) continue;
      if (column > 0) relax(index, index - 1, orthogonalStep);
      if (row > 0) relax(index, index - columns, orthogonalStep);
      if (row > 0 && column > 0) relax(index, index - columns - 1, diagonalStep);
      if (row > 0 && column < columns - 1) relax(index, index - columns + 1, diagonalStep);
    }
  }
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      const index = row * columns + column;
      if (!mask[index]) continue;
      if (column < columns - 1) relax(index, index + 1, orthogonalStep);
      if (row < rows - 1) relax(index, index + columns, orthogonalStep);
      if (row < rows - 1 && column < columns - 1) relax(index, index + columns + 1, diagonalStep);
      if (row < rows - 1 && column > 0) relax(index, index + columns - 1, diagonalStep);
    }
  }

  for (let index = 0; index < distance.length; index += 1) distance[index] *= cellSize;
  return distance;
}

/**
 * Connected pieces of the region.
 *
 * A side yard and a back lawn are different design problems even when the user
 * drew them as one selection, so each piece gets its own head size rather than
 * inheriting an average of the two.
 */
function findComponents(mask, columns, rows, bounds, cellSize, distance) {
  const labels = new Int32Array(mask.length).fill(-1);
  const components = [];
  const queue = new Int32Array(mask.length);

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start] >= 0) continue;

    const id = components.length;
    let head = 0;
    let tail = 0;
    queue[tail] = start;
    tail += 1;
    labels[start] = id;
    let cells = 0;
    let sumColumn = 0;
    let sumRow = 0;
    let widest = 0;
    let widestIndex = start;
    const extent = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };

    while (head < tail) {
      const index = queue[head];
      head += 1;
      const column = index % columns;
      const row = (index - column) / columns;
      cells += 1;
      sumColumn += column;
      sumRow += row;
      if (distance[index] > widest) {
        widest = distance[index];
        widestIndex = index;
      }
      const x = bounds.minX + (column + 0.5) * cellSize;
      const z = bounds.minZ + (row + 0.5) * cellSize;
      extent.minX = Math.min(extent.minX, x);
      extent.maxX = Math.max(extent.maxX, x);
      extent.minZ = Math.min(extent.minZ, z);
      extent.maxZ = Math.max(extent.maxZ, z);

      const neighbors = [
        column > 0 ? index - 1 : -1,
        column < columns - 1 ? index + 1 : -1,
        row > 0 ? index - columns : -1,
        row < rows - 1 ? index + columns : -1
      ];
      for (const neighbor of neighbors) {
        if (neighbor < 0 || labels[neighbor] >= 0 || !mask[neighbor]) continue;
        labels[neighbor] = id;
        queue[tail] = neighbor;
        tail += 1;
      }
    }

    const widestColumn = widestIndex % columns;
    const widestRow = (widestIndex - widestColumn) / columns;
    components.push({
      id,
      cells,
      area: cells * cellSize ** 2,
      // Twice the distance from the deepest point to the edge: the diameter of
      // the largest circle that fits. A head throwing further than this is
      // watering something that is not lawn.
      width: widest * 2,
      centroid: {
        x: bounds.minX + (sumColumn / cells + 0.5) * cellSize,
        z: bounds.minZ + (sumRow / cells + 0.5) * cellSize
      },
      deepestPoint: {
        x: bounds.minX + (widestColumn + 0.5) * cellSize,
        z: bounds.minZ + (widestRow + 0.5) * cellSize
      },
      bounds: extent
    });
  }

  return { labels, components };
}

/**
 * Build the region from the plan's geometry.
 *
 * `resolution` only affects the raster-derived answers (component split and
 * width); membership is always exact.
 */
export function buildIrrigationRegion({
  boundary,
  lawnAreas = [],
  exclusions = [],
  resolution = defaultCellSize
} = {}) {
  const visibleLawns = (Array.isArray(lawnAreas) ? lawnAreas : []).filter(
    (area) => area?.visible !== false && Number(area.width) > 0 && Number(area.depth) > 0
  );
  const visibleExclusions = (Array.isArray(exclusions) ? exclusions : []).filter(
    (item) => item?.visible !== false && Number(item.width) > 0 && Number(item.depth) > 0
  );
  const boundaryPoints = boundary?.points;

  const contains = (point) => isPointInDesignatedIrrigationZone(point, {
    boundary,
    lawnAreas: visibleLawns,
    exclusions: visibleExclusions
  });

  if (!visibleLawns.length) return { status: 'no-lawn-areas', contains, components: [], lawns: visibleLawns, exclusions: visibleExclusions };
  if (!Array.isArray(boundaryPoints) || boundaryPoints.length < 3) {
    return { status: 'invalid-boundary', contains, components: [], lawns: visibleLawns, exclusions: visibleExclusions };
  }

  const corners = visibleLawns.flatMap(rectangleCorners);
  const cellSize = chooseCellSize({
    minX: Math.min(...corners.map((point) => point.x)),
    maxX: Math.max(...corners.map((point) => point.x)),
    minZ: Math.min(...corners.map((point) => point.z)),
    maxZ: Math.max(...corners.map((point) => point.z))
  }, resolution);

  // One cell of padding keeps the distance transform honest at the grid edge,
  // where an unpadded region would read as infinitely wide.
  const bounds = {
    minX: Math.min(...corners.map((point) => point.x)) - cellSize,
    maxX: Math.max(...corners.map((point) => point.x)) + cellSize,
    minZ: Math.min(...corners.map((point) => point.z)) - cellSize,
    maxZ: Math.max(...corners.map((point) => point.z)) + cellSize
  };
  const columns = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
  const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cellSize));

  const mask = new Uint8Array(columns * rows);
  let cells = 0;
  for (let row = 0; row < rows; row += 1) {
    const z = bounds.minZ + (row + 0.5) * cellSize;
    for (let column = 0; column < columns; column += 1) {
      const x = bounds.minX + (column + 0.5) * cellSize;
      if (!contains({ x, z })) continue;
      mask[row * columns + column] = 1;
      cells += 1;
    }
  }

  if (!cells) return { status: 'no-turf-samples', contains, components: [], lawns: visibleLawns, exclusions: visibleExclusions };

  const distance = distanceTransform(mask, columns, rows, cellSize);
  const { labels, components } = findComponents(mask, columns, rows, bounds, cellSize, distance);

  return {
    status: 'ready',
    contains,
    lawns: visibleLawns,
    exclusions: visibleExclusions,
    boundary,
    bounds,
    cellSize,
    columns,
    rows,
    mask,
    labels,
    distance,
    area: cells * cellSize ** 2,
    components: components.sort((first, second) => second.area - first.area),
    componentAt(point) {
      const column = Math.floor((point.x - bounds.minX) / cellSize);
      const row = Math.floor((point.z - bounds.minZ) / cellSize);
      if (column < 0 || row < 0 || column >= columns || row >= rows) return null;
      const label = labels[row * columns + column];
      return label >= 0 ? components.find((component) => component.id === label) || null : null;
    }
  };
}

/**
 * Where the region's edge actually runs.
 *
 * The edge can only lie along a line that some rectangle or the lot boundary
 * already contributes, so those lines are walked and the stretches that separate
 * inside from outside are kept. Two lawns sharing a seam contribute nothing,
 * because both sides of that seam are inside; a patio's edge contributes with
 * its inward direction pointing away from the stone. This is what lets the same
 * code treat a lot line, a lawn edge, and a patio edge identically.
 */
export function collectBorderRuns(region, { step = 1 } = {}) {
  if (region.status !== 'ready') return [];

  const { contains } = region;
  const candidates = [
    ...toEdges(region.boundary.points),
    ...region.lawns.flatMap((lawn) => toEdges(rectangleCorners(lawn))),
    ...region.exclusions.flatMap((item) => toEdges(rectangleCorners(item)))
  ];

  const runs = [];
  for (const edge of candidates) {
    const length = Math.hypot(edge.end.x - edge.start.x, edge.end.z - edge.start.z);
    if (length < 1e-6) continue;
    const ux = (edge.end.x - edge.start.x) / length;
    const uz = (edge.end.z - edge.start.z) / length;
    const normal = { x: -uz, z: ux };

    const at = (travel) => ({ x: edge.start.x + ux * travel, z: edge.start.z + uz * travel });
    const sideOf = (travel) => {
      const point = at(travel);
      const positive = contains({ x: point.x + normal.x * borderEpsilon, z: point.z + normal.z * borderEpsilon });
      const negative = contains({ x: point.x - normal.x * borderEpsilon, z: point.z - normal.z * borderEpsilon });
      if (positive === negative) return 0;
      return positive ? 1 : -1;
    };

    // Bisect the handover between a border sample and a non-border one so
    // corners land on the corner rather than up to `step` short of it.
    const refine = (inside, outside) => {
      let low = inside;
      let high = outside;
      for (let iteration = 0; iteration < 12; iteration += 1) {
        const middle = (low + high) / 2;
        if (sideOf(middle) === sideOf(inside)) low = middle;
        else high = middle;
      }
      return low;
    };

    const samples = Math.max(1, Math.ceil(length / step));
    let openTravel = null;
    let openSide = 0;
    for (let index = 0; index <= samples; index += 1) {
      const travel = Math.min(length, (index * length) / samples);
      const side = sideOf(travel);
      if (side !== 0 && openTravel === null) {
        openTravel = index === 0 ? 0 : refine(travel, ((index - 1) * length) / samples);
        openSide = side;
      } else if ((side === 0 || side !== openSide) && openTravel !== null) {
        const closeTravel = refine(((index - 1) * length) / samples, travel);
        if (closeTravel - openTravel > 1e-3) {
          runs.push({ start: at(openTravel), end: at(closeTravel), length: closeTravel - openTravel, inward: { x: normal.x * openSide, z: normal.z * openSide } });
        }
        openTravel = side !== 0 ? travel : null;
        openSide = side;
      }
    }
    if (openTravel !== null && length - openTravel > 1e-3) {
      runs.push({ start: at(openTravel), end: at(length), length: length - openTravel, inward: { x: normal.x * openSide, z: normal.z * openSide } });
    }
  }

  return mergeCollinearRuns(runs).sort((first, second) => second.length - first.length);
}

/**
 * Join runs that are really one edge.
 *
 * Each candidate edge belongs to a single rectangle, so a lawn composed of two
 * sections side by side hands back its long edge in two halves that meet at the
 * seam. Left alone, both halves get a head at that seam because head spacing is
 * measured along a run and a run always gets one at each end — an extra head,
 * and its neighbours crowded, for no reason but how the user happened to draw
 * the lawn.
 */
function mergeCollinearRuns(runs) {
  const groups = new Map();
  const round = (value) => Math.round(value / 1e-4) * 1e-4;

  runs.forEach((run) => {
    const { inward } = run;
    // A line is fixed by its inward normal and its distance from the origin, so
    // both halves of a split edge land in the same group whichever way round
    // their parent rectangle was wound.
    const offset = run.start.x * inward.x + run.start.z * inward.z;
    const key = `${round(inward.x)}:${round(inward.z)}:${round(offset)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  });

  const merged = [];
  groups.forEach((group) => {
    const { inward } = group[0];
    const along = { x: -inward.z, z: inward.x };
    const project = (point) => point.x * along.x + point.z * along.z;
    const pointAt = (travel, reference) => ({
      x: reference.x + (travel - project(reference)) * along.x,
      z: reference.z + (travel - project(reference)) * along.z
    });

    const spans = group
      .map((run) => {
        const first = project(run.start);
        const second = project(run.end);
        return { from: Math.min(first, second), to: Math.max(first, second), reference: run.start };
      })
      .sort((first, second) => first.from - second.from);

    let current = spans[0];
    const flush = () => {
      merged.push({
        start: pointAt(current.from, current.reference),
        end: pointAt(current.to, current.reference),
        length: current.to - current.from,
        inward
      });
    };
    for (let index = 1; index < spans.length; index += 1) {
      if (spans[index].from <= current.to + 1e-6) {
        current = { from: current.from, to: Math.max(current.to, spans[index].to), reference: current.reference };
        continue;
      }
      flush();
      current = spans[index];
    }
    flush();
  });

  return merged;
}

/**
 * The arc a head at this point should throw, read off the ground around it.
 *
 * Rays are cast outward and the widest unbroken window that stays inside the
 * region becomes the arc. One mechanism covers every case a layout meets: a head
 * mid-edge reads 180°, a lot corner reads 90°, the inside of an L reads 270°,
 * and a head beside a patio reads whatever the patio leaves it — without any of
 * those being special-cased. Probing at a fraction of the throw rather than the
 * whole of it is deliberate, so only heads close enough to the edge for a part
 * circle to be the right answer get one; shrinking the arc of a head that merely
 * throws past an edge would open a dry gap on the near side.
 */
export function probeOpening(contains, point, probeDistance, steps = 72) {
  const open = new Array(steps);
  let openCount = 0;
  for (let index = 0; index < steps; index += 1) {
    const radians = (index * 2 * Math.PI) / steps;
    open[index] = contains({
      x: point.x + Math.cos(radians) * probeDistance,
      z: point.z + Math.sin(radians) * probeDistance
    });
    if (open[index]) openCount += 1;
  }

  if (openCount === 0) return { arc: 360, direction: 0, blocked: true };
  if (openCount === steps) return { arc: 360, direction: 0, blocked: false };

  let bestStart = 0;
  let bestLength = 0;
  let index = 0;
  while (index < steps) {
    if (!open[index % steps]) {
      index += 1;
      continue;
    }
    let length = 0;
    while (length < steps && open[(index + length) % steps]) length += 1;
    if (length > bestLength) {
      bestLength = length;
      bestStart = index;
    }
    index += length;
  }

  const sliceDegrees = 360 / steps;
  return {
    arc: bestLength * sliceDegrees,
    direction: normalizeAngle((bestStart + (bestLength - 1) / 2) * sliceDegrees),
    blocked: false
  };
}
