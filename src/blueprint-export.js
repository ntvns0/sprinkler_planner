import { getSprinklerHeadCatalogItem } from './catalog.js';
import { calculatePipeLength, calculatePolygonArea, localToWorld } from './planner.js';

const sheet = {
  width: 1700,
  height: 1100,
  drawing: { x: 55, y: 58, width: 1150, height: 812 },
  sidebar: { x: 1230, y: 58, width: 415, height: 812 },
  title: { x: 55, y: 895, width: 1590, height: 150 }
};
const feetPerInchChoices = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];
const zoneColors = ['#168aad', '#d97706', '#7c3aed', '#0f766e', '#c2410c', '#475569', '#a16207', '#15803d'];

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function visible(items) {
  return (Array.isArray(items) ? items : []).filter((item) => item?.visible !== false);
}

function formatFeet(value, precision = 1) {
  const number = finite(value);
  const rounded = Math.round(number);
  return Math.abs(number - rounded) < 0.05 ? `${rounded} ft` : `${number.toFixed(precision)} ft`;
}

function formatDimensionNumber(value) {
  const number = finite(value);
  const rounded = Math.round(number);
  return Math.abs(number - rounded) < 0.05 ? String(rounded) : number.toFixed(1);
}

function formatFlow(sprinkler) {
  const catalogItem = getSprinklerHeadCatalogItem(sprinkler.headType);
  return catalogItem.flowRange.displayUnit === 'gph'
    ? `${(finite(sprinkler.flow) * 60).toFixed(1)} gph`
    : `${finite(sprinkler.flow).toFixed(catalogItem.flowRange.step < 0.1 ? 2 : 1)} gpm`;
}

function getRectCorners(item) {
  const halfWidth = Math.max(0, finite(item.width)) / 2;
  const halfDepth = Math.max(0, finite(item.depth)) / 2;
  return [
    { x: -halfWidth, z: -halfDepth },
    { x: halfWidth, z: -halfDepth },
    { x: halfWidth, z: halfDepth },
    { x: -halfWidth, z: halfDepth }
  ].map((point) => localToWorld(point, item));
}

