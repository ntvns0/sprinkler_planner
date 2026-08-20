/**
 * Irrigation hydraulics.
 *
 * Two independent limits decide how many heads a line can actually run, and a
 * design has to clear both:
 *
 *   1. Velocity. Water above roughly 5 ft/s in PVC causes water hammer and
 *      erodes fittings, which caps flow purely by pipe size.
 *   2. Pressure. Every foot of pipe costs pressure, so the head furthest from
 *      the valve has to still arrive above its nozzle's working pressure.
 *
 * Only the first depends on pipe size alone. The second depends just as much on
 * how long the run is, which is why "how many heads on a 3/4 inch line" has no
 * single answer and this module computes it per zone instead of guessing.
 *
 * Friction loss uses Hazen-Williams, the standard for water in the pressure and
 * temperature range irrigation works in:
 *
 *   psi per foot = 4.52 * Q^1.852 / (C^1.852 * d^4.8655)
 *
 * with Q in gpm and d the inside diameter in inches. C is 150 for smooth PVC.
 */

import { getSprinklerHeadCatalogItem } from './catalog.js';

/** Design ceiling for water velocity in PVC, in feet per second. */
export const maximumVelocityFeetPerSecond = 5;

/** Pressure gained or lost per foot of elevation change, in psi. */
export const psiPerFootOfElevation = 0.433;

const hazenWilliamsRoughness = 150;

/**
 * Nominal pipe sizes with Schedule 40 inside diameters.
 *
 * `valveCv` is the flow coefficient of an inline electric zone valve of that
 * size, used to charge the zone for the pressure the valve itself eats.
 */
export const pipeCatalog = [
  { id: '0.5', label: '1/2 in', insideDiameter: 0.622, valveCv: 3 },
  { id: '0.75', label: '3/4 in', insideDiameter: 0.824, valveCv: 4.5 },
  { id: '1', label: '1 in', insideDiameter: 1.049, valveCv: 6 },
  { id: '1.25', label: '1-1/4 in', insideDiameter: 1.38, valveCv: 9 },
  { id: '1.5', label: '1-1/2 in', insideDiameter: 1.61, valveCv: 12 },
  { id: '2', label: '2 in', insideDiameter: 2.067, valveCv: 18 }
];

const pipeById = new Map(pipeCatalog.map((pipe) => [pipe.id, pipe]));

export function getPipe(sizeId) {
  return pipeById.get(String(sizeId)) || pipeById.get('1');
}

/**
 * Largest flow a pipe can carry without exceeding the velocity ceiling.
 *
 * gpm = velocity * cross-sectional area in sq ft * 7.4805 gal/cu ft * 60 s/min
 */
export function getVelocityFlowLimit(sizeId, velocity = maximumVelocityFeetPerSecond) {
  const { insideDiameter } = getPipe(sizeId);
  const areaSquareFeet = (Math.PI * (insideDiameter / 2) ** 2) / 144;
  return velocity * areaSquareFeet * 7.4805 * 60;
}

export function getVelocity(gpm, sizeId) {
  const { insideDiameter } = getPipe(sizeId);
  const areaSquareFeet = (Math.PI * (insideDiameter / 2) ** 2) / 144;
  if (areaSquareFeet <= 0) return 0;
  return (Math.max(0, Number(gpm) || 0) / (7.4805 * 60)) / areaSquareFeet;
}

/** Pressure lost to pipe friction over a run, in psi. */
export function getFrictionLossPsi(gpm, sizeId, lengthFeet) {
  const flow = Math.max(0, Number(gpm) || 0);
  const length = Math.max(0, Number(lengthFeet) || 0);
  if (flow <= 0 || length <= 0) return 0;
  const { insideDiameter } = getPipe(sizeId);
  return (
    (4.52 * flow ** 1.852)
    / (hazenWilliamsRoughness ** 1.852 * insideDiameter ** 4.8655)
  ) * length;
}

/** Pressure eaten by an inline zone valve at a given flow. */
export function getValveLossPsi(gpm, sizeId) {
  const { valveCv } = getPipe(sizeId);
  const flow = Math.max(0, Number(gpm) || 0);
  return valveCv > 0 ? (flow / valveCv) ** 2 : 0;
}

/**
 * The water supply feeding the whole system.
 *
 * Every field defaults to a documented assumption rather than silently baking
 * one in. `assumed` lists which values the user has not confirmed, so the UI
 * can label the numbers that rest on a guess. A 3/4 inch service line is the
 * default because it is by far the most common residential size: it carries
 * more than 1/2 inch and less than 1 inch, so assuming it is neither
 * optimistic nor unusable, but a 1 inch service nearly doubles the usable flow
 * and that changes every zone in the plan.
 */
export const defaultSupply = {
  pipeSize: '0.75',
  staticPressure: 50,
  mainlineFeet: 50,
  backflowLossPsi: 8,
  measuredFlow: null,
  assumed: ['pipeSize', 'staticPressure', 'mainlineFeet', 'backflowLossPsi']
};

