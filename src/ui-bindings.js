import * as THREE from 'three';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BrickWall,
  Check,
  ChevronDown,
  CircleDot,
  CirclePlus,
  Download,
  FileDown,
  FolderOpen,
  Hand,
  Image as ImageIcon,
  ImageUp,
  LandPlot,
  LocateFixed,
  Maximize,
  Minus,
  MousePointer2,
  PackagePlus,
  Palette,
  Play,
  Plus,
  Redo2,
  Rotate3d,
  RotateCcw,
  RotateCw,
  Route,
  Save,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  TreePine,
  Undo2,
  Upload,
  createIcons
} from 'lucide';
import {
  THEMES,
  applyTheme,
  getActiveThemeId,
  resolvePreferredThemeId
} from './themes.js';
import {
  calculatePipeLength,
  calculatePolygonArea,
  normalizeAngle
} from './planner.js';
import {
  applySprinklerHeadPreset,
  constrainSprinklerHeadToCatalog,
  describeHeadNozzle,
  getHeadNominalFlow,
  getSprinklerHeadCatalogItem,
  normalizeSprinklerHeadType
} from './catalog.js';
import { calculatePlanScore } from './plan-score.js';
import { getPipe } from './hydraulics.js';
import {
  assignSprinklerToValve,
  formatHeadFlow,
  getElementStatus,
  getHeadZoneLabel,
  getObjectLabel,
  getPipeLength,
  getSelectedRecord,
  getSupplySummary,
  getValveForSprinkler,
  getZoneStats,
  getValveMaxFlow,
  referenceAssets,
  snapshot,
  state,
  yard
} from './plan-state.js';

export function initIcons() {
  createIcons({
    icons: {
      ArrowDown,
      ArrowLeft,
      ArrowRight,
      ArrowUp,
      BrickWall,
      Check,
      ChevronDown,
      CircleDot,
      CirclePlus,
      Download,
      FileDown,
      FolderOpen,
      Hand,
      Image: ImageIcon,
      ImageUp,
      LandPlot,
      LocateFixed,
      Maximize,
      Minus,
      MousePointer2,
      PackagePlus,
      Palette,
      Play,
      Plus,
      Redo2,
      Rotate3d,
      RotateCcw,
      RotateCw,
      Route,
      Save,
      ScanLine,
      Search,
      Sparkles,
      Trash2,
      TreePine,
      Undo2,
      Upload
    }
  });
}

