import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlanScore, failCeiling, warnCeiling } from '../src/plan-score.js';
import { constrainSprinklerHeadToCatalog } from '../src/catalog.js';

const boundary = {
  points: [
    { x: -40, z: -40 },
    { x: 40, z: -40 },
    { x: 40, z: 40 },
    { x: -40, z: 40 }
  ]
};
const lawn = { id: 'lawn-1', x: 0, z: 0, width: 60, depth: 60, rotation: 0 };
const valve = { id: 'valve-1', name: 'Valve 1', x: -38, z: -38, pipeSize: '1', runTime: 15 };

function makeHead(id, x, z, options = {}) {
  return constrainSprinklerHeadToCatalog({
    id,
    name: id,
    x,
    z,
    arc: 360,
    direction: 0,
    headType: 'spray',
    nozzle: '15',
    valveId: valve.id,
    ...options
  });
}

/** Chain the heads off the valve so every head has a pipe path. */
function pipeChain(heads) {
  return heads.map((head, index) => ({
    id: `pipe-${index}`,
    from: index === 0 ? valve.id : heads[index - 1].id,
    to: head.id
  }));
}

function score(heads, options = {}) {
  return calculatePlanScore({
    boundary,
    lawnAreas: [lawn],
    sprinklers: heads,
    pipes: pipeChain(heads),
    valves: [valve],
    resolution: 2,
    ...options
  });
}

function findCheck(result, id) {
  return result.checks.find((check) => check.id === id);
}

test('a plan with no irrigated area is not rated', () => {
  const result = calculatePlanScore({ boundary, lawnAreas: [], sprinklers: [], valves: [valve] });

  assert.equal(result.status, 'not-rated');
  assert.equal(result.score, null);
  assert.match(result.reason, /lawn area/i);
});

test('a plan with no heads is not rated rather than scored generously', () => {
  const result = calculatePlanScore({ boundary, lawnAreas: [lawn], sprinklers: [], valves: [valve] });

  assert.equal(result.status, 'not-rated');
  assert.equal(result.score, null);
});

test('a failing check caps the score instead of averaging away', () => {
  // One head in the corner: almost the whole lawn is dry, but pipe routing and
  // zoning are perfectly tidy. An additive score would let those rescue it.
  const result = score([makeHead('head-1', -30, -30)]);

  assert.equal(result.status, 'rated');
  assert.equal(result.worstStatus, 'fail');
  assert.ok(result.score <= failCeiling, `score ${result.score}`);
  assert.equal(findCheck(result, 'dry-coverage').status, 'fail');
});

test('the check list leads with what is wrong and points at the objects', () => {
  const result = score([makeHead('head-1', -30, -30)]);

  assert.equal(result.checks[0].status, 'fail');
  const patch = findCheck(result, 'dry-patch');
  assert.ok(patch.focus, 'a dry patch reports where to look');
  assert.ok(Number.isFinite(patch.focus.x) && Number.isFinite(patch.focus.z));
});

test('mixing a rotor into a spray zone fails matched precipitation', () => {
  const heads = [
    makeHead('spray-1', -15, -15),
    makeHead('spray-2', 0, 0),
    makeHead('rotor-1', 15, 15, { headType: 'rotor', nozzle: '3' })
  ];
  const check = findCheck(score(heads), 'zone-precip-match');

  assert.equal(check.status, 'fail');
  assert.ok(check.value > 3, `spread ${check.value}`);
  assert.ok(check.objectIds.includes('rotor-1'));
});

test('one rotor nozzle at two different arcs also fails matched precipitation', () => {
  // Nothing on the drawing distinguishes these; only the rate does.
  const heads = [
    makeHead('rotor-full', -10, 0, { headType: 'rotor', nozzle: '3', arc: 360 }),
    makeHead('rotor-quarter', 10, 0, { headType: 'rotor', nozzle: '3', arc: 90 })
  ];
  const check = findCheck(score(heads), 'zone-precip-match');

  assert.equal(check.status, 'fail');
  assert.ok(Math.abs(check.value - 4) < 0.1, `spread ${check.value}`);
  assert.match(check.summary, /different arcs/i);
});

test('a matched spray zone passes precipitation matching', () => {
  const heads = [
    makeHead('a', -15, 0, { nozzle: '12', arc: 180, direction: 0 }),
    makeHead('b', 0, 0, { nozzle: '15', arc: 360 }),
    makeHead('c', 15, 0, { nozzle: '10', arc: 90, direction: 180 })
  ];

  assert.equal(findCheck(score(heads), 'zone-precip-match').status, 'pass');
});

test('a zone drawing more than the supply delivers fails capacity', () => {
  // Three full-circle 15 ft heads draw about 11 gpm, which a 3/4 inch service
  // line cannot deliver however the laterals are sized.
  const heads = Array.from({ length: 3 }, (_, index) => (
    makeHead(`head-${index}`, -20 + index * 20, 0)
  ));
  assert.equal(findCheck(score(heads), 'zone-capacity').status, 'fail');

  // The same layout fits once the service line is the real bottleneck no more.
  const larger = score(heads, { supply: { pipeSize: '1.5', staticPressure: 45 } });
  assert.equal(findCheck(larger, 'zone-capacity').status, 'pass');
});

test('heads with no zone or no pipe are flagged', () => {
  const heads = [makeHead('orphan', 0, 0, { valveId: null })];
  const result = calculatePlanScore({
    boundary,
    lawnAreas: [lawn],
    sprinklers: heads,
    pipes: [],
    valves: [valve],
    resolution: 2
  });
  const check = findCheck(result, 'head-wiring');

  assert.equal(check.status, 'warn');
  assert.ok(check.objectIds.includes('orphan'));
});

