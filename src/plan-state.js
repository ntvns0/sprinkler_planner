import * as THREE from 'three';
import {
  normalizeAngle
} from './planner.js';
import {
  constrainSprinklerHeadToCatalog,
  getSprinklerHeadCatalogItem,
  normalizeSprinklerHeadType
} from './catalog.js';
import {
  analyzeZoneHydraulics,
  defaultSupply,
  estimateHeadsPerLine,
  getSupplyFlowLimit,
  getVelocityFlowLimit,
  normalizeSupply
} from './hydraulics.js';
import {
  currentPlanVersion,
  projectFormat
} from './plan-file.js';
import { getMapSource } from './map-import.js';

export const storageKey = 'sprinkler-planner.plan.v10';
export const legacyStorageKeys = [
  'sprinkler-planner.plan.v9',
  'sprinkler-planner.plan.v8',
  'sprinkler-planner.plan.v7',
  'sprinkler-planner.plan.v6',
  'sprinkler-planner.plan.v5',
  'sprinkler-planner.plan.v4',
  'sprinkler-planner.plan.v3',
  'sprinkler-planner.plan.v2',
  'sprinkler-planner.plan.v1'
];

export const yard = {
  width: 64,
  depth: 42,
  grid: 4
};

export const palette = {
  grass: 0x5daa68,
  grassDark: 0x2f7d4c,
  house: 0x3d4758,
  patio: 0xd5c7ad,
  pipe: 0x168aad,
  sprinkler: 0x0b486b,
  water: 0x38bdf8,
  valveBox: 0x315f48,
  lawn: 0x74c365,
  trunk: 0x795548,
  foliage: 0x2f855a,
  path: 0xf2e7d3
};

export const zoneColors = [0x168aad, 0xf4a261, 0x9b5de5, 0x2a9d8f, 0xe76f51, 0x577590, 0xe9c46a, 0x43aa8b];

export const state = {
  tool: 'select',
  view: 'design',
  selectedId: null,
  pipeStartId: null,
  boundary: null,
  reference: null,
  calibrationPoints: [],
  sprinklers: [],
  pipes: [],
  valves: [],
  lawnAreas: [],
  patios: [],
  trees: [],
  houses: [],
  pathStones: [],
  supply: { ...defaultSupply },
  history: [],
  redo: [],
  drag: null,
  // Set when opening a plan whose heads had to move onto real nozzles.
  migrationNotice: null
};

export const simulationState = {
  isSimulating: false,
  activeValveId: null,
  progress: 0,
  liveFlow: 0,
  timerId: null
};

export let isSpacePressed = false;
export function setSpacePressed(val) { isSpacePressed = val; }

export const referenceAssets = new Map();

export function makeStarterPathStones() {
  return Array.from({ length: 7 }, (_, index) => ({
    id: crypto.randomUUID(),
    x: -11 + index * 2.2,
    z: -9 + index * 1.45,
    width: 2.9,
    depth: 2.7,
    rotation: index * 14,
    name: `Path stone ${index + 1}`
  }));
}

/**
 * A new head, snapped to a real nozzle.
 *
 * `radius` and `arc` are treated as what the user asked for rather than as
 * final values: the catalog picks the nearest nozzle and standard arc, then
 * derives flow from them. Only custom heads keep a hand-entered flow, because
 * for every other family flow is a property of the nozzle.
 */
export function makeSprinklerData(x, z, radius, arc, flow, name = `Head ${state.sprinklers.length + 1}`, direction = 45, headType = 'spray', valveId, nozzle) {
  return constrainSprinklerHeadToCatalog({
    id: crypto.randomUUID(),
    x,
    z,
    radius,
    arc,
    direction: normalizeAngle(direction),
    flow,
    nozzle,
    headType: normalizeSprinklerHeadType(headType),
    name,
    // A new head joins the closest valve so it lands in a real zone straight away.
    valveId: valveId === undefined ? getNearestValve({ x, z })?.id || null : valveId
  });
}