export const headCatalogInput = document.querySelector('#headCatalog');
export const headCatalogDescription = document.querySelector('#headCatalogDescription');
export const radiusInput = document.querySelector('#radius');
export const arcInput = document.querySelector('#arc');
export const directionInput = document.querySelector('#direction');
export const flowInput = document.querySelector('#flow');
export const radiusValue = document.querySelector('#radiusValue');
export const arcValue = document.querySelector('#arcValue');
export const directionValue = document.querySelector('#directionValue');
export const flowValue = document.querySelector('#flowValue');
export const showGridInput = document.querySelector('#showGrid');
export const showCoverageInput = document.querySelector('#showCoverage');
export const showDimensionsInput = document.querySelector('#showDimensions');
export const headsCount = document.querySelector('#headsCount');
export const pipeLength = document.querySelector('#pipeLength');
export const totalFlow = document.querySelector('#totalFlow');
export const pvcEstimate = document.querySelector('#pvcEstimate');
export const headEstimate = document.querySelector('#headEstimate');
export const valveEstimate = document.querySelector('#valveEstimate');
export const objectList = document.querySelector('#objectList');
export const healthText = document.querySelector('#healthText');
export const scoreText = document.querySelector('#score');
export const scoreDisclaimer = document.querySelector('#scoreDisclaimer');
export const checkList = document.querySelector('#checkList');
export const supplyPipeSizeInput = document.querySelector('#supplyPipeSize');
export const supplyStaticPressureInput = document.querySelector('#supplyStaticPressure');
export const supplyMainlineFeetInput = document.querySelector('#supplyMainlineFeet');
export const supplyMeasuredFlowInput = document.querySelector('#supplyMeasuredFlow');
export const supplyCapacityNote = document.querySelector('#supplyCapacityNote');
export const supplyAssumptionNote = document.querySelector('#supplyAssumptionNote');
export const selectionCard = document.querySelector('#selectionCard');
export const selectionEmpty = document.querySelector('#selectionEmpty');
export const selectionFields = document.querySelector('#selectionFields');
export const elementStateFields = document.querySelector('#elementStateFields');
export const selectedVisible = document.querySelector('#selectedVisible');
export const selectedLocked = document.querySelector('#selectedLocked');
export const selectedName = document.querySelector('#selectedName');
export const selectedX = document.querySelector('#selectedX');
export const selectedZ = document.querySelector('#selectedZ');
export const sizingFields = document.querySelector('#sizingFields');
export const selectedWidth = document.querySelector('#selectedWidth');
export const selectedDepth = document.querySelector('#selectedDepth');
export const selectedRotation = document.querySelector('#selectedRotation');
export const selectedRotationValue = document.querySelector('#selectedRotationValue');
export const valveFields = document.querySelector('#valveFields');
export const selectedValvePipeSize = document.querySelector('#selectedValvePipeSize');
export const selectedValveRunTime = document.querySelector('#selectedValveRunTime');
export const sprinklerZoneFields = document.querySelector('#sprinklerZoneFields');
export const selectedValve = document.querySelector('#selectedValve');
export const selectedZoneStatus = document.querySelector('#selectedZoneStatus');
export const zoneSummary = document.querySelector('#zoneSummary');
export const deleteSelectionButton = document.querySelector('#deleteSelection');
export const yardArea = document.querySelector('#yardArea');
export const lotSizeLabel = document.querySelector('#lotSizeLabel');
export const toolHint = document.querySelector('#toolHint');
export const modePill = document.querySelector('#modePill');
export const toast = document.querySelector('#toast');
export const firstYardCard = document.querySelector('#firstYardCard');
export const firstYardAction = document.querySelector('#firstYardAction');
export const firstYardDismiss = document.querySelector('#firstYardDismiss');
export const layoutReveal = document.querySelector('#layoutReveal');
export const layoutRevealClose = document.querySelector('#layoutRevealClose');
export const layoutRevealSummary = document.querySelector('#layoutRevealSummary');
export const layoutDeltaGrid = document.querySelector('#layoutDeltaGrid');
export const referenceUpload = document.querySelector('#referenceUpload');
export const referenceToolButton = document.querySelector('#referenceTool');
export const referenceControls = document.querySelector('#referenceControls');
export const referenceEmpty = document.querySelector('#referenceEmpty');
export const referenceName = document.querySelector('#referenceName');
export const referenceDimensions = document.querySelector('#referenceDimensions');
export const referenceWidth = document.querySelector('#referenceWidth');
export const referenceDepth = document.querySelector('#referenceDepth');
export const referenceRotation = document.querySelector('#referenceRotation');
export const referenceRotationValue = document.querySelector('#referenceRotationValue');
export const referenceOpacity = document.querySelector('#referenceOpacity');
export const referenceOpacityValue = document.querySelector('#referenceOpacityValue');
export const showReferenceInput = document.querySelector('#showReference');
export const lockReferenceInput = document.querySelector('#lockReference');
export const calibrationDistance = document.querySelector('#calibrationDistance');
export const startCalibrationButton = document.querySelector('#startCalibration');
export const removeReferenceButton = document.querySelector('#removeReference');
export const referenceAttribution = document.querySelector('#referenceAttribution');
export const calibrationCard = document.querySelector('#calibrationCard');
export const calibrationHint = document.querySelector('#calibrationHint');
export const mapSearchForm = document.querySelector('#mapSearchForm');
export const mapSearchInput = document.querySelector('#mapSearchInput');
export const mapSearchButton = document.querySelector('#mapSearchButton');
export const mapSourceSelect = document.querySelector('#mapSourceSelect');
export const mapResults = document.querySelector('#mapResults');
export const mapSearchStatus = document.querySelector('#mapSearchStatus');
export const propertyWidth = document.querySelector('#propertyWidth');
export const propertyDepth = document.querySelector('#propertyDepth');
export const applyPropertySizeButton = document.querySelector('#applyPropertySize');
export const zoomInButton = document.querySelector('#zoomIn');
export const zoomOutButton = document.querySelector('#zoomOut');
export const fitViewButton = document.querySelector('#fitView');
export const fitScreenButton = document.querySelector('#fitScreen');
export const zoomLevel = document.querySelector('#zoomLevel');
export const downloadProjectButton = document.querySelector('#downloadProject');
export const downloadBlueprintButton = document.querySelector('#downloadBlueprint');
export const openProjectButton = document.querySelector('#openProject');
export const projectUpload = document.querySelector('#projectUpload');
export const themeToggle = document.querySelector('#themeToggle');
export const themePopover = document.querySelector('#themePopover');
export const themeGrid = document.querySelector('#themeGrid');
export const themeButtonLabel = document.querySelector('#themeButtonLabel');
export const themeButtonSwatch = document.querySelector('#themeButtonSwatch');
export const simulationHud = document.querySelector('#simulationHud');
export const simPlay = document.querySelector('#simPlay');
export const simNext = document.querySelector('#simNext');
export const simStatus = document.querySelector('#simStatus');
export const simZoneName = document.querySelector('#simZoneName');
export const simProgressFill = document.querySelector('#simProgressFill');
export const simLiveFlow = document.querySelector('#simLiveFlow');