function getPlanBounds(plan) {
  const points = [...(plan.boundary?.points || [])].map(({ x, z }) => ({
    x: finite(x),
    z: finite(z)
  }));
  const rectangles = [
    ...visible(plan.lawnAreas),
    ...visible(plan.patios),
    ...visible(plan.houses),
    ...visible(plan.pathStones)
  ];
  rectangles.forEach((item) => points.push(...getRectCorners(item)));
  visible(plan.valves).forEach((item) => {
    points.push({ x: finite(item.x) - 2, z: finite(item.z) - 2 });
    points.push({ x: finite(item.x) + 2, z: finite(item.z) + 2 });
  });
  visible(plan.trees).forEach((item) => {
    points.push({ x: finite(item.x) - 3, z: finite(item.z) - 3 });
    points.push({ x: finite(item.x) + 3, z: finite(item.z) + 3 });
  });
  visible(plan.sprinklers).forEach((item) => {
    const radius = Math.max(1, finite(item.radius, 1));
    points.push({ x: finite(item.x) - radius, z: finite(item.z) - radius });
    points.push({ x: finite(item.x) + radius, z: finite(item.z) + radius });
  });

  if (!points.length) {
    const width = Math.max(10, finite(plan.property?.width, 64));
    const depth = Math.max(10, finite(plan.property?.depth, 42));
    points.push({ x: -width / 2, z: -depth / 2 }, { x: width / 2, z: depth / 2 });
  }

  const xs = points.map((point) => point.x);
  const zs = points.map((point) => point.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const dimensionAllowance = Math.max(4, Math.min(10, Math.max(maxX - minX, maxZ - minZ) * 0.06));
  return {
    minX: minX - dimensionAllowance,
    maxX: maxX + dimensionAllowance,
    minZ: minZ - dimensionAllowance,
    maxZ: maxZ + dimensionAllowance
  };
}

export function chooseBlueprintScale(bounds, drawing = sheet.drawing) {
  const widthFeet = Math.max(1, bounds.maxX - bounds.minX);
  const depthFeet = Math.max(1, bounds.maxZ - bounds.minZ);
  const usableWidth = drawing.width - 42;
  const usableHeight = drawing.height - 42;
  let feetPerInch = feetPerInchChoices.find((choice) => (
    widthFeet * (100 / choice) <= usableWidth
    && depthFeet * (100 / choice) <= usableHeight
  ));
  if (!feetPerInch) {
    feetPerInch = feetPerInchChoices.at(-1);
    while (
      widthFeet * (100 / feetPerInch) > usableWidth
      || depthFeet * (100 / feetPerInch) > usableHeight
    ) {
      feetPerInch *= 2;
    }
  }
  return {
    feetPerInch,
    pixelsPerFoot: 100 / feetPerInch
  };
}

function getScaleLabel(feetPerInch) {
  if (feetPerInch === 1) return '1 in = 1 ft';
  return `1/${feetPerInch} in = 1 ft (1 in = ${feetPerInch} ft)`;
}

function getZoneKey(sprinkler) {
  return sprinkler.valveBoxId && sprinkler.zone
    ? `${sprinkler.valveBoxId}:${sprinkler.zone}`
    : 'unassigned';
}

function getZoneColor(sprinkler) {
  return sprinkler.zone ? zoneColors[(finite(sprinkler.zone, 1) - 1) % zoneColors.length] : '#334155';
}

function getZoneRows(plan) {
  const heads = visible(plan.sprinklers);
  const rows = [];
  visible(plan.valves).forEach((valveBox) => {
    for (let zone = 1; zone <= finite(valveBox.zoneCount, 1); zone += 1) {
      const zoneHeads = heads.filter((head) => head.valveBoxId === valveBox.id && finite(head.zone) === zone);
      const flow = zoneHeads.reduce((total, head) => total + finite(head.flow), 0);
      rows.push({
        label: `${valveBox.name || 'Valve box'} · Z${zone}`,
        heads: zoneHeads.length,
        flow,
        maximum: finite(valveBox.maxFlow),
        runTime: finite(valveBox.runTime, 15),
        color: zoneColors[(zone - 1) % zoneColors.length]
      });
    }
  });
  const unassigned = heads.filter((head) => getZoneKey(head) === 'unassigned');
  if (unassigned.length) {
    rows.push({
      label: 'Unassigned',
      heads: unassigned.length,
      flow: unassigned.reduce((total, head) => total + finite(head.flow), 0),
      maximum: null,
      color: '#64748b'
    });
  }
  return rows;
}

export function getHeadBorderOffsets(boundaryPoints, head, count = 2) {
  if (!Array.isArray(boundaryPoints) || boundaryPoints.length < 2) return [];
  const edges = boundaryPoints.map((start, index) => {
    const end = boundaryPoints[(index + 1) % boundaryPoints.length];
    const dx = finite(end.x) - finite(start.x);
    const dz = finite(end.z) - finite(start.z);
    const length = Math.hypot(dx, dz);
    if (length < 0.001) return null;
    const relativeX = finite(head.x) - finite(start.x);
    const relativeZ = finite(head.z) - finite(start.z);
    return {
      edge: `B${index + 1}`,
      index,
      distance: Math.abs(dx * relativeZ - dz * relativeX) / length,
      unit: { x: dx / length, z: dz / length }
    };
  }).filter(Boolean).sort((a, b) => a.distance - b.distance || a.index - b.index);

  if (!edges.length) return [];
  const selected = [edges[0]];
  while (selected.length < Math.min(count, edges.length)) {
    const next = edges.find((candidate) => (
      !selected.includes(candidate)
      && selected.every((reference) => (
        Math.abs(candidate.unit.x * reference.unit.x + candidate.unit.z * reference.unit.z) < 0.866
      ))
    )) || edges.find((candidate) => !selected.includes(candidate));
    if (!next) break;
    selected.push(next);
  }
  return selected.sort((a, b) => a.index - b.index).map(({ edge, distance }) => ({ edge, distance }));
}

function formatBorderOffsets(offsets) {
  if (!offsets.length) return 'No boundary reference';
  return `${offsets.map((offset) => `${offset.edge} ${offset.distance.toFixed(1)}`).join(' · ')} ft`;
}

function createText(x, y, text, className = 'copy', attributes = '') {
  return `<text x="${x}" y="${y}" class="${className}" ${attributes}>${escapeXml(text)}</text>`;
}

function createPanelHeading(x, y, text) {
  return [
    createText(x, y, text.toUpperCase(), 'section-title'),
    `<line x1="${x}" y1="${y + 9}" x2="${x + 365}" y2="${y + 9}" class="hairline"/>`
  ].join('');
}

function makeWorldMapper(bounds, scale) {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const centerPageX = sheet.drawing.x + sheet.drawing.width / 2;
  const centerPageY = sheet.drawing.y + sheet.drawing.height / 2;
  return (point) => ({
    x: centerPageX + (finite(point.x) - centerX) * scale.pixelsPerFoot,
    y: centerPageY - (finite(point.z) - centerZ) * scale.pixelsPerFoot
  });
}

function createGrid(plan, bounds, map) {
  const spacing = Math.max(1, finite(plan.property?.grid, 4));
  const startX = Math.ceil(bounds.minX / spacing) * spacing;
  const startZ = Math.ceil(bounds.minZ / spacing) * spacing;
  const lines = [];
  for (let x = startX; x <= bounds.maxX; x += spacing) {
    const from = map({ x, z: bounds.minZ });
    const to = map({ x, z: bounds.maxZ });
    lines.push(`<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" class="grid-line"/>`);
  }
  for (let z = startZ; z <= bounds.maxZ; z += spacing) {
    const from = map({ x: bounds.minX, z });
    const to = map({ x: bounds.maxX, z });
    lines.push(`<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" class="grid-line"/>`);
  }
  return lines.join('');
}

function createCoverage(plan, map, scale) {
  return visible(plan.sprinklers).map((sprinkler) => {
    const center = map(sprinkler);
    const radius = Math.max(1, finite(sprinkler.radius, 1)) * scale.pixelsPerFoot;
    const arc = Math.max(1, Math.min(360, finite(sprinkler.arc, 360)));
    const direction = finite(sprinkler.direction);
    const steps = Math.max(12, Math.ceil(arc / 8));
    const points = [`${center.x},${center.y}`];
    for (let index = 0; index <= steps; index += 1) {
      const angle = (direction - arc / 2 + (arc * index) / steps) * Math.PI / 180;
      points.push(`${center.x + Math.cos(angle) * radius},${center.y + Math.sin(angle) * radius}`);
    }
    points.push(`${center.x},${center.y}`);
    const color = getZoneColor(sprinkler);
    return `<polygon points="${points.join(' ')}" fill="${color}" stroke="${color}" class="coverage"/>`;
  }).join('');
}

function createBoundary(plan, map) {
  const points = plan.boundary?.points || [];
  if (points.length < 3) return '';
  const polygon = points.map((point) => {
    const pagePoint = map(point);
    return `${pagePoint.x},${pagePoint.y}`;
  }).join(' ');
  return `<polygon points="${polygon}" class="property-boundary"/>`;
}

function createBoundaryDimensions(plan, map, scale) {
  const points = plan.boundary?.points || [];
  if (points.length < 3) return '';
  const signedArea = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + finite(point.x) * finite(next.z) - finite(next.x) * finite(point.z);
  }, 0);
  const direction = signedArea >= 0 ? 1 : -1;
  const maxPlanDimension = Math.max(
    finite(plan.property?.width, 64),
    finite(plan.property?.depth, 42)
  );
  const offsetFeet = Math.max(2.2, Math.min(7, maxPlanDimension * 0.045));

  return points.map((start, index) => {
    const end = points[(index + 1) % points.length];
    const dx = finite(end.x) - finite(start.x);
    const dz = finite(end.z) - finite(start.z);
    const length = Math.hypot(dx, dz);
    if (length < 0.5) return '';
    const normal = {
      x: direction * dz / length,
      z: direction * -dx / length
    };
    const dimensionStart = {
      x: finite(start.x) + normal.x * offsetFeet,
      z: finite(start.z) + normal.z * offsetFeet
    };
    const dimensionEnd = {
      x: finite(end.x) + normal.x * offsetFeet,
      z: finite(end.z) + normal.z * offsetFeet
    };
    const pageStart = map(start);
    const pageEnd = map(end);
    const pageDimensionStart = map(dimensionStart);
    const pageDimensionEnd = map(dimensionEnd);
    const midpoint = {
      x: (pageDimensionStart.x + pageDimensionEnd.x) / 2,
      y: (pageDimensionStart.y + pageDimensionEnd.y) / 2
    };
    let angle = Math.atan2(
      pageDimensionEnd.y - pageDimensionStart.y,
      pageDimensionEnd.x - pageDimensionStart.x
    ) * 180 / Math.PI;
    if (angle > 90 || angle < -90) angle += 180;
    const gap = Math.max(7, Math.min(14, scale.pixelsPerFoot * 0.3));
    return [
      `<line x1="${pageStart.x}" y1="${pageStart.y}" x2="${pageDimensionStart.x}" y2="${pageDimensionStart.y}" class="extension"/>`,
      `<line x1="${pageEnd.x}" y1="${pageEnd.y}" x2="${pageDimensionEnd.x}" y2="${pageDimensionEnd.y}" class="extension"/>`,
      `<line x1="${pageDimensionStart.x}" y1="${pageDimensionStart.y}" x2="${pageDimensionEnd.x}" y2="${pageDimensionEnd.y}" class="dimension" marker-start="url(#dimension-arrow)" marker-end="url(#dimension-arrow)"/>`,
      createText(
        midpoint.x,
        midpoint.y - gap,
        `B${index + 1} · ${formatFeet(length)}`,
        'dimension-label',
        `text-anchor="middle" transform="rotate(${angle} ${midpoint.x} ${midpoint.y - gap})"`
      )
    ].join('');
  }).join('');
}

