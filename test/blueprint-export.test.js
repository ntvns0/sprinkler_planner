import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseBlueprintScale,
  createBlueprintSvg,
  getHeadBorderOffsets,
  makeBlueprintFilename
} from '../src/blueprint-export.js';

function makePlan() {
  return {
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
      {
        id: 'head-1',
        x: -10,
        z: 0,
        radius: 12,
        arc: 180,
        direction: 45,
        flow: 1.6,
        headType: 'spray',
        valveBoxId: 'valve-1',
        zone: 1,
        name: 'Front spray'
      },
      {
        id: 'head-2',
        x: 10,
        z: 0,
        radius: 30,
        arc: 90,
        direction: 180,
        flow: 3,
        headType: 'rotor',
        valveBoxId: 'valve-1',
        zone: 2,
        name: 'Rear rotor'
      }
    ],
    pipes: [{ id: 'pipe-1', from: 'head-1', to: 'head-2' }],
    valves: [
      { id: 'valve-1', x: -26, z: 16, zoneCount: 2, maxFlow: 12, name: 'Valve box 1' }
    ],
    lawnAreas: [
      { id: 'lawn-1', x: 0, z: 7, width: 48, depth: 18, rotation: 0, name: 'Main lawn' }
    ],
    patios: [
      { id: 'patio-1', x: 18, z: -14, width: 14, depth: 8, rotation: 15, name: 'Patio' }
    ],
    trees: [{ id: 'tree-1', x: -24, z: 12, name: 'Oak' }],
    houses: [
      { id: 'house-1', x: -18, z: -15, width: 22, depth: 12, rotation: 0, name: 'House' }
    ],
    pathStones: [
      { id: 'stone-1', x: 0, z: -5, width: 2.9, depth: 2.7, rotation: 15, name: 'Path stone 1' }
    ]
  };
}

test('creates a ledger-size, dimensioned field blueprint', () => {
  const svg = createBlueprintSvg(makePlan(), {
    title: 'Maple Yard',
    exportedAt: new Date('2026-07-22T12:00:00.000Z')
  });

  assert.match(svg, /^<\?xml version="1.0"/);
  assert.match(svg, /width="17in" height="11in" viewBox="0 0 1700 1100"/);
  assert.match(svg, /Maple Yard sprinkler installation plan/);
  assert.match(svg, /B1 · 64 ft/);
  assert.match(svg, /B2 · 42 ft/);
  assert.match(svg, /House · 22 ft × 12 ft/);
  assert.match(svg, /2\.9 × 2\.7/);
  assert.match(svg, /P1 · 20 ft/);
  assert.match(svg, /H1/);
  assert.match(svg, /Fixed spray · Z1/);
  assert.match(svg, /B1 21\.0 · B4 22\.0 ft/);
  assert.match(svg, /Valve box 1 · Z1: 1 heads · 1\.6 \/ 12\.0 gpm · 24 gal\/cycle/);
  assert.match(svg, /PRINT/);
  assert.match(svg, /11 × 17 in landscape at 100%/);
  assert.match(svg, /FIELD VERIFICATION REQUIRED/);
  assert.match(svg, /2026-07-22/);
});

test('escapes user-authored labels in SVG text', () => {
  const plan = makePlan();
  plan.houses[0].name = 'House & Shed <North>';
  const svg = createBlueprintSvg(plan, { title: 'Smith & Sons <Lot>' });

  assert.match(svg, /Smith &amp; Sons &lt;Lot&gt;/);
  assert.match(svg, /House &amp; Shed &lt;North&gt;/);
  assert.doesNotMatch(svg, /Smith & Sons <Lot>/);
});

test('calculates two nonparallel border offsets for precise head placement', () => {
  const plan = makePlan();
  assert.deepEqual(
    getHeadBorderOffsets(plan.boundary.points, plan.sprinklers[0]),
    [
      { edge: 'B1', distance: 21 },
      { edge: 'B4', distance: 22 }
    ]
  );
  assert.deepEqual(
    getHeadBorderOffsets(plan.boundary.points, plan.sprinklers[1]),
    [
      { edge: 'B1', distance: 21 },
      { edge: 'B2', distance: 22 }
    ]
  );
});

test('keeps border offsets visible when the sidebar schedule overflows', () => {
  const plan = makePlan();
  for (let index = 3; index <= 9; index += 1) {
    plan.sprinklers.push({
      id: `head-${index}`,
      x: index,
      z: -index,
      radius: 8,
      arc: 180,
      direction: 0,
      flow: 1,
      headType: 'spray',
      valveBoxId: 'valve-1',
      zone: 1,
      name: `Head ${index}`
    });
  }
  const svg = createBlueprintSvg(plan);

  assert.match(svg, /H8 · Z1 · B1 13\.0 · B2 24\.0 ft/);
  assert.match(svg, /\+ 2 additional heads have border offsets on plan/);
});

test('chooses an architectural scale that fits the drawing frame', () => {
  const compact = chooseBlueprintScale({ minX: -40, maxX: 40, minZ: -30, maxZ: 30 });
  const acreage = chooseBlueprintScale({ minX: -600, maxX: 600, minZ: -400, maxZ: 400 });

  assert.equal(compact.feetPerInch, 8);
  assert.equal(acreage.feetPerInch, 128);
  assert.ok(1200 * acreage.pixelsPerFoot <= 1108);
  assert.ok(800 * acreage.pixelsPerFoot <= 770);
});

test('uses a stable dated blueprint filename', () => {
  assert.equal(
    makeBlueprintFilename(new Date('2026-07-22T23:59:59.000Z')),
    'sprinkle-flow-blueprint-2026-07-22.svg'
  );
});