function setSwatchStack(target, swatch) {
  target.innerHTML = '';
  swatch.forEach((color) => {
    const chip = document.createElement('i');
    chip.style.background = color;
    target.append(chip);
  });
}

function syncThemeButton() {
  const active = THEMES.find((theme) => theme.id === getActiveThemeId()) || THEMES[0];
  if (themeButtonLabel) themeButtonLabel.textContent = active.label;
  if (themeButtonSwatch) setSwatchStack(themeButtonSwatch, active.swatch);
  themeGrid?.querySelectorAll('.theme-card').forEach((card) => {
    const isActive = card.dataset.themeId === active.id;
    card.classList.toggle('is-active', isActive);
    card.setAttribute('aria-pressed', String(isActive));
    card.querySelector('.theme-card-check').hidden = !isActive;
  });
}

function buildThemeCards(onPick) {
  themeGrid.innerHTML = '';
  THEMES.forEach((theme) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card';
    card.dataset.themeId = theme.id;
    card.setAttribute('aria-pressed', 'false');

    const preview = document.createElement('span');
    preview.className = 'theme-card-preview';
    const [surface, accent, secondary] = theme.swatch;
    preview.innerHTML = `<i style="background:${surface}"></i><i style="background:${accent}"></i><i style="background:${secondary}"></i>`;

    const name = document.createElement('span');
    name.className = 'theme-card-name';
    const label = document.createElement('span');
    label.textContent = theme.label;
    const check = document.createElement('span');
    check.className = 'theme-card-check';
    check.hidden = true;
    check.innerHTML = '<i data-lucide="check"></i>';
    name.append(label, check);

    const meta = document.createElement('span');
    meta.className = 'theme-card-meta';
    meta.textContent = theme.tagline;

    const tag = document.createElement('span');
    tag.className = 'theme-card-tag';
    tag.textContent = `${theme.material} · ${theme.mode}`;

    card.append(preview, name, meta, tag);
    card.addEventListener('click', () => onPick(theme));
    themeGrid.append(card);
  });
  initIcons();
}

function setThemePopoverOpen(open) {
  if (!themePopover || !themeToggle) return;
  themePopover.hidden = !open;
  themeToggle.setAttribute('aria-expanded', String(open));
}

export function initTheme(onChange) {
  applyTheme(resolvePreferredThemeId(), { persist: false });

  if (!themeToggle || !themeGrid || !themePopover) return;

  buildThemeCards((theme) => {
    applyTheme(theme.id);
    syncThemeButton();
    setThemePopoverOpen(false);
    showToast(`${theme.label} theme — ${theme.tagline.toLowerCase()}.`);
    if (onChange) onChange(theme);
  });
  syncThemeButton();

  themeToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    setThemePopoverOpen(themePopover.hidden);
  });

  document.addEventListener('click', (event) => {
    if (themePopover.hidden) return;
    if (!themePopover.contains(event.target) && !themeToggle.contains(event.target)) {
      setThemePopoverOpen(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !themePopover.hidden) {
      setThemePopoverOpen(false);
      themeToggle.focus();
    }
  });
}

export function createCapacityRingSvg(flow, maxFlow, overloaded) {
  const percent = Math.min(1, Math.max(0, flow / (maxFlow || 1)));
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const dashoffset = circumference * (1 - percent);
  const percentLabel = Math.round(percent * 100);

  const container = document.createElement('div');
  container.className = 'capacity-ring-container';
  container.innerHTML = `
    <svg width="36" height="36" viewBox="0 0 36 36">
      <circle class="capacity-ring-bg" cx="18" cy="18" r="${radius}" />
      <circle class="capacity-ring-fill ${overloaded ? 'is-overloaded' : ''}" cx="18" cy="18" r="${radius}"
        stroke-dasharray="${circumference}"
        stroke-dashoffset="${dashoffset}" />
    </svg>
    <span class="capacity-ring-value">${percentLabel}%</span>
  `;
  return container;
}

let toastTimeout;
export function showToast(message) {
  window.clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.hidden = false;
  toastTimeout = window.setTimeout(() => {
    toast.hidden = true;
  }, 1800);
}