function createRectangles(items, kind, map, scale) {
  const styles = {
    lawn: 'plan-lawn',
    patio: 'plan-patio',
    house: 'plan-house',
    path: 'plan-path'
  };
  const visibleItems = visible(items);
  return visibleItems.map((item) => {
    const center = map(item);
    const width = Math.max(1, finite(item.width)) * scale.pixelsPerFoot;
    const height = Math.max(1, finite(item.depth)) * scale.pixelsPerFoot;
    const rotation = -finite(item.rotation);
    const label = kind === 'path'
      ? `${formatDimensionNumber(item.width)} × ${formatDimensionNumber(item.depth)}`
      : `${item.name || kind} · ${formatFeet(item.width)} × ${formatFeet(item.depth)}`;
    const labelY = center.y + Math.min(5, height * 0.12);
    const labelClass = kind === 'path' ? 'path-dimension' : 'object-label';
    const pathFontSize = Math.max(6.5, Math.min(10, width / Math.max(5, label.length * 0.55)));
    const pathStyle = kind === 'path' ? `style="font-size:${pathFontSize}px"` : '';
    return [
      `<rect x="${center.x - width / 2}" y="${center.y - height / 2}" width="${width}" height="${height}" class="${styles[kind]}" transform="rotate(${rotation} ${center.x} ${center.y})"/>`,
      createText(center.x, labelY, label, labelClass, `text-anchor="middle" transform="rotate(${rotation} ${center.x} ${labelY})" ${pathStyle}`)
    ].join('');
  }).join('');
}