function clamp(value, minimum, maximum, fallback) {
  const number = Number(value);
  return Math.min(maximum, Math.max(minimum, Number.isFinite(number) ? number : fallback));
}

export function normalizeSupply(supply) {
  const source = supply && typeof supply === 'object' ? supply : {};
  const provided = new Set(
    Object.keys(source).filter((key) => source[key] !== null && source[key] !== undefined)
  );
  const measuredFlow = Number(source.measuredFlow);

  return {
    pipeSize: pipeById.has(String(source.pipeSize)) ? String(source.pipeSize) : defaultSupply.pipeSize,
    staticPressure: clamp(source.staticPressure, 15, 150, defaultSupply.staticPressure),
    mainlineFeet: clamp(source.mainlineFeet, 0, 2000, defaultSupply.mainlineFeet),
    backflowLossPsi: clamp(source.backflowLossPsi, 0, 25, defaultSupply.backflowLossPsi),
    measuredFlow: Number.isFinite(measuredFlow) && measuredFlow > 0 ? measuredFlow : null,
    assumed: defaultSupply.assumed.filter((key) => !provided.has(key))
  };
}

/**
 * Usable flow from the supply.
 *
 * A measured bucket-test figure wins when the user has one. Otherwise the
 * service line's velocity limit is the design number, which is the
 * conservative and conventional choice.
 */
export function getSupplyFlowLimit(supply) {
  const normalized = normalizeSupply(supply);
  return {
    gpm: normalized.measuredFlow ?? getVelocityFlowLimit(normalized.pipeSize),
    source: normalized.measuredFlow ? 'measured' : 'assumed-service-size',
    pipeSize: normalized.pipeSize
  };
}

/**
 * Walk a zone's pipe network out from its valve, carrying flow with it.
 *
 * Friction has to be charged segment by segment against the flow that segment
 * actually carries. A lateral leaves the valve with the whole zone's flow but
 * the final run feeds one head, so applying total flow over total length
 * overstates the loss badly and would condemn plans that are fine.
 *
 * Loops are not solved as a network; the traversal takes a spanning tree and
 * reports `hasLoop` so callers can say the result is approximate.
 */
export function analyzeZoneHydraulics({ valve, heads = [], pipes = [], nodes = new Map(), supply } = {}) {
  const normalizedSupply = normalizeSupply(supply);
  const pipeSize = valve?.pipeSize || '1';
  const zoneFlow = heads.reduce((total, head) => total + Math.max(0, Number(head.flow) || 0), 0);

  const mainlineLoss = getFrictionLossPsi(zoneFlow, normalizedSupply.pipeSize, normalizedSupply.mainlineFeet);
  const valveLoss = getValveLossPsi(zoneFlow, pipeSize);
  const pressureAtValveOutlet = normalizedSupply.staticPressure
    - normalizedSupply.backflowLossPsi
    - mainlineLoss
    - valveLoss;

  const headsById = new Map(heads.map((head) => [head.id, head]));
  const demand = (id) => Math.max(0, Number(headsById.get(id)?.flow) || 0);

  const adjacency = new Map();
  pipes.forEach((pipe) => {
    if (!nodes.has(pipe.from) || !nodes.has(pipe.to)) return;
    if (!adjacency.has(pipe.from)) adjacency.set(pipe.from, []);
    if (!adjacency.has(pipe.to)) adjacency.set(pipe.to, []);
    adjacency.get(pipe.from).push({ id: pipe.to, pipe });
    adjacency.get(pipe.to).push({ id: pipe.from, pipe });
  });

  // Breadth-first spanning tree rooted at the valve.
  const parent = new Map();
  const order = [];
  const visited = new Set();
  let hasLoop = false;
  if (valve?.id && nodes.has(valve.id)) {
    visited.add(valve.id);
    const queue = [valve.id];
    while (queue.length > 0) {
      const currentId = queue.shift();
      order.push(currentId);
      for (const edge of adjacency.get(currentId) || []) {
        if (visited.has(edge.id)) {
          if (parent.get(currentId)?.id !== edge.id) hasLoop = true;
          continue;
        }
        visited.add(edge.id);
        parent.set(edge.id, { id: currentId, pipe: edge.pipe });
        queue.push(edge.id);
      }
    }
  }

  // Accumulate downstream demand from the leaves back toward the valve.
  const subtreeFlow = new Map(order.map((id) => [id, demand(id)]));
  for (let index = order.length - 1; index > 0; index -= 1) {
    const id = order[index];
    const link = parent.get(id);
    if (!link) continue;
    subtreeFlow.set(link.id, (subtreeFlow.get(link.id) || 0) + (subtreeFlow.get(id) || 0));
  }

  const segments = [];
  const lossToNode = new Map([[valve?.id, 0]]);
  order.slice(1).forEach((id) => {
    const link = parent.get(id);
    const from = nodes.get(link.id);
    const to = nodes.get(id);
    const length = Math.hypot(from.x - to.x, from.z - to.z);
    const flow = subtreeFlow.get(id) || 0;
    const size = link.pipe.size || pipeSize;
    const loss = getFrictionLossPsi(flow, size, length);
    lossToNode.set(id, (lossToNode.get(link.id) || 0) + loss);
    segments.push({ pipeId: link.pipe.id, fromId: link.id, toId: id, length, flow, size, loss, velocity: getVelocity(flow, size) });
  });

  const headPressures = heads.map((head) => {
    const family = getSprinklerHeadCatalogItem(head.headType);
    const connected = lossToNode.has(head.id);
    const elevationLoss = (Number(head.elevationFeet) || 0) * psiPerFootOfElevation;
    const pressure = connected
      ? pressureAtValveOutlet - lossToNode.get(head.id) - elevationLoss
      : null;
    return {
      headId: head.id,
      name: head.name,
      connected,
      pressure,
      requiredPressure: family.nominalPressure,
      maximumPressure: family.pressureRange.max,
      underPressure: connected && pressure < family.nominalPressure,
      overPressure: connected && pressure > family.pressureRange.max
    };
  });

  const connectedPressures = headPressures.filter((entry) => entry.connected);
  const worstHead = connectedPressures.reduce(
    (worst, entry) => (!worst || entry.pressure < worst.pressure ? entry : worst),
    null
  );
  const highestHead = connectedPressures.reduce(
    (highest, entry) => (!highest || entry.pressure > highest.pressure ? entry : highest),
    null
  );
  const velocityLimit = getVelocityFlowLimit(pipeSize);

  return {
    pipeSize,
    zoneFlow,
    supply: normalizedSupply,
    supplyLimit: getSupplyFlowLimit(normalizedSupply),
    mainlineLoss,
    valveLoss,
    pressureAtValveOutlet,
    velocityLimit,
    velocity: getVelocity(zoneFlow, pipeSize),
    overVelocity: zoneFlow > velocityLimit + 1e-6,
    overSupply: zoneFlow > getSupplyFlowLimit(normalizedSupply).gpm + 1e-6,
    segments,
    headPressures,
    worstHead,
    highestHead,
    unconnectedHeadIds: headPressures.filter((entry) => !entry.connected).map((entry) => entry.headId),
    hasLoop
  };
}