export function updateReferenceControls() {
  const reference = state.reference;
  const hasReference = Boolean(reference && referenceAssets.has(reference.assetId));
  referenceControls.hidden = !hasReference;
  referenceEmpty.hidden = hasReference;
  removeReferenceButton.hidden = !hasReference;
  referenceToolButton.disabled = !hasReference;
  if (!hasReference) return;

  referenceName.textContent = reference.name;
  referenceDimensions.textContent = `${Math.round(reference.width)} × ${Math.round(reference.depth)} ft`;
  referenceWidth.value = Math.round(reference.width * 10) / 10;
  referenceDepth.value = Math.round(reference.depth * 10) / 10;
  referenceRotation.value = reference.rotation;
  referenceRotationValue.textContent = `${Math.round(reference.rotation)}°`;
  referenceOpacity.value = reference.opacity;
  referenceOpacityValue.textContent = `${Math.round(reference.opacity * 100)}%`;
  showReferenceInput.checked = reference.visible;
  lockReferenceInput.checked = reference.locked;
  referenceWidth.disabled = reference.locked;
  referenceDepth.disabled = reference.locked;
  referenceRotation.disabled = reference.locked;
  startCalibrationButton.disabled = reference.locked;
  removeReferenceButton.disabled = reference.locked;

  const resolutionNote = reference.geo?.detailDescription
    ? `${reference.geo.detailDescription} `
    : '';
  referenceAttribution.hidden = !reference.attribution && !resolutionNote;
  referenceAttribution.textContent = `${resolutionNote}${reference.attribution || ''}`.trim();

  // Map imagery already arrives at a known ground scale, so calibration is only a
  // correction tool there rather than a required step.
  const isGeoreferenced = Boolean(reference.geo);
  calibrationCard.classList.toggle('is-optional', isGeoreferenced);
  calibrationHint.textContent = isGeoreferenced
    ? 'Already scaled from its map bounding box. Verify important dimensions in the field or against a survey.'
    : 'Enter the real distance, then click both ends on the image.';
}

export function updateZoneSummary() {
  const zoneColors = [0x168aad, 0xf4a261, 0x9b5de5, 0x2a9d8f, 0xe76f51, 0x577590, 0xe9c46a, 0x43aa8b];
  zoneSummary.innerHTML = '';
  if (!state.valves.length) {
    const empty = document.createElement('p');
    empty.className = 'zone-summary-empty';
    empty.textContent = 'Add a valve to calculate capacity.';
    zoneSummary.append(empty);
    return;
  }

  state.valves.forEach((valve, index) => {
    const group = document.createElement('div');
    group.className = 'zone-summary-group';
    const heading = document.createElement('strong');
    heading.textContent = valve.name;
    group.append(heading);

    const stats = getZoneStats(valve.id);
    const row = document.createElement('div');
    row.className = `zone-summary-row ${stats.overloaded || stats.underPressure ? 'is-overloaded' : ''}`;
    const swatch = document.createElement('span');
    swatch.className = 'zone-swatch';
    swatch.style.background = `#${zoneColors[index % zoneColors.length].toString(16).padStart(6, '0')}`;
    const copy = document.createElement('div');
    const label = document.createElement('span');
    // The head limit quotes whichever of pipe velocity, supply flow, or
    // pressure at the far head binds first, because pipe size alone is the one
    // people reach for and the one that overstates capacity on a long run.
    label.textContent = `${stats.heads.length} of ~${stats.estimatedMaxHeads} heads (${stats.capacity.limitedBy} limit)`;
    const details = document.createElement('small');
    const worst = stats.hydraulics.worstHead;
    const pressureNote = worst?.pressure != null
      ? ` · ${worst.pressure.toFixed(0)} psi at far head${stats.underPressure ? ` (needs ${worst.requiredPressure})` : ''}`
      : '';
    details.textContent = `${stats.flow.toFixed(1)} / ${valve.maxFlow.toFixed(1)} gpm · ${Math.round(stats.cycleVolume)} gal/cycle${pressureNote}${stats.overloaded ? ' · OVER CAPACITY' : ''}`;
    copy.append(label, details);
    const ring = createCapacityRingSvg(stats.flow, valve.maxFlow, stats.overloaded);
    row.append(swatch, copy, ring);
    group.append(row);

    zoneSummary.append(group);
  });
}

/**
 * Sampling resolution for the panel, in feet.
 *
 * Coarse enough to stay off the render path while a head is being dragged. The
 * blueprint export runs the same analysis at full resolution.
 */
const interactiveScoreResolution = 2;
const interactiveScoreSamples = 40_000;
const scoreDebounceMs = 180;

let scoreTimer = null;
let latestScore = null;

export function getLatestScore() {
  return latestScore;
}

function runPlanScore() {
  return calculatePlanScore({
    boundary: state.boundary,
    lawnAreas: state.lawnAreas,
    exclusions: [...state.houses, ...state.patios, ...state.pathStones],
    sprinklers: state.sprinklers,
    pipes: state.pipes,
    valves: state.valves,
    supply: state.supply,
    resolution: interactiveScoreResolution,
    maximumSamples: interactiveScoreSamples
  });
}

