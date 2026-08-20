import test from 'node:test';
import assert from 'node:assert/strict';
import { generateStarterLayout, headOptionsForWidth, selectCandidate } from '../src/layout-generator.js';
import { calculatePlanScore } from '../src/plan-score.js';
import { getSupplyFlowLimit } from '../src/hydraulics.js';
import { isPointInRotatedRectangle } from '../src/coverage-analysis.js';
import { segmentIntersectsRotatedRectangle } from '../src/planner.js';

const boundary = {
  points: [
    { x: -50, z: -40 }, { x: 50, z: -40 },
    { x: 50, z: 40 }, { x: -50, z: 40 }
  ]
};

function ids() {
  let next = 0;
  return () => `id-${next += 1}`;
}

function build(options) {
  return generateStarterLayout({ boundary, idFactory: ids(), ...options });
}

function nodesOf(result) {
  return new Map([
    ...result.sprinklers.map((head) => [head.id, head]),
    ...result.valves.map((valve) => [valve.id, valve])
  ]);
}

function zoneFlow(result, valveId) {
  return result.sprinklers
    .filter((head) => head.valveId === valveId)
    .reduce((total, head) => total + head.flow, 0);
}

test('returns an empty draft when there is no designated lawn', () => {
  const result = build({ lawnAreas: [] });

  assert.deepEqual(result.sprinklers, []);
  assert.deepEqual(result.valves, []);
  assert.deepEqual(result.pipes, []);
  assert.equal(result.score, null);
});

test('the draft it produces scores well on the project\'s own checks', () => {
  // The generator optimises against `calculatePlanScore`, so the guarantee worth
  // asserting is the score itself rather than a particular head arrangement.
  const cases = [
    { name: 'small back yard', lawnAreas: [{ x: 0, z: 0, width: 30, depth: 15, rotation: 0 }] },
    { name: 'full lot', lawnAreas: [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }] },
    {
      name: 'lot with a house',
      lawnAreas: [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }],
      exclusions: [{ x: 0, z: -14, width: 30, depth: 14, rotation: 0 }]
    },
    {
      name: 'two lawn sections',
      lawnAreas: [
        { x: -15, z: 0, width: 40, depth: 60, rotation: 0 },
        { x: 20, z: 20, width: 30, depth: 20, rotation: 0 }
      ]
    },
    { name: 'rotated lawn', lawnAreas: [{ x: 0, z: 0, width: 40, depth: 25, rotation: 30 }] }
  ];

  for (const { name, lawnAreas, exclusions = [] } of cases) {
    const result = build({ lawnAreas, exclusions });
    const rated = calculatePlanScore({
      boundary,
      lawnAreas,
      exclusions,
      sprinklers: result.sprinklers,
      pipes: result.pipes,
      valves: result.valves,
      resolution: 1
    });

    assert.equal(rated.status, 'rated', name);
    assert.ok(rated.score >= 85, `${name} scored ${rated.score}`);
    assert.deepEqual(
      rated.checks.filter((check) => check.status === 'fail').map((check) => check.id),
      [],
      `${name} should trip no failing check`
    );
  }
});

test('heads sized to the lawn keep water off the driveway', () => {
  // A 15 ft spray across an 8 ft side yard throws most of its water past the
  // turf. The generator has smaller nozzles available and should reach for them.
  const lawnAreas = [{ x: 0, z: 0, width: 60, depth: 8, rotation: 0 }];
  const result = build({ lawnAreas });

  assert.ok(result.sprinklers.length > 0);
  assert.ok(
    result.sprinklers.every((head) => head.radius <= 8 + 1e-6),
    `radii used: ${[...new Set(result.sprinklers.map((head) => head.radius))].join(', ')}`
  );

  const rated = calculatePlanScore({
    boundary,
    lawnAreas,
    sprinklers: result.sprinklers,
    pipes: result.pipes,
    valves: result.valves,
    resolution: 1
  });
  assert.ok(rated.coverage.overspray.fraction < 0.1, `overspray ${rated.coverage.overspray.fraction}`);
});

