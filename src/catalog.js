/**
 * Manufacturer-neutral sprinkler head catalog.
 *
 * Heads are described by nozzle rather than by three free-floating numbers.
 * Real nozzles come in discrete sizes and arcs, and flow is a property of the
 * nozzle, not something a designer dials independently. Modelling that is what
 * lets the planner catch the most common residential design error: putting
 * heads on one valve that can never share a run time.
 *
 * Precipitation rate is the bridge between this catalog and coverage analysis:
 *
 *   rate (in/hr) = 96.3 * gpm / footprint area (sq ft)
 *
 * A matched-precipitation family holds that rate constant across every arc and
 * radius, so its quarter-circle nozzle flows a quarter of what its full-circle
 * nozzle does and any mix of them waters evenly. A gear rotor does the
 * opposite: one nozzle flows the same gpm at any arc, so a part-circle rotor
 * lays that whole flow over a fraction of the ground and applies
 * proportionally more water. That difference is invisible on a drawing and is
 * why `getHeadPeakRate` exists.
 *
 * Values are typical of residential equipment at the family's nominal
 * pressure. They are deliberately not tied to a manufacturer; product-specific
 * packs can map onto this shape later.
 */

/** Converts gpm spread over sq ft into inches per hour. */
export const precipitationConstant = 96.3;

const defaultHeadType = 'spray';

export function getSectorArea(radius, arc) {
  const safeRadius = Math.max(0, Number(radius) || 0);
  const safeArc = Math.min(360, Math.max(0, Number(arc) || 0));
  return (safeArc / 360) * Math.PI * safeRadius ** 2;
}

export function getFlowForPrecipitationRate(rate, area) {
  return (Number(rate) || 0) * (Number(area) || 0) / precipitationConstant;
}

export function getPrecipitationRateForFlow(flow, area) {
  const safeArea = Number(area) || 0;
  return safeArea > 0 ? (precipitationConstant * (Number(flow) || 0)) / safeArea : 0;
}

/**
 * Matched-precipitation spray nozzles.
 *
 * Rates are held near 0.5 in/hr across the family by design; the small spread
 * between sizes mirrors published nozzle tables rather than an idealised
 * constant. Laid out head to head these sum to the familiar ~1.6 in/hr.
 */
const sprayNozzles = [
  { id: '6', label: '6 ft', radius: 6, precipRate: 0.5 },
  { id: '8', label: '8 ft', radius: 8, precipRate: 0.5 },
  { id: '10', label: '10 ft', radius: 10, precipRate: 0.48 },
  { id: '12', label: '12 ft', radius: 12, precipRate: 0.55 },
  { id: '15', label: '15 ft', radius: 15, precipRate: 0.5 }
];

const adjustableSprayNozzles = sprayNozzles.map((nozzle) => ({
  id: nozzle.id,
  label: nozzle.label,
  radius: nozzle.radius,
  // Flow at a full circle; partial arcs follow the family's arcExponent.
  fullFlow: getFlowForPrecipitationRate(nozzle.precipRate, getSectorArea(nozzle.radius, 360))
}));