function renderScore(result, onSelectObjectCb) {
  latestScore = result;

  if (result.status !== 'rated') {
    scoreText.textContent = '—';
    scoreText.parentElement.style.setProperty('--score-value', '0%');
    healthText.textContent = result.reason;
    scoreDisclaimer.textContent = 'Not rated. A score would be guesswork until there is an irrigated area with heads in it.';
    checkList.innerHTML = '';
    return;
  }

  scoreText.textContent = String(result.score);
  scoreText.parentElement.style.setProperty('--score-value', `${result.score}%`);

  const failing = result.checks.filter((check) => check.status === 'fail').length;
  const warning = result.checks.filter((check) => check.status === 'warn').length;
  healthText.textContent = failing
    ? `${failing} issue${failing === 1 ? '' : 's'} to resolve before building this plan.`
    : warning
      ? `${warning} thing${warning === 1 ? '' : 's'} worth reviewing.`
      : 'Every check passes on the measurements this tool makes.';
  scoreDisclaimer.textContent = result.cappedBy === 'fail'
    ? 'A plan is only as good as its worst failure, so a failing check caps this score rather than averaging into it.'
    : 'Measured from coverage sampling and pipe hydraulics. It does not account for wind, soil, slope, or local code.';

  checkList.innerHTML = '';
  result.checks.forEach((check) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'plan-check';
    button.dataset.status = check.status;

    const dot = document.createElement('span');
    dot.className = 'plan-check-dot';
    const label = document.createElement('strong');
    label.textContent = check.label;
    const summary = document.createElement('small');
    summary.textContent = check.summary;
    const detail = document.createElement('small');
    detail.className = 'plan-check-detail';
    detail.textContent = check.detail;

    button.append(dot, label, summary, detail);
    button.addEventListener('click', () => {
      button.classList.toggle('is-open');
      const target = check.objectIds?.[0];
      if (target && onSelectObjectCb) onSelectObjectCb(target);
    });
    row.append(button);
    checkList.append(row);
  });
}

/**
 * Scoring samples the whole property, so it is debounced off the render path
 * rather than run inline on every frame of a drag.
 */
export function scheduleScoreUpdate(onSelectObjectCb) {
  if (scoreTimer) clearTimeout(scoreTimer);
  scoreTimer = setTimeout(() => {
    scoreTimer = null;
    renderScore(runPlanScore(), onSelectObjectCb);
  }, scoreDebounceMs);
}

export function updateSupplyOutputs() {
  const summary = getSupplySummary();
  supplyPipeSizeInput.value = summary.supply.pipeSize;
  supplyStaticPressureInput.value = summary.supply.staticPressure;
  supplyMainlineFeetInput.value = summary.supply.mainlineFeet;
  supplyMeasuredFlowInput.value = summary.supply.measuredFlow ?? '';

  supplyCapacityNote.textContent = summary.isAssumed
    ? `Usable flow: ${summary.gpm.toFixed(1)} gpm, assumed from a ${getPipe(summary.pipeSize).label} service line at 5 ft/s.`
    : `Usable flow: ${summary.gpm.toFixed(1)} gpm, from your measured figure.`;
  supplyAssumptionNote.hidden = !summary.isAssumed;
}

