/**
 * Plan scoring.
 *
 * The primary output is the list of checks, not the number. A bare "72" tells a
 * user nothing they can act on, whereas "6% dry, largest patch 140 sq ft at the
 * north-east corner" tells them where to put the next head. The rolled-up score
 * exists to summarise that list, and every check carries the ids of the objects
 * responsible so the canvas can select them.
 *
 * Two rules shape the rollup:
 *
 *   Gated, not additive. A plan is only as good as its worst failure. Tidy pipe
 *   routing must not be able to average away a dry corner, so any failing check
 *   caps the total rather than merely subtracting from it.
 *
 *   Rated or not rated. A plan with nothing designated to irrigate, or with no
 *   turf heads, has no meaningful score, and inventing one is the one dishonest
 *   thing a tool like this can do. Those plans report `not-rated`.
 */

import {
  getHeadPeakRate,
  getHeadPrecipFamily,
  getSprinklerHeadCatalogItem,
  headIrrigatesTurf
} from './catalog.js';
import { analyzeLawnCoverage } from './coverage-analysis.js';
import { analyzeZoneHydraulics, getSupplyFlowLimit, normalizeSupply } from './hydraulics.js';

export const checkStatus = { pass: 'pass', warn: 'warn', fail: 'fail' };

/** A failing check caps the total here; a warning caps it here. */
export const failCeiling = 59;
export const warnCeiling = 84;

/**
 * Map a measurement onto 0-100 through piecewise-linear stops.
 * Stops are [value, score] pairs, ordered by value.
 */
function band(value, stops) {
  if (!Number.isFinite(value)) return 0;
  if (value <= stops[0][0]) return stops[0][1];
  const last = stops[stops.length - 1];
  if (value >= last[0]) return last[1];

  for (let index = 1; index < stops.length; index += 1) {
    const [highValue, highScore] = stops[index];
    if (value > highValue) continue;
    const [lowValue, lowScore] = stops[index - 1];
    const span = highValue - lowValue;
    const position = span === 0 ? 0 : (value - lowValue) / span;
    return lowScore + (highScore - lowScore) * position;
  }
  return last[1];
}

function worseStatus(first, second) {
  const order = { pass: 0, warn: 1, fail: 2 };
  return order[second] > order[first] ? second : first;
}

function gradeFor(score) {
  if (score >= 85) return 'good';
  if (score >= 70) return 'acceptable';
  if (score >= 50) return 'needs work';
  return 'poor';
}

function formatFeet(value) {
  return `${Math.round(value).toLocaleString()} sq ft`;
}

function countZones(count, verbSingular, verbPlural) {
  return `${count} zone${count === 1 ? '' : 's'} ${count === 1 ? verbSingular : verbPlural}`;
}

/**
 * Coverage and uniformity checks, read off the sampled application rates.
 */