const headFamilies = [
  {
    id: 'spray',
    name: 'Fixed spray',
    shortName: 'Spray',
    nozzleNoun: 'Nozzle',
    description: 'Discrete 6–15 ft nozzles on standard arcs. Flow scales with the arc, so every nozzle in this family applies water at the same rate and they can safely share one valve.',
    flowModel: 'matched-precip',
    footprintKind: 'sector',
    irrigatesTurf: true,
    precipFamily: 'spray',
    nominalPressure: 30,
    pressureRange: { min: 20, max: 45 },
    arcs: [90, 120, 180, 240, 270, 360],
    nozzles: sprayNozzles,
    defaultNozzleId: '12',
    defaultArc: 180
  },
  {
    id: 'spray-van',
    name: 'Fixed spray, adjustable arc',
    shortName: 'Adjustable spray',
    nozzleNoun: 'Nozzle',
    description: 'The same bodies with a dial-any-arc nozzle. Convenient for odd corners, but flow does not fall off in step with the arc, so partial arcs over-apply and this family is not matched.',
    flowModel: 'adjustable-arc',
    footprintKind: 'sector',
    irrigatesTurf: true,
    precipFamily: 'spray-van',
    nominalPressure: 30,
    pressureRange: { min: 20, max: 45 },
    // Published adjustable-arc tables track (arc/360)^0.85 within a few percent,
    // which is exactly why a quarter-circle setting over-waters by roughly 30%.
    arcExponent: 0.85,
    arcRange: { min: 40, max: 360, step: 5 },
    nozzles: adjustableSprayNozzles,
    defaultNozzleId: '12',
    defaultArc: 180
  },
  {
    id: 'rotor',
    name: 'Gear rotor',
    shortName: 'Rotor',
    nozzleNoun: 'Nozzle',
    description: 'Discrete nozzle sizes with a freely adjustable 40–360° arc. One nozzle flows the same gpm at any arc, so a part-circle rotor needs a smaller nozzle to stay matched with its full-circle neighbours.',
    flowModel: 'fixed-nozzle',
    footprintKind: 'sector',
    irrigatesTurf: true,
    precipFamily: 'rotor',
    nominalPressure: 45,
    pressureRange: { min: 30, max: 70 },
    arcRange: { min: 40, max: 360, step: 5 },
    nozzles: [
      { id: '0.75', label: 'No. 0.75', radius: 22, flow: 0.75 },
      { id: '1', label: 'No. 1', radius: 24, flow: 1 },
      { id: '1.5', label: 'No. 1.5', radius: 26, flow: 1.5 },
      { id: '2', label: 'No. 2', radius: 30, flow: 2 },
      { id: '3', label: 'No. 3', radius: 33, flow: 3 },
      { id: '4', label: 'No. 4', radius: 35, flow: 4 },
      { id: '6', label: 'No. 6', radius: 39, flow: 6 },
      { id: '8', label: 'No. 8', radius: 42, flow: 8 }
    ],
    defaultNozzleId: '2',
    defaultArc: 180
  },
  {
    id: 'strip',
    name: 'Strip nozzle',
    shortName: 'Strip',
    nozzleNoun: 'Pattern',
    description: 'Rectangular pattern for walkway borders and side yards too narrow for a circular head. Strips apply at their own rate and are not matched to spray or rotor zones.',
    flowModel: 'fixed-nozzle',
    footprintKind: 'strip',
    irrigatesTurf: true,
    precipFamily: 'strip',
    nominalPressure: 30,
    pressureRange: { min: 20, max: 45 },
    // Strip patterns are fixed by the nozzle, so the arc control does not apply.
    fixedArc: 360,
    nozzles: [
      {
        id: 'end',
        label: 'End strip 4 × 15 ft',
        flow: 0.5,
        // Head-local footprint: +along is the aim direction, across is to its left.
        strip: { alongMin: 0, alongMax: 15, acrossMin: -2, acrossMax: 2 }
      },
      {
        id: 'side',
        label: 'Side strip 4 × 30 ft',
        flow: 1.2,
        strip: { alongMin: -15, alongMax: 15, acrossMin: 0, acrossMax: 4 }
      },
      {
        id: 'center',
        label: 'Center strip 4 × 30 ft',
        flow: 1.1,
        strip: { alongMin: -15, alongMax: 15, acrossMin: -2, acrossMax: 2 }
      }
    ],
    defaultNozzleId: 'side',
    defaultArc: 360
  },
  {
    id: 'bubbler',
    name: 'Flood bubbler',
    shortName: 'Bubbler',
    nozzleNoun: 'Size',
    description: 'Low-throw flood watering for trees, shrubs, and basins. Bubblers water plants rather than turf, so they are excluded from lawn coverage and uniformity scoring.',
    flowModel: 'fixed-nozzle',
    footprintKind: 'sector',
    irrigatesTurf: false,
    precipFamily: 'bubbler',
    nominalPressure: 30,
    pressureRange: { min: 15, max: 50 },
    fixedArc: 360,
    nozzles: [
      { id: '0.25', label: '0.25 gpm', radius: 1, flow: 0.25 },
      { id: '0.5', label: '0.5 gpm', radius: 1.5, flow: 0.5 },
      { id: '1', label: '1.0 gpm', radius: 2, flow: 1 },
      { id: '2', label: '2.0 gpm', radius: 3, flow: 2 }
    ],
    defaultNozzleId: '1',
    defaultArc: 360
  },
  {
    id: 'drip',
    name: 'Drip emitter',
    shortName: 'Drip',
    nozzleNoun: 'Emitter',
    description: 'Point-source watering; the 1 ft footprint is a soil-dependent planning guide. Drip waters plants rather than turf, so it is excluded from lawn coverage and uniformity scoring.',
    flowModel: 'fixed-nozzle',
    footprintKind: 'sector',
    irrigatesTurf: false,
    precipFamily: 'drip',
    nominalPressure: 25,
    pressureRange: { min: 10, max: 40 },
    fixedArc: 360,
    flowDisplayUnit: 'gph',
    // A drip emitter has no throw to set; the 1 ft figure is a soil-dependent
    // planning guide rather than a radius the user should be dialling.
    radiusRange: { min: 1, max: 1, step: 1, locked: true, output: 'Point source' },
    nozzles: [
      { id: '0.5', label: '0.5 gph', radius: 1, flow: 0.5 / 60 },
      { id: '1', label: '1.0 gph', radius: 1, flow: 1 / 60 },
      { id: '2', label: '2.0 gph', radius: 1, flow: 2 / 60 }
    ],
    defaultNozzleId: '1',
    defaultArc: 360
  },
  {
    id: 'custom',
    name: 'Custom head',
    shortName: 'Custom',
    nozzleNoun: 'Nozzle',
    description: 'User-defined radius, arc, and flow outside the standard families. Nothing is snapped to a real nozzle, so matched-precipitation checks treat every custom head as its own family.',
    flowModel: 'manual',
    footprintKind: 'sector',
    irrigatesTurf: true,
    precipFamily: 'custom',
    nominalPressure: 30,
    pressureRange: { min: 15, max: 70 },
    radiusRange: { min: 1, max: 100, step: 1 },
    arcRange: { min: 1, max: 360, step: 1 },
    flowRange: { min: 0.01, max: 50, step: 0.01 },
    nozzles: [],
    defaultArc: 180
  }
];