export function updateStats(onSelectObjectCb, onSetToolCb) {
  const pipeFeet = calculatePipeLength([...state.sprinklers, ...state.valves], state.pipes);
  const flow = state.sprinklers.reduce((sum, sprinkler) => sum + Number(sprinkler.flow), 0);
  const area = calculatePolygonArea(state.boundary.points);
  const xs = state.boundary.points.map((point) => point.x);
  const zs = state.boundary.points.map((point) => point.z);
  const lotWidth = Math.round(Math.max(...xs) - Math.min(...xs));
  const lotDepth = Math.round(Math.max(...zs) - Math.min(...zs));

  headsCount.textContent = String(state.sprinklers.length);
  pipeLength.textContent = `${Math.round(pipeFeet)} ft`;
  totalFlow.textContent = `${flow.toFixed(1)} gpm`;
  yardArea.textContent = `${Math.round(area).toLocaleString()} sq ft`;
  lotSizeLabel.textContent = `${lotWidth} x ${lotDepth} ft lot`;
  propertyWidth.value = Math.round(yard.width * 10) / 10;
  propertyDepth.value = Math.round(yard.depth * 10) / 10;
  pvcEstimate.textContent = `${Math.ceil(pipeFeet / 10) * 10} ft`;
  headEstimate.textContent = String(state.sprinklers.length);
  valveEstimate.textContent = String(Math.max(1, Math.ceil(flow / getSupplySummary().gpm)));
  updateSupplyOutputs();
  scheduleScoreUpdate(onSelectObjectCb);

  objectList.innerHTML = '';
  const rows = [
    ...(state.reference ? [{
      ...state.reference,
      label: state.reference.name,
      meta: `${Math.round(state.reference.width)} x ${Math.round(state.reference.depth)} ft reference`,
      type: 'reference'
    }] : []),
    { ...state.boundary, label: state.boundary.name, meta: `${state.boundary.points.length} points, ${Math.round(area).toLocaleString()} sq ft`, type: 'boundary' },
    ...state.sprinklers.map((item) => ({ ...item, label: item.name, meta: `${getSprinklerHeadCatalogItem(item.headType).shortName} ${describeHeadNozzle(item)} · ${formatHeadFlow(item)} · ${getHeadZoneLabel(item)}`, type: 'sprinkler' })),
    ...state.pipes.map((item, index) => ({ ...item, label: `Pipe ${index + 1}`, meta: `${getPipeLength(item).toFixed(1)} ft · 1 in PVC`, type: 'pipe' })),
    ...state.valves.map((item) => ({ ...item, label: item.name, meta: `${item.maxFlow.toFixed(1)} gpm capacity · ${item.runTime || 15} min run time`, type: 'valve' })),
    ...state.lawnAreas.map((item) => ({ ...item, label: item.name, meta: `${Math.round(item.width)} x ${Math.round(item.depth)} ft turf`, type: 'lawnArea' })),
    ...state.patios.map((item) => ({ ...item, label: item.name, meta: `${Math.round(item.width)} x ${Math.round(item.depth)} ft`, type: 'patio' })),
    ...state.pathStones.map((item) => ({ ...item, label: item.name, meta: `${Number(item.width.toFixed(1))} x ${Number(item.depth.toFixed(1))} ft stone`, type: 'path' })),
    ...state.houses.map((item) => ({ ...item, label: item.name, meta: `${Math.round(item.width)} x ${Math.round(item.depth)} ft structure`, type: 'house' })),
    ...state.trees.map((item) => ({ ...item, label: item.name, meta: 'Planting', type: 'tree' }))
  ];

  rows.forEach((row) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = [
      'object-row',
      row.id === state.selectedId ? 'is-selected' : '',
      row.visible === false ? 'is-hidden' : '',
      row.locked ? 'is-locked' : ''
    ].filter(Boolean).join(' ');
    const chip = document.createElement('span');
    chip.className = `object-chip ${row.type}`;
    const copy = document.createElement('span');
    const label = document.createElement('strong');
    label.textContent = row.label;
    const meta = document.createElement('small');
    meta.textContent = [row.meta, ...getElementStatus(row)].join(' · ');
    copy.append(label, meta);
    button.append(chip, copy);
    button.addEventListener('click', () => {
      if (row.type === 'boundary') {
        if (onSetToolCb) onSetToolCb('boundary');
        return;
      }
      if (row.type === 'reference') {
        if (onSetToolCb) onSetToolCb('reference');
        if (onSelectObjectCb) onSelectObjectCb(row.id);
        return;
      }
      if (onSelectObjectCb) onSelectObjectCb(row.id);
    });
    objectList.append(button);
  });
}

export function updateCoverageOutputs() {
  const catalogItem = getSprinklerHeadCatalogItem(headCatalogInput.value);
  radiusInput.min = catalogItem.radiusRange.min;
  radiusInput.max = catalogItem.radiusRange.max;
  radiusInput.step = catalogItem.radiusRange.step;
  arcInput.min = catalogItem.arcRange.min;
  arcInput.max = catalogItem.arcRange.max;
  arcInput.step = catalogItem.arcRange.step;
  flowInput.min = catalogItem.flowRange.min;
  flowInput.max = catalogItem.flowRange.max;
  // Where flow comes from the nozzle the control is a readout, so it must not
  // quantise the value it is reporting.
  flowInput.step = catalogItem.flowRange.derived ? 'any' : catalogItem.flowRange.step;
  headCatalogDescription.textContent = catalogItem.description;

  // Outside the custom family, flow is a property of the nozzle rather than
  // something to dial, so the control previews what the nozzle will actually
  // deliver at the radius and arc currently selected.
  if (catalogItem.flowRange.derived) {
    const preview = constrainSprinklerHeadToCatalog({
      headType: normalizeSprinklerHeadType(headCatalogInput.value),
      radius: Number(radiusInput.value),
      arc: Number(arcInput.value)
    });
    flowInput.value = getHeadNominalFlow(preview);
    radiusValue.textContent = catalogItem.radiusRange.output || describeHeadNozzle(preview);
  } else {
    radiusValue.textContent = catalogItem.radiusRange.output || `${radiusInput.value} ft`;
  }

  arcValue.textContent = `${arcInput.value} deg`;
  directionValue.textContent = `${directionInput.value} deg`;
  flowValue.textContent = catalogItem.flowRange.displayUnit === 'gph'
    ? `${(Number(flowInput.value) * 60).toFixed(1)} gph`
    : `${Number(flowInput.value).toFixed(catalogItem.flowRange.step < 0.1 ? 2 : 1)} gpm`;
}