/**
 * How many heads a single line will actually run.
 *
 * Answers the question in both currencies at once, because designers reach for
 * the velocity number and forget the pressure one. A long 3/4 inch run can be
 * pressure-limited to well under its velocity capacity, and this returns
 * whichever binds first.
 *
 * Heads are assumed evenly spaced along the run, which is the fair case: all
 * heads clustered at the far end would be worse, all at the near end better.
 */
export function estimateHeadsPerLine({
  pipeSize = '0.75',
  headFlow = 1.5,
  runFeet = 100,
  requiredPressure = 30,
  supply,
  maximumHeads = 60
} = {}) {
  const flowPerHead = Math.max(0.01, Number(headFlow) || 0.01);
  const normalizedSupply = normalizeSupply(supply);
  const velocityLimit = getVelocityFlowLimit(pipeSize);
  const supplyLimit = getSupplyFlowLimit(normalizedSupply).gpm;

  const byVelocity = Math.floor(velocityLimit / flowPerHead);
  const bySupply = Math.floor(supplyLimit / flowPerHead);

  let byPressure = 0;
  for (let count = 1; count <= maximumHeads; count += 1) {
    const zoneFlow = count * flowPerHead;
    const spacing = runFeet / count;
    // Charge each segment for only the flow still travelling past it.
    let loss = 0;
    for (let index = 0; index < count; index += 1) {
      loss += getFrictionLossPsi((count - index) * flowPerHead, pipeSize, spacing);
    }
    const pressure = normalizedSupply.staticPressure
      - normalizedSupply.backflowLossPsi
      - getFrictionLossPsi(zoneFlow, normalizedSupply.pipeSize, normalizedSupply.mainlineFeet)
      - getValveLossPsi(zoneFlow, pipeSize)
      - loss;
    if (pressure < requiredPressure) break;
    byPressure = count;
  }

  const limits = [
    { limit: 'velocity', heads: byVelocity },
    { limit: 'supply', heads: bySupply },
    { limit: 'pressure', heads: byPressure }
  ];
  const binding = limits.reduce((lowest, entry) => (entry.heads < lowest.heads ? entry : lowest), limits[0]);

  return {
    pipeSize,
    runFeet,
    headFlow: flowPerHead,
    byVelocity,
    bySupply,
    byPressure,
    heads: Math.max(0, binding.heads),
    limitedBy: binding.limit,
    supply: normalizedSupply
  };
}