/**
 * Ranges are derived from the discrete nozzle set so slider-based UI and the
 * blueprint export keep working while the catalog itself stays authoritative.
 */
function deriveRanges(family) {
  if (family.id === 'custom') return family;

  const radii = family.nozzles.map((nozzle) => nozzle.radius).filter((value) => Number.isFinite(value));
  const flows = family.nozzles
    .map((nozzle) => (Number.isFinite(nozzle.flow) ? nozzle.flow : nozzle.fullFlow))
    .filter((value) => Number.isFinite(value));
  const arcs = family.arcs || (family.fixedArc ? [family.fixedArc] : null);

  const radiusRange = radii.length
    ? { min: Math.min(...radii), max: Math.max(...radii), step: 1 }
    : { min: 1, max: 1, step: 1, locked: true, output: 'Fixed pattern' };
  // Nothing to choose when every nozzle in the family throws the same distance.
  if (radiusRange.min === radiusRange.max) {
    radiusRange.locked = true;
  }

  const arcRange = arcs
    ? { min: Math.min(...arcs), max: Math.max(...arcs), step: 1, locked: arcs.length === 1 }
    : { ...family.arcRange };

  return {
    ...family,
    radiusRange: family.radiusRange || radiusRange,
    arcRange,
    flowRange: family.flowRange || {
      min: flows.length ? Math.min(...flows) : 0.01,
      max: flows.length ? Math.max(...flows) : 50,
      step: family.flowDisplayUnit === 'gph' ? 0.5 / 60 : 0.1,
      displayUnit: family.flowDisplayUnit || 'gpm',
      derived: true
    }
  };
}

export const sprinklerHeadCatalog = headFamilies.map(deriveRanges);

const catalogById = new Map(sprinklerHeadCatalog.map((item) => [item.id, item]));

