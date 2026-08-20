/**
 * Starter layout generation.
 *
 * The generator does not try to be clever in one pass. It builds a handful of
 * complete, plausible layouts and then asks the scoring engine which one is
 * best, because the scoring engine already encodes what "best" means — measured
 * uniformity, real nozzle flows, Hazen-Williams pressure at the far head. A
 * heuristic that guesses at those instead of consulting them can only ever
 * approximate its own project's definition of a good plan.
 *
 * Four ideas do most of the work:
 *
 *   Design against the region, not the rectangles. Head size, arcs, and zoning
 *   all read from the irrigated region, so a head beside a patio knows it is on
 *   an edge even though it sits in the middle of the lawn section that spawned
 *   it.
 *
 *   Size heads to the ground. The largest circle that fits inside a piece of
 *   lawn caps how far a head there should throw. Fifteen-foot sprays across an
 *   eight-foot side yard put a fifth of their water on the driveway.
 *
 *   Zone by geometry, then by flow. Grouping heads in the order they were
 *   generated produces zones whose members sit at opposite ends of the yard.
 *   Zones are grown outward-in from the furthest head so each one stays compact,
 *   within a flow budget taken from the supply rather than a constant.
 *
 *   Branch the pipe. A minimum spanning tree rooted at the valve gives laterals
 *   that fan out and, weighted against the hardscape, that do not run under the
 *   house. A single chain through every head charges the whole zone's flow
 *   through the longest path in it.
 */

import {
  constrainSprinklerHeadToCatalog,
  getHeadPeakRate,
  getHeadPrecipFamily,
  getSprinklerHeadCatalogItem
} from './catalog.js';
import {
  getPreparedSprinklerRate,
  isPointInRotatedRectangle,
  prepareSprinkler
} from './coverage-analysis.js';
import { getSupplyFlowLimit, getVelocityFlowLimit, normalizeSupply, pipeCatalog } from './hydraulics.js';
import { buildIrrigationRegion, collectBorderRuns, probeOpening } from './irrigation-region.js';
import { calculatePlanScore } from './plan-score.js';
import { normalizeAngle, segmentIntersectsRotatedRectangle } from './planner.js';

/** Fraction of a head's throw used to decide whether it sits on an edge. */
const arcProbeFraction = 0.45;

/**
 * Perimeter heads sit exactly on the turf edge.
 *
 * Setting them back even a few inches while giving them a 180 degree arc leaves
 * the sliver of lawn behind the head watered by nothing: the arc's flat side
 * runs through the head, so the ground on the far side of it is outside every
 * neighbouring head's arc as well. It reads as a hairline on the plan and
 * measures as a dry seam down the whole length of the lawn.
 */
const perimeterInset = 0;

/** How far apart two heads must be before both are worth having, as a fraction of spacing. */
const minimumSeparationFraction = 0.62;

/**
 * Mean overlap a head-to-head triangular lattice produces.
 *
 * The same 2*pi/sqrt(3) the coverage module measures a good layout against, used
 * here in the other direction: to say what rate the ground should be seeing
 * before the fill stops adding heads.
 */
const headToHeadOverlap = (2 * Math.PI) / Math.sqrt(3);

/** Ground receiving less than this share of the head-to-head rate wants another head. */
const underservedRateFraction = 0.5;

/** Under-served ground smaller than this is a seam between heads, not a gap. */
const underservedPatchArea = 25;

/** Pipe routed through hardscape is charged this multiple, so it is used only as a last resort. */
const obstaclePenalty = 8;

/**
 * Hardscape is shrunk by this much before pipe is tested against it.
 *
 * Heads sit exactly on the edge of a patio or house, so an exact test reports
 * every run between two of them as passing through the obstacle and prices a
 * perfectly ordinary trench along the edge at eight times its length. Pulling
 * the footprint in a few inches distinguishes running alongside from cutting
 * across.
 */
const obstacleMargin = 0.5;

/** Zone pipe is sized this far above the flow budget, which also buys back friction. */
const zonePipeHeadroom = 1.25;