export function seedPlan() {
  yard.width = 64;
  yard.depth = 42;
  state.selectedId = null;
  state.pipeStartId = null;
  state.reference = null;
  state.calibrationPoints = [];
  state.boundary = {
    id: crypto.randomUUID(),
    name: 'Yard boundary',
    points: [
      { id: crypto.randomUUID(), x: -32, z: -21 },
      { id: crypto.randomUUID(), x: 32, z: -21 },
      { id: crypto.randomUUID(), x: 32, z: 21 },
      { id: crypto.randomUUID(), x: -32, z: 21 }
    ]
  };
  state.supply = { ...defaultSupply };
  const starterValve = {
    id: crypto.randomUUID(),
    x: -27,
    z: 15,
    pipeSize: '1',
    runTime: 15,
    maxFlow: getValveMaxFlow('1'),
    name: 'Valve 1'
  };
  state.valves = [starterValve];
  // The starter plan needs turf marked out, or there is nothing to review: the
  // score is deliberately withheld until something is designated for irrigating.
  state.lawnAreas = [{
    id: crypto.randomUUID(),
    x: 0,
    z: 5,
    width: 58,
    depth: 28,
    rotation: 0,
    name: 'Lawn area 1'
  }];
  state.sprinklers = [
    makeSprinklerData(-27, -3, 12, 90, undefined, 'Head 1', 35, 'spray', undefined, '12'),
    makeSprinklerData(-6, 0, 12, 180, undefined, 'Head 2', 100, 'spray', undefined, '12'),
    makeSprinklerData(17, -2, 10, 180, undefined, 'Head 3', 55, 'spray', undefined, '10'),
    makeSprinklerData(26, 13, 12, 270, undefined, 'Head 4', 160, 'spray', undefined, '12')
  ];
  state.pipes = [
    { id: crypto.randomUUID(), from: starterValve.id, to: state.sprinklers[0].id },
    { id: crypto.randomUUID(), from: state.sprinklers[0].id, to: state.sprinklers[1].id },
    { id: crypto.randomUUID(), from: state.sprinklers[1].id, to: state.sprinklers[2].id },
    { id: crypto.randomUUID(), from: state.sprinklers[2].id, to: state.sprinklers[3].id }
  ];
  state.patios = [{ id: crypto.randomUUID(), x: 20, z: -14, width: 14, depth: 8, rotation: 0, name: 'Patio' }];
  state.trees = [{ id: crypto.randomUUID(), x: -25, z: 12, name: 'Shade tree' }];
  state.houses = [{ id: crypto.randomUUID(), x: -18, z: -15, width: 22, depth: 12, rotation: 0, name: 'House' }];
  state.pathStones = makeStarterPathStones();
}

/**
 * Give every head a valid valve assignment.
 *
 * Plans saved before zone membership became explicit carry no `valveId`, so the
 * pipe network supplies the original grouping once and it is stored from then on.
 * Assignments pointing at a deleted valve are cleared rather than left dangling.
 */
export function migrateSprinklerValveAssignments() {
  const valveIds = new Set(state.valves.map((valve) => valve.id));
  state.sprinklers.forEach((sprinkler) => {
    if (sprinkler.valveId && valveIds.has(sprinkler.valveId)) return;
    if (sprinkler.valveId && !valveIds.has(sprinkler.valveId)) {
      sprinkler.valveId = null;
    }
    if (sprinkler.valveId === undefined || sprinkler.valveId === null) {
      sprinkler.valveId = deriveValveFromPipes(sprinkler.id)?.id
        || getNearestValve(sprinkler)?.id
        || null;
    }
  });
}

/** Keep only a well-formed georeference; anything malformed degrades to a plain image. */
export function normalizeReferenceGeo(geo) {
  if (!geo) return null;
  const latitude = Number(geo.latitude);
  const longitude = Number(geo.longitude);
  const zoom = Number(geo.zoom);
  const feetPerPixel = Number(geo.feetPerPixel);
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 85.05112878) return null;
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 24) return null;
  if (!Number.isFinite(feetPerPixel) || feetPerPixel <= 0) return null;
  return {
    latitude,
    longitude,
    zoom,
    feetPerPixel,
    label: typeof geo.label === 'string' ? geo.label : '',
    detailDescription: typeof geo.detailDescription === 'string' ? geo.detailDescription : '',
    licenseUrl: typeof geo.licenseUrl === 'string' ? geo.licenseUrl : ''
  };
}

export function normalizeElementState(item) {
  return {
    ...item,
    visible: item.visible !== false,
    locked: Boolean(item.locked)
  };
}

