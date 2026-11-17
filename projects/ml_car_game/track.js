const CORNER_STEPS = 6;

function lerp(a, b, fraction) {
  return a + (b - a) * fraction;
}

function pointBetween(a, b, fraction) {
  return { x: lerp(a.x, b.x, fraction), y: lerp(a.y, b.y, fraction) };
}

function nextIndex(index, length) {
  return (index + 1) % length;
}

function tracePolygon(context, points) {
  context.moveTo(points[0].x, points[0].y);
  for (const { x, y } of points.slice(1)) context.lineTo(x, y);
  context.closePath();
}

function containsPoint(polygon, x, y) {
  let inside = false;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[nextIndex(i, polygon.length)];
    if ((a.y > y) !== (b.y > y) && x < lerp(a.x, b.x, (y - a.y) / (b.y - a.y))) {
      inside = !inside;
    }
  }
  return inside;
}

function touchesEdge(polygon, x, y, radiusSquared) {
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[nextIndex(i, polygon.length)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const projection = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy);
    const fraction = Math.max(0, Math.min(1, projection));
    const offsetX = x - lerp(a.x, b.x, fraction);
    const offsetY = y - lerp(a.y, b.y, fraction);
    if (offsetX * offsetX + offsetY * offsetY <= radiusSquared) return true;
  }
  return false;
}

function checkpointSide(checkpoint, x, y) {
  return checkpoint.ux * (y - checkpoint.inner.y)
    - checkpoint.uy * (x - checkpoint.inner.x);
}

function generateLane(size, difficulty) {
  const left = size * lerp(0.10, 0.15, Math.random());
  const top = size * lerp(0.10, 0.15, Math.random());
  const right = size * lerp(0.85, 0.90, Math.random());
  const bottom = size * lerp(0.85, 0.90, Math.random());
  const topCut = size * lerp(0.20, 0.27, Math.random());
  const bottomCut = size * lerp(0.20, 0.27, Math.random());

  // Cut two opposite corners from a rectangle to add left and right turns.
  let corners = [
    { x: left, y: top },
    { x: right - topCut, y: top },
    { x: right - topCut, y: top + topCut },
    { x: right, y: top + topCut },
    { x: right, y: bottom },
    { x: left + bottomCut, y: bottom },
    { x: left + bottomCut, y: bottom - bottomCut },
    { x: left, y: bottom - bottomCut },
  ];
  const quarterTurns = Math.floor(Math.random() * 4);
  for (let i = 0; i < quarterTurns; i++) {
    corners = corners.map(({ x, y }) => ({ x: size - y, y: x }));
  }

  const halfWidth = size * 0.06;
  const radius = size * lerp(0.093, 0.064, difficulty);
  const centerline = [];
  const innerWall = [];
  const outerWall = [];
  const straights = [];

  function addCrossSection(x, y, nx, ny) {
    centerline.push({ x, y });
    innerWall.push({ x: x + nx * halfWidth, y: y + ny * halfWidth });
    outerWall.push({ x: x - nx * halfWidth, y: y - ny * halfWidth });
  }

  // Keep index 0 on a long straight so spawn coordinates and heading line up.
  const start = pointBetween(corners[0], corners[1], 0.5);
  const startDx = Math.sign(corners[1].x - corners[0].x);
  const startDy = Math.sign(corners[1].y - corners[0].y);
  addCrossSection(start.x, start.y, -startDy, startDx);

  for (let step = 1; step <= corners.length; step++) {
    const previous = corners[step - 1];
    const corner = corners[step % corners.length];
    const next = corners[nextIndex(step % corners.length, corners.length)];
    const inX = Math.sign(corner.x - previous.x);
    const inY = Math.sign(corner.y - previous.y);
    const outX = Math.sign(next.x - corner.x);
    const outY = Math.sign(next.y - corner.y);
    const turn = inX * outY - inY * outX;
    const cx = corner.x - inX * radius + outX * radius;
    const cy = corner.y - inY * radius + outY * radius;

    const from = centerline.length - 1;
    const to = centerline.length;
    if (from > 0) straights.push({ from, to });

    for (let sample = 0; sample <= CORNER_STEPS; sample++) {
      const angle = Math.PI / 2 * sample / CORNER_STEPS;
      const radialX = inX * Math.sin(angle) - outX * Math.cos(angle);
      const radialY = inY * Math.sin(angle) - outY * Math.cos(angle);
      addCrossSection(
        cx + radialX * radius,
        cy + radialY * radius,
        -turn * radialX,
        -turn * radialY,
      );
    }
  }
  return { centerline, innerWall, outerWall, straights };
}

function generateObstacles(innerWall, outerWall, straights, size, difficulty) {
  // Space spikes along the straights and leave turns and the starting straight clear.
  const available = [];
  for (const { from, to } of straights) {
    const dx = innerWall[to].x - innerWall[from].x;
    const dy = innerWall[to].y - innerWall[from].y;
    const length = Math.hypot(dx, dy);
    const count = Math.floor(length / (size * 0.08));
    for (let slot = 0; slot < count; slot++) {
      available.push({ from, to, fraction: (slot + 0.5) / count, halfBase: size * 0.013 / length });
    }
  }

  const count = Math.round(difficulty * available.length);
  const obstacles = [];
  for (let i = 0; i < count; i++) {
    const choice = i + Math.floor(Math.random() * (available.length - i));
    [available[i], available[choice]] = [available[choice], available[i]];
    const { from, to, fraction, halfBase } = available[i];
    const [wall, opposite] = Math.random() < 0.5
      ? [innerWall, outerWall]
      : [outerWall, innerWall];
    const base = pointBetween(wall[from], wall[to], fraction);
    const across = pointBetween(opposite[from], opposite[to], fraction);
    obstacles.push([
      pointBetween(wall[from], wall[to], fraction - halfBase),
      pointBetween(wall[from], wall[to], fraction + halfBase),
      pointBetween(base, across, lerp(0.23, 0.36, Math.random())),
    ]);
  }
  return obstacles;
}