function createPipes(plan, map) {
  const headsById = new Map(visible(plan.sprinklers).map((head) => [head.id, head]));
  return visible(plan.pipes).map((pipe, index) => {
    const from = headsById.get(pipe.from);
    const to = headsById.get(pipe.to);
    if (!from || !to) return '';
    const start = map(from);
    const end = map(to);
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const length = Math.hypot(finite(from.x) - finite(to.x), finite(from.z) - finite(to.z));
    return [
      `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" class="pipe"/>`,
      createText(midpoint.x, midpoint.y - 7, `P${index + 1} · ${formatFeet(length)}`, 'pipe-label', 'text-anchor="middle"')
    ].join('');
  }).join('');
}

function createValveBoxes(plan, map) {
  return visible(plan.valves).map((valveBox) => {
    const center = map(valveBox);
    return [
      `<rect x="${center.x - 9}" y="${center.y - 7}" width="18" height="14" rx="2" class="valve-box"/>`,
      createText(center.x + 13, center.y - 10, valveBox.name || 'Valve box', 'small-label')
    ].join('');
  }).join('');
}

function createTrees(plan, map) {
  return visible(plan.trees).map((tree) => {
    const center = map(tree);
    return [
      `<circle cx="${center.x}" cy="${center.y}" r="12" class="tree"/>`,
      `<line x1="${center.x - 8}" y1="${center.y - 8}" x2="${center.x + 8}" y2="${center.y + 8}" class="tree-line"/>`,
      `<line x1="${center.x + 8}" y1="${center.y - 8}" x2="${center.x - 8}" y2="${center.y + 8}" class="tree-line"/>`,
      createText(center.x + 16, center.y - 14, tree.name || 'Tree', 'small-label')
    ].join('');
  }).join('');
}