export function getSprinklerHeadCatalogItem(id) {
  return catalogById.get(id) || catalogById.get('custom');
}

export function normalizeSprinklerHeadType(id) {
  return catalogById.has(id) ? id : 'custom';
}

function clamp(value, minimum, maximum, fallback) {
  const number = Number(value);
  return Math.min(maximum, Math.max(minimum, Number.isFinite(number) ? number : fallback));
}

function snapToList(value, allowed, fallback) {
  const number = Number(value);
  if (!allowed?.length) return fallback;
  if (!Number.isFinite(number)) return fallback;
  return allowed.reduce(
    (best, candidate) => (Math.abs(candidate - number) < Math.abs(best - number) ? candidate : best),
    allowed[0]
  );
}

function snapToStep(value, range, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  const clamped = clamp(number, range.min, range.max, fallback);
  const step = range.step || 1;
  return Math.min(range.max, Math.max(range.min, Math.round(clamped / step) * step));
}

/** The nozzle a head is using, chosen by id when valid and by nearest radius otherwise. */
export function getHeadNozzle(head) {
  const family = getSprinklerHeadCatalogItem(head?.headType);
  if (!family.nozzles.length) return null;

  const byId = family.nozzles.find((nozzle) => nozzle.id === head?.nozzle);
  if (byId) return byId;

  const radius = Number(head?.radius);
  if (!Number.isFinite(radius)) {
    return family.nozzles.find((nozzle) => nozzle.id === family.defaultNozzleId) || family.nozzles[0];
  }
  return family.nozzles.reduce((best, nozzle) => {
    if (!Number.isFinite(nozzle.radius)) return best;
    if (!Number.isFinite(best?.radius)) return nozzle;
    return Math.abs(nozzle.radius - radius) < Math.abs(best.radius - radius) ? nozzle : best;
  }, family.nozzles.find((nozzle) => nozzle.id === family.defaultNozzleId) || family.nozzles[0]);
}

/**
 * Flow in gpm at the family's nominal pressure.
 *
 * The three flow models are the whole point of the catalog: matched-precip
 * scales with arc, fixed-nozzle ignores arc entirely, and adjustable-arc sits
 * between the two and over-applies at partial arcs.
 */
export function getHeadNominalFlow(head) {
  const family = getSprinklerHeadCatalogItem(head?.headType);
  const arc = clamp(head?.arc, 0, 360, family.defaultArc || 360);

  if (family.flowModel === 'manual') return Math.max(0, Number(head?.flow) || 0);

  const nozzle = getHeadNozzle(head);
  if (!nozzle) return Math.max(0, Number(head?.flow) || 0);

  if (family.flowModel === 'matched-precip') {
    return getFlowForPrecipitationRate(nozzle.precipRate, getSectorArea(nozzle.radius, arc));
  }
  if (family.flowModel === 'adjustable-arc') {
    return nozzle.fullFlow * (arc / 360) ** family.arcExponent;
  }
  return nozzle.flow;
}

/** The ground a head wets, in head-local terms, for both sector and strip patterns. */
export function getHeadFootprint(head) {
  const family = getSprinklerHeadCatalogItem(head?.headType);
  if (family.footprintKind === 'strip') {
    const nozzle = getHeadNozzle(head);
    return { kind: 'strip', ...(nozzle?.strip || { alongMin: 0, alongMax: 1, acrossMin: -0.5, acrossMax: 0.5 }) };
  }
  return {
    kind: 'sector',
    radius: Math.max(0, Number(head?.radius) || 0),
    arc: clamp(head?.arc, 0, 360, 360)
  };
}

/**
 * Furthest distance a head throws, in any direction.
 *
 * Strip patterns have no radius of their own, so this gives the coverage
 * sampler and the 3D scene one bounding number that works for both shapes.
 */
export function getHeadReach(head) {
  const footprint = getHeadFootprint(head);
  if (footprint.kind !== 'strip') return footprint.radius;
  return Math.max(
    Math.hypot(footprint.alongMin, footprint.acrossMin),
    Math.hypot(footprint.alongMin, footprint.acrossMax),
    Math.hypot(footprint.alongMax, footprint.acrossMin),
    Math.hypot(footprint.alongMax, footprint.acrossMax)
  );
}

