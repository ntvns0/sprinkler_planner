import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeLawnCoverage,
  calculateUniformity,
  getSprinklerRateAtPoint,
  isPointCoveredBySprinkler,
  isPointInDesignatedIrrigationZone,
  isPointInPolygon,
  isPointInRotatedRectangle,
  resolutionLadder
} from '../src/coverage-analysis.js';
import { constrainSprinklerHeadToCatalog } from '../src/catalog.js';

const squareBoundary = {
  points: [
    { x: -40, z: -40 },
    { x: 40, z: -40 },
    { x: 40, z: 40 },
    { x: -40, z: 40 }
  ]
};
const squareLawn = { id: 'lawn-1', x: 0, z: 0, width: 60, depth: 60, rotation: 0 };

function makeHead(id, x, z, arc = 360, direction = 0, nozzle = '15') {
  return constrainSprinklerHeadToCatalog({ id, x, z, arc, direction, nozzle, headType: 'spray' });
}

/** A square lattice of full-circle heads spanning the lawn at the given spacing. */
function lattice(spacing) {
  const heads = [];
  const steps = Math.round(60 / spacing);
  for (let column = 0; column <= steps; column += 1) {
    for (let row = 0; row <= steps; row += 1) {
      heads.push(makeHead(`h${column}-${row}`, -30 + column * spacing, -30 + row * spacing));
    }
  }
  return heads;
}

function analyze(sprinklers, options = {}) {
  return analyzeLawnCoverage({
    boundary: squareBoundary,
    lawnAreas: [squareLawn],
    sprinklers,
    resolution: 1,
    ...options
  });
}

test('detects points inside irregular property polygons', () => {
  const polygon = [
    { x: 0, z: 0 },
    { x: 6, z: 0 },
    { x: 6, z: 2 },
    { x: 2, z: 2 },
    { x: 2, z: 6 },
    { x: 0, z: 6 }
  ];
  assert.equal(isPointInPolygon({ x: 1, z: 5 }, polygon), true);
  assert.equal(isPointInPolygon({ x: 4, z: 4 }, polygon), false);
});

test('supports rotated lawn and exclusion rectangles', () => {
  const rectangle = { x: 4, z: -2, width: 8, depth: 2, rotation: 45 };
  assert.equal(isPointInRotatedRectangle({ x: 4, z: -2 }, rectangle), true);
  assert.equal(isPointInRotatedRectangle({ x: 8, z: 2 }, rectangle), false);
});

test('excludes structures from the designated irrigation zone', () => {
  const options = {
    boundary: squareBoundary,
    lawnAreas: [squareLawn],
    exclusions: [{ id: 'house', x: 0, z: 0, width: 10, depth: 10, rotation: 0 }]
  };
  assert.equal(isPointInDesignatedIrrigationZone({ x: 20, z: 20 }, options), true);
  assert.equal(isPointInDesignatedIrrigationZone({ x: 0, z: 0 }, options), false);
});

test('matches the planner aim convention for partial spray sectors', () => {
  const eastFacing = makeHead('east', 0, 0, 90, 0);
  assert.ok(getSprinklerRateAtPoint({ x: 8, z: 0 }, eastFacing) > 0);
  assert.equal(getSprinklerRateAtPoint({ x: 0, z: -8 }, eastFacing), 0);

  const southFacing = makeHead('south', 0, 0, 90, 90);
  assert.ok(isPointCoveredBySprinkler({ x: 0, z: 8 }, southFacing));
  assert.equal(isPointCoveredBySprinkler({ x: 8, z: 0 }, southFacing), false);
});

test('application rate falls off toward the edge of the throw', () => {
  const head = makeHead('taper', 0, 0);
  const near = getSprinklerRateAtPoint({ x: 3, z: 0 }, head);
  const middle = getSprinklerRateAtPoint({ x: 11, z: 0 }, head);
  const edge = getSprinklerRateAtPoint({ x: 14.8, z: 0 }, head);

  assert.ok(near > middle, 'rate drops with distance');
  assert.ok(middle > edge, 'rate keeps dropping toward the edge');
  assert.ok(edge < near * 0.2, 'the edge of the throw applies almost nothing');
  assert.equal(getSprinklerRateAtPoint({ x: 16, z: 0 }, head), 0);
});

test('the taper conserves the water the nozzle actually delivers', () => {
  // Integrating the rate over the footprint has to return the nozzle's flow,
  // or every downstream number would be measuring invented water.
  const head = makeHead('conserve', 0, 0);
  const step = 0.1;
  let total = 0;
  for (let x = -16; x <= 16; x += step) {
    for (let z = -16; z <= 16; z += step) {
      total += getSprinklerRateAtPoint({ x, z }, head) * step * step;
    }
  }
  const gpm = total / 96.3;
  assert.ok(Math.abs(gpm - head.flow) / head.flow < 0.02, `${gpm} vs ${head.flow}`);
});

test('drip and bubblers do not count as lawn coverage', () => {
  const drip = constrainSprinklerHeadToCatalog({ id: 'd', x: 0, z: 0, headType: 'drip', nozzle: '1' });
  const result = analyze([drip]);

  assert.equal(result.percentages.dry, 100);
  assert.equal(result.uniformity.du, 0);
});