test('a sound layout scores above the warning ceiling', () => {
  // Head-to-head spacing, perimeter arcs turned inward, split across enough
  // zones to stay inside the supply.
  const supplyFlow = 20;
  const valves = [];
  const heads = [];
  const spacing = 15;
  for (let column = 0; column <= 4; column += 1) {
    for (let row = 0; row <= 4; row += 1) {
      const x = -30 + column * spacing;
      const z = -30 + row * spacing;
      const onVerticalEdge = column === 0 || column === 4;
      const onHorizontalEdge = row === 0 || row === 4;
      let arc = 360;
      let direction = 0;
      if (onVerticalEdge && onHorizontalEdge) {
        arc = 90;
        direction = column === 0 ? (row === 0 ? 45 : 315) : (row === 0 ? 135 : 225);
      } else if (onVerticalEdge) {
        arc = 180;
        direction = column === 0 ? 0 : 180;
      } else if (onHorizontalEdge) {
        arc = 180;
        direction = row === 0 ? 90 : 270;
      }

      // Pack each zone up to the supply's usable flow. Splitting more finely
      // than the supply requires waters just as well but buys valves and
      // controller stations for nothing, which `zone-count` is there to notice.
      const head = makeHead(`h-${column}-${row}`, x, z, { arc, direction });
      let zoneIndex = valves.findIndex((candidate) => candidate.flow + head.flow <= supplyFlow);
      if (zoneIndex < 0) {
        zoneIndex = valves.length;
        valves[zoneIndex] = {
          id: `valve-${zoneIndex}`,
          name: `Valve ${zoneIndex + 1}`,
          x: -38,
          z: -38 + zoneIndex,
          pipeSize: '1.25',
          runTime: 15,
          flow: 0
        };
      }
      valves[zoneIndex].flow += head.flow;
      heads.push({ ...head, valveId: `valve-${zoneIndex}` });
    }
  }

  const pipes = heads.map((head, position) => {
    const previous = heads[position - 1];
    const sameZone = previous && previous.valveId === head.valveId;
    return { id: `pipe-${position}`, from: sameZone ? previous.id : head.valveId, to: head.id };
  });

  const result = calculatePlanScore({
    boundary,
    lawnAreas: [lawn],
    sprinklers: heads,
    pipes,
    valves,
    supply: { pipeSize: '1.5', staticPressure: 45, measuredFlow: supplyFlow },
    resolution: 1
  });

  assert.equal(result.status, 'rated');
  const failing = result.checks.filter((check) => check.status !== 'pass');
  assert.deepEqual(failing.map((check) => check.id), [], 'a sound layout should trip nothing');
  assert.ok(result.score > warnCeiling, `score ${result.score}`);
});

test('too much supply pressure is caught as well as too little', () => {
  // Sprays mist above about 45 psi, which throws water into the wind instead of
  // onto the lawn. It is the failure a plan drawn on paper never shows.
  const heads = [makeHead('head-1', 0, 0)];
  const result = score(heads, { supply: { pipeSize: '1.5', staticPressure: 90 } });

  assert.equal(findCheck(result, 'zone-over-pressure').status, 'warn');
});

test('under-headed and over-headed layouts are both flagged on spacing', () => {
  const sparse = [makeHead('a', -20, -20), makeHead('b', 20, 20)];
  assert.notEqual(findCheck(score(sparse), 'head-spacing').status, 'pass');

  const crowded = [];
  for (let column = 0; column <= 12; column += 1) {
    for (let row = 0; row <= 12; row += 1) {
      crowded.push(makeHead(`c-${column}-${row}`, -30 + column * 5, -30 + row * 5));
    }
  }
  const check = findCheck(score(crowded), 'head-spacing');
  assert.notEqual(check.status, 'pass');
  assert.match(check.summary, /more heads than the area needs/i);
});

test('splitting heads across more zones than the supply requires is flagged', () => {
  // The same eight heads, once on the two zones their flow needs and once on
  // eight. Every hydraulic check passes either way — that is the point.
  const heads = [];
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 2; row += 1) {
      heads.push(makeHead(`h-${column}-${row}`, -22 + column * 15, -7 + row * 15));
    }
  }

  const packed = heads.map((head, index) => ({ ...head, valveId: `valve-${Math.floor(index / 4)}` }));
  const split = heads.map((head, index) => ({ ...head, valveId: `valve-${index}` }));
  const valvesFor = (count) => Array.from({ length: count }, (_unused, index) => ({
    id: `valve-${index}`,
    name: `Valve ${index + 1}`,
    x: -38,
    z: -38 + index,
    pipeSize: '1.25',
    runTime: 15
  }));
  const rate = (sprinklers, count) => calculatePlanScore({
    boundary,
    lawnAreas: [lawn],
    sprinklers,
    pipes: sprinklers.map((head) => ({ id: `pipe-${head.id}`, from: head.valveId, to: head.id })),
    valves: valvesFor(count),
    supply: { pipeSize: '1.5', staticPressure: 60, measuredFlow: 16 },
    resolution: 2
  });

  const packedCheck = findCheck(rate(packed, 2), 'zone-count');
  assert.equal(packedCheck.status, 'pass');
  assert.match(packedCheck.summary, /fewest this supply allows/i);

  const splitCheck = findCheck(rate(split, 8), 'zone-count');
  assert.equal(splitCheck.status, 'fail');
  assert.match(splitCheck.summary, /8 zones where 2 would carry/i);
});

test('zone count is not judged before heads are assigned to valves', () => {
  const loose = [makeHead('a', -10, 0, { valveId: null }), makeHead('b', 10, 0, { valveId: null })];
  const check = findCheck(score(loose), 'zone-count');

  assert.equal(check.status, 'pass');
  assert.equal(check.score, 100);
});