/** How far a zone may reach for its next head, as a multiple of the head radius. */
const zoneReachFactor = 2;

/** Components at or below this width are candidates for strip nozzles. */
const stripWidthLimit = 9;
const minimumStripRunLength = 15;

/** Coarser than the final score: the search only needs to rank candidates. */
const searchResolution = 2;

/**
 * How much score a candidate must gain to justify more heads.
 *
 * Score alone is the wrong objective to maximise outright, because uniformity
 * keeps improving as heads get smaller and closer together: left to it, the
 * search converges on carpeting the lawn in six-foot sprays, which measures
 * beautifully and costs four times what the job needs. Nothing in the score is
 * wrong about that plan — it really does water evenly — the score simply is not
 * a price. So candidates within this many points of the best are treated as
 * having achieved the same thing, and the cheapest of them wins.
 */
const equivalentScoreRange = 4;

/** Dry patches smaller than this are seams between heads, not spots worth a head. */
const repairPatchArea = 25;
const repairPasses = 2;

const circularNozzles = ['spray', 'rotor']
  .flatMap((familyId) => getSprinklerHeadCatalogItem(familyId).nozzles.map((nozzle) => ({
    headType: familyId,
    nozzle: nozzle.id,
    radius: nozzle.radius
  })))
  .sort((first, second) => first.radius - second.radius);

const stripNozzle = (() => {
  const family = getSprinklerHeadCatalogItem('strip');
  const nozzle = family.nozzles.find((item) => item.id === 'side') || family.nozzles[0];
  return {
    headType: 'strip',
    nozzle: nozzle.id,
    length: Math.max(1, (nozzle.strip?.alongMax || 0) - (nozzle.strip?.alongMin || 0)),
    depth: Math.max(1, (nozzle.strip?.acrossMax || 0) - (nozzle.strip?.acrossMin || 0))
  };
})();

function makeId(idFactory) {
  return idFactory ? idFactory() : crypto.randomUUID();
}

function distance(first, second) {
  return Math.hypot(first.x - second.x, first.z - second.z);
}

/** Hardscape pulled in by `obstacleMargin`, for tests that must ignore its edge. */
function withoutEdges(exclusions) {
  return exclusions
    .map((item) => ({
      ...item,
      width: Number(item.width) - obstacleMargin * 2,
      depth: Number(item.depth) - obstacleMargin * 2
    }))
    .filter((item) => item.width > 0 && item.depth > 0);
}

/**
 * Head sizes worth trying in a piece of lawn this wide.
 *
 * Ordered largest first, because the largest head that fits needs the fewest of
 * them. The largest spray is always included even when rotors fit: rotors need
 * 45 psi at the nozzle and a common 3/4 inch service at 50 psi static cannot
 * always deliver it, so the search needs a low-pressure option to fall back on.
 */
export function headOptionsForWidth(width) {
  const usable = circularNozzles.filter((option) => option.radius <= width + 1e-6);
  const options = [];
  const add = (option) => {
    if (option && !options.some((existing) => existing.radius === option.radius)) options.push(option);
  };

  if (!usable.length) {
    add(circularNozzles[0]);
  } else {
    add(usable[usable.length - 1]);
    add(usable.filter((option) => option.radius <= 15).pop());
    add(usable[Math.floor(usable.length * 0.6)]);
    add(usable[0]);
  }

  options.sort((first, second) => second.radius - first.radius);
  if (width <= stripWidthLimit) options.push({ ...stripNozzle, radius: stripNozzle.depth });
  return options;
}

function buildHead(point, option, arc, direction) {
  return constrainSprinklerHeadToCatalog({
    x: point.x,
    z: point.z,
    radius: option.radius,
    nozzle: option.nozzle,
    headType: option.headType,
    arc,
    direction: normalizeAngle(direction),
    valveId: null
  });
}

