export function normalizeAngle(value) {
  const angle = Number(value);
  if (!Number.isFinite(angle)) return 0;
  return ((angle % 360) + 360) % 360;
}

/**
 * Total trench length over a set of pipe runs.
 *
 * `nodes` has to include the valves, not just the heads. A lateral leaving the
 * valve is pipe like any other, and resolving only heads silently scores every
 * one of those runs as zero — which understates the materials estimate by the
 * whole first leg of every zone.
 */
export function calculatePipeLength(nodes, pipes) {
  const byId = new Map((nodes || []).map((node) => [node.id, node]));

  return (pipes || []).reduce((sum, pipe) => {
    const from = byId.get(pipe.from);
    const to = byId.get(pipe.to);
    if (!from || !to) return sum;
    return sum + Math.hypot(from.x - to.x, from.z - to.z);
  }, 0);
}

export function calculatePolygonArea(points) {
  if (points.length < 3) return 0;

  return Math.abs(points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.z - next.x * point.z;
  }, 0)) / 2;
}

export function calculateCalibrationScale(knownDistance, start, end) {
  const feet = Number(knownDistance);
  if (!Number.isFinite(feet) || feet <= 0 || !start || !end) return null;
  const measuredDistance = Math.hypot(end.x - start.x, end.z - start.z);
  if (measuredDistance < 0.5) return null;
  return feet / measuredDistance;
}

export function findNearestSegment(points, point) {
  let nearest = null;

  points.forEach((start, index) => {
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const lengthSquared = dx * dx + dz * dz;
    const amount = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared));
    const projected = { x: start.x + dx * amount, z: start.z + dz * amount };
    const distance = Math.hypot(point.x - projected.x, point.z - projected.z);

    if (!nearest || distance < nearest.distance) {
      nearest = { index, distance, point: projected };
    }
  });

  return nearest;
}

/**
 * Whether a straight run between two points passes through a rotated rectangle.
 *
 * Used to keep suggested pipe out of the house and off patios. The test runs in
 * the rectangle's own frame, where it reduces to a segment against an
 * axis-aligned box.
 */
export function segmentIntersectsRotatedRectangle(start, end, rectangle) {
  const width = Number(rectangle?.width);
  const depth = Number(rectangle?.depth);
  if (!Number.isFinite(width) || !Number.isFinite(depth) || width <= 0 || depth <= 0) return false;

  const from = worldToLocal(start, rectangle);
  const to = worldToLocal(end, rectangle);
  const origins = [from.x, from.z];
  const deltas = [to.x - from.x, to.z - from.z];
  const minimums = [-width / 2, -depth / 2];
  const maximums = [width / 2, depth / 2];

  let enter = 0;
  let exit = 1;
  for (let axis = 0; axis < 2; axis += 1) {
    if (Math.abs(deltas[axis]) < 1e-12) {
      if (origins[axis] < minimums[axis] || origins[axis] > maximums[axis]) return false;
      continue;
    }
    let near = (minimums[axis] - origins[axis]) / deltas[axis];
    let far = (maximums[axis] - origins[axis]) / deltas[axis];
    if (near > far) [near, far] = [far, near];
    enter = Math.max(enter, near);
    exit = Math.min(exit, far);
    if (enter > exit) return false;
  }
  return true;
}

export function worldToLocal(point, object) {
  const radians = normalizeAngle(object.rotation || 0) * Math.PI / 180;
  const dx = point.x - object.x;
  const dz = point.z - object.z;
  return {
    x: Math.cos(radians) * dx + Math.sin(radians) * dz,
    z: -Math.sin(radians) * dx + Math.cos(radians) * dz
  };
}

export function localToWorld(point, object) {
  const radians = normalizeAngle(object.rotation || 0) * Math.PI / 180;
  return {
    x: object.x + Math.cos(radians) * point.x - Math.sin(radians) * point.z,
    z: object.z + Math.sin(radians) * point.x + Math.cos(radians) * point.z
  };
}