function createSprinklers(plan, map) {
  return visible(plan.sprinklers).map((sprinkler, index) => {
    const center = map(sprinkler);
    const color = getZoneColor(sprinkler);
    const angle = finite(sprinkler.direction) * Math.PI / 180;
    const aimEnd = {
      x: center.x + Math.cos(angle) * 20,
      y: center.y + Math.sin(angle) * 20
    };
    const offsets = getHeadBorderOffsets(plan.boundary?.points, sprinkler);
    const overflowSetout = index >= 7
      ? ` · ${sprinkler.zone ? `Z${sprinkler.zone}` : 'UN'} · ${formatBorderOffsets(offsets)}`
      : '';
    return [
      `<circle cx="${center.x}" cy="${center.y}" r="7" fill="#fff" stroke="${color}" class="head"/>`,
      `<circle cx="${center.x}" cy="${center.y}" r="2.5" fill="${color}"/>`,
      `<line x1="${center.x}" y1="${center.y}" x2="${aimEnd.x}" y2="${aimEnd.y}" stroke="${color}" class="head-aim" marker-end="url(#aim-arrow)"/>`,
      createText(center.x + 10, center.y + 18, `H${index + 1}${overflowSetout}`, 'head-label')
    ].join('');
  }).join('');
}

function chooseScaleBarDistance(feetPerInch) {
  const target = feetPerInch * 1.5;
  const choices = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000];
  return choices.reduce((best, choice) => (
    Math.abs(choice - target) < Math.abs(best - target) ? choice : best
  ), choices[0]);
}

function createScaleBar(scale) {
  const distance = chooseScaleBarDistance(scale.feetPerInch);
  const width = distance * scale.pixelsPerFoot;
  const x = sheet.drawing.x + 24;
  const y = sheet.drawing.y + sheet.drawing.height - 34;
  return [
    `<line x1="${x}" y1="${y}" x2="${x + width}" y2="${y}" class="scale-bar"/>`,
    `<line x1="${x}" y1="${y - 7}" x2="${x}" y2="${y + 7}" class="scale-bar"/>`,
    `<line x1="${x + width / 2}" y1="${y - 5}" x2="${x + width / 2}" y2="${y + 5}" class="scale-bar"/>`,
    `<line x1="${x + width}" y1="${y - 7}" x2="${x + width}" y2="${y + 7}" class="scale-bar"/>`,
    createText(x, y - 11, '0', 'scale-copy', 'text-anchor="middle"'),
    createText(x + width / 2, y - 11, formatFeet(distance / 2), 'scale-copy', 'text-anchor="middle"'),
    createText(x + width, y - 11, formatFeet(distance), 'scale-copy', 'text-anchor="middle"')
  ].join('');
}

function createNorthArrow() {
  const x = sheet.drawing.x + sheet.drawing.width - 42;
  const y = sheet.drawing.y + 60;
  return [
    createText(x, y - 30, 'N', 'north-label', 'text-anchor="middle"'),
    `<path d="M ${x} ${y - 22} L ${x - 12} ${y + 20} L ${x} ${y + 12} L ${x + 12} ${y + 20} Z" class="north-arrow"/>`
  ].join('');
}

