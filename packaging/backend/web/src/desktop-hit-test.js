import { WebGLRenderTarget } from 'three';

const GAP = 8;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function positionToolbar(model, safe, width, height) {
  const maxX = safe.right - width, maxY = safe.bottom - height;
  if (!model) return {left:(safe.left + maxX) / 2, top:safe.top};
  const centerX = (model.left + model.right - width) / 2;
  const centerY = (model.top + model.bottom - height) / 2;
  const x = clamp(centerX, safe.left, maxX);
  const y = clamp(centerY, safe.top, maxY);
  if (model.top - GAP - height >= safe.top) return {left:x, top:Math.min(maxY, model.top - GAP - height)};
  if (model.bottom + GAP <= maxY) return {left:x, top:Math.max(safe.top, model.bottom + GAP)};
  if (model.right + GAP <= maxX) return {left:Math.max(safe.left, model.right + GAP), top:y};
  if (model.left - GAP - width >= safe.left) return {left:Math.min(maxX, model.left - GAP - width), top:y};
  return {left:x, top:safe.top};
}

function positionCarePanel(panel, toolbar, safe) {
  if (panel.hidden) return;
  const width = Math.min(304, safe.right - safe.left);
  const below = safe.bottom - toolbar.bottom - GAP;
  const above = toolbar.top - GAP - safe.top;
  panel.style.width = `${width}px`;
  panel.style.left = `${clamp(toolbar.left, safe.left, safe.right - width)}px`;
  const fitsBelow = below >= panel.scrollHeight + 2 || below >= above;
  const available = fitsBelow ? below : above;
  if (available < 44) {
    panel.style.top = `${safe.top}px`;
    panel.style.bottom = 'auto';
    panel.style.maxHeight = `${safe.bottom - safe.top}px`;
    return;
  }
  panel.style.top = fitsBelow ? `${toolbar.bottom + GAP}px` : 'auto';
  panel.style.bottom = fitsBelow ? 'auto' : `${innerHeight - toolbar.top + GAP}px`;
  panel.style.maxHeight = `${available}px`;
}

function overlap(a, b) {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

function positionMessage(element, model, safe, controls) {
  if (!element || element.hidden) return;
  // Fit a short preview beside the character when the window has a usable
  // side gutter. Smaller windows can keep a wider preview below the face.
  const sideSpace = model && Math.max(model.left - GAP - safe.left, safe.right - model.right - GAP);
  const maxWidth = sideSpace >= 100 ? Math.floor(sideSpace / 4) * 4 : safe.right - safe.left;
  element.style.setProperty('--message-max-width', `${maxWidth}px`);
  const {width,height} = element.getBoundingClientRect();
  if (!width || !height) return;
  const right = safe.right - width;
  const bottom = safe.bottom - height;
  const center = ((model?.left ?? safe.left) + (model?.right ?? safe.right) - width) / 2;
  const points = [];
  let face;
  if (model) {
    const head = model.top + (model.bottom - model.top) * .3;
    face = {...model, bottom:head};
    const level = Math.min(head, model.top + 24) - height / 3;
    points.push(
      [model.right + GAP, level],
      [model.left - GAP - width, level],
      [model.right + GAP, model.top + GAP],
      [model.left - GAP - width, model.top + GAP],
      [center, model.top - GAP - height],
      [center, model.bottom + GAP],
    );
  }
  points.push([center, bottom], [safe.left, bottom], [right, bottom]);
  for (const rect of controls) points.push([center, rect.top - GAP - height], [center, rect.bottom + GAP]);

  let best, bestScore = Infinity;
  for (const [x,y] of points) {
    const left = clamp(Math.round(x), safe.left, right);
    const top = clamp(Math.round(y), safe.top, bottom);
    const rect = {left,top,right:left+width,bottom:top+height};
    const score = controls.reduce((sum, item) => sum + overlap(rect, item) * 8, 0) +
      (model ? overlap(rect, model) + overlap(rect, face) * 4 : 0);
    if (score < bestScore) { best = rect; bestScore = score; }
    if (!score) break;
  }

  const tail = !model ? '' : best.left >= model.right ? 'left' : best.right <= model.left ? 'right' :
    best.bottom <= model.top ? 'down' : best.top >= model.bottom ? 'up' : '';
  element.style.left = `${best.left}px`;
  element.style.top = `${best.top}px`;
  element.dataset.tail = tail;
  element.classList.add('message-positioned');
}

export function installDesktopHitTargets(bridge) {
  document.body.classList.add('desktop-hit-test');
  const toolbar = document.getElementById('desktop-bar');
  const panel = document.getElementById('care-panel');
  const chatBubble = document.getElementById('ai-bubble');
  const careBubble = document.getElementById('care-bubble');
  const resizeGrip = document.getElementById('desktop-resize');
  let viewport = {left:0, top:0, right:1, bottom:1};
  let latestModel, anchor, toolbarHovered = false, chatHovered = false, position, lastRegions;

  const elements = [...document.querySelectorAll('#desktop-bar button,#desktop-resize,#care-panel,#ai-bubble,#retry')];
  let scheduled = false;
  function update() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const locked = toolbarHovered || chatHovered || !panel.hidden || document.body.classList.contains('desktop-moving');
      if (!locked || !anchor) anchor = latestModel;
      const safe = {
        left:Math.ceil(viewport.left * innerWidth) + GAP,
        top:Math.ceil(viewport.top * innerHeight) + GAP,
        right:Math.floor(viewport.right * innerWidth) - GAP,
        bottom:Math.floor(viewport.bottom * innerHeight) - GAP,
      };
      if (safe.right > safe.left && safe.bottom > safe.top) {
        toolbar.style.maxWidth = `${safe.right - safe.left}px`;
        const {width,height} = toolbar.getBoundingClientRect();
        const model = anchor && {
          left:anchor.left * innerWidth, top:anchor.top * innerHeight,
          right:anchor.right * innerWidth, bottom:anchor.bottom * innerHeight,
        };
        const next = positionToolbar(model, safe, width, height);
        // Ignore sub-pixel and small idle-pose changes so controls stay steady.
        if (!position || Math.abs(position.left - next.left) >= 3 || Math.abs(position.top - next.top) >= 3 ||
            position.left < safe.left || position.top < safe.top ||
            position.left + width > safe.right || position.top + height > safe.bottom) {
          position = {left:Math.round(next.left), top:Math.round(next.top)};
          toolbar.style.left = `${position.left}px`;
          toolbar.style.top = `${position.top}px`;
        }
        const toolbarRect = toolbar.getBoundingClientRect();
        positionCarePanel(panel, toolbarRect, safe);
        const controls = [toolbarRect, resizeGrip.getBoundingClientRect()];
        if (!panel.hidden) controls.push(panel.getBoundingClientRect());
        positionMessage(chatBubble, model, safe, controls);
        positionMessage(careBubble, model, safe, controls);
      }
      const rects = elements.flatMap(el => {
        if (el.closest('[hidden]')) return [];
        const {x,y,width,height} = el.getBoundingClientRect();
        return width && height ? [{x,y,width,height}] : [];
      });
      const regions = {width:innerWidth,height:innerHeight,rects};
      const key = JSON.stringify(regions);
      if (key !== lastRegions) {
        lastRegions = key;
        bridge.reportHitRegions(regions);
      }
    });
  }
  const resize = new ResizeObserver(update);
  resize.observe(toolbar);
  const visibility = new MutationObserver(update);
  for (const el of [...elements, careBubble]) {
    resize.observe(el);
    visibility.observe(el, {attributes:true,attributeFilter:['hidden']});
  }
  bridge.onPetViewport?.(bounds => { viewport = bounds; update(); });
  bridge.onPetHover(hovered => {
    document.body.classList.toggle('desktop-hover', hovered);
    if (!hovered && (toolbarHovered || chatHovered)) {
      toolbarHovered = chatHovered = false;
      update();
    }
  });
  toolbar.addEventListener('pointerenter', () => { toolbarHovered = true; });
  toolbar.addEventListener('pointerleave', () => { toolbarHovered = false; update(); });
  chatBubble?.addEventListener('pointerenter', () => { chatHovered = true; });
  chatBubble?.addEventListener('pointerleave', () => { chatHovered = false; update(); });
  window.addEventListener('resize', update);
  update();

  // OrbitControls captures the pointer. Match that lifetime at the native
  // window level so an orbit can continue beyond the silhouette.
  const pressed = new Set();
  document.addEventListener('pointerdown', event => {
    if (!event.target.matches('#viewport canvas')) return;
    if (!pressed.size) bridge.reportPointerPressed(true);
    pressed.add(event.pointerId);
  }, true);
  function release(event) {
    if (pressed.delete(event.pointerId) && !pressed.size) bridge.reportPointerPressed(false);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) document.addEventListener(type, release, true);
  window.addEventListener('blur', () => {
    pressed.clear();
    bridge.reportPointerPressed(false);
    toolbarHovered = chatHovered = false;
    update();
  });
  return bounds => { latestModel = bounds; update(); };
}