export function syncInputs(renderPlanCb) {
  const selected = state.sprinklers.find((sprinkler) => sprinkler.id === state.selectedId);

  if (selected && !selected.locked) {
    // The radius control chooses a nozzle rather than setting a free number, so
    // moving it lets the catalog re-pick. Leaving it alone keeps the nozzle the
    // head already has, which matters for strip patterns that carry no radius.
    const radiusMoved = Math.abs(Number(radiusInput.value) - Number(selected.radius)) > 1e-6;
    Object.assign(selected, constrainSprinklerHeadToCatalog({
      ...selected,
      radius: Number(radiusInput.value),
      arc: Number(arcInput.value),
      direction: normalizeAngle(directionInput.value),
      flow: Number(flowInput.value),
      nozzle: radiusMoved ? undefined : selected.nozzle
    }));

    // Snap the controls back to what the chosen nozzle really is.
    radiusInput.value = selected.radius;
    arcInput.value = selected.arc;
    flowInput.value = selected.flow;
  }

  updateCoverageOutputs();
  if (selected && !selected.locked && renderPlanCb) renderPlanCb();
}

export function updateSelectionPanel() {
  const selected = getSelectedRecord();
  const isLocked = Boolean(selected?.item.locked);
  deleteSelectionButton.disabled = !selected
    || isLocked
    || (selected.type === 'boundaryPoint' && state.boundary.points.length <= 3);
  selectionCard.classList.toggle('is-empty', !selected);
  selectionEmpty.hidden = Boolean(selected);
  selectionFields.hidden = !selected;

  const catalogItem = getSprinklerHeadCatalogItem(headCatalogInput.value);
  headCatalogInput.disabled = selected?.type === 'sprinkler' && isLocked;
  radiusInput.disabled = (selected?.type === 'sprinkler' && isLocked) || catalogItem.radiusRange.locked;
  arcInput.disabled = (selected?.type === 'sprinkler' && isLocked) || catalogItem.arcRange.locked;
  directionInput.disabled = (selected?.type === 'sprinkler' && isLocked) || catalogItem.arcRange.locked;
  // Flow is derived from the nozzle for every family except custom.
  flowInput.disabled = (selected?.type === 'sprinkler' && isLocked)
    || catalogItem.flowRange.derived === true;

  if (!selected) return;

  const hasPosition = selected.type !== 'pipe';
  const isResizable = ['lawnArea', 'patio', 'house', 'path'].includes(selected.type);
  const isValve = selected.type === 'valve';
  elementStateFields.hidden = false;
  valveFields.hidden = !isValve;
  selectedVisible.checked = selected.item.visible !== false;
  selectedLocked.checked = isLocked;
  selectedName.value = selected.item.name || getObjectLabel(selected);
  selectedName.disabled = isLocked || ['pipe', 'boundaryPoint'].includes(selected.type);
  selectedX.value = hasPosition ? selected.item.x : '';
  selectedZ.value = hasPosition ? selected.item.z : '';
  selectedX.disabled = !hasPosition || isLocked;
  selectedZ.disabled = !hasPosition || isLocked;
  sizingFields.hidden = !isResizable;
  if (isResizable) {
    selectedWidth.value = selected.item.width;
    selectedDepth.value = selected.item.depth;
    selectedWidth.max = yard.width;
    selectedDepth.max = yard.depth;
    selectedRotation.value = normalizeAngle(selected.item.rotation || 0);
    selectedRotationValue.textContent = `${normalizeAngle(selected.item.rotation || 0)} deg`;
    selectedWidth.disabled = isLocked;
    selectedDepth.disabled = isLocked;
    selectedRotation.disabled = isLocked;
  }
  if (isValve) {
    selectedValvePipeSize.value = selected.item.pipeSize || '1';
    selectedValvePipeSize.disabled = isLocked;
    selectedValveRunTime.value = selected.item.runTime || 15;
    selectedValveRunTime.disabled = isLocked;
  }

  const isSprinkler = selected.type === 'sprinkler';
  sprinklerZoneFields.hidden = !isSprinkler;
  if (isSprinkler) renderSprinklerZoneFields(selected.item, isLocked);
}

