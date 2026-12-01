'use strict';

const DEPTH_SCALE = 0.55;
const TURN_SECONDS = 0.55;
const RAMP_SECONDS = 1.05;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const between = (min, max) => min + Math.random() * (max - min);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function nextWaypoint(from, previous, area, reach, minDistance) {
  const { left, top, right, bottom } = area;
  const minX = clamp(from.x - reach, left, right);
  const maxX = clamp(from.x + reach, left, right);
  const minY = clamp(from.y - reach, top, bottom);
  const maxY = clamp(from.y + reach, top, bottom);
  const incoming = previous && Math.atan2(from.x - previous.x, from.y - previous.y);
  let best = null;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 36; attempt++) {
    const point = { x: between(minX, maxX), y: between(minY, maxY) };
    const dx = point.x - from.x;
    const dy = point.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length < minDistance * 0.45) continue;
    const alignment = previous ? Math.cos(Math.atan2(dx, dy) - incoming) : 0;
    if (length >= minDistance && length <= reach && alignment > -0.35) return point;
    const score = alignment + 0.25 * Math.min(length / minDistance, 1);
    if (score > bestScore) {
      best = point;
      bestScore = score;
    }
  }
  return best;
}

function planWalk(bounds, area) {
  const { x, y, width, height } = bounds;
  // Measure the route on the character's floor plane, then project depth back to screen Y.
  const room = {
    left: area.x, top: area.y / DEPTH_SCALE,
    right: area.x + Math.max(0, area.width - width),
    bottom: (area.y + Math.max(0, area.height - height)) / DEPTH_SCALE,
  };
  const roomWidth = room.right - room.left;
  const roomDepth = room.bottom - room.top;
  const diagonal = Math.hypot(roomWidth, roomDepth);
  if (diagonal < 24) return null;

  const size = Math.min(height, width / 0.83) / 470;
  const speed = between(44, 57) * size;
  const reach = 390 * size;
  const shortSide = Math.min(roomWidth, roomDepth);
  const canTurn = shortSide >= 85 * size;
  const minDistance = canTurn
    ? Math.min(145 * size, shortSide * 0.72)
    : Math.min(145 * size, diagonal * 0.38);
  const wantedDistance = speed * (between(15, 24) - RAMP_SECONDS);
  const origin = { x, y: y / DEPTH_SCALE, distance: 0 };
  const route = [origin];
  let distance = 0;
  function append(point) {
    const last = route.at(-1);
    const length = Math.hypot(point.x - last.x, point.y - last.y);
    if (length < 0.01) return;
    distance += length;
    route.push({ ...point, distance });
  }

  let previous = origin;
  let current = nextWaypoint(previous, null, room, reach, minDistance);
  if (!current) return null;
  if (!canTurn) {
    append(current);
  } else {
    append(midpoint(previous, current));
    // Round each waypoint with a quadratic curve. The midpoints share the same
    // direction on both sides, so the pet can turn without stopping its gait.
    for (let turn = 0; distance < wantedDistance && turn < 32; turn++) {
      const next = nextWaypoint(current, previous, room, reach, minDistance);
      if (!next) {
        append(current);
        break;
      }
      const start = midpoint(previous, current);
      const end = midpoint(current, next);
      for (let sample = 1; sample <= 16; sample++) {
        const t = sample / 16;
        const a = (1 - t) ** 2;
        const b = 2 * t * (1 - t);
        const c = t ** 2;
        append({ x: a * start.x + b * current.x + c * end.x, y: a * start.y + b * current.y + c * end.y });
      }
      previous = current;
      current = next;
    }
  }
  distance = Math.min(distance, wantedDistance);
  const ramp = Math.min(RAMP_SECONDS, distance / speed);
  return { route, index: 0, distance, speed, stride: 68 * size, ramp, duration: distance / speed + ramp };
}

function sampleWalk(walk, elapsed) {
  const t = clamp(elapsed - TURN_SECONDS, 0, walk.duration);
  const remaining = walk.duration - t;
  const rampDistance = time => walk.speed * time * time / (2 * walk.ramp);
  let distance = walk.speed * (t - walk.ramp / 2);
  if (t < walk.ramp) distance = rampDistance(t);
  else if (remaining < walk.ramp) distance = walk.distance - rampDistance(remaining);
  while (walk.index + 2 < walk.route.length && walk.route[walk.index + 1].distance < distance) walk.index++;
  const a = walk.route[walk.index];
  const b = walk.route[walk.index + 1];
  const progress = clamp((distance - a.distance) / (b.distance - a.distance), 0, 1);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return {
    x: Math.round(a.x + dx * progress),
    y: Math.round((a.y + dy * progress) * DEPTH_SCALE),
    heading: Math.atan2(dx, dy),
    phase: distance / walk.stride,
    weight: clamp(Math.min(t, remaining) / walk.ramp, 0, 1),
    done: remaining === 0,
  };
}

class DesktopRoam {
  constructor(window, screen, isInteracting, isHovered) {
    this.window = window;
    this.screen = screen;
    this.isInteracting = isInteracting;
    this.isHovered = isHovered;
    this.enabled = false;
    this.idle = false;
    this.canStart = false;
    this.walk = null;
  }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.restart();
  }

  setIdle(idle, canStart) {
    this.canStart = canStart;
    if (this.idle === idle) return;
    this.idle = idle;
    this.restart();
  }

  publish(frame) {
    if (!this.window.isDestroyed() && !this.window.webContents.isCrashed()) {
      this.window.webContents.send('pet-roam-frame', frame);
    }
  }

  ready() {
    return this.enabled && this.idle && !this.window.isDestroyed() &&
      this.window.isVisible() && !this.window.isMinimized();
  }

  restart(delay = between(2400, 4500)) {
    clearTimeout(this.timer);
    if (this.walk) {
      this.walk = null;
      this.publish(null);
    }
    if (this.ready()) this.schedule(delay);
  }

  schedule(delay) {
    this.timer = setTimeout(() => this.tick(), delay);
  }

  tick() {
    if (!this.ready()) return this.restart();
    const bounds = this.window.getBounds();
    const cursor = this.screen.getCursorScreenPoint();
    if (this.isInteracting() || this.isHovered(cursor)) {
      if (this.walk) return this.restart();
      return this.schedule(750);
    }
    if (!this.walk) {
      if (!this.canStart) return this.schedule(120);
      const area = this.screen.getDisplayMatching(bounds).workArea;
      this.walk = planWalk(bounds, area);
      if (!this.walk) return this.schedule(between(7000, 14000));
      this.elapsed = 0;
      this.lastFrame = performance.now();
    }

    const now = performance.now();
    this.elapsed += Math.min((now - this.lastFrame) / 1000, 0.075);
    this.lastFrame = now;
    const { x, y, heading, phase, weight, done } = sampleWalk(this.walk, this.elapsed);
    if (x !== bounds.x || y !== bounds.y) this.window.setPosition(x, y);
    if (done) return this.restart(between(7000, 14000));
    this.publish({ heading, phase, weight });
    this.schedule(24);
  }
}

module.exports = { DesktopRoam };
