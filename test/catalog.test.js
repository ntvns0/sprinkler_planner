import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySprinklerHeadPreset,
  constrainSprinklerHeadToCatalog,
  describeHeadNozzle,
  getHeadFootprintArea,
  getHeadNominalFlow,
  getHeadPeakRate,
  getHeadReach,
  getSprinklerHeadCatalogItem,
  headIrrigatesTurf,
  normalizeSprinklerHeadType,
  sprinklerHeadCatalog
} from '../src/catalog.js';

const build = (headType, nozzle, arc) => constrainSprinklerHeadToCatalog({ headType, nozzle, arc });

test('catalog covers the head families a residential plan uses', () => {
  assert.deepEqual(
    sprinklerHeadCatalog.map((item) => item.id),
    ['spray', 'spray-van', 'rotor', 'strip', 'bubbler', 'drip', 'custom']
  );
});

test('matched spray nozzles flow in proportion to their arc', () => {
  const full = build('spray', '15', 360);
  const half = build('spray', '15', 180);
  const quarter = build('spray', '15', 90);

  // Published 15 ft nozzle tables give 3.71 / 1.85 / 0.93 gpm at 30 psi.
  assert.ok(Math.abs(full.flow - 3.71) < 0.1, `full circle ${full.flow}`);
  assert.ok(Math.abs(half.flow - 1.85) < 0.1, `half circle ${half.flow}`);
  assert.ok(Math.abs(quarter.flow - 0.93) < 0.1, `quarter circle ${quarter.flow}`);
});

test('a matched family applies at one rate across every arc and radius', () => {
  const rates = ['6', '8', '10', '12', '15'].flatMap((nozzle) => (
    [90, 180, 270, 360].map((arc) => getHeadPeakRate(build('spray', nozzle, arc)))
  ));

  const lowest = Math.min(...rates);
  const highest = Math.max(...rates);
  // The whole point of a matched family: any mix of these can share a valve.
  assert.ok(highest / lowest < 1.15, `spread ${highest / lowest}`);
});

test('a rotor nozzle flows the same at any arc, so part circles apply faster', () => {
  const full = build('rotor', '3', 360);
  const quarter = build('rotor', '3', 90);

  assert.equal(full.flow, 3);
  assert.equal(quarter.flow, 3);
  // Same water over a quarter of the ground is four times the rate. This is the
  // error that looks completely normal on a drawing.
  assert.ok(Math.abs(getHeadPeakRate(quarter) / getHeadPeakRate(full) - 4) < 0.01);
});

test('adjustable arc nozzles over-apply at partial arcs', () => {
  const full = build('spray-van', '12', 360);
  const quarter = build('spray-van', '12', 90);

  assert.ok(quarter.flow > full.flow / 4, 'a quarter arc flows more than a quarter of full');
  assert.ok(getHeadPeakRate(quarter) > getHeadPeakRate(full) * 1.15);
});

test('strip nozzles describe a rectangle rather than a sector', () => {
  const side = build('strip', 'side');

  assert.equal(getHeadFootprintArea(side), 120);
  assert.ok(Math.abs(getHeadReach(side) - Math.hypot(15, 4)) < 1e-9);
  assert.equal(side.flow, 1.2);
  assert.equal(describeHeadNozzle(side), 'Side strip 4 × 30 ft');
});

test('drip and bubblers are excluded from turf coverage', () => {
  assert.equal(headIrrigatesTurf({ headType: 'drip' }), false);
  assert.equal(headIrrigatesTurf({ headType: 'bubbler' }), false);
  assert.equal(headIrrigatesTurf({ headType: 'spray' }), true);
  assert.equal(headIrrigatesTurf({ headType: 'strip' }), true);
});

test('legacy heads snap onto the nearest real nozzle and arc', () => {
  // A pre-catalog plan could carry any numbers at all; no nozzle produces these.
  const snapped = constrainSprinklerHeadToCatalog({ headType: 'spray', radius: 17, arc: 137, flow: 2.2 });

  assert.equal(snapped.radius, 15);
  assert.equal(snapped.arc, 120);
  assert.equal(snapped.nozzle, '15');
  assert.equal(snapped.flow, getHeadNominalFlow(snapped));
});

test('custom heads keep hand-entered values and unknown types normalize safely', () => {
  const custom = constrainSprinklerHeadToCatalog({ headType: 'custom', radius: 17, arc: 137, flow: 2.2 });

  assert.equal(custom.radius, 17);
  assert.equal(custom.arc, 137);
  assert.equal(custom.flow, 2.2);
  assert.equal(normalizeSprinklerHeadType('unknown'), 'custom');
  assert.equal(getSprinklerHeadCatalogItem('unknown').name, 'Custom head');
});

test('applies a catalog preset without mutating the source head', () => {
  const head = { id: 'head-1', radius: 8, arc: 90, flow: 0.8 };
  const rotor = applySprinklerHeadPreset(head, 'rotor');

  assert.equal(rotor.id, 'head-1');
  assert.equal(rotor.headType, 'rotor');
  assert.equal(rotor.radius, 30);
  assert.equal(rotor.flow, 2);
  assert.equal(head.radius, 8);
});

test('keeps documented low-volume flow for point-source drip emitters', () => {
  const drip = applySprinklerHeadPreset({}, 'drip');
  assert.ok(Math.abs(drip.flow * 60 - 1) < 1e-9);
});
