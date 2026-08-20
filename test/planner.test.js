import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCalibrationScale,
  calculatePipeLength,
  calculatePolygonArea,
  findNearestSegment,
  localToWorld,
  normalizeAngle,
  segmentIntersectsRotatedRectangle,
  worldToLocal
} from '../src/planner.js';

test('normalizes headings into a full clockwise turn', () => {
  assert.equal(normalizeAngle(-45), 315);
  assert.equal(normalizeAngle(720), 0);
  assert.equal(normalizeAngle('95'), 95);
  assert.equal(normalizeAngle('nope'), 0);
});

test('calculates pipe length and ignores orphaned connections', () => {
  const sprinklers = [
    { id: 'a', x: 0, z: 0 },
    { id: 'b', x: 3, z: 4 },
    { id: 'c', x: 3, z: 8 }
  ];
  const pipes = [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'missing' }
  ];
  assert.equal(calculatePipeLength(sprinklers, pipes), 9);

  // A lateral leaving the valve is pipe too, and only resolves if valves are
  // among the nodes.
  const valve = { id: 'valve-1', x: -6, z: -8 };
  const fromValve = [...pipes, { id: 'p-valve', from: valve.id, to: sprinklers[0].id }];
  assert.equal(calculatePipeLength(sprinklers, fromValve), 9, 'unknown endpoints are skipped');
  assert.equal(calculatePipeLength([...sprinklers, valve], fromValve), 19);
});

test('calculates irregular yard area', () => {
  assert.equal(calculatePolygonArea([
    { x: 0, z: 0 },
    { x: 6, z: 0 },
    { x: 6, z: 4 },
    { x: 2, z: 4 },
    { x: 2, z: 2 },
    { x: 0, z: 2 }
  ]), 20);
});

test('calibrates an image from a known two-point distance', () => {
  assert.equal(calculateCalibrationScale(50, { x: 0, z: 0 }, { x: 6, z: 8 }), 5);
  assert.equal(calculateCalibrationScale(50, { x: 1, z: 1 }, { x: 1.1, z: 1.1 }), null);
  assert.equal(calculateCalibrationScale(0, { x: 0, z: 0 }, { x: 10, z: 0 }), null);
});

test('finds the closest editable boundary segment', () => {
  const result = findNearestSegment([
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
    { x: 0, z: 10 }
  ], { x: 7, z: 2 });
  assert.equal(result.index, 0);
  assert.deepEqual(result.point, { x: 7, z: 0 });
  assert.equal(result.distance, 2);
});

test('round-trips rotated transform coordinates', () => {
  const object = { x: 4, z: -3, rotation: 37 };
  const world = localToWorld({ x: 6, z: 2 }, object);
  const local = worldToLocal(world, object);
  assert.ok(Math.abs(local.x - 6) < 1e-10);
  assert.ok(Math.abs(local.z - 2) < 1e-10);
});

test('a straight run is tested against a rotated rectangle it may cross', () => {
  const house = { x: 0, z: 0, width: 20, depth: 10, rotation: 0 };

  assert.equal(segmentIntersectsRotatedRectangle({ x: -30, z: 0 }, { x: 30, z: 0 }, house), true, 'straight through');
  assert.equal(segmentIntersectsRotatedRectangle({ x: -30, z: 20 }, { x: 30, z: 20 }, house), false, 'clear above');
  assert.equal(segmentIntersectsRotatedRectangle({ x: 0, z: 0 }, { x: 3, z: 1 }, house), true, 'entirely inside');
  // A run that stops short must not count; the segment is bounded, not a ray.
  assert.equal(segmentIntersectsRotatedRectangle({ x: -30, z: 0 }, { x: -15, z: 0 }, house), false, 'stops short');
  // Corner to corner across the rectangle's own diagonal.
  assert.equal(segmentIntersectsRotatedRectangle({ x: -10, z: -5 }, { x: 10, z: 5 }, house), true);

  // Rotating the rectangle rotates what it blocks.
  const turned = { x: 0, z: 0, width: 20, depth: 10, rotation: 90 };
  assert.equal(segmentIntersectsRotatedRectangle({ x: 0, z: -30 }, { x: 0, z: 30 }, turned), true);
  assert.equal(segmentIntersectsRotatedRectangle({ x: 8, z: -30 }, { x: 8, z: 30 }, turned), false);

  // Degenerate rectangles block nothing.
  assert.equal(segmentIntersectsRotatedRectangle({ x: -5, z: 0 }, { x: 5, z: 0 }, { x: 0, z: 0, width: 0, depth: 10 }), false);
  assert.equal(segmentIntersectsRotatedRectangle({ x: -5, z: 0 }, { x: 5, z: 0 }, null), false);
});