/**
 * Follow the pipe network out from a head until a valve turns up.
 *
 * Only used to migrate plans saved before heads carried an explicit assignment,
 * and to suggest a valve for a newly drawn pipe run.
 */
export function deriveValveFromPipes(sprinklerId) {
  const visited = new Set();
  const queue = [sprinklerId];
  while (queue.length > 0) {
    const currentId = queue.shift();
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const connectedPipes = state.pipes.filter((p) => p.from === currentId || p.to === currentId);
    for (const pipe of connectedPipes) {
      const neighborId = pipe.from === currentId ? pipe.to : pipe.from;
      const valve = state.valves.find((v) => v.id === neighborId);
      if (valve) return valve;
      if (!visited.has(neighborId)) {
        queue.push(neighborId);
      }
    }
  }
  return null;
}

/** The valve nearest a point, used as the default for a newly placed head. */
export function getNearestValve(point) {
  return state.valves
    .map((valve) => ({ valve, distance: Math.hypot(valve.x - point.x, valve.z - point.z) }))
    .sort((a, b) => a.distance - b.distance)[0]?.valve || null;
}

/**
 * The valve a head belongs to.
 *
 * The head's own `valveId` is authoritative: zone membership is an explicit
 * property of the head, not something inferred from how pipes happen to be drawn.
 */
export function getValveForSprinkler(sprinklerId) {
  const sprinkler = state.sprinklers.find((item) => item.id === sprinklerId);
  if (!sprinkler?.valveId) return null;
  return state.valves.find((valve) => valve.id === sprinkler.valveId) || null;
}

/** Heads explicitly assigned to a valve. */
export function getHeadsForValve(valveId) {
  return state.sprinklers.filter((sprinkler) => sprinkler.valveId === valveId);
}

export function assignSprinklerToValve(sprinklerId, valveId) {
  const sprinkler = state.sprinklers.find((item) => item.id === sprinklerId);
  if (!sprinkler) return false;
  sprinkler.valveId = state.valves.some((valve) => valve.id === valveId) ? valveId : null;
  return true;
}

export function getSprinklerZoneColor(sprinkler) {
  const valve = getValveForSprinkler(sprinkler.id);
  if (!valve) return palette.sprinkler;
  const index = state.valves.findIndex((v) => v.id === valve.id);
  return index === -1 ? palette.sprinkler : zoneColors[index % zoneColors.length];
}

/**
 * Flow a zone's pipe can carry before water velocity passes the 5 ft/s design
 * ceiling. This is only the velocity half of a zone's limit; the pressure half
 * depends on run length and comes from `getZoneStats`.
 */
export function getValveMaxFlow(pipeSize) {
  return getVelocityFlowLimit(pipeSize);
}

/**
 * Move legacy heads onto real nozzles.
 *
 * Plans saved before the catalog described actual nozzles carry freely dialled
 * radius, arc, and flow, none of which a real head can necessarily produce.
 * Snapping is the right default because the alternative is scoring a plan
 * against equipment nobody can buy, but the user is told what moved rather than
 * finding their numbers quietly changed.
 */
function migrateSprinklerHeadsToCatalog() {
  let adjusted = 0;
  state.sprinklers = state.sprinklers.map((sprinkler) => {
    const constrained = constrainSprinklerHeadToCatalog({
      ...normalizeElementState(sprinkler),
      direction: normalizeAngle(sprinkler.direction ?? 45),
      headType: normalizeSprinklerHeadType(sprinkler.headType)
    });
    const moved = Math.abs(Number(sprinkler.radius) - constrained.radius) > 0.05
      || Math.abs(Number(sprinkler.arc) - constrained.arc) > 0.5
      || Math.abs(Number(sprinkler.flow) - constrained.flow) > 0.02;
    if (moved && Number.isFinite(Number(sprinkler.radius))) adjusted += 1;
    return constrained;
  });

  state.migrationNotice = adjusted > 0
    ? `${adjusted} head${adjusted === 1 ? '' : 's'} snapped to the nearest standard nozzle and arc. Flow is now derived from the nozzle.`
    : null;
}