function buildCoverageChecks(coverage) {
  const checks = [];
  const dryPercent = coverage.percentages.dry;
  const largestPatch = coverage.dryPatches.largestArea;

  checks.push({
    id: 'dry-coverage',
    label: 'Dry area',
    weight: 20,
    value: dryPercent / 100,
    status: dryPercent > 2 ? 'fail' : dryPercent > 0.5 ? 'warn' : 'pass',
    score: band(dryPercent, [[0, 100], [0.5, 92], [2, 60], [8, 20], [20, 0]]),
    summary: dryPercent < 0.05
      ? 'Every part of the irrigated area receives water'
      : `${dryPercent.toFixed(1)}% of the irrigated area receives no water`,
    detail: 'Measured on a sampling grid across the designated irrigation zone.'
  });

  checks.push({
    id: 'dry-patch',
    label: 'Largest dry patch',
    weight: 15,
    value: largestPatch,
    status: largestPatch > 60 ? 'fail' : largestPatch > 20 ? 'warn' : 'pass',
    score: band(largestPatch, [[0, 100], [20, 88], [60, 55], [200, 15], [600, 0]]),
    summary: largestPatch < 1
      ? 'No connected dry patches'
      : `Largest connected dry patch is ${formatFeet(largestPatch)}`,
    // Scattered dry samples between well-overlapped heads are invisible on a
    // lawn; the same total area gathered in one place browns out.
    detail: 'Thin dry seams between heads matter far less than one connected patch.',
    focus: coverage.dryPatches.largest?.centroid || null
  });

  const du = coverage.uniformity.du;
  checks.push({
    id: 'uniformity',
    label: 'Distribution uniformity',
    weight: 30,
    value: du,
    status: du < 0.55 ? 'fail' : du < 0.7 ? 'warn' : 'pass',
    score: band(du, [[0.3, 0], [0.55, 55], [0.7, 80], [0.85, 100]]),
    summary: `DU of ${du.toFixed(2)} — ${du >= 0.7 ? 'good' : du >= 0.55 ? 'acceptable' : 'poor'}`,
    detail: 'Mean of the driest quarter divided by the mean overall. Run times are set by the driest ground, so this decides how much the rest is overwatered.'
  });

  const overlap = coverage.overlapIndex;
  const underHeaded = overlap < 2.5;
  checks.push({
    id: 'head-spacing',
    label: 'Head spacing',
    weight: 15,
    value: overlap,
    status: overlap < 2 || overlap > 5.5 ? 'fail' : underHeaded || overlap > 4.6 ? 'warn' : 'pass',
    score: overlap <= 3.14
      ? band(overlap, [[1, 0], [2, 35], [2.5, 70], [3.14, 100]])
      : band(overlap, [[3.14, 100], [4.6, 82], [5.5, 55], [8, 20]]),
    summary: underHeaded
      ? `Heads reach each point ${overlap.toFixed(1)} times on average — spaced too far apart`
      : overlap > 4.6
        ? `Heads reach each point ${overlap.toFixed(1)} times on average — more heads than the area needs`
        : `Heads overlap ${overlap.toFixed(1)} deep, in the head-to-head range`,
    detail: 'Average number of heads reaching each point of turf. Head-to-head spacing gives about 3.1 on a square grid and 3.6 on a triangular one; below 1.6 no arrangement can cover the ground.'
  });

  const oversprayPercent = coverage.overspray.fraction * 100;
  checks.push({
    id: 'overspray',
    label: 'Overspray',
    weight: 20,
    value: coverage.overspray.fraction,
    status: oversprayPercent > 15 ? 'fail' : oversprayPercent > 5 ? 'warn' : 'pass',
    score: band(oversprayPercent, [[0, 100], [5, 90], [15, 60], [35, 20], [60, 0]]),
    summary: oversprayPercent < 0.5
      ? 'Water stays inside the irrigated area'
      : `${oversprayPercent.toFixed(0)}% of applied water lands outside the irrigated area`,
    detail: 'Water reaching hardscape, structures, or past the lot line. Off-property overspray breaks local code in many jurisdictions.',
    objectIds: coverage.overspray.byHead.slice(0, 6).map((entry) => entry.headId)
  });

  return checks;
}

/**
 * Per-zone checks.
 *
 * Matched precipitation is the one that catches errors no drawing reveals.
 * Every head on a valve runs for the same minutes, so heads that apply water at
 * different rates can never both be right, whatever the run time. Comparing
 * each head's rate over its own footprint catches a spray sharing a valve with
 * a rotor, and equally catches two identical rotors set to different arcs,
 * which looks completely normal on a plan.
 */