test('heads beside hardscape throw away from it, not across it', () => {
  // A patio in the middle of the lawn. Every head ringing it is interior to the
  // lawn rectangle and on the border of the ground that actually needs water.
  const lawnAreas = [{ x: 0, z: 0, width: 60, depth: 60, rotation: 0 }];
  const exclusions = [{ x: 0, z: 0, width: 22, depth: 22, rotation: 0 }];
  const result = generateStarterLayout({
    boundary: { points: [{ x: -50, z: -50 }, { x: 50, z: -50 }, { x: 50, z: 50 }, { x: -50, z: 50 }] },
    lawnAreas,
    exclusions,
    idFactory: ids()
  });

  const ringing = result.sprinklers.filter((head) => (
    Math.max(Math.abs(head.x), Math.abs(head.z)) < 13
  ));
  assert.ok(ringing.length >= 4, `expected heads around the patio, found ${ringing.length}`);
  assert.ok(
    ringing.every((head) => head.arc < 360),
    'a head on the patio edge should be a part circle'
  );

  const rated = calculatePlanScore({
    boundary: { points: [{ x: -50, z: -50 }, { x: 50, z: -50 }, { x: 50, z: 50 }, { x: -50, z: 50 }] },
    lawnAreas,
    exclusions,
    sprinklers: result.sprinklers,
    pipes: result.pipes,
    valves: result.valves,
    resolution: 1
  });
  assert.ok(rated.coverage.overspray.fraction < 0.05, `overspray ${rated.coverage.overspray.fraction}`);
});

test('no head is planted on hardscape or outside the property', () => {
  const lawnAreas = [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }];
  const exclusions = [{ x: 10, z: 5, width: 16, depth: 12, rotation: 20 }];
  const result = build({ lawnAreas, exclusions });
  // Heads belong right at the edge of a patio, throwing away from it, so the
  // patio surface rather than its outline is what must stay clear.
  const surface = exclusions.map((item) => ({ ...item, width: item.width - 1, depth: item.depth - 1 }));

  for (const head of result.sprinklers) {
    assert.ok(
      !surface.some((item) => isPointInRotatedRectangle(head, item)),
      `${head.name} sits on hardscape`
    );
    assert.ok(Math.abs(head.x) <= 50 && Math.abs(head.z) <= 40, `${head.name} is off the property`);
  }
});

test('zone flow follows the supply rather than a constant', () => {
  const lawnAreas = [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }];

  const small = build({ lawnAreas, supply: { pipeSize: '0.75', measuredFlow: 6 } });
  small.valves.forEach((valve) => {
    assert.ok(zoneFlow(small, valve.id) <= 6 + 1e-6, `zone drew ${zoneFlow(small, valve.id)} gpm`);
  });

  // A measured supply larger than the old hard-coded 8 gpm has to raise the
  // budget, not be ignored by it: bigger zones mean fewer valves.
  const large = build({ lawnAreas, supply: { pipeSize: '1.5', measuredFlow: 24 } });
  const limit = getSupplyFlowLimit({ pipeSize: '1.5', measuredFlow: 24 }).gpm;
  large.valves.forEach((valve) => {
    assert.ok(zoneFlow(large, valve.id) <= limit + 1e-6);
  });
  assert.ok(
    large.valves.length < small.valves.length,
    `${large.valves.length} zones on a 24 gpm supply vs ${small.valves.length} on 6 gpm`
  );
});

test('an explicit flow budget still caps the zones', () => {
  const result = build({
    lawnAreas: [{ x: 0, z: 0, width: 30, depth: 30, rotation: 0 }],
    maxZoneFlow: 4
  });

  assert.ok(result.valves.length > 1);
  result.valves.forEach((valve) => {
    assert.ok(zoneFlow(result, valve.id) <= 4 + 1e-9, `zone drew ${zoneFlow(result, valve.id)} gpm`);
  });
});

test('zones stay compact instead of reaching across the lawn', () => {
  const result = build({ lawnAreas: [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }] });

  result.valves.forEach((valve) => {
    const heads = result.sprinklers.filter((head) => head.valveId === valve.id);
    let spread = 0;
    for (const first of heads) {
      for (const second of heads) spread = Math.max(spread, Math.hypot(first.x - second.x, first.z - second.z));
    }
    assert.ok(spread <= 50, `${valve.name} spans ${spread.toFixed(0)} ft`);
  });
});

test('every head is assigned and reachable through branched pipe', () => {
  const result = build({ lawnAreas: [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }] });
  const nodes = nodesOf(result);

  assert.ok(result.sprinklers.every((head) => head.valveId), 'every head belongs to a zone');
  assert.equal(result.pipes.length, result.sprinklers.length, 'a spanning tree per zone');
  result.pipes.forEach((pipe) => {
    assert.ok(nodes.has(pipe.from) && nodes.has(pipe.to), 'pipe joins two real nodes');
  });

  // Every head must be walkable from its own valve.
  result.valves.forEach((valve) => {
    const adjacency = new Map();
    result.pipes.forEach((pipe) => {
      adjacency.set(pipe.from, [...(adjacency.get(pipe.from) || []), pipe.to]);
      adjacency.set(pipe.to, [...(adjacency.get(pipe.to) || []), pipe.from]);
    });
    const seen = new Set([valve.id]);
    const queue = [valve.id];
    while (queue.length) {
      for (const next of adjacency.get(queue.shift()) || []) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    result.sprinklers
      .filter((head) => head.valveId === valve.id)
      .forEach((head) => assert.ok(seen.has(head.id), `${head.name} is not connected to ${valve.name}`));
  });
});