function createSidebar(plan) {
  const x = sheet.sidebar.x + 24;
  const heads = visible(plan.sprinklers);
  const pipes = visible(plan.pipes);
  const zoneRows = getZoneRows(plan);
  const pipeFeet = calculatePipeLength([...heads, ...visible(plan.valves)], pipes);
  const flow = heads.reduce((total, head) => total + finite(head.flow), 0);
  const area = calculatePolygonArea(plan.boundary?.points || []);
  const pathStones = visible(plan.pathStones);
  const parts = [];

  parts.push(createPanelHeading(x, 95, 'Legend'));
  const legend = [
    ['#168aad', 'Sprinkler / zone color', 'circle'],
    ['#fff', 'Coverage sector', 'coverage'],
    ['#0f766e', 'Pipe route', 'line'],
    ['#334155', 'B# property edge / dimension', 'boundary']
  ];
  legend.forEach(([color, label, kind], index) => {
    const y = 126 + index * 25;
    if (kind === 'line') {
      parts.push(`<line x1="${x}" y1="${y - 4}" x2="${x + 28}" y2="${y - 4}" class="pipe"/>`);
    } else if (kind === 'boundary') {
      parts.push(`<line x1="${x}" y1="${y - 4}" x2="${x + 28}" y2="${y - 4}" class="property-line"/>`);
    } else if (kind === 'coverage') {
      parts.push(`<rect x="${x}" y="${y - 13}" width="28" height="14" fill="${color}" stroke="#168aad" opacity=".3"/>`);
    } else {
      parts.push(`<circle cx="${x + 14}" cy="${y - 6}" r="6" fill="${color}" stroke="#168aad" stroke-width="2"/>`);
    }
    parts.push(createText(x + 40, y, label, 'sidebar-copy'));
  });

  parts.push(createPanelHeading(x, 270, 'Plan summary'));
  const summaryRows = [
    `Property area: ${Math.round(area).toLocaleString()} sq ft`,
    `Sprinkler heads: ${heads.length}`,
    `Connected pipe: ${formatFeet(pipeFeet)}`,
    `Configured flow: ${flow.toFixed(1)} gpm`,
    `Grid interval: ${formatFeet(plan.property?.grid || 4)}`
  ];
  if (pathStones.length) {
    summaryRows.push(`Path stones: ${pathStones.length} · dimensions shown inside`);
  }
  summaryRows.forEach((text, index) => parts.push(createText(x, 302 + index * 22, text, 'sidebar-copy')));

  parts.push(createPanelHeading(x, 430, 'Hydraulic zones'));
  const zoneRowsToShow = zoneRows.slice(0, 6);
  if (!zoneRowsToShow.length) {
    parts.push(createText(x, 462, 'No valve zones assigned.', 'sidebar-muted'));
  }
  zoneRowsToShow.forEach((row, index) => {
    const y = 460 + index * 23;
    parts.push(`<circle cx="${x + 6}" cy="${y - 5}" r="5" fill="${row.color}"/>`);
    const capacity = row.maximum == null ? '' : ` / ${row.maximum.toFixed(1)}`;
    const cycleVolume = Math.round(row.flow * (row.runTime || 15));
    parts.push(createText(x + 18, y, `${row.label}: ${row.heads} heads · ${row.flow.toFixed(1)}${capacity} gpm · ${cycleVolume} gal/cycle`, 'sidebar-copy'));
  });
  if (zoneRows.length > zoneRowsToShow.length) {
    parts.push(createText(x, 460 + zoneRowsToShow.length * 23, `+ ${zoneRows.length - zoneRowsToShow.length} additional zones`, 'sidebar-muted'));
  }

  parts.push(createPanelHeading(x, 615, 'Head placement schedule'));
  parts.push(createText(x, 644, 'ID', 'table-head'));
  parts.push(createText(x + 40, 644, 'TYPE / ZONE / FLOW', 'table-head'));
  parts.push(createText(x + 210, 644, 'BORDER OFFSETS', 'table-head'));
  parts.push(createText(x, 662, 'Each head uses its two nearest nonparallel B# edges.', 'schedule-note'));
  heads.slice(0, 7).forEach((head, index) => {
    const catalog = getSprinklerHeadCatalogItem(head.headType);
    const zone = head.zone ? `Z${head.zone}` : 'UN';
    const y = 684 + index * 23;
    const offsets = getHeadBorderOffsets(plan.boundary?.points, head);
    parts.push(createText(x, y, `H${index + 1}`, 'sidebar-copy'));
    parts.push(createText(x + 40, y, `${catalog.name} · ${zone} · ${formatFlow(head)}`, 'sidebar-copy'));
    parts.push(createText(x + 210, y, formatBorderOffsets(offsets), 'schedule-copy'));
  });
  if (heads.length > 7) {
    parts.push(createText(x, 684 + 7 * 23, `+ ${heads.length - 7} additional heads have border offsets on plan`, 'sidebar-muted'));
  }

  return parts.join('');
}

function createTitleBlock(plan, title, exportedAt, scale) {
  const x = sheet.title.x;
  const y = sheet.title.y;
  const heads = visible(plan.sprinklers);
  const pipeFeet = calculatePipeLength([...heads, ...visible(plan.valves)], visible(plan.pipes));
  const valves = visible(plan.valves);
  const zoneCount = valves.reduce((total, valveBox) => total + finite(valveBox.zoneCount), 0);
  const date = exportedAt.toISOString().slice(0, 10);
  const parts = [
    `<rect x="${x}" y="${y}" width="${sheet.title.width}" height="${sheet.title.height}" class="title-block"/>`,
    `<line x1="${x + 870}" y1="${y}" x2="${x + 870}" y2="${y + sheet.title.height}" class="title-line"/>`,
    `<line x1="${x + 1215}" y1="${y}" x2="${x + 1215}" y2="${y + sheet.title.height}" class="title-line"/>`,
    createText(x + 24, y + 35, 'SPRINKLER INSTALLATION PLAN', 'sheet-kicker'),
    createText(x + 24, y + 75, title, 'sheet-title'),
    createText(x + 24, y + 105, 'FIELD PLANNING AID · VERIFY SITE CONDITIONS BEFORE CONSTRUCTION', 'sheet-subtitle'),
    createText(x + 24, y + 132, `Materials: ${Math.ceil(pipeFeet / 10) * 10} ft PVC allowance · ${heads.length} heads · ${valves.length} valve boxes · ${zoneCount} configured zones`, 'title-copy'),
    createText(x + 895, y + 29, 'SCALE', 'table-head'),
    createText(x + 895, y + 53, getScaleLabel(scale.feetPerInch), 'title-copy'),
    createText(x + 895, y + 82, 'PRINT', 'table-head'),
    createText(x + 895, y + 106, '11 × 17 in landscape at 100%', 'title-copy'),
    createText(x + 895, y + 131, 'Verify the scale bar after printing.', 'title-copy'),
    createText(x + 1240, y + 29, 'SHEET', 'table-head'),
    createText(x + 1240, y + 65, 'IR-1', 'sheet-number'),
    createText(x + 1395, y + 29, 'EXPORTED', 'table-head'),
    createText(x + 1395, y + 54, date, 'title-copy'),
    createText(x + 1395, y + 83, 'UNITS', 'table-head'),
    createText(x + 1395, y + 108, 'Feet', 'title-copy'),
    createText(x + 1395, y + 133, 'Head offsets use B# edges', 'title-copy')
  ];
  return parts.join('');
}