function buildZoneChecks({ sprinklers, pipes, valves, supply }) {
  const checks = [];
  const nodes = new Map([
    ...sprinklers.map((head) => [head.id, { x: head.x, z: head.z }]),
    ...valves.map((valve) => [valve.id, { x: valve.x, z: valve.z }])
  ]);

  const mismatchedZones = [];
  const overCapacityZones = [];
  const underPressureZones = [];
  const overPressureZones = [];
  const zoneReports = [];

  valves.forEach((valve) => {
    const heads = sprinklers.filter((head) => head.valveId === valve.id && head.visible !== false);
    if (!heads.length) return;

    const rates = heads.map((head) => ({ head, rate: getHeadPeakRate(head) })).filter((entry) => entry.rate > 0);
    if (rates.length > 1) {
      const highest = rates.reduce((best, entry) => (entry.rate > best.rate ? entry : best), rates[0]);
      const lowest = rates.reduce((best, entry) => (entry.rate < best.rate ? entry : best), rates[0]);
      const spread = lowest.rate > 0 ? highest.rate / lowest.rate : Infinity;
      if (spread > 1.15) {
        const families = [...new Set(heads.map(getHeadPrecipFamily))];
        mismatchedZones.push({
          valve,
          spread,
          families,
          headIds: [highest.head.id, lowest.head.id],
          reason: families.length > 1
            ? `mixes ${families.map((id) => getSprinklerHeadCatalogItem(id.split(':')[0]).shortName || id).join(' and ')} heads`
            : 'uses one nozzle at different arcs'
        });
      }
    }

    const hydraulics = analyzeZoneHydraulics({ valve, heads, pipes, nodes, supply });
    zoneReports.push({ valve, heads, hydraulics });
    if (hydraulics.overVelocity || hydraulics.overSupply) overCapacityZones.push({ valve, hydraulics });
    if (hydraulics.worstHead?.underPressure) underPressureZones.push({ valve, hydraulics });
    if (hydraulics.highestHead?.overPressure) overPressureZones.push({ valve, hydraulics });
  });

  const worstSpread = mismatchedZones.reduce((worst, entry) => Math.max(worst, entry.spread), 1);
  checks.push({
    id: 'zone-precip-match',
    label: 'Matched precipitation',
    weight: 25,
    value: worstSpread,
    status: worstSpread > 1.3 ? 'fail' : worstSpread > 1.15 ? 'warn' : 'pass',
    score: band(worstSpread, [[1, 100], [1.15, 88], [1.3, 55], [2, 20], [4, 0]]),
    summary: mismatchedZones.length === 0
      ? 'Every zone applies water at one rate'
      : `${mismatchedZones[0].valve.name} ${mismatchedZones[0].reason} and applies water ${worstSpread.toFixed(1)}× faster in places`,
    detail: 'Heads on one valve share a run time, so heads that apply at different rates cannot both be watered correctly.',
    objectIds: mismatchedZones.flatMap((entry) => entry.headIds).slice(0, 6)
  });

  checks.push({
    id: 'zone-capacity',
    label: 'Zone flow capacity',
    weight: 25,
    value: overCapacityZones.length,
    status: overCapacityZones.length ? 'fail' : 'pass',
    score: overCapacityZones.length ? 0 : 100,
    summary: overCapacityZones.length === 0
      ? 'Every zone is within its pipe and supply capacity'
      : `${countZones(overCapacityZones.length, 'demands', 'demand')} more flow than the line or the supply can deliver`,
    detail: overCapacityZones.length
      ? `${overCapacityZones[0].valve.name} draws ${overCapacityZones[0].hydraulics.zoneFlow.toFixed(1)} gpm against a ${Math.min(overCapacityZones[0].hydraulics.velocityLimit, overCapacityZones[0].hydraulics.supplyLimit.gpm).toFixed(1)} gpm limit.`
      : 'Checked against both the 5 ft/s velocity limit for the zone pipe and the usable flow from the supply.',
    objectIds: overCapacityZones.map((entry) => entry.valve.id)
  });

  checks.push({
    id: 'zone-pressure',
    label: 'Pressure at the far head',
    weight: 25,
    value: underPressureZones.length,
    status: underPressureZones.length ? 'fail' : 'pass',
    score: underPressureZones.length ? 0 : 100,
    summary: underPressureZones.length === 0
      ? 'Every head reaches its nozzle working pressure'
      : `${countZones(underPressureZones.length, 'cannot', 'cannot')} deliver working pressure to the furthest head`,
    detail: underPressureZones.length
      ? `${underPressureZones[0].hydraulics.worstHead.name || 'A head'} sees ${underPressureZones[0].hydraulics.worstHead.pressure.toFixed(0)} psi and needs ${underPressureZones[0].hydraulics.worstHead.requiredPressure} psi. Short pressure means short radius, so coverage is worse than drawn.`
      : 'Friction is charged segment by segment against the flow each segment actually carries.',
    objectIds: underPressureZones.map((entry) => entry.hydraulics.worstHead.headId)
  });

  checks.push({
    id: 'zone-over-pressure',
    label: 'Over-pressure',
    weight: 10,
    value: overPressureZones.length,
    status: overPressureZones.length ? 'warn' : 'pass',
    score: overPressureZones.length ? 45 : 100,
    summary: overPressureZones.length === 0
      ? 'No head is over-pressured'
      : `${countZones(overPressureZones.length, 'runs', 'run')} above the nozzle's usable pressure`,
    detail: 'Above its rated pressure a nozzle atomises into mist that drifts away instead of landing. Pressure-regulated bodies or a regulator at the valve fix it.',
    objectIds: overPressureZones.map((entry) => entry.hydraulics.highestHead.headId)
  });

  return { checks, zoneReports };
}