test('pipe routes around the house rather than under it', () => {
  const exclusions = [{ x: 0, z: 0, width: 26, depth: 18, rotation: 0 }];
  const result = build({
    lawnAreas: [{ x: 0, z: 0, width: 70, depth: 50, rotation: 0 }],
    exclusions
  });
  const nodes = nodesOf(result);
  // Shrunk so a trench along the wall does not read as a trench through it.
  const interior = exclusions.map((item) => ({ ...item, width: item.width - 2, depth: item.depth - 2 }));

  result.pipes.forEach((pipe) => {
    const from = nodes.get(pipe.from);
    const to = nodes.get(pipe.to);
    assert.ok(
      !interior.some((item) => segmentIntersectsRotatedRectangle(from, to, item)),
      'a pipe run crosses the house'
    );
  });
});

test('valves are not buried under the house', () => {
  const exclusions = [{ x: 0, z: 0, width: 26, depth: 18, rotation: 0 }];
  const result = build({
    lawnAreas: [{ x: 0, z: 0, width: 70, depth: 50, rotation: 0 }],
    exclusions
  });

  const interior = exclusions.map((item) => ({ ...item, width: item.width - 2, depth: item.depth - 2 }));
  result.valves.forEach((valve) => {
    assert.ok(
      !interior.some((item) => isPointInRotatedRectangle(valve, item)),
      `${valve.name} sits inside the house`
    );
  });
});

test('valve pipe size and flow ceiling agree with each other', () => {
  const result = build({ lawnAreas: [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }] });

  result.valves.forEach((valve) => {
    assert.ok(valve.maxFlow > 0);
    assert.ok(
      zoneFlow(result, valve.id) <= valve.maxFlow + 1e-6,
      `${valve.name} draws more than the ${valve.pipeSize} in line it is given`
    );
  });
});

test('abutting lawn sections do not stack two heads in one hole', () => {
  const result = build({
    lawnAreas: [
      { x: -15, z: 0, width: 30, depth: 40, rotation: 0 },
      { x: 15, z: 0, width: 30, depth: 40, rotation: 0 }
    ]
  });

  for (let first = 0; first < result.sprinklers.length; first += 1) {
    for (let second = first + 1; second < result.sprinklers.length; second += 1) {
      const gap = Math.hypot(
        result.sprinklers[first].x - result.sprinklers[second].x,
        result.sprinklers[first].z - result.sprinklers[second].z
      );
      assert.ok(gap > 0.5, `two heads sit ${gap.toFixed(2)} ft apart`);
    }
  }
});

test('ids are unique and every reference resolves', () => {
  const result = build({ lawnAreas: [{ x: 0, z: 0, width: 60, depth: 40, rotation: 0 }] });
  const all = [...result.sprinklers, ...result.valves, ...result.pipes].map((item) => item.id);

  assert.equal(new Set(all).size, all.length, 'ids are unique');
  const valveIds = new Set(result.valves.map((valve) => valve.id));
  result.sprinklers.forEach((head) => assert.ok(valveIds.has(head.valveId)));
});

test('head options are ordered largest first and fit the lawn they are for', () => {
  const wide = headOptionsForWidth(80);
  assert.ok(wide.length > 1);
  assert.ok(wide[0].radius >= wide[wide.length - 1].radius);
  assert.ok(wide.every((option) => option.radius <= 80));
  assert.ok(
    wide.some((option) => option.headType === 'rotor') && wide.some((option) => option.radius <= 15),
    'a wide lawn offers both rotors and a low-pressure spray fallback'
  );

  // Narrower than the smallest nozzle still has to return something usable.
  const sliver = headOptionsForWidth(2);
  assert.ok(sliver.length >= 1);
  assert.ok(sliver.every((option) => Number.isFinite(option.radius) && option.radius > 0));
});

test('the cheapest layout wins among ones that measure the same', () => {
  const candidate = (rating, headCount, valveCount) => ({
    rating,
    heads: new Array(headCount),
    assembled: { valves: new Array(valveCount) }
  });

  // 96 with 20 heads beats 98 with 200: two points is not worth ten times the
  // hardware.
  assert.equal(selectCandidate([candidate(98, 200, 6), candidate(96, 20, 6)]).heads.length, 20);
  // A genuinely better layout still wins.
  assert.equal(selectCandidate([candidate(98, 200, 6), candidate(59, 20, 6)]).heads.length, 200);
  // Same score and same heads: fewer valves.
  assert.equal(selectCandidate([candidate(90, 20, 9), candidate(90, 20, 4)]).assembled.valves.length, 4);
  assert.equal(selectCandidate([]), null);
});
