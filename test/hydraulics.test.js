import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeZoneHydraulics,
  estimateHeadsPerLine,
  getFrictionLossPsi,
  getSupplyFlowLimit,
  getVelocityFlowLimit,
  normalizeSupply
} from '../src/hydraulics.js';

test('velocity limits match the 5 ft/s design ceiling', () => {
  // Standard sizing tables: 8.3 / 13.5 / 23.3 gpm for Schedule 40.
  assert.ok(Math.abs(getVelocityFlowLimit('0.75') - 8.3) < 0.1);
  assert.ok(Math.abs(getVelocityFlowLimit('1') - 13.5) < 0.1);
  assert.ok(Math.abs(getVelocityFlowLimit('1.25') - 23.3) < 0.1);
});

test('friction loss matches published Hazen-Williams tables', () => {
  // 1 in Schedule 40 PVC at 13 gpm loses roughly 3.9 psi per 100 ft.
  assert.ok(Math.abs(getFrictionLossPsi(13, '1', 100) - 3.9) < 0.2);
  // 3/4 in at 8 gpm is far worse, about 5.1 psi per 100 ft.
  assert.ok(Math.abs(getFrictionLossPsi(8, '0.75', 100) - 5.1) < 0.2);
  assert.equal(getFrictionLossPsi(0, '1', 100), 0);
  assert.equal(getFrictionLossPsi(10, '1', 0), 0);
});

test('supply defaults to a 3/4 inch service and says so', () => {
  const supply = normalizeSupply(undefined);

  assert.equal(supply.pipeSize, '0.75');
  assert.equal(supply.staticPressure, 50);
  assert.ok(supply.assumed.includes('pipeSize'));
  assert.equal(getSupplyFlowLimit(supply).source, 'assumed-service-size');
});

test('a measured flow replaces the assumed service-size figure', () => {
  const limit = getSupplyFlowLimit({ pipeSize: '0.75', measuredFlow: 11 });

  assert.equal(limit.gpm, 11);
  assert.equal(limit.source, 'measured');
});

test('a larger service line raises usable flow', () => {
  const small = getSupplyFlowLimit({ pipeSize: '0.75' }).gpm;
  const large = getSupplyFlowLimit({ pipeSize: '1' }).gpm;

  assert.ok(large > small * 1.5, `${small} -> ${large}`);
});

test('heads per line is capped by whichever limit binds first', () => {
  // Short run on a generous supply: the lateral's own velocity limit binds.
  const short = estimateHeadsPerLine({
    pipeSize: '0.75',
    headFlow: 1.5,
    runFeet: 40,
    requiredPressure: 30,
    supply: { pipeSize: '1.5', staticPressure: 60 }
  });
  assert.equal(short.limitedBy, 'velocity');
  assert.equal(short.heads, 5);

  // Same pipe, long run, weak supply pressure: now pressure binds instead.
  const long = estimateHeadsPerLine({
    pipeSize: '0.75',
    headFlow: 1.5,
    runFeet: 400,
    requiredPressure: 30,
    supply: { pipeSize: '1.5', staticPressure: 40 }
  });
  assert.equal(long.limitedBy, 'pressure');
  assert.ok(long.heads < short.heads, `${long.heads} should be under ${short.heads}`);
});

test('a hundred heads never fit on one 3/4 inch line', () => {
  const result = estimateHeadsPerLine({ pipeSize: '0.75', headFlow: 1.5, runFeet: 200 });

  assert.ok(result.heads < 10, `got ${result.heads}`);
});

test('friction is charged against the flow each segment actually carries', () => {
  // Four heads in a line off one valve. The first segment carries all four
  // heads' flow, the last carries one, so total loss must land well under
  // charging the whole zone flow over the whole run.
  const valve = { id: 'v', x: 0, z: 0, pipeSize: '0.75' };
  const heads = [1, 2, 3, 4].map((index) => ({
    id: `h${index}`,
    name: `Head ${index}`,
    x: index * 25,
    z: 0,
    flow: 2,
    headType: 'spray'
  }));
  const pipes = heads.map((head, index) => ({
    id: `p${index}`,
    from: index === 0 ? 'v' : heads[index - 1].id,
    to: head.id
  }));
  const nodes = new Map([
    [valve.id, { x: valve.x, z: valve.z }],
    ...heads.map((head) => [head.id, { x: head.x, z: head.z }])
  ]);

  const result = analyzeZoneHydraulics({ valve, heads, pipes, nodes, supply: { pipeSize: '1' } });

  assert.equal(result.zoneFlow, 8);
  assert.equal(result.segments[0].flow, 8);
  assert.equal(result.segments[3].flow, 2);

  const naiveLoss = getFrictionLossPsi(8, '0.75', 100);
  const actualLoss = result.segments.reduce((total, segment) => total + segment.loss, 0);
  assert.ok(actualLoss < naiveLoss * 0.6, `${actualLoss} vs naive ${naiveLoss}`);

  // The furthest head is the one that decides whether the zone works.
  assert.equal(result.worstHead.headId, 'h4');
});

test('heads with no pipe path are reported rather than silently priced', () => {
  const valve = { id: 'v', x: 0, z: 0, pipeSize: '1' };
  const heads = [{ id: 'stranded', x: 20, z: 0, flow: 2, headType: 'spray' }];
  const nodes = new Map([['v', { x: 0, z: 0 }], ['stranded', { x: 20, z: 0 }]]);

  const result = analyzeZoneHydraulics({ valve, heads, pipes: [], nodes });

  assert.deepEqual(result.unconnectedHeadIds, ['stranded']);
  assert.equal(result.worstHead, null);
});