/** Heads along the region's edge, throwing inward. */
function placePerimeterHeads(runs, region, option, spacing) {
  const placed = [];
  const probeDistance = Math.max(0.5, option.radius * arcProbeFraction);

  for (const run of runs) {
    const steps = Math.max(1, Math.ceil(run.length / spacing));
    const ux = (run.end.x - run.start.x) / run.length;
    const uz = (run.end.z - run.start.z) / run.length;

    for (let index = 0; index <= steps; index += 1) {
      const travel = (index * run.length) / steps;
      const point = {
        x: run.start.x + ux * travel + run.inward.x * perimeterInset,
        z: run.start.z + uz * travel + run.inward.z * perimeterInset
      };
      if (placed.some((existing) => distance(existing, point) < spacing * minimumSeparationFraction)) continue;
      const opening = probeOpening(region.contains, point, probeDistance);
      placed.push(buildHead(point, option, opening.arc, opening.direction));
    }
  }

  return placed;
}

/**
 * Interior heads, placed where the ground is receiving the least water.
 *
 * A fixed triangular lattice is the textbook answer and it is the wrong tool
 * here, because the lattice has to be anchored somewhere and the perimeter heads
 * are already fixed by the shape of the lawn. Anchoring it anywhere else leaves a
 * seam where the two patterns meet, and that seam alone is enough to fail
 * uniformity on a layout whose heads are otherwise perfectly spaced.
 *
 * What the fill must not do is chase distance. Distance to the nearest head is
 * the same yes/no fallacy this project already rejected for coverage, wearing
 * different clothes: on a 30 by 15 lawn the point a third of the way in is the
 * furthest from any head and one of the wettest on the lawn, because four heads
 * reach it. Filling by distance puts a head there and floods it.
 *
 * So the fill asks the rate model instead, and adds a head at the thinnest point
 * while any meaningful patch is under-watered.
 *
 * The bar it fills to is absolute: the rate a head-to-head lattice of this same
 * nozzle would deliver. Measuring against the layout's own mean instead runs
 * away, because a narrow neck of lawn is inevitably over-watered by heads sized
 * for the open ground beside it, and that surplus drags the mean up until
 * perfectly well watered turf reads as under-served and the fill keeps going.
 */
function placeInteriorHeads(cells, region, option, spacing, existing) {
  if (!cells.length) return [];
  const probeDistance = Math.max(0.5, option.radius * arcProbeFraction);
  const cellArea = region.cellSize ** 2;
  const minimumCells = Math.max(1, Math.round(underservedPatchArea / cellArea));
  const threshold = getHeadPeakRate(buildHead({ x: 0, z: 0 }, option, 360, 0))
    * headToHeadOverlap
    * underservedRateFraction;
  const rates = new Float64Array(cells.length);
  // Ground already close to a head is not a candidate site, however thin it
  // reads. A pocket of lawn that no arc can reach — the few feet beside a house
  // corner, say — would otherwise stay the worst cell forever and take a head
  // on every pass.
  const separation = spacing * minimumSeparationFraction;
  const taken = new Uint8Array(cells.length);

  const absorb = (head) => {
    const prepared = prepareSprinkler(head);
    for (let index = 0; index < cells.length; index += 1) {
      const gap = Math.hypot(cells[index].x - head.x, cells[index].z - head.z);
      if (gap < separation) taken[index] = 1;
      if (prepared.usable) rates[index] += getPreparedSprinklerRate(prepared, cells[index].x, cells[index].z);
    }
  };
  existing.forEach(absorb);

  const placed = [];
  const ceiling = Math.ceil((cells.length * cellArea) / (spacing * spacing) * 4) + 8;
  while (placed.length < ceiling) {
    let worstIndex = -1;
    let worstRate = Infinity;
    let underserved = 0;
    for (let index = 0; index < rates.length; index += 1) {
      if (rates[index] >= threshold) continue;
      underserved += 1;
      if (taken[index]) continue;
      if (rates[index] < worstRate) {
        worstRate = rates[index];
        worstIndex = index;
      }
    }
    if (worstIndex < 0 || underserved < minimumCells) break;

    const point = cells[worstIndex];
    const opening = probeOpening(region.contains, point, probeDistance);
    const head = buildHead(point, option, opening.arc, opening.direction);
    placed.push(head);
    absorb(head);
  }

  return placed;
}