export function createDesktopHitSampler(renderer, bridge, reportBounds) {
  const target = new WebGLRenderTarget(1, 1);
  let last = -Infinity, pending = false, rgba, stopped = false;

  return {
    stop() {
      stopped = true;
      bridge.reportHitMask(null);
      reportBounds?.(null);
    },
    sample(now, scene, camera, ground) {
      if (stopped || pending || now - last < 75) return;
      last = now;
      const canvas = renderer.domElement;
      const width = Math.min(192, Math.ceil(canvas.clientWidth / 3));
      const height = Math.min(192, Math.ceil(canvas.clientHeight / 3));
      if (!width || !height) return;
      if (!rgba || width !== target.width || height !== target.height) {
        target.setSize(width, height);
        rgba = new Uint8Array(width * height * 4);
      }

      // A small, transparent model-only pass tracks animated limbs, alpha-cutout
      // materials and zoom. Do not let decorative desktop shadows block input.
      const shadowUpdate = renderer.shadowMap.autoUpdate;
      const groundVisible = ground?.visible;
      renderer.shadowMap.autoUpdate = false;
      if (ground) ground.visible = false;
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(null);
        renderer.shadowMap.autoUpdate = shadowUpdate;
        if (ground) ground.visible = groundVisible;
      }
      pending = true;
      renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, rgba).then(pixels => {
        if (stopped || !pixels) return;
        const bits = new Uint8Array(Math.ceil(width * height / 8));
        let left = width, top = height, right = 0, bottom = 0;
        for (let y = 0; y < height; y++) {
          const row = (height - 1 - y) * width; // WebGL reads from the bottom up.
          for (let x = 0; x < width; x++) {
            if (pixels[(row + x) * 4 + 3] < 32) continue;
            const i = y * width + x;
            bits[i >> 3] |= 1 << (i & 7);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + 1);
            bottom = y + 1;
          }
        }
        bridge.reportHitMask({width,height,bits});
        reportBounds?.(right ? {left:left/width, top:top/height, right:right/width, bottom:bottom/height} : null);
      }).catch(error => {
        if (!stopped) {
          console.warn('Unable to sample the desktop pet silhouette', error);
          this.stop();
        }
      }).finally(() => { pending = false; });
    },
  };
}