test('tangent packing games a yes/no test but fails on uniformity', () => {
  // The layout a naive "full coverage with the fewest heads" objective
  // converges on: circles just touching, so nothing is technically dry.
  const tangent = lattice(15 * Math.SQRT2);
  const headToHead = lattice(15);

  const packed = analyze(tangent);
  const proper = analyze(headToHead);

  assert.ok(tangent.length < headToHead.length, 'tangent packing really does use fewer heads');
  assert.ok(packed.percentages.dry < 0.5, 'and reports essentially full coverage');
  assert.ok(proper.percentages.dry < 0.5);

  // But the driest quarter of the yard gets far less water, which is what
  // actually decides run times.
  assert.ok(packed.uniformity.du < 0.65, `packed DU ${packed.uniformity.du}`);
  assert.ok(proper.uniformity.du > 0.75, `proper DU ${proper.uniformity.du}`);
  assert.ok(proper.uniformity.lowQuarterMean > packed.uniformity.lowQuarterMean * 2);
});

test('overlap index matches the lattice geometry it is judged against', () => {
  // Full circles at head-to-head spacing on a square grid cover every point
  // pi times over; tangent packing manages only about 1.57.
  assert.ok(Math.abs(analyze(lattice(15)).overlapIndex - Math.PI) < 0.15);
  assert.ok(Math.abs(analyze(lattice(15 * Math.SQRT2)).overlapIndex - Math.PI / 2) < 0.15);
});

test('overlap index ignores water thrown past the lawn edge', () => {
  // Perimeter heads turned inward waste far less, but the layout is otherwise
  // identical, so the overlap measure should not move.
  const fullCircle = lattice(15);
  const partCircle = fullCircle.map((head) => {
    const onLeft = head.x <= -30;
    const onRight = head.x >= 30;
    if (!onLeft && !onRight) return head;
    return makeHead(head.id, head.x, head.z, 180, onLeft ? 0 : 180);
  });

  const wasteful = analyze(fullCircle);
  const tidy = analyze(partCircle);

  assert.ok(tidy.overspray.fraction < wasteful.overspray.fraction);
  assert.ok(Math.abs(tidy.overlapIndex - wasteful.overlapIndex) < 0.2);
});

test('reports dry area as connected patches, not just a percentage', () => {
  // One head in a corner leaves most of the lawn dry in a single region.
  const result = analyze([makeHead('lonely', -30, -30)]);

  assert.ok(result.percentages.dry > 80);
  assert.equal(result.dryPatches.count, 1);
  assert.ok(result.dryPatches.largestArea > 2500);
  assert.ok(result.dryPatches.largest.centroid.x > -30);
});

test('measures water landing outside the irrigated area', () => {
  const insideHead = makeHead('inside', 0, 0);
  const edgeHead = makeHead('edge', 30, 30);

  assert.ok(analyze([insideHead]).overspray.fraction < 0.01);
  const spilling = analyze([edgeHead]);
  assert.ok(spilling.overspray.fraction > 0.5, `${spilling.overspray.fraction}`);
  assert.equal(spilling.overspray.byHead[0].headId, 'edge');
});

test('uniformity is the driest quarter against the mean', () => {
  assert.equal(calculateUniformity([]).du, 0);
  assert.equal(calculateUniformity([2, 2, 2, 2]).du, 1);
  assert.equal(calculateUniformity([0, 0, 0, 0]).du, 0);
  // Lowest quarter is the single 1 against a mean of 4.
  assert.ok(Math.abs(calculateUniformity([1, 3, 5, 7]).du - 0.25) < 1e-9);
});

test('sampling spacing snaps to the ladder so scores do not jitter', () => {
  const result = analyze(lattice(15), { resolution: 0.7 });
  assert.ok(resolutionLadder.includes(result.resolution));
});

test('a plan with nothing to irrigate reports why rather than guessing', () => {
  const noLawn = analyzeLawnCoverage({ boundary: squareBoundary, lawnAreas: [], sprinklers: [] });
  assert.equal(noLawn.status, 'no-lawn-areas');

  const noBoundary = analyzeLawnCoverage({ boundary: null, lawnAreas: [squareLawn], sprinklers: [] });
  assert.equal(noBoundary.status, 'invalid-boundary');
});

test('a part-circle head waters the ground directly beneath it', () => {
  // A point at the head has no bearing from it, so an arc test on atan2(0, 0)
  // reads due east and drops the head's own base out of every arc but one.
  for (const direction of [0, 90, 180, 270]) {
    const head = constrainSprinklerHeadToCatalog({
      id: `head-${direction}`, x: 5, z: -3, headType: 'spray', nozzle: '12', arc: 90, direction
    });
    assert.ok(
      getSprinklerRateAtPoint({ x: 5, z: -3 }, head) > 0,
      `a head aimed at ${direction} degrees left its own position dry`
    );
  }
});

test('the dry patch list is reported for repair, largest first and bounded', () => {
  const result = analyzeLawnCoverage({
    boundary: { points: [{ x: -40, z: -40 }, { x: 40, z: -40 }, { x: 40, z: 40 }, { x: -40, z: 40 }] },
    lawnAreas: [{ id: 'lawn', x: 0, z: 0, width: 60, depth: 60, rotation: 0 }],
    sprinklers: [
      constrainSprinklerHeadToCatalog({ id: 'a', x: -20, z: -20, headType: 'spray', nozzle: '12', arc: 360 }),
      constrainSprinklerHeadToCatalog({ id: 'b', x: 20, z: 20, headType: 'spray', nozzle: '12', arc: 360 })
    ],
    resolution: 2
  });

  assert.equal(result.status, 'ready');
  assert.ok(result.dryPatches.list.length > 0);
  assert.ok(result.dryPatches.list.length <= 24, 'the list stays bounded');
  assert.equal(result.dryPatches.list[0].area, result.dryPatches.largestArea);
  result.dryPatches.list.forEach((patch, index) => {
    assert.ok(Number.isFinite(patch.centroid.x) && Number.isFinite(patch.centroid.z));
    if (index > 0) assert.ok(patch.area <= result.dryPatches.list[index - 1].area);
  });
});