function createFieldNotes() {
  return [
    `<rect x="780" y="70" width="320" height="94" class="note-box"/>`,
    createText(798, 94, 'FIELD VERIFICATION REQUIRED', 'note-title'),
    createText(798, 117, 'Confirm dimensions, water pressure, utilities,', 'note-copy'),
    createText(798, 137, 'codes, pipe sizing, and manufacturer data.', 'note-copy'),
    createText(798, 157, 'Call utility-locate services before digging.', 'note-copy')
  ].join('');
}

export function createBlueprintSvg(plan, options = {}) {
  const bounds = getPlanBounds(plan);
  const scale = chooseBlueprintScale(bounds);
  const map = makeWorldMapper(bounds, scale);
  const title = options.title || 'Sprinkler Plan';
  const exportedAt = options.exportedAt instanceof Date ? options.exportedAt : new Date();
  const grid = createGrid(plan, bounds, map);
  const coverage = createCoverage(plan, map, scale);
  const boundary = createBoundary(plan, map);
  const lawnAreas = createRectangles(plan.lawnAreas, 'lawn', map, scale);
  const patios = createRectangles(plan.patios, 'patio', map, scale);
  const pathStones = createRectangles(plan.pathStones, 'path', map, scale);
  const houses = createRectangles(plan.houses, 'house', map, scale);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="17in" height="11in" viewBox="0 0 ${sheet.width} ${sheet.height}" role="img" aria-labelledby="blueprint-title blueprint-description">
  <title id="blueprint-title">${escapeXml(title)} sprinkler installation plan</title>
  <desc id="blueprint-description">Dimensioned ledger-size sprinkler field plan with keyed boundary measurements, sprinkler-to-border offsets, pipe lengths, zones, materials, scale bar, and verification notes.</desc>
  <defs>
    <clipPath id="drawing-clip"><rect x="${sheet.drawing.x}" y="${sheet.drawing.y}" width="${sheet.drawing.width}" height="${sheet.drawing.height}"/></clipPath>
    <marker id="dimension-arrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="M 8 1 L 0 4 L 8 7" fill="none" stroke="#0f2742" stroke-width="1.2"/></marker>
    <marker id="aim-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 Z" fill="#0f2742"/></marker>
    <pattern id="house-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="10" stroke="#64748b" stroke-width="2"/></pattern>
  </defs>
  <style>
    text { font-family: "Roboto Condensed", "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif; font-stretch: condensed; fill: #0f2742; }
    .sheet-border, .panel-border, .title-block { fill: #fff; stroke: #0f2742; stroke-width: 2; }
    .panel-border { fill: #fbfdff; }
    .grid-line { stroke: #cbd5e1; stroke-width: .7; stroke-dasharray: 2 5; }
    .coverage { opacity: .13; stroke: currentColor; stroke-width: 1.4; }
    .property-boundary, .property-line { fill: none; stroke: #0f2742; stroke-width: 3; }
    .extension { stroke: #64748b; stroke-width: 1; stroke-dasharray: 4 4; }
    .dimension { stroke: #0f2742; stroke-width: 1.25; }
    .dimension-label, .object-label, .path-dimension, .pipe-label, .head-label, .small-label { paint-order: stroke; stroke: #fff; stroke-linejoin: round; }
    .dimension-label { font-size: 15px; font-weight: 800; stroke-width: 5px; }
    .object-label { font-size: 13px; font-weight: 750; stroke-width: 4px; }
    .path-dimension { font-weight: 900; stroke-width: 2.5px; }
    .small-label { font-size: 12px; font-weight: 700; stroke-width: 4px; }
    .head-label { font-size: 13px; font-weight: 900; stroke-width: 4px; }
    .pipe-label { font-size: 12px; font-weight: 800; stroke-width: 4px; }
    .plan-lawn { fill: #dcfce7; fill-opacity: .55; stroke: #15803d; stroke-width: 1.4; stroke-dasharray: 7 4; }
    .plan-patio { fill: #f5f0e8; stroke: #8b6f47; stroke-width: 1.8; }
    .plan-house { fill: url(#house-hatch); stroke: #334155; stroke-width: 3; }
    .plan-path { fill: #fff7ed; stroke: #a16207; stroke-width: 1.2; }
    .pipe { fill: none; stroke: #0f766e; stroke-width: 4; stroke-linecap: round; stroke-dasharray: 10 4; }
    .head { stroke-width: 3; }
    .head-aim { stroke-width: 2.2; }
    .valve-box { fill: #dcfce7; stroke: #166534; stroke-width: 2; }
    .tree { fill: #ecfdf5; stroke: #15803d; stroke-width: 2; }
    .tree-line { stroke: #15803d; stroke-width: 1.5; }
    .north-label { font-size: 21px; font-weight: 900; }
    .north-arrow { fill: #0f2742; }
    .scale-bar { stroke: #0f2742; stroke-width: 3; }
    .scale-copy { font-size: 11px; font-weight: 700; }
    .hairline { stroke: #94a3b8; stroke-width: 1; }
    .section-title, .sheet-kicker, .table-head, .note-title { font-family: "Barlow Condensed", "Roboto Condensed", "Arial Narrow", sans-serif; font-weight: 900; letter-spacing: 1.2px; }
    .section-title { font-size: 13px; }
    .sidebar-copy { font-size: 12px; font-weight: 650; }
    .sidebar-muted { font-size: 12px; fill: #64748b; font-style: italic; }
    .schedule-note { font-size: 10px; fill: #64748b; }
    .schedule-copy { font-size: 10.5px; font-weight: 700; }
    .table-head { font-size: 10px; fill: #475569; }
    .title-line { stroke: #0f2742; stroke-width: 1.4; }
    .sheet-kicker { font-size: 13px; fill: #0f766e; }
    .sheet-title { font-family: "Barlow Condensed", "Roboto Condensed", "Arial Narrow", sans-serif; font-size: 28px; font-weight: 900; letter-spacing: .35px; }
    .sheet-subtitle { font-size: 11px; font-weight: 850; letter-spacing: .6px; }
    .title-copy { font-size: 12px; font-weight: 650; }
    .sheet-number { font-size: 32px; font-weight: 900; }
    .note-box { fill: #fff7ed; stroke: #c2410c; stroke-width: 1.5; }
    .note-title { font-size: 11px; fill: #9a3412; }
    .note-copy { font-size: 11px; font-weight: 650; fill: #7c2d12; }
  </style>
  <rect x="25" y="25" width="1650" height="1050" class="sheet-border"/>
  <rect x="${sheet.drawing.x}" y="${sheet.drawing.y}" width="${sheet.drawing.width}" height="${sheet.drawing.height}" class="panel-border"/>
  <rect x="${sheet.sidebar.x}" y="${sheet.sidebar.y}" width="${sheet.sidebar.width}" height="${sheet.sidebar.height}" class="panel-border"/>
  <g clip-path="url(#drawing-clip)">
    ${grid}
    ${coverage}
    ${lawnAreas}
    ${patios}
    ${pathStones}
    ${houses}
    ${boundary}
    ${createPipes(plan, map)}
    ${createValveBoxes(plan, map)}
    ${createTrees(plan, map)}
    ${createSprinklers(plan, map)}
    ${createBoundaryDimensions(plan, map, scale)}
    ${createScaleBar(scale)}
    ${createNorthArrow()}
    ${createFieldNotes()}
  </g>
  ${createSidebar(plan)}
  ${createTitleBlock(plan, title, exportedAt, scale)}
</svg>`;
}

export function makeBlueprintFilename(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.valueOf()) ? date : new Date();
  return `sprinkle-flow-blueprint-${safeDate.toISOString().slice(0, 10)}.svg`;
}