export function normalizePlan() {
  state.supply = normalizeSupply(state.supply);
  state.valves = (state.valves || []).map((valve) => {
    const pipeSize = valve.pipeSize || '1';
    return {
      ...normalizeElementState(valve),
      pipeSize,
      runTime: THREE.MathUtils.clamp(Number(valve.runTime) || 15, 1, 300),
      maxFlow: getValveMaxFlow(pipeSize)
    };
  });
  migrateSprinklerHeadsToCatalog();
  state.pipes = state.pipes.map(normalizeElementState);
  migrateSprinklerValveAssignments();
  state.lawnAreas = state.lawnAreas.map((area) => ({
    ...normalizeElementState(area),
    width: THREE.MathUtils.clamp(Number(area.width) || 12, 2, 1000),
    depth: THREE.MathUtils.clamp(Number(area.depth) || 8, 2, 1000),
    rotation: normalizeAngle(area.rotation || 0)
  }));
  state.patios = state.patios.map((patio) => ({ ...normalizeElementState(patio), rotation: normalizeAngle(patio.rotation || 0) }));
  state.trees = state.trees.map(normalizeElementState);
  state.houses = state.houses.map((house) => ({ ...normalizeElementState(house), rotation: normalizeAngle(house.rotation || 0) }));
  state.pathStones = state.pathStones.map((stone) => ({
    ...normalizeElementState(stone),
    width: Number(stone.width) || 2.9,
    depth: Number(stone.depth) || 2.7,
    rotation: normalizeAngle(stone.rotation || 0)
  }));
  if (state.reference) {
    state.reference = {
      ...state.reference,
      depth: Number(state.reference.depth) || state.reference.width / (state.reference.aspect || 1),
      rotation: normalizeAngle(state.reference.rotation || 0),
      opacity: THREE.MathUtils.clamp(Number(state.reference.opacity) || 0.7, 0.15, 1),
      visible: state.reference.visible !== false,
      locked: Boolean(state.reference.locked),
      source: state.reference.source || 'local',
      geo: normalizeReferenceGeo(state.reference.geo)
    };
  }

  if (!state.boundary?.points?.length) {
    state.boundary = {
      id: crypto.randomUUID(),
      name: 'Yard boundary',
      points: [
        { id: crypto.randomUUID(), x: -32, z: -21 },
        { id: crypto.randomUUID(), x: 32, z: -21 },
        { id: crypto.randomUUID(), x: 32, z: 21 },
        { id: crypto.randomUUID(), x: -32, z: 21 }
      ]
    };
  } else {
    state.boundary.points = state.boundary.points.map((point) => ({
      ...point,
      id: point.id || crypto.randomUUID()
    }));
  }
}

export function snapshot() {
  state.history.push(serializePlan(false));
  if (state.history.length > 80) state.history.shift();
  state.redo = [];
}

/**
 * User-imported images belong to the user and may travel with the plan. Every
 * remote source remains transient, even when the underlying imagery is public
 * domain, so saved files contain only georeferencing and provenance metadata.
 */
export function shouldEmbedReferencePixels(reference) {
  if (!reference) return false;
  if (!reference.source || reference.source === 'local') return true;
  return getMapSource(reference.source).embedInProjectFiles === true;
}

export function serializePlan(includeReferenceData = true) {
  const embedReference = includeReferenceData && shouldEmbedReferencePixels(state.reference);
  return JSON.stringify({
    version: currentPlanVersion,
    property: { ...yard },
    boundary: state.boundary,
    reference: state.reference
      ? {
          ...state.reference,
          dataUrl: embedReference ? referenceAssets.get(state.reference.assetId) : undefined
        }
      : null,
    supply: state.supply,
    sprinklers: state.sprinklers,
    pipes: state.pipes,
    valves: state.valves,
    lawnAreas: state.lawnAreas,
    patios: state.patios,
    trees: state.trees,
    houses: state.houses,
    pathStones: state.pathStones
  });
}