export function getHeadFootprintArea(head) {
  const footprint = getHeadFootprint(head);
  if (footprint.kind === 'strip') {
    return Math.max(0, footprint.alongMax - footprint.alongMin)
      * Math.max(0, footprint.acrossMax - footprint.acrossMin);
  }
  return getSectorArea(footprint.radius, footprint.arc);
}

/**
 * Application rate in in/hr averaged over the head's own wetted footprint.
 *
 * This is the comparator for matched precipitation. Heads spaced in proportion
 * to their radius share an overlap factor, so equal peak rates within a zone
 * means equal water on the ground; unequal peak rates cannot be fixed by any
 * run time. It catches a spray sharing a valve with a rotor, and it equally
 * catches two identical rotors set to different arcs.
 */
export function getHeadPeakRate(head) {
  return getPrecipitationRateForFlow(Number(head?.flow) || 0, getHeadFootprintArea(head));
}

/** Heads that water turf, and so belong in coverage and uniformity scoring. */
export function headIrrigatesTurf(head) {
  return getSprinklerHeadCatalogItem(head?.headType).irrigatesTurf === true;
}

export function getHeadPrecipFamily(head) {
  const family = getSprinklerHeadCatalogItem(head?.headType);
  return family.id === 'custom' ? `custom:${head?.id || 'unknown'}` : family.precipFamily;
}

export function describeHeadNozzle(head) {
  const family = getSprinklerHeadCatalogItem(head?.headType);
  const nozzle = getHeadNozzle(head);
  if (!nozzle) return `${Math.round(Number(head?.radius) || 0)} ft`;
  if (family.footprintKind === 'strip') return nozzle.label;
  return `${nozzle.label} · ${Math.round(Number(head?.arc) || 0)}°`;
}

export function applySprinklerHeadPreset(head, id) {
  const type = normalizeSprinklerHeadType(id);
  const family = getSprinklerHeadCatalogItem(type);
  if (type === 'custom') return { ...head, headType: type };

  const nozzle = family.nozzles.find((item) => item.id === family.defaultNozzleId) || family.nozzles[0];
  return constrainSprinklerHeadToCatalog({
    ...head,
    headType: type,
    nozzle: nozzle?.id,
    radius: nozzle?.radius ?? head.radius,
    arc: family.fixedArc || family.defaultArc
  });
}

/**
 * Bring a head onto a real nozzle.
 *
 * Legacy plans carry freely dialled radius, arc, and flow, so this snaps to the
 * nearest catalog nozzle and standard arc and then derives flow from the flow
 * model. Callers that need to tell the user what moved can compare the result
 * against the input.
 */
export function constrainSprinklerHeadToCatalog(head) {
  const headType = normalizeSprinklerHeadType(head?.headType ?? defaultHeadType);
  const family = getSprinklerHeadCatalogItem(headType);

  if (family.flowModel === 'manual') {
    return {
      ...head,
      headType,
      nozzle: null,
      radius: clamp(head?.radius, family.radiusRange.min, family.radiusRange.max, 12),
      arc: clamp(head?.arc, family.arcRange.min, family.arcRange.max, 180),
      flow: clamp(head?.flow, family.flowRange.min, family.flowRange.max, 1.6)
    };
  }

  const nozzle = getHeadNozzle({ ...head, headType });
  const arc = family.fixedArc
    ? family.fixedArc
    : family.arcs
      ? snapToList(head?.arc, family.arcs, family.defaultArc)
      : snapToStep(head?.arc, family.arcRange, family.defaultArc);

  const constrained = {
    ...head,
    headType,
    nozzle: nozzle?.id ?? null,
    // Strip nozzles carry no radius; their reach stands in so the scene and the
    // sampler have one consistent bounding distance for every head.
    radius: nozzle?.radius ?? getHeadReach({ ...head, headType, nozzle: nozzle?.id }),
    arc
  };
  return { ...constrained, flow: getHeadNominalFlow(constrained) };
}