/** Strip nozzles laid along a narrow region's long edges, throwing across it. */
function placeStripHeads(runs, option) {
  const placed = [];
  for (const run of runs) {
    if (run.length < minimumStripRunLength) continue;
    const count = Math.max(1, Math.round(run.length / stripNozzle.length));
    const ux = (run.end.x - run.start.x) / run.length;
    const uz = (run.end.z - run.start.z) / run.length;
    const inwardAngle = (Math.atan2(run.inward.z, run.inward.x) * 180) / Math.PI;

    for (let index = 0; index < count; index += 1) {
      const travel = ((index + 0.5) * run.length) / count;
      const point = {
        x: run.start.x + ux * travel + run.inward.x * perimeterInset,
        z: run.start.z + uz * travel + run.inward.z * perimeterInset
      };
      // The pattern lies to the left of the aim, so aiming a quarter turn off
      // the inward normal lays it across the strip.
      placed.push(buildHead(point, option, 360, inwardAngle - 90));
    }
  }
  return placed;
}

/**
 * Heads that can share a valve.
 *
 * Two heads can only share a run time if they apply water at the same rate, so
 * the rate is bucketed at a ratio tighter than the scorer's tolerance. For a
 * matched-precipitation spray family this collapses to one bucket and changes
 * nothing; for rotors, whose flow does not fall off with arc, it correctly
 * separates the part-circle heads from the full-circle ones.
 */
function precipitationKey(head) {
  const rate = getHeadPeakRate(head);
  if (!(rate > 0)) return `${getHeadPrecipFamily(head)}:none`;
  return `${getHeadPrecipFamily(head)}:${Math.round(Math.log(rate) / Math.log(1.1))}`;
}

/**
 * Grow compact zones under a flow budget.
 *
 * Each zone is seeded at the head furthest from what is left, then grown by
 * repeatedly absorbing the nearest head that still fits. Seeding from the
 * outside inward matters: seeding from the middle strands the far corners into a
 * final scattered zone.
 *
 * Growth also stops at `reachLimit`, which is what keeps a zone contiguous.
 * Without it a zone that has nearly spent its budget skips over its full-circle
 * neighbours — they no longer fit — and reaches clear across the lawn for a
 * quarter-circle head small enough to squeeze in. That zone measures fine on
 * every hydraulic check and would be trenched as two disconnected halves.
 */
function clusterByFlow(heads, budget, reachLimit = Infinity) {
  const remaining = new Set(heads);
  const zones = [];

  while (remaining.size) {
    const pool = [...remaining];
    const centroid = pool.reduce(
      (total, head) => ({ x: total.x + head.x / pool.length, z: total.z + head.z / pool.length }),
      { x: 0, z: 0 }
    );
    const seed = pool.reduce(
      (furthest, head) => (distance(head, centroid) > distance(furthest, centroid) ? head : furthest),
      pool[0]
    );

    const zone = [seed];
    remaining.delete(seed);
    let flow = Number(seed.flow) || 0;

    for (;;) {
      let best = null;
      let bestDistance = Infinity;
      for (const head of remaining) {
        if (flow + (Number(head.flow) || 0) > budget + 1e-9) continue;
        let nearest = Infinity;
        for (const member of zone) nearest = Math.min(nearest, distance(member, head));
        if (nearest < bestDistance) {
          bestDistance = nearest;
          best = head;
        }
      }
      if (!best || bestDistance > reachLimit) break;
      zone.push(best);
      remaining.delete(best);
      flow += Number(best.flow) || 0;
    }

    zones.push(zone);
  }

  return zones;
}

