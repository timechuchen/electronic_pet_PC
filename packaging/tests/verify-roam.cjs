const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('playwright');

const root = path.resolve(__dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lanluo-roam-'));

async function open() {
  const app = await electron.launch({
    args: [path.join(root, 'shell'), '--no-board', `--test-data=${data}`],
    timeout: 30000,
  });
  try {
    const pet = await app.firstWindow();
    await pet.waitForFunction(() => window.petDiagnostics?.().ready && window.petDiagnostics().connected);
    const opened = app.waitForEvent('window');
    await pet.locator('[data-native="control"]').evaluate(button => button.click());
    const settings = await opened;
    await settings.getByRole('tab', { name:'更多设置' }).click();
    const toggle = settings.getByRole('switch', { name: '桌面自由走动' });
    await toggle.waitFor();
    return { app, pet, settings, toggle };
  } catch (error) {
    await app.close();
    throw error;
  }
}

const position = bounds => [bounds.x, bounds.y];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function assertInWorkArea(bounds, area) {
  assert(bounds.x >= area.x && bounds.x + bounds.width <= area.x + area.width);
  assert(bounds.y >= area.y && bounds.y + bounds.height <= area.y + area.height);
}

async function waitForWalk(bounds, origin, area) {
  const deadline = Date.now() + 16000;
  while (Date.now() < deadline) {
    const current = await bounds();
    assertInWorkArea(current, area);
    if (distance(current, origin) >= 16) return;
    await delay(60);
  }
  assert.fail('The desk pet did not wander');
}

async function verify() {
  let session = await open();
  try {
    const { app, pet, settings, toggle } = session;
    const native = await app.browserWindow(pet);
    const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
    const bounds = () => native.evaluate(win => win.getBounds());
    // Make movement independent of where the real pointer was left.
    await pet.evaluate(() => window.lanluoDesktop.send({ type: 'clickThrough' }));
    await native.evaluate((win, workArea) => {
      win.setPosition(workArea.x + workArea.width - 375, workArea.y + workArea.height - 485);
    }, area);
    const initial = await bounds();
    assert.equal(await toggle.isChecked(), false);
    await delay(4800);
    assert.deepEqual(position(await bounds()), position(initial));

    await pet.evaluate(() => {
      window.walkSamples = [];
      window.lanluoDesktop.onRoamFrame(frame => { window.walkSamples.push(frame); });
    });
    await toggle.focus();
    await toggle.press('Space');
    assert.equal(await toggle.isChecked(), true);
    await waitForWalk(bounds, initial, area);
    const leftLeg = () => pet.evaluate(() => window.petDiagnostics().bones.leftUpperLeg);
    const leg = await leftLeg();
    await delay(140);
    assert.notDeepEqual(await leftLeg(), leg);

    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      assertInWorkArea(await bounds(), area);
      await delay(100);
    }
    const samples = await pet.evaluate(() => window.walkSamples);
    assert(!samples.includes(null), 'The pet stopped in the middle of the stroll');
    assert(samples.at(-1).phase - samples[0].phase >= 5, 'The gait did not continue through the stroll');
    assert(samples.some(frame => Math.cos(frame.heading - samples[0].heading) < 0.99), 'The pet did not turn while walking');

    await settings.getByRole('tab', { name:'动作', exact:true }).click();
    await settings.locator('#pause').click();
    await pet.waitForFunction(() => window.petDiagnostics().paused);
    await delay(100);
    const paused = await bounds();
    await delay(500);
    assert.deepEqual(position(await bounds()), position(paused));

    await settings.locator('#pause').click();
    await waitForWalk(bounds, paused, area);
    await settings.locator('[data-action="wave"]').click();
    await pet.waitForFunction(() => window.petDiagnostics().body?.name === 'wave');
    await delay(100);
    const waving = await bounds();
    await delay(500);
    assert.deepEqual(position(await bounds()), position(waving));

    await waitForWalk(bounds, waving, area);
    // A real drag is only possible in interactive mode. Drive the same
    // native DIP cursor that the main process uses instead of DOM deltas.
    await app.evaluate(({ screen }, area) => {
      globalThis.testPointer = {x:area.x+100,y:area.y+100};
      screen.getCursorScreenPoint = () => globalThis.testPointer;
    }, area);
    await pet.evaluate(() => window.lanluoDesktop.send({ type: 'clickThrough' }));
    await pet.evaluate(() => window.lanluoDesktop.send({ type: 'dragStart' }));
    await delay(100);
    const dragging = await bounds();
    await delay(300);
    assert.deepEqual(position(await bounds()), position(dragging));
    const dx = dragging.x - area.x >= 24 ? -24 : 24;
    const dy = dragging.y - area.y >= 15 ? -15 : 15;
    await app.evaluate((_, delta) => {
      const { x, y } = globalThis.testPointer;
      globalThis.testPointer = { x:x+delta.dx, y:y+delta.dy };
    }, { dx, dy });
    await pet.evaluate(() => {
      window.lanluoDesktop.send({ type: 'dragEnd', commit: true });
      window.lanluoDesktop.send({ type: 'clickThrough' });
    });
    await delay(100);
    const dragged = await bounds();
    assert.deepEqual(position(dragged), [dragging.x + dx, dragging.y + dy]);
    await waitForWalk(bounds, dragged, area);
    await app.close();

    session = await open();
    assert.equal(await session.toggle.isChecked(), true);
    await session.pet.evaluate(() => {
      window.lastRoamFrame = null;
      window.lanluoDesktop.onRoamFrame(frame => { window.lastRoamFrame = frame; });
      window.lanluoDesktop.send({ type: 'clickThrough' });
    });
    const reopenedNative = await session.app.browserWindow(session.pet);
    const reopenedBounds = () => reopenedNative.evaluate(win => win.getBounds());
    try {
      await waitForWalk(reopenedBounds, await reopenedBounds(), area);
    } catch (error) {
      console.error('Relaunched pet', await reopenedNative.evaluate(win => ({
        bounds: win.getBounds(), visible: win.isVisible(), minimized: win.isMinimized(), clickThrough: win.clickThrough,
      })), await session.pet.evaluate(() => ({
        ready: window.petDiagnostics().ready, connected: window.petDiagnostics().connected,
        paused: window.petDiagnostics().paused, bubbleHidden: document.getElementById('ai-bubble').hidden,
        frame: window.lastRoamFrame,
      })));
      throw error;
    }
    await session.toggle.uncheck();
    assert.equal(await session.toggle.isChecked(), false);
    await delay(100);
    const stopped = await reopenedBounds();
    await delay(500);
    assert.deepEqual(position(await reopenedBounds()), position(stopped));
    assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'window.json'), 'utf8')).desktopRoam, false);
    console.log('Desktop roaming verified: extended stroll, turns without stopping, work area, interruptions and persistence');
  } finally {
    await session.app.close().catch(() => {});
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => fs.rmSync(data, { recursive: true, force: true }));