/** Structural problems that need no physics to spot. */
function buildPlacementChecks({ sprinklers, valves, zoneReports }) {
  const turfHeads = sprinklers.filter((head) => head.visible !== false && headIrrigatesTurf(head));
  const unassigned = sprinklers.filter((head) => head.visible !== false && !head.valveId);
  const unconnected = zoneReports.flatMap((report) => report.hydraulics.unconnectedHeadIds);

  const issues = unassigned.length + unconnected.length;
  return [{
    id: 'head-wiring',
    label: 'Heads reachable',
    weight: 15,
    value: issues,
    status: issues ? 'warn' : 'pass',
    score: issues ? Math.max(30, 100 - issues * 15) : 100,
    summary: issues === 0
      ? 'Every head belongs to a zone and is connected to pipe'
      : [
          unassigned.length ? `${unassigned.length} head${unassigned.length === 1 ? '' : 's'} not assigned to a zone` : '',
          unconnected.length ? `${unconnected.length} head${unconnected.length === 1 ? '' : 's'} not connected to pipe` : ''
        ].filter(Boolean).join(' · '),
    detail: 'Unassigned heads never run, and heads with no pipe path have no pressure calculation.',
    objectIds: [...unassigned.map((head) => head.id), ...unconnected].slice(0, 8)
  }, {
    id: 'valve-coverage',
    label: 'Zones defined',
    weight: 5,
    value: valves.length,
    status: valves.length === 0 && turfHeads.length > 0 ? 'fail' : 'pass',
    score: valves.length === 0 && turfHeads.length > 0 ? 0 : 100,
    summary: valves.length
      ? `${valves.length} valve zone${valves.length === 1 ? '' : 's'}`
      : 'No valve zones defined',
    detail: 'Heads need a valve to run from.',
    objectIds: []
  }];
}

/**
 * Whether the system is one a person would actually install.
 *
 * Every other check in this file asks whether the water lands correctly, and a
 * plan can satisfy all of them while being unbuildable: split the same heads
 * across enough valves and each zone is comfortably inside every limit. What
 * that costs is a solenoid, a station, and a trench per zone, and a cycle that
 * runs all night.
 *
 * The floor is set by physics rather than taste. Heads that apply water at
 * different rates cannot share a valve, so the minimum is computed per
 * precipitation family: within each, the supply's usable flow decides how few
 * zones the heads can possibly fit into. A plan sitting at that floor scores
 * full marks however many zones it has, because those zones are the supply's
 * doing, not the designer's.
 */