/** A branched lateral rooted at the valve, weighted to avoid hardscape. */
function routeZonePipe(valve, heads, obstacles) {
  const nodes = [valve, ...heads];
  const cost = (from, to) => {
    const straight = distance(from, to);
    const blocked = obstacles.some((item) => segmentIntersectsRotatedRectangle(from, to, item));
    return blocked ? straight * obstaclePenalty : straight;
  };

  const connected = [0];
  const pending = nodes.map((_, index) => index).slice(1);
  const links = [];

  while (pending.length) {
    let bestCost = Infinity;
    let bestFrom = 0;
    let bestPendingIndex = 0;
    for (const from of connected) {
      for (let index = 0; index < pending.length; index += 1) {
        const candidate = cost(nodes[from], nodes[pending[index]]);
        if (candidate < bestCost) {
          bestCost = candidate;
          bestFrom = from;
          bestPendingIndex = index;
        }
      }
    }
    const [to] = pending.splice(bestPendingIndex, 1);
    connected.push(to);
    links.push({ from: nodes[bestFrom].id, to: nodes[to].id });
  }

  return links;
}

/**
 * Where to put a zone's valve.
 *
 * The centroid is the right answer whenever it is diggable: it minimises total
 * lateral length, and therefore friction to the furthest head. It is not always
 * diggable, because the centroid of a zone wrapped around a house lands in the
 * living room — and a valve inside the footprint puts every one of its laterals
 * through the slab. When that happens the zone's most central head is used
 * instead, which is on open turf by construction.
 */
function placeValve(zoneHeads, obstacles) {
  const centroid = zoneHeads.reduce(
    (total, head) => ({ x: total.x + head.x / zoneHeads.length, z: total.z + head.z / zoneHeads.length }),
    { x: 0, z: 0 }
  );
  if (!obstacles.some((item) => isPointInRotatedRectangle(centroid, item))) return centroid;

  return zoneHeads.reduce((best, head) => {
    const spread = zoneHeads.reduce((total, other) => total + distance(head, other), 0);
    return !best || spread < best.spread ? { x: head.x, z: head.z, spread } : best;
  }, null);
}

/** Turn a set of placed heads into zones, valves, and pipe. */
function assemble(heads, { budget, zonePipeSize, exclusions }) {
  const obstacles = withoutEdges(exclusions);
  const byFamily = new Map();
  heads.forEach((head) => {
    const key = precipitationKey(head);
    if (!byFamily.has(key)) byFamily.set(key, []);
    byFamily.get(key).push(head);
  });

  const sprinklers = [];
  const valves = [];
  const pipes = [];

  [...byFamily.values()].forEach((familyHeads) => {
    // Heads of one family sit about a radius apart, so allowing a zone to reach
    // twice that lets it step over a neighbour without letting it leave the area.
    const reachLimit = familyHeads.reduce(
      (widest, head) => Math.max(widest, Number(head.radius) || 0),
      0
    ) * zoneReachFactor;

    clusterByFlow(familyHeads, budget, reachLimit).forEach((zoneHeads) => {
      const valveIndex = valves.length;
      const position = placeValve(zoneHeads, obstacles);
      const valve = {
        id: `valve-${valveIndex}`,
        name: `Suggested valve ${valveIndex + 1}`,
        x: position.x,
        z: position.z,
        pipeSize: zonePipeSize,
        maxFlow: getVelocityFlowLimit(zonePipeSize),
        runTime: 15
      };
      valves.push(valve);

      const assigned = zoneHeads.map((head) => ({ ...head, valveId: valve.id }));
      sprinklers.push(...assigned);
      pipes.push(...routeZonePipe(valve, assigned, obstacles));
    });
  });

  return { sprinklers, valves, pipes };
}

/** Place every head for one choice of head size. */
function buildCandidate(region, runsByComponent, cellsByComponent, optionIndex) {
  const heads = [];

  region.components.forEach((component) => {
    const options = headOptionsForWidth(component.width);
    const option = options[Math.min(optionIndex, options.length - 1)];
    const runs = runsByComponent.get(component.id) || [];

    if (option.headType === 'strip') {
      heads.push(...placeStripHeads(runs, option));
      return;
    }

    const spacing = option.radius;
    const perimeter = placePerimeterHeads(runs, region, option, spacing);
    heads.push(...perimeter, ...placeInteriorHeads(
      cellsByComponent.get(component.id) || [],
      region,
      option,
      spacing,
      perimeter
    ));
  });

  return heads.map((head, index) => ({
    ...head,
    id: `head-${index}`,
    name: `Suggested head ${index + 1}`
  }));
}