export function restore(serialized, renderCb) {
  const plan = JSON.parse(serialized);
  yard.width = THREE.MathUtils.clamp(Number(plan.property?.width) || 64, 10, 1000);
  yard.depth = THREE.MathUtils.clamp(Number(plan.property?.depth) || 42, 10, 1000);
  yard.grid = THREE.MathUtils.clamp(Number(plan.property?.grid) || 4, 1, 20);
  state.boundary = plan.boundary || null;
  if (!plan.property && state.boundary?.points?.length) {
    const xs = state.boundary.points.map((point) => point.x);
    const zs = state.boundary.points.map((point) => point.z);
    yard.width = Math.max(10, Math.max(...xs) - Math.min(...xs));
    yard.depth = Math.max(10, Math.max(...zs) - Math.min(...zs));
  }
  state.reference = plan.reference || null;
  if (state.reference?.dataUrl) {
    referenceAssets.set(state.reference.assetId, state.reference.dataUrl);
    delete state.reference.dataUrl;
  }
  state.supply = normalizeSupply(plan.supply);
  state.sprinklers = Array.isArray(plan.sprinklers) ? plan.sprinklers : [];
  state.pipes = Array.isArray(plan.pipes) ? plan.pipes : [];
  state.valves = Array.isArray(plan.valves) ? plan.valves : (Array.isArray(plan.valveBoxes) ? plan.valveBoxes.map(v => ({...v, name: v.name.replace('Valve box', 'Valve')})) : []);
  const lawnAreas = Array.isArray(plan.lawnAreas)
    ? plan.lawnAreas
    : Array.isArray(plan.yardAreas)
      ? plan.yardAreas
      : Array.isArray(plan.zones)
        ? plan.zones
        : [];
  state.lawnAreas = lawnAreas.map((area, index) => ({
    ...area,
    name: area.name
      ? area.name.replace(/^Yard area/i, 'Lawn area').replace(/^Lawn zone/i, 'Lawn area')
      : `Lawn area ${index + 1}`
  }));
  state.patios = Array.isArray(plan.patios) ? plan.patios : [];
  state.trees = Array.isArray(plan.trees) ? plan.trees : [];
  state.houses = Array.isArray(plan.houses)
    ? plan.houses
    : [{ id: crypto.randomUUID(), x: -18, z: -15, width: 22, depth: 12, rotation: 0, name: 'House' }];
  state.pathStones = Array.isArray(plan.pathStones) ? plan.pathStones : makeStarterPathStones();
  state.selectedId = null;
  state.pipeStartId = null;
  state.calibrationPoints = [];
  normalizePlan();
  if (renderCb) renderCb();
}

export function getSelectedRecord() {
  const boundaryPoint = state.boundary?.points.find((point) => point.id === state.selectedId);
  if (boundaryPoint) return { type: 'boundaryPoint', item: boundaryPoint };
  if (state.reference?.id === state.selectedId) return { type: 'reference', item: state.reference };

  const collections = [
    ['sprinkler', state.sprinklers],
    ['pipe', state.pipes],
    ['valve', state.valves],
    ['lawnArea', state.lawnAreas],
    ['patio', state.patios],
    ['path', state.pathStones],
    ['tree', state.trees],
    ['house', state.houses]
  ];

  for (const [type, collection] of collections) {
    const item = collection.find((record) => record.id === state.selectedId);
    if (item) return { type, item };
  }

  return null;
}

export function getNearestNode(point) {
  const nodes = [
    ...state.sprinklers.map(s => ({ ...s, type: 'sprinkler' })),
    ...state.valves.map(v => ({ ...v, type: 'valve' }))
  ].filter((n) => n.visible !== false);

  return nodes
    .map((n) => ({
      ...n,
      distance: Math.hypot(n.x - point.x, n.z - point.z)
    }))
    .filter((n) => n.distance < 5)
    .sort((a, b) => a.distance - b.distance)[0];
}

/** Length of one run, measured between whichever nodes it joins. */
export function getPipeLength(pipe) {
  const find = (id) => state.sprinklers.find((sprinkler) => sprinkler.id === id)
    || state.valves.find((valve) => valve.id === id);
  const from = find(pipe.from);
  const to = find(pipe.to);
  return from && to ? Math.hypot(from.x - to.x, from.z - to.z) : 0;
}

/**
 * Everything the UI needs to say about one zone.
 *
 * Head capacity is reported against whichever limit binds first. Pipe size
 * alone sets the velocity ceiling, but a long run can be pressure-limited well
 * below it, and the supply caps every zone regardless of how the laterals are
 * sized. Quoting only the velocity number is how a plan ends up with far more
 * heads on a line than it can actually run.
 */