function buildSystemChecks({ sprinklers, valves, supply }) {
  const assigned = sprinklers.filter((head) => head.visible !== false && head.valveId);
  const activeValves = valves.filter((valve) => assigned.some((head) => head.valveId === valve.id));

  if (!activeValves.length || !assigned.length) {
    return [{
      id: 'zone-count',
      label: 'Zone count',
      weight: 10,
      value: activeValves.length,
      status: 'pass',
      score: 100,
      summary: 'No zones to evaluate yet',
      detail: 'Zone count is judged once heads are assigned to valves.',
      objectIds: []
    }];
  }

  const supplyGpm = getSupplyFlowLimit(supply).gpm;
  const byFamily = new Map();
  assigned.forEach((head) => {
    const key = getHeadPrecipFamily(head);
    byFamily.set(key, (byFamily.get(key) || 0) + Math.max(0, Number(head.flow) || 0));
  });
  const minimumZones = [...byFamily.values()].reduce(
    (total, flow) => total + Math.max(1, Math.ceil(flow / Math.max(supplyGpm, 1e-6))),
    0
  );

  const efficiency = minimumZones / activeValves.length;
  const cycleMinutes = activeValves.reduce((total, valve) => total + (Number(valve.runTime) || 15), 0);
  const excess = activeValves.length - minimumZones;

  return [{
    id: 'zone-count',
    label: 'Zone count',
    weight: 10,
    value: efficiency,
    status: efficiency < 0.4 ? 'fail' : efficiency < 0.7 ? 'warn' : 'pass',
    score: band(efficiency, [[0.15, 0], [0.4, 35], [0.7, 75], [1, 100]]),
    summary: excess <= 0
      ? `${activeValves.length} zone${activeValves.length === 1 ? '' : 's'}, the fewest this supply allows`
      : `${activeValves.length} zones where ${minimumZones} would carry the same heads`,
    detail: excess > 0
      ? `Each extra zone is another valve, another controller station, and another trench. At ${Math.round(cycleMinutes)} minutes the full cycle is ${(cycleMinutes / 60).toFixed(1)} hours.`
      : `Zones are set by what the supply can deliver at once, about ${supplyGpm.toFixed(1)} gpm. The full cycle runs ${Math.round(cycleMinutes)} minutes.`,
    objectIds: excess > 0 ? activeValves.slice(0, 6).map((valve) => valve.id) : []
  }];
}

/**
 * Score a plan.
 *
 * Pass a precomputed `coverage` analysis to reuse a sampling pass; otherwise
 * one is run at the requested resolution.
 */
export function calculatePlanScore({
  boundary,
  lawnAreas = [],
  exclusions = [],
  sprinklers = [],
  pipes = [],
  valves = [],
  supply,
  resolution = 1,
  maximumSamples,
  coverage
} = {}) {
  const normalizedSupply = normalizeSupply(supply);
  const visibleHeads = sprinklers.filter((head) => head?.visible !== false);
  const turfHeads = visibleHeads.filter(headIrrigatesTurf);

  const analysis = coverage || analyzeLawnCoverage({
    boundary,
    lawnAreas,
    sprinklers,
    exclusions,
    resolution,
    maximumSamples
  });

  if (analysis.status !== 'ready') {
    return {
      status: 'not-rated',
      reason: analysis.status === 'no-lawn-areas'
        ? 'Add a lawn area to mark what needs irrigating.'
        : analysis.status === 'invalid-boundary'
          ? 'The property boundary is incomplete.'
          : 'The irrigated area is too small to sample.',
      score: null,
      grade: null,
      coverage: analysis,
      supply: normalizedSupply,
      checks: []
    };
  }

  if (!turfHeads.length) {
    return {
      status: 'not-rated',
      reason: 'Place sprinkler heads to score this layout.',
      score: null,
      grade: null,
      coverage: analysis,
      supply: normalizedSupply,
      checks: []
    };
  }

  const zoneResult = buildZoneChecks({ sprinklers: visibleHeads, pipes, valves, supply: normalizedSupply });
  const checks = [
    ...buildCoverageChecks(analysis),
    ...zoneResult.checks,
    ...buildPlacementChecks({ sprinklers: visibleHeads, valves, zoneReports: zoneResult.zoneReports }),
    ...buildSystemChecks({ sprinklers: visibleHeads, valves, supply: normalizedSupply })
  ];

  const totalWeight = checks.reduce((total, check) => total + check.weight, 0);
  const weighted = checks.reduce((total, check) => total + check.weight * check.score, 0) / totalWeight;
  const worst = checks.reduce((status, check) => worseStatus(status, check.status), 'pass');
  const ceiling = worst === 'fail' ? failCeiling : worst === 'warn' ? warnCeiling : 100;
  const score = Math.max(0, Math.min(Math.round(weighted), ceiling));

  const severity = { fail: 0, warn: 1, pass: 2 };
  const ranked = [...checks].sort(
    (first, second) => severity[first.status] - severity[second.status] || second.weight - first.weight
  );

  return {
    status: 'rated',
    score,
    grade: gradeFor(score),
    worstStatus: worst,
    cappedBy: score === ceiling && ceiling < 100 ? worst : null,
    coverage: analysis,
    supply: normalizedSupply,
    zones: zoneResult.zoneReports,
    checks: ranked
  };
}
