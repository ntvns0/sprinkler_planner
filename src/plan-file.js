export const projectFormat = 'sprinkler-planner-project';
/**
 * Version 10 added the water supply model and moved heads onto real nozzles.
 * Older files still open: heads snap to the nearest standard nozzle and the
 * supply falls back to documented defaults.
 */
export const currentPlanVersion = 10;
export const maximumProjectFileBytes = 25 * 1024 * 1024;

const maximumCollectionItems = 5_000;
const positionedCollections = [
  'sprinklers',
  'valveBoxes',
  'lawnAreas',
  'yardAreas',
  'zones',
  'patios',
  'trees',
  'houses',
  'pathStones'
];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasCoordinates(item) {
  return isRecord(item)
    && Number.isFinite(Number(item.x))
    && Number.isFinite(Number(item.z));
}

function assertCollectionSize(plan, key) {
  if (Array.isArray(plan[key]) && plan[key].length > maximumCollectionItems) {
    throw new Error(`That project contains too many ${key}.`);
  }
}

function validateCurrentPlanIdentifiers(plan) {
  const collections = [
    plan.boundary.points,
    plan.sprinklers,
    plan.pipes,
    ...positionedCollections
      .filter((key) => key !== 'sprinklers')
      .map((key) => plan[key])
      .filter(Array.isArray)
  ];
  const rootRecords = [plan.boundary, plan.reference].filter(Boolean);
  const identifiers = [
    ...rootRecords.map((item) => item?.id),
    ...collections.flatMap((collection) => collection.map((item) => item?.id))
  ];

  if (identifiers.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new Error('That project contains an object without a valid identifier.');
  }
  if (new Set(identifiers).size !== identifiers.length) {
    throw new Error('That project contains duplicate object identifiers.');
  }

  // A pipe run may start at a valve and continue head to head, so both are valid endpoints.
  const nodeIds = new Set([
    ...plan.sprinklers.map((sprinkler) => sprinkler.id),
    ...(Array.isArray(plan.valves) ? plan.valves : []).map((valve) => valve.id),
    ...(Array.isArray(plan.valveBoxes) ? plan.valveBoxes : []).map((valve) => valve.id)
  ]);
  if (plan.pipes.some((pipe) => !nodeIds.has(pipe.from) || !nodeIds.has(pipe.to))) {
    throw new Error('That project contains a pipe connected to a missing sprinkler head or valve.');
  }
  if (
    plan.reference
    && (typeof plan.reference.assetId !== 'string' || !plan.reference.assetId.trim())
  ) {
    throw new Error('That project contains a reference image without a valid asset identifier.');
  }
}

export function parseProjectFile(serialized) {
  let plan;
  try {
    plan = JSON.parse(serialized);
  } catch {
    throw new Error('That file is not valid project JSON.');
  }

  if (!isRecord(plan)) {
    throw new Error('That file does not contain a Sprinkle Flow project.');
  }
  if (plan.format && plan.format !== projectFormat) {
    throw new Error('That file belongs to a different application.');
  }

  const fileVersion = plan.version == null ? 1 : Number(plan.version);
  if (!Number.isInteger(fileVersion) || fileVersion < 1) {
    throw new Error('That project has an invalid format version.');
  }
  if (fileVersion > currentPlanVersion) {
    throw new Error('This project was created by a newer Sprinkle Flow version.');
  }
  if (!Array.isArray(plan.sprinklers) || !Array.isArray(plan.pipes) || !Array.isArray(plan.boundary?.points)) {
    throw new Error('That project file is missing required plan data.');
  }

  ['sprinklers', 'pipes', ...positionedCollections, 'lawnAreas'].forEach((key) => {
    assertCollectionSize(plan, key);
  });
  if (plan.boundary.points.length < 3 || plan.boundary.points.length > maximumCollectionItems) {
    throw new Error('That project contains an invalid property boundary.');
  }
  if (plan.boundary.points.some((point) => !hasCoordinates(point))) {
    throw new Error('That project contains an invalid property boundary.');
  }
  if (positionedCollections.some((key) => (
    Array.isArray(plan[key]) && plan[key].some((item) => !hasCoordinates(item))
  ))) {
    throw new Error('That project contains an invalid positioned object.');
  }
  if (plan.reference?.dataUrl && !/^data:image\/(png|jpeg|webp);base64,/i.test(plan.reference.dataUrl)) {
    throw new Error('That project contains an unsupported reference image.');
  }
  if (fileVersion === currentPlanVersion) {
    validateCurrentPlanIdentifiers(plan);
  }

  return plan;
}