/** Show which valve a head belongs to and how loaded that zone is. */
function renderSprinklerZoneFields(sprinkler, isLocked) {
  selectedValve.innerHTML = '';
  const unassigned = document.createElement('option');
  unassigned.value = '';
  unassigned.textContent = state.valves.length ? 'Unassigned' : 'No valves placed';
  selectedValve.append(unassigned);
  state.valves.forEach((valve) => {
    const option = document.createElement('option');
    option.value = valve.id;
    option.textContent = valve.name;
    selectedValve.append(option);
  });
  selectedValve.value = sprinkler.valveId || '';
  selectedValve.disabled = isLocked || state.valves.length === 0;

  const stats = sprinkler.valveId ? getZoneStats(sprinkler.valveId) : null;
  if (!stats) {
    selectedZoneStatus.textContent = state.valves.length
      ? 'This head is not assigned to a valve, so it is left out of zone flow totals.'
      : 'Place a valve to group heads into zones.';
    selectedZoneStatus.classList.remove('is-overloaded');
    return;
  }
  selectedZoneStatus.textContent = `${stats.valve.name}: ${stats.heads.length} of ~${stats.estimatedMaxHeads} heads · ${stats.flow.toFixed(1)} / ${stats.valve.maxFlow.toFixed(1)} gpm`;
  selectedZoneStatus.classList.toggle('is-overloaded', stats.overloaded);
}

export function updateHeadCatalogSelection(renderPlanCb) {
  const selected = state.sprinklers.find((sprinkler) => sprinkler.id === state.selectedId);
  if (selected?.locked) {
    headCatalogInput.value = selected.headType;
    updateCoverageOutputs();
    return;
  }

  if (selected) snapshot();
  const preset = applySprinklerHeadPreset(selected || {}, headCatalogInput.value);
  updateCoverageOutputs();
  radiusInput.value = preset.radius ?? radiusInput.value;
  arcInput.value = preset.arc ?? arcInput.value;
  flowInput.value = preset.flow ?? flowInput.value;
  updateCoverageOutputs();

  if (selected) {
    Object.assign(selected, preset);
    if (renderPlanCb) renderPlanCb();
    showToast(`${getSprinklerHeadCatalogItem(selected.headType).name} preset applied.`);
  } else {
    updateSelectionPanel();
  }
}

export function updateSelectedFromFields(renderPlanCb) {
  const selected = getSelectedRecord();
  if (!selected) return;
  if (selected.item.locked) {
    showToast('Unlock this element before editing it.');
    return;
  }

  snapshot();
  if (selected.type !== 'pipe') {
    if (selected.type !== 'boundaryPoint') {
      selected.item.name = selectedName.value.trim() || getObjectLabel(selected);
    }
    selected.item.x = THREE.MathUtils.clamp(Number(selectedX.value) || 0, -yard.width / 2 + 1, yard.width / 2 - 1);
    selected.item.z = THREE.MathUtils.clamp(Number(selectedZ.value) || 0, -yard.depth / 2 + 1, yard.depth / 2 - 1);
  }
  if (['lawnArea', 'patio', 'house', 'path'].includes(selected.type)) {
    selected.item.width = THREE.MathUtils.clamp(Number(selectedWidth.value) || 2, 2, yard.width);
    selected.item.depth = THREE.MathUtils.clamp(Number(selectedDepth.value) || 2, 2, yard.depth);
    selected.item.rotation = normalizeAngle(selectedRotation.value);
  }
  if (renderPlanCb) renderPlanCb();
}

export function updateSelectedElementState(renderPlanCb) {
  const selected = getSelectedRecord();
  if (!selected || selected.type === 'boundaryPoint') return;
  snapshot();
  selected.item.visible = selectedVisible.checked;
  selected.item.locked = selectedLocked.checked;
  if (renderPlanCb) renderPlanCb();
  showToast(selected.item.locked
    ? `${getObjectLabel(selected)} locked.`
    : `${getObjectLabel(selected)} updated.`);
}

/** Move the selected head into another valve zone. */
export function updateSelectedSprinklerValve(renderPlanCb) {
  const selected = getSelectedRecord();
  if (!selected || selected.type !== 'sprinkler' || selected.item.locked) return;
  snapshot();
  assignSprinklerToValve(selected.item.id, selectedValve.value || null);
  if (renderPlanCb) renderPlanCb();
  const valve = getValveForSprinkler(selected.item.id);
  showToast(valve ? `${selected.item.name} assigned to ${valve.name}.` : `${selected.item.name} is unassigned.`);
}

export function updateSelectedValve(renderPlanCb) {
  const selected = getSelectedRecord();
  if (!selected || selected.type !== 'valve' || selected.item.locked) return;
  snapshot();
  selected.item.pipeSize = selectedValvePipeSize.value;
  selected.item.runTime = THREE.MathUtils.clamp(Number(selectedValveRunTime.value) || 15, 1, 300);
  selected.item.maxFlow = getValveMaxFlow(selected.item.pipeSize);
  if (renderPlanCb) renderPlanCb();
  showToast(`${selected.item.name} updated.`);
}