/**
 * Add heads at dry patches the placement pass left behind.
 *
 * A repair head copies the nozzle of the nearest head already there rather than
 * choosing its own. The chosen candidate settled on one head size for that piece
 * of lawn, and dropping a different family into the middle of it would apply
 * water at a different rate on the same valve — the exact fault the scorer's
 * matched-precipitation check exists to catch.
 */
function repairDryPatches(heads, region, coverage) {
  const patches = (coverage?.dryPatches?.list || []).filter((patch) => patch.area >= repairPatchArea);
  if (!patches.length) return null;

  const added = [];
  patches.forEach((patch) => {
    const centroid = patch.centroid;
    if (!centroid || !region.contains(centroid)) return;

    const neighbour = heads.reduce(
      (nearest, head) => (!nearest || distance(head, centroid) < distance(nearest, centroid) ? head : nearest),
      null
    );
    if (!neighbour || neighbour.headType === 'strip') return;

    const option = { headType: neighbour.headType, nozzle: neighbour.nozzle, radius: neighbour.radius };
    if (distance(neighbour, centroid) < option.radius * minimumSeparationFraction) return;
    const opening = probeOpening(region.contains, centroid, Math.max(0.5, option.radius * arcProbeFraction));
    added.push({
      ...buildHead(centroid, option, opening.arc, opening.direction),
      id: `repair-${added.length}`,
      name: 'Suggested head'
    });
  });

  return added.length ? [...heads, ...added] : null;
}

/**
 * Pick the cheapest layout that measures as well as the best one.
 *
 * Cost is head count first, then valve count: heads drive the material and the
 * flow that forces zones, and between two layouts with the same heads the one
 * needing fewer valves is plainly better.
 */
export function selectCandidate(candidates, tolerance = equivalentScoreRange) {
  if (!candidates.length) return null;
  const bestRating = candidates.reduce((best, candidate) => Math.max(best, candidate.rating), -Infinity);
  return candidates
    .filter((candidate) => candidate.rating >= bestRating - tolerance)
    .reduce((cheapest, candidate) => {
      if (candidate.heads.length !== cheapest.heads.length) {
        return candidate.heads.length < cheapest.heads.length ? candidate : cheapest;
      }
      if (candidate.assembled.valves.length !== cheapest.assembled.valves.length) {
        return candidate.assembled.valves.length < cheapest.assembled.valves.length ? candidate : cheapest;
      }
      return candidate.rating > cheapest.rating ? candidate : cheapest;
    });
}

/** Give the winning draft its real ids and stable names. */
function materialize({ sprinklers, valves, pipes }, idFactory) {
  const idByTemporary = new Map();
  const resolve = (temporaryId) => {
    if (!idByTemporary.has(temporaryId)) idByTemporary.set(temporaryId, makeId(idFactory));
    return idByTemporary.get(temporaryId);
  };

  const finalValves = valves.map((valve, index) => ({
    ...valve,
    id: resolve(valve.id),
    name: `Suggested valve ${index + 1}`
  }));
  const finalHeads = sprinklers.map((head, index) => ({
    ...head,
    id: resolve(head.id),
    name: `Suggested head ${index + 1}`,
    valveId: head.valveId ? resolve(head.valveId) : null
  }));
  const finalPipes = pipes.map((pipe) => ({
    id: makeId(idFactory),
    from: resolve(pipe.from),
    to: resolve(pipe.to)
  }));

  return { sprinklers: finalHeads, valves: finalValves, pipes: finalPipes };
}

