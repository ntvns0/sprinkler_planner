import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIrrigationRegion, collectBorderRuns, probeOpening } from '../src/irrigation-region.js';

const boundary = {
  points: [
    { x: -50, z: -50 }, { x: 50, z: -50 },
    { x: 50, z: 50 }, { x: -50, z: 50 }
  ]
};

function lengthsNear(runs, target, tolerance = 1) {
  return runs.filter((run) => Math.abs(run.length - target) <= tolerance).length;
}

test('a plan with nothing to irrigate reports why rather than a region', () => {
  assert.equal(buildIrrigationRegion({ boundary, lawnAreas: [] }).status, 'no-lawn-areas');
  assert.equal(
    buildIrrigationRegion({ boundary: { points: [] }, lawnAreas: [{ x: 0, z: 0, width: 10, depth: 10 }] }).status,
    'invalid-boundary'
  );
  // Lawn drawn entirely off the property: nothing is left after the clip.
  assert.equal(
    buildIrrigationRegion({ boundary, lawnAreas: [{ x: 300, z: 300, width: 10, depth: 10 }] }).status,
    'no-turf-samples'
  );
});

test('membership follows the boundary, the lawns, and the hardscape together', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 40, depth: 40, rotation: 0 }],
    exclusions: [{ x: 10, z: 10, width: 10, depth: 10, rotation: 0 }]
  });

  assert.equal(region.status, 'ready');
  assert.equal(region.contains({ x: -15, z: -15 }), true, 'open lawn');
  assert.equal(region.contains({ x: 10, z: 10 }), false, 'under the patio');
  assert.equal(region.contains({ x: 30, z: 0 }), false, 'outside the lawn');
  assert.ok(Math.abs(region.area - (1600 - 100)) < 60, `area ${region.area}`);
});

test('separate pieces of lawn are found and measured separately', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [
      { x: -25, z: 0, width: 30, depth: 30, rotation: 0 },
      { x: 25, z: 0, width: 40, depth: 6, rotation: 0 }
    ]
  });

  assert.equal(region.components.length, 2, 'a back lawn and a side strip are different problems');
  const [wide, narrow] = region.components;
  assert.ok(wide.area > narrow.area);
  // Width is the diameter of the largest circle that fits.
  assert.ok(Math.abs(wide.width - 30) <= 3, `wide ${wide.width}`);
  assert.ok(Math.abs(narrow.width - 6) <= 2, `narrow ${narrow.width}`);
});

test('one lawn split in two by a patio counts as two pieces', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 60, depth: 20, rotation: 0 }],
    exclusions: [{ x: 0, z: 0, width: 10, depth: 30, rotation: 0 }]
  });

  assert.equal(region.components.length, 2);
});

test('the border follows the region, not the rectangles that made it', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 40, depth: 30, rotation: 0 }]
  });
  const runs = collectBorderRuns(region, { step: 1 });

  assert.equal(runs.length, 4);
  assert.equal(lengthsNear(runs, 40), 2);
  assert.equal(lengthsNear(runs, 30), 2);
  runs.forEach((run) => {
    const inside = { x: (run.start.x + run.end.x) / 2 + run.inward.x, z: (run.start.z + run.end.z) / 2 + run.inward.z };
    assert.ok(region.contains(inside), 'the inward normal points into the region');
    assert.ok(Math.abs(Math.hypot(run.inward.x, run.inward.z) - 1) < 1e-9, 'inward is a unit vector');
  });
});

test('the seam between two abutting lawns is not a border', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [
      { x: -10, z: 0, width: 20, depth: 20, rotation: 0 },
      { x: 10, z: 0, width: 20, depth: 20, rotation: 0 }
    ]
  });
  const runs = collectBorderRuns(region, { step: 1 });

  // Both sides of x = 0 are lawn, so nothing there is an edge; the result is one
  // 40 by 20 rectangle rather than two 20 by 20 ones.
  assert.equal(runs.some((run) => Math.abs(run.start.x) < 1e-6 && Math.abs(run.end.x) < 1e-6), false);
  assert.equal(lengthsNear(runs, 40), 2);
  assert.equal(lengthsNear(runs, 20), 2);
});

test('a patio inside the lawn contributes border with its normal turned outward', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 40, depth: 40, rotation: 0 }],
    exclusions: [{ x: 0, z: 0, width: 10, depth: 10, rotation: 0 }]
  });
  const runs = collectBorderRuns(region, { step: 1 });

  assert.equal(lengthsNear(runs, 40), 4, 'the lawn edges');
  assert.equal(lengthsNear(runs, 10), 4, 'the patio edges');
  runs.filter((run) => Math.abs(run.length - 10) < 1).forEach((run) => {
    const outward = { x: (run.start.x + run.end.x) / 2 - run.inward.x, z: (run.start.z + run.end.z) / 2 - run.inward.z };
    assert.equal(region.contains(outward), false, 'inward points away from the patio');
  });
});

test('an arc is read off the ground rather than a grid index', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 40, depth: 40, rotation: 0 }],
    exclusions: [{ x: 0, z: 0, width: 10, depth: 10, rotation: 0 }]
  });
  const probe = (point) => probeOpening(region.contains, point, 4);

  // Open lawn.
  assert.equal(probe({ x: -14, z: -14 }).arc, 360);
  // Mid-edge of the lawn: half the circle is off the property.
  const edge = probe({ x: -20, z: 0 });
  assert.ok(Math.abs(edge.arc - 180) <= 10, `arc ${edge.arc}`);
  assert.ok(Math.abs(edge.direction - 0) <= 10 || Math.abs(edge.direction - 360) <= 10, `dir ${edge.direction}`);
  // Corner of the lawn: a quarter.
  const corner = probe({ x: -20, z: -20 });
  assert.ok(Math.abs(corner.arc - 90) <= 10, `arc ${corner.arc}`);
  assert.ok(Math.abs(corner.direction - 45) <= 10, `dir ${corner.direction}`);
  // Beside the patio, the same mechanism gives a head throwing away from it.
  const besidePatio = probe({ x: -5, z: 0 });
  assert.ok(Math.abs(besidePatio.arc - 180) <= 15, `arc ${besidePatio.arc}`);
  assert.ok(Math.abs(besidePatio.direction - 180) <= 15, `dir ${besidePatio.direction}`);
  // The patio's own corner is reflex seen from the lawn.
  const patioCorner = probe({ x: -5, z: -5 });
  assert.ok(Math.abs(patioCorner.arc - 270) <= 15, `arc ${patioCorner.arc}`);
});

test('a point with no lawn around it reports as blocked rather than full circle', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 40, depth: 40, rotation: 0 }]
  });

  assert.equal(probeOpening(region.contains, { x: 45, z: 45 }, 4).blocked, true);
});

test('a rotated lawn is described in the same terms as an axis-aligned one', () => {
  const region = buildIrrigationRegion({
    boundary,
    lawnAreas: [{ x: 0, z: 0, width: 40, depth: 20, rotation: 35 }]
  });
  const runs = collectBorderRuns(region, { step: 1 });

  assert.equal(region.components.length, 1);
  assert.ok(Math.abs(region.components[0].width - 20) <= 3);
  assert.equal(lengthsNear(runs, 40), 2);
  assert.equal(lengthsNear(runs, 20), 2);
});
