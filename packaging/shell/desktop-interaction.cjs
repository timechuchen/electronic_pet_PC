'use strict';

const MAX_MASK_SIDE = 192;
const POLL_MS = 16;
const inside = (x, y, rect) => x >= rect.x && y >= rect.y &&
  x < rect.x + rect.width && y < rect.y + rect.height;
const validSize = (size, max) => Number.isInteger(size) && size > 0 && size <= max;

function hitTest(point, bounds, regions, mask) {
  if (!inside(point.x, point.y, bounds)) return false;
  const u = (point.x - bounds.x) / bounds.width;
  const v = (point.y - bounds.y) / bounds.height;
  if (regions && regions.rects.some(rect => inside(u * regions.width, v * regions.height, rect))) return true;
  if (!mask) return false;
  const i = Math.floor(v * mask.height) * mask.width + Math.floor(u * mask.width);
  return !!(mask.bits[i >> 3] & (1 << (i & 7)));
}

function dragPosition(origin, start, cursor, areas) {
  // Keep the grabbed point in the work area. At a shared edge, allow the
  // window to straddle both displays without snapping to either one.
  const area = areas.find(rect => inside(cursor.x, cursor.y, rect)) ??
    areas.reduce((closest, rect) => {
      const distance = a => Math.hypot(
        Math.max(a.x - cursor.x, 0, cursor.x - a.x - a.width + 1),
        Math.max(a.y - cursor.y, 0, cursor.y - a.y - a.height + 1));
      return distance(rect) < distance(closest) ? rect : closest;
    }, areas[0]);
  const x = origin.x + cursor.x - start.x;
  const y = origin.y + cursor.y - start.y;
  if (!area) return { x, y };
  let left = area.x, right = area.x + area.width;
  let top = area.y, bottom = area.y + area.height;
  for (const adjacent of areas) {
    if (cursor.y >= adjacent.y && cursor.y < adjacent.y + adjacent.height) {
      if (adjacent.x + adjacent.width === area.x) left = adjacent.x;
      if (adjacent.x === area.x + area.width) right = adjacent.x + adjacent.width;
    }
    if (cursor.x >= adjacent.x && cursor.x < adjacent.x + adjacent.width) {
      if (adjacent.y + adjacent.height === area.y) top = adjacent.y;
      if (adjacent.y === area.y + area.height) bottom = adjacent.y + adjacent.height;
    }
  }
  const clamp = (value, min, max) => Math.max(min, Math.min(Math.max(min, max), value));
  return {
    x: clamp(x, left, right - origin.width),
    y: clamp(y, top, bottom - origin.height),
  };
}

class DesktopInteraction {
  constructor(window, screen, save, onDragChange) {
    this.window = window;
    this.screen = screen;
    this.save = save;
    this.onDragChange = onDragChange;
    this.window.setIgnoreMouseEvents(true);
    this.ignoring = true;
    this.hovered = false;
  }

  setRegions(regions) {
    if (!validSize(regions?.width, 32768) || !validSize(regions.height, 32768) ||
        !Array.isArray(regions.rects) || regions.rects.length > 16 ||
        !regions.rects.every(rect => rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
          rect.width > 0 && rect.height > 0)) return;
    this.regions = regions;
    this.refresh();
  }

  setMask(mask) {
    if (mask === null) {
      this.mask = null;
      this.refresh();
      return;
    }
    if (!validSize(mask?.width, MAX_MASK_SIDE) || !validSize(mask.height, MAX_MASK_SIDE) ||
        !(mask.bits instanceof Uint8Array) || mask.bits.length !== Math.ceil(mask.width * mask.height / 8)) return;
    this.mask = mask;
    this.refresh();
  }

  setClickThrough(enabled) {
    this.window.clickThrough = enabled;
    if (enabled) this.cancelGesture();
    this.refresh();
  }

  setPressed(pressed) {
    if (!this.window.clickThrough) this.pressed = pressed;
    this.refresh();
  }

  setMenu(open) {
    this.menuOpen = open;
    this.refresh();
  }

  hit(cursor) {
    return !this.window.clickThrough && hitTest(cursor, this.window.getContentBounds(), this.regions, this.mask);
  }

  refresh(cursor) {
    if (this.window.isDestroyed()) return;
    const active = this.window.isVisible() && !this.window.isMinimized();
    if (active && !this.timer) this.timer = setInterval(() => this.tick(), POLL_MS);
    if (!active && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.cancelGesture();
    }
    const hovered = active && !this.window.clickThrough &&
      !!(this.gesture || this.pressed || this.menuOpen || this.hit(cursor ?? this.screen.getCursorScreenPoint()));
    if (this.ignoring === hovered) {
      this.ignoring = !hovered;
      this.window.setIgnoreMouseEvents(this.ignoring);
    }
    if (this.hovered !== hovered) {
      this.hovered = hovered;
      if (!this.window.webContents.isCrashed()) this.window.webContents.send('pet-hover', hovered);
    }
  }

  startGesture(kind) {
    if (this.gesture || this.window.clickThrough) return;
    const start = this.screen.getCursorScreenPoint();
    this.gesture = { kind, origin: this.window.getBounds(), start, lastCursor:start };
    this.onDragChange();
    this.refresh(start);
  }

  tick() {
    if (this.window.isDestroyed()) return this.dispose();
    const cursor = this.screen.getCursorScreenPoint();
    if (this.gesture) this.moveGesture(cursor);
    this.refresh(cursor);
  }

  moveGesture(cursor) {
    const gesture = this.gesture;
    const { kind, origin, start, lastCursor } = gesture;
    if (cursor.x === lastCursor.x && cursor.y === lastCursor.y) return;
    gesture.lastCursor = cursor;
    const current = this.window.getBounds();
    if (kind === 'resize') {
      const { workArea } = this.screen.getDisplayMatching(origin);
      const [minWidth, minHeight] = this.window.getMinimumSize();
      const width = Math.max(minWidth, Math.min(origin.width + cursor.x - start.x, workArea.x + workArea.width - origin.x));
      const height = Math.max(minHeight, Math.min(origin.height + cursor.y - start.y, workArea.y + workArea.height - origin.y));
      if (width !== current.width || height !== current.height) this.window.setSize(width, height);
    } else {
      const { x, y } = dragPosition(origin, start, cursor, this.screen.getAllDisplays().map(display => display.workArea));
      if (x === gesture.requested?.x && y === gesture.requested.y) return;
      // The OS can constrain the requested position further (e.g. macOS's
      // menu bar). Do not keep asking for the same unachievable position.
      gesture.requested = { x, y };
      if (x !== current.x || y !== current.y) this.window.setPosition(x, y);
    }
  }

  endGesture(commit) {
    if (!this.gesture) return;
    if (commit) this.moveGesture(this.screen.getCursorScreenPoint());
    this.gesture = null;
    this.save();
    this.onDragChange();
    this.refresh();
  }

  cancelGesture() {
    this.pressed = false;
    if (!this.gesture) return;
    this.gesture = null;
    this.save();
    this.onDragChange();
  }

  reset() {
    this.cancelGesture();
    this.mask = this.regions = null;
    this.refresh();
  }

  dispose() {
    clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = { DesktopInteraction, dragPosition, hitTest };