/**
 * Build an editable, scored first draft.
 *
 * `maxZoneFlow` overrides the supply-derived budget when a caller has its own
 * constraint; left alone, the budget comes from what the service line can
 * actually deliver, so a measured supply raises it instead of being ignored.
 */
export function generateStarterLayout({
  boundary,
  lawnAreas = [],
  exclusions = [],
  supply,
  maxZoneFlow,
  idFactory,
  resolution = 1
} = {}) {
  const empty = { sprinklers: [], valves: [], pipes: [], score: null, region: null };
  const region = buildIrrigationRegion({ boundary, lawnAreas, exclusions, resolution });
  if (region.status !== 'ready') return empty;

  const normalizedSupply = normalizeSupply(supply);
  const supplyLimit = getSupplyFlowLimit(normalizedSupply).gpm;
  const requested = Number(maxZoneFlow);
  const budget = Number.isFinite(requested) && requested > 0
    ? Math.min(requested, supplyLimit)
    : supplyLimit * 0.95;
  const zonePipeSize = (pipeCatalog.find((pipe) => getVelocityFlowLimit(pipe.id) >= budget * zonePipeHeadroom)
    || pipeCatalog[pipeCatalog.length - 1]).id;

  const runs = collectBorderRuns(region, { step: Math.max(0.5, region.cellSize) });
  const runsByComponent = new Map();
  runs.forEach((run) => {
    // Step a cell inward to name the piece of lawn this run borders; the border
    // itself falls between cells.
    const midpoint = {
      x: (run.start.x + run.end.x) / 2 + run.inward.x * region.cellSize,
      z: (run.start.z + run.end.z) / 2 + run.inward.z * region.cellSize
    };
    const component = region.componentAt(midpoint);
    if (!component) return;
    if (!runsByComponent.has(component.id)) runsByComponent.set(component.id, []);
    runsByComponent.get(component.id).push(run);
  });

  // Cell centres per component, reused by every candidate's interior fill.
  const cellsByComponent = new Map(region.components.map((component) => [component.id, []]));
  for (let row = 0; row < region.rows; row += 1) {
    for (let column = 0; column < region.columns; column += 1) {
      const index = row * region.columns + column;
      if (!region.mask[index]) continue;
      cellsByComponent.get(region.labels[index])?.push({
        x: region.bounds.minX + (column + 0.5) * region.cellSize,
        z: region.bounds.minZ + (row + 0.5) * region.cellSize
      });
    }
  }

  const optionDepth = Math.max(
    ...region.components.map((component) => headOptionsForWidth(component.width).length)
  );

  const scoreOf = (assembled) => calculatePlanScore({
    boundary,
    lawnAreas,
    exclusions,
    sprinklers: assembled.sprinklers,
    pipes: assembled.pipes,
    valves: assembled.valves,
    supply: normalizedSupply,
    resolution: searchResolution
  });

  const candidates = [];
  for (let optionIndex = 0; optionIndex < optionDepth; optionIndex += 1) {
    const heads = buildCandidate(region, runsByComponent, cellsByComponent, optionIndex);
    if (!heads.length) continue;
    const assembled = assemble(heads, { budget, zonePipeSize, exclusions: region.exclusions });
    const score = scoreOf(assembled);
    candidates.push({ rating: score.status === 'rated' ? score.score : -1, heads, assembled, score });
  }

  let best = selectCandidate(candidates);
  if (!best) return empty;

  // Repair only pays when it fixes a real hole, so a pass that does not lift the
  // score is discarded along with the heads it added.
  for (let pass = 0; pass < repairPasses; pass += 1) {
    const repaired = repairDryPatches(best.heads, region, best.score.coverage);
    if (!repaired) break;
    const assembled = assemble(repaired, { budget, zonePipeSize, exclusions: region.exclusions });
    const score = scoreOf(assembled);
    const rating = score.status === 'rated' ? score.score : -1;
    if (rating <= best.rating) break;
    best = { rating, heads: repaired, assembled, score };
  }

  return { ...materialize(best.assembled, idFactory), score: best.score, region };
}
