import test from 'node:test';
import assert from 'node:assert/strict';
import {
  currentPlanVersion,
  parseProjectFile,
  projectFormat
} from '../src/plan-file.js';

function makePlan(overrides = {}) {
  return {
    format: projectFormat,
    version: currentPlanVersion,
    property: { width: 64, depth: 42, grid: 4 },
    boundary: {
      id: 'boundary-1',
      name: 'Yard boundary',
      points: [
        { id: 'point-1', x: -32, z: -21 },
        { id: 'point-2', x: 32, z: -21 },
        { id: 'point-3', x: 32, z: 21 },
        { id: 'point-4', x: -32, z: 21 }
      ]
    },
    sprinklers: [
      { id: 'head-1', x: -10, z: 0, radius: 12, arc: 180, flow: 1.6 },
      { id: 'head-2', x: 10, z: 0, radius: 12, arc: 180, flow: 1.6 }
    ],
    pipes: [{ id: 'pipe-1', from: 'head-1', to: 'head-2' }],
    valveBoxes: [],
    lawnAreas: [],
    patios: [],
    trees: [],
    houses: [],
    pathStones: [],
    ...overrides
  };
}

test('parses a valid current project', () => {
  const plan = makePlan();
  assert.deepEqual(parseProjectFile(JSON.stringify(plan)), plan);
});

test('retains backward compatibility for legacy plans without current identifiers', () => {
  const legacy = makePlan({
    format: undefined,
    version: 7,
    sprinklers: [{ x: 0, z: 0 }],
    pipes: []
  });
  legacy.boundary.points = legacy.boundary.points.map(({ x, z }) => ({ x, z }));

  assert.equal(parseProjectFile(JSON.stringify(legacy)).version, 7);
});

test('rejects malformed and future project files', () => {
  assert.throws(() => parseProjectFile('{'), /not valid project JSON/);
  assert.throws(
    () => parseProjectFile(JSON.stringify(makePlan({ version: currentPlanVersion + 1 }))),
    /newer Sprinkle Flow version/
  );
  assert.throws(
    () => parseProjectFile(JSON.stringify(makePlan({ format: 'another-application' }))),
    /different application/
  );
});

test('rejects invalid coordinates and unsupported embedded images', () => {
  const invalidCoordinates = makePlan({
    patios: [{ id: 'patio-1', x: 'not-a-number', z: 0 }]
  });
  assert.throws(
    () => parseProjectFile(JSON.stringify(invalidCoordinates)),
    /invalid positioned object/
  );

  const unsafeReference = makePlan({
    reference: { dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }
  });
  assert.throws(
    () => parseProjectFile(JSON.stringify(unsafeReference)),
    /unsupported reference image/
  );
});

test('rejects duplicate identifiers and orphaned pipe connections in current plans', () => {
  const duplicateIds = makePlan({
    patios: [{ id: 'head-1', x: 0, z: 0 }]
  });
  assert.throws(
    () => parseProjectFile(JSON.stringify(duplicateIds)),
    /duplicate object identifiers/
  );

  const orphanedPipe = makePlan({
    pipes: [{ id: 'pipe-1', from: 'head-1', to: 'missing-head' }]
  });
  assert.throws(
    () => parseProjectFile(JSON.stringify(orphanedPipe)),
    /pipe connected to a missing sprinkler head or valve/
  );
});

test('accepts pipe runs that start at a valve', () => {
  // The starter plan routes the first pipe from the valve to the nearest head.
  const valveFedRun = makePlan({
    valves: [{ id: 'valve-1', x: -27, z: 15, name: 'Valve 1' }],
    pipes: [
      { id: 'pipe-1', from: 'valve-1', to: 'head-1' },
      { id: 'pipe-2', from: 'head-1', to: 'head-2' }
    ]
  });
  assert.doesNotThrow(() => parseProjectFile(JSON.stringify(valveFedRun)));

  // Legacy files stored the same nodes under valveBoxes.
  const legacyValveRun = makePlan({
    valveBoxes: [{ id: 'valve-1', x: -27, z: 15, name: 'Valve box 1' }],
    pipes: [{ id: 'pipe-1', from: 'valve-1', to: 'head-1' }]
  });
  assert.doesNotThrow(() => parseProjectFile(JSON.stringify(legacyValveRun)));

  const missingIdentifier = makePlan({
    trees: [{ x: 0, z: 0 }]
  });
  assert.throws(
    () => parseProjectFile(JSON.stringify(missingIdentifier)),
    /without a valid identifier/
  );
});

test('rejects projects large enough to overwhelm the interactive renderer', () => {
  const oversized = makePlan({
    trees: Array.from({ length: 5_001 }, (_, index) => ({
      id: `tree-${index}`,
      x: index,
      z: 0
    }))
  });

  assert.throws(
    () => parseProjectFile(JSON.stringify(oversized)),
    /too many trees/
  );
});