export function getZoneStats(valveId) {
  const valve = state.valves.find((item) => item.id === valveId);
  if (!valve) return null;

  const heads = getHeadsForValve(valveId);
  const flow = heads.reduce((total, sprinkler) => total + Number(sprinkler.flow || 0), 0);
  const allHeadAverage = state.sprinklers.length
    ? state.sprinklers.reduce((total, sprinkler) => total + Number(sprinkler.flow || 0), 0) / state.sprinklers.length
    : 1.6;
  const averageFlow = heads.length ? flow / heads.length : allHeadAverage || 1.6;
  const runTime = valve.runTime || 15;

  const nodes = new Map([
    ...state.sprinklers.map((head) => [head.id, { x: head.x, z: head.z }]),
    ...state.valves.map((item) => [item.id, { x: item.x, z: item.z }])
  ]);
  const hydraulics = analyzeZoneHydraulics({
    valve,
    heads,
    pipes: state.pipes,
    nodes,
    supply: state.supply
  });

  const runFeet = hydraulics.segments.reduce((total, segment) => total + segment.length, 0) || 100;
  const capacity = estimateHeadsPerLine({
    pipeSize: valve.pipeSize,
    headFlow: averageFlow,
    runFeet,
    requiredPressure: heads.length
      ? Math.max(...heads.map((head) => getSprinklerHeadCatalogItem(head.headType).nominalPressure))
      : 30,
    supply: state.supply
  });

  return {
    valve,
    heads,
    flow,
    averageFlow,
    estimatedMaxHeads: capacity.heads,
    capacity,
    hydraulics,
    cycleVolume: flow * runTime,
    // A zone is over capacity against whichever limit is tightest: the pipe's
    // velocity ceiling, what the supply can deliver, or a budget the user has
    // deliberately set below both.
    overloaded: hydraulics.overVelocity
      || hydraulics.overSupply
      || (Number.isFinite(Number(valve.maxFlow)) && flow > Number(valve.maxFlow) + 1e-9),
    underPressure: Boolean(hydraulics.worstHead?.underPressure)
  };
}

/** Usable flow from the supply, with whether that figure rests on an assumption. */
export function getSupplySummary() {
  const supply = normalizeSupply(state.supply);
  const limit = getSupplyFlowLimit(supply);
  return {
    ...limit,
    supply,
    isAssumed: limit.source !== 'measured',
    assumedFields: supply.assumed
  };
}

export function getHeadZoneLabel(sprinkler) {
  const valve = getValveForSprinkler(sprinkler.id);
  return valve ? valve.name : 'Unassigned zone';
}

export function formatHeadFlow(sprinkler) {
  const catalogItem = getSprinklerHeadCatalogItem(sprinkler.headType);
  return catalogItem.flowRange.displayUnit === 'gph'
    ? `${(Number(sprinkler.flow) * 60).toFixed(1)} gph`
    : `${Number(sprinkler.flow).toFixed(catalogItem.flowRange.step < 0.1 ? 2 : 1)} gpm`;
}



export function getNextPathStoneNumber() {
  return state.pathStones.reduce((highest, stone) => {
    const match = stone.name?.match(/^Path stone (\d+)$/);
    return Math.max(highest, match ? Number(match[1]) : 0);
  }, 0) + 1;
}

export function getNextValveNumber() {
  return state.valves.reduce((highest, valve) => {
    const match = valve.name?.match(/^Valve (\d+)$/);
    return Math.max(highest, match ? Number(match[1]) : 0);
  }, 0) + 1;
}

export function getNextLawnAreaNumber() {
  return state.lawnAreas.reduce((highest, area) => {
    const match = area.name?.match(/^Lawn area (\d+)$/i);
    return Math.max(highest, Number(match?.[1]) || 0);
  }, 0) + 1;
}

export function getElementStatus(item) {
  return [item.visible === false ? 'Hidden' : '', item.locked ? 'Locked' : ''].filter(Boolean);
}

export function getObjectLabel(selected) {
  if (selected.type === 'boundaryPoint') {
    return `Boundary point ${state.boundary.points.findIndex((point) => point.id === selected.item.id) + 1}`;
  }
  if (selected.type !== 'pipe') return selected.item.name;
  const pipeIndex = state.pipes.findIndex((pipe) => pipe.id === selected.item.id) + 1;
  return `Pipe ${pipeIndex}`;
}

export function makeProjectFileContents() {
  const plan = JSON.parse(serializePlan());
  return JSON.stringify({
    format: projectFormat,
    exportedAt: new Date().toISOString(),
    ...plan
  }, null, 2);
}