/** A closed track in a square Canvas coordinate space. Heading is in radians. */
export class Track {
  /** `size` is the side length. Both difficulty settings range from 0 to 1. */
  constructor({ size = 600, turn_difficulty = 0.4, obstacle_difficulty = 0.2 } = {}) {
    if (!Number.isFinite(size) || size <= 0) {
      throw new RangeError("size must be a positive finite number");
    }
    for (const [name, value] of Object.entries({ turn_difficulty, obstacle_difficulty })) {
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new RangeError(`${name} must be between 0 and 1`);
      }
    }

    this.size = size;
    const { centerline, innerWall, outerWall, straights } = generateLane(size, turn_difficulty);
    this.centerline = centerline;
    this.innerWall = innerWall;
    this.outerWall = outerWall;
    this.obstacles = generateObstacles(innerWall, outerWall, straights, size, obstacle_difficulty);

    const [start, next] = centerline;
    this.start = { ...start, heading: Math.atan2(next.y - start.y, next.x - start.x) };

    let distance = 0;
    this.checkpoints = [...centerline, start].map((point, index) => {
      if (index > 0) {
        const previous = centerline[index - 1];
        distance += Math.hypot(point.x - previous.x, point.y - previous.y);
      }
      const wallIndex = index % centerline.length;
      const inner = innerWall[wallIndex];
      const outer = outerWall[wallIndex];
      const dx = outer.x - inner.x;
      const dy = outer.y - inner.y;
      const width = Math.hypot(dx, dy);
      return { inner, outer, ux: dx / width, uy: dy / width, width, distance };
    });
    this.lapLength = distance;
  }

  /** Credit gates crossed in order, plus partial distance inside the current section. */
  measureProgress(nextCheckpoint, fromX, fromY, x, y) {
    let lastCrossing = -1;
    while (nextCheckpoint < this.checkpoints.length) {
      const gate = this.checkpoints[nextCheckpoint];
      const before = checkpointSide(gate, fromX, fromY);
      const after = checkpointSide(gate, x, y);
      if (before > 0 || after < 0 || after <= before) break;

      const crossing = -before / (after - before);
      const crossX = lerp(fromX, x, crossing) - gate.inner.x;
      const crossY = lerp(fromY, y, crossing) - gate.inner.y;
      const across = crossX * gate.ux + crossY * gate.uy;
      if (crossing <= lastCrossing || across < 0 || across > gate.width) break;

      lastCrossing = crossing;
      nextCheckpoint++;
    }

    const entry = this.checkpoints[nextCheckpoint - 1];
    const exit = this.checkpoints[nextCheckpoint];
    let distance = entry.distance;
    if (exit && containsPoint([entry.inner, entry.outer, exit.outer, exit.inner], x, y)) {
      const fromEntry = Math.max(0, checkpointSide(entry, x, y));
      const toExit = Math.max(0, -checkpointSide(exit, x, y));
      if (fromEntry + toExit > 0) {
        distance = lerp(distance, exit.distance, fromEntry / (fromEntry + toExit));
      }
    }
    return { nextCheckpoint, fraction: distance / this.lapLength };
  }

  /** Find a point ahead of the car on the current section of the centerline. */
  lookAhead(nextCheckpoint, x, y, distance) {
    const points = this.centerline;
    let index = nextCheckpoint - 1;
    let from = points[index];
    let to = points[nextIndex(index, points.length)];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const fraction = Math.max(0, Math.min(1,
      ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy),
    ));
    distance = Math.min(distance, this.lapLength) + fraction * Math.hypot(dx, dy);
    for (;;) {
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (distance <= length) return pointBetween(from, to, distance / length);
      distance -= length;
      index = nextIndex(index, points.length);
      from = to;
      to = points[nextIndex(index, points.length)];
    }
  }

  /** Get a point across the starting line, defaulting to a random spawn in the middle half. */
  get_start_coords(fraction = lerp(0.25, 0.75, Math.random())) {
    return pointBetween(this.innerWall[0], this.outerWall[0], fraction);
  }

  /** Paint the track before drawing the cars. */
  draw(context) {
    context.save();
    context.fillStyle = "white";
    context.fillRect(0, 0, this.size, this.size);
    context.fillStyle = "black";
    context.beginPath();
    tracePolygon(context, this.outerWall);
    tracePolygon(context, this.innerWall);
    context.fill("evenodd");

    if (this.obstacles.length > 0) {
      context.fillStyle = "white";
      context.beginPath();
      for (const spike of this.obstacles) tracePolygon(context, spike);
      context.fill();
    }
    context.restore();
  }

  /** Check a point or a circular car footprint against both walls and all spikes. */
  collides(x, y, radius = 0) {
    const radiusSquared = radius * radius;
    return !containsPoint(this.outerWall, x, y)
      || containsPoint(this.innerWall, x, y)
      || touchesEdge(this.outerWall, x, y, radiusSquared)
      || touchesEdge(this.innerWall, x, y, radiusSquared)
      || this.obstacles.some(spike => containsPoint(spike, x, y)
        || touchesEdge(spike, x, y, radiusSquared));
  }
}
