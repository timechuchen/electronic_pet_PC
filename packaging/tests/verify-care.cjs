const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright');

const root = path.resolve(__dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lanluo-care-'));
const careFile = path.join(data, 'care.json');
const output = process.env.LANLUO_CARE_SCREENSHOTS;
const packagedApp = process.env.LANLUO_CARE_PACKAGED_APP;

async function open() {
  const app = await electron.launch({
    executablePath: packagedApp,
    args: [...(packagedApp ? [] : [path.join(root, 'shell')]), '--no-board', `--test-data=${data}`],
    timeout: 30000,
  });
  try {
    const pet = await app.firstWindow();
    await pet.waitForFunction(() => window.petDiagnostics?.().ready && window.petDiagnostics().connected);
    return {app, pet};
  } catch (error) {
    await app.close();
    throw error;
  }
}

async function text(page, selector, phrase) {
  await page.waitForFunction(({selector, phrase}) => document.querySelector(selector)?.textContent.includes(phrase), {selector, phrase});
}

async function verify() {
  // Nearly five minutes accrued before launch, so one real heartbeat can cross the threshold.
  const now = new Date(), day = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  fs.writeFileSync(careFile, JSON.stringify({
    version: 1, points: 4, fullness: 58, hydration: 55, needs_at: Date.now() / 1000,
    petted_at: null, day, seconds: 299,
  }));
  if (output) fs.mkdirSync(output, {recursive: true});
  let app;
  try {
    let session = await open();
    app = session.app;
    let {pet} = session;
    const errors = [];
    pet.on('pageerror', error => errors.push(error.message));
    await text(pet, '#care-today', '今日共度 5 / 30');
    await text(pet, '#care-bubble', '又一起待了一会儿');
    await text(pet, '#care-points', '好感 6');
    const toggle = pet.getByRole('button', {name: '照料', exact: true});
    const panel = pet.locator('#care-panel');
    await toggle.focus();
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert(await panel.isVisible());
    await pet.keyboard.press('Tab');
    assert.equal(await pet.evaluate(() => document.activeElement.dataset.care), 'feed');
    await pet.keyboard.press('Enter');
    await text(pet, '#care-feedback', '好感 +4');
    await text(pet, '#care-bubble', '好吃');
    await pet.waitForFunction(() => window.petDiagnostics().body?.name === 'feed');
    await panel.waitFor({state: 'hidden'});
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await text(pet, '#care-fullness', '86%');
    if (output) {
      await pet.waitForFunction(() => window.petDiagnostics().expressions.aa > .2);
      await pet.screenshot({path: path.join(output, 'desktop-feeding.png')});
    }
    await toggle.press('Enter');
    await toggle.focus();
    await toggle.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await pet.evaluate(() => document.activeElement.id), 'care-toggle');

    const opened = app.waitForEvent('window');
    await pet.locator('[data-native=control]').evaluate(button => button.click());
    const settings = await opened;
    settings.on('pageerror', error => errors.push(error.message));
    await settings.waitForFunction(() => window.petDiagnostics?.().ready && window.petDiagnostics().connected);
    await text(settings, '#care-points', '好感 10');
    await settings.getByRole('button', {name: '喝口水'}).click();
    await text(settings, '#care-feedback', '好感 +3');
    await text(pet, '#care-points', '好感 13');
    await pet.waitForFunction(() => window.petDiagnostics().body?.name === 'water');
    await settings.getByRole('button', {name: '喝口水'}).click();
    await text(settings, '#care-feedback', '我现在不渴');
    await text(pet, '#care-points', '好感 13');
    await settings.getByRole('button', {name: '摸摸头'}).click();
    await text(settings, '#care-feedback', '成为「渐渐熟悉」');
    await text(pet, '#care-level', '渐渐熟悉');
    await pet.waitForFunction(() => window.petDiagnostics().body?.name === 'pet');
    const tabs = settings.getByRole('tablist', {name: '设置分区'});
    const careTab = tabs.getByRole('tab', {name: '日常照料'});
    await settings.setViewportSize({width: 1280, height: 900});
    await settings.waitForFunction(() => document.querySelector('#settings-tabs').getAttribute('aria-orientation') === 'vertical');
    const stage = await settings.locator('.stage-card').boundingBox();
    const content = await settings.locator('.control-panel').boundingBox();
    const navigation = await tabs.boundingBox();
    assert(stage.x+stage.width < content.x && content.x+content.width < navigation.x);
    assert(stage.width < 1280 * .54);
    if (output) await settings.screenshot({path: path.join(output, 'settings-care.png')});
    await careTab.focus();
    await settings.keyboard.press('ArrowDown');
    assert.equal(await tabs.getByRole('tab', {name: '动作'}).getAttribute('aria-selected'), 'true');
    assert.equal(await settings.getByRole('tabpanel').count(), 1);
    await settings.locator('#reset').click();
    if (output) await settings.screenshot({path: path.join(output, 'settings-actions.png')});
    await tabs.getByRole('tab', {name: '导入'}).click();
    assert(await settings.getByText('导入 VRM', {exact: true}).isVisible());
    if (output) await settings.screenshot({path: path.join(output, 'settings-import.png')});
    await settings.keyboard.press('End');
    assert(await settings.getByRole('switch', {name:'显示阴影'}).isVisible());
    if (output) await settings.screenshot({path: path.join(output, 'settings-more.png')});
    await settings.keyboard.press('Home');
    assert.equal(await careTab.getAttribute('aria-selected'), 'true');
    await text(pet, '#care-points', '好感 15');
    const native = await app.browserWindow(pet);
    const before = await pet.evaluate(() => window.lanluoDesktop.carePresence());
    assert.equal(typeof before, 'number');
    await native.evaluate(win => win.hide());
    assert.equal(await pet.evaluate(() => window.lanluoDesktop.carePresence()), null);
    await native.evaluate(win => win.show());
    assert.notEqual(await pet.evaluate(() => window.lanluoDesktop.carePresence()), before);

    for (const viewport of [{width: 375, height: 812}, {width: 812, height: 375}]) {
      await settings.setViewportSize(viewport);
      await settings.emulateMedia({reducedMotion: 'reduce', colorScheme: 'dark'});
      await settings.waitForFunction(() => document.querySelector('#settings-tabs').getAttribute('aria-orientation') === 'horizontal');
      const layout = await settings.evaluate(() => ({
        width: document.documentElement.scrollWidth, viewport: innerWidth,
        buttons: [...document.querySelectorAll('[data-care]')].map(el => el.getBoundingClientRect().height),
      }));
      assert(layout.width <= layout.viewport && layout.buttons.every(height => height >= 44));
      await careTab.focus();
      await settings.keyboard.press('ArrowRight');
      assert(await settings.getByRole('slider', {name:'动作播放速度'}).isVisible());
      assert(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('.control-panel').scrollWidth <= document.querySelector('.control-panel').clientWidth));
      await careTab.click();
      const trackingFits = await settings.evaluate(() => {
        const preview = document.getElementById('camera-preview');
        document.body.classList.add('tracking-mode');
        preview.hidden = false;
        const fits = document.getElementById('speech').getBoundingClientRect().right <= preview.getBoundingClientRect().left;
        preview.hidden = true;
        document.body.classList.remove('tracking-mode');
        return fits;
      });
      assert(trackingFits);
      if (output) await settings.screenshot({path: path.join(output, `settings-${viewport.width}.png`), fullPage:true});
    }
    await toggle.focus();
    await toggle.press('Enter');
    if (output) await pet.screenshot({path: path.join(output, 'desktop.png')});
    await native.evaluate(win => win.setSize(220, 300));
    await pet.waitForFunction(() => innerWidth === 220);
    assert(await pet.evaluate(() => {
      const buttons = [...document.querySelectorAll('#desktop-bar button')];
      return buttons.every(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth;
      });
    }));
    if (output) await pet.screenshot({path: path.join(output, 'desktop-narrow.png')});
    assert.deepEqual(errors, []);

    await app.close();
    session = await open();
    ({app, pet} = session);
    await text(pet, '#care-points', '好感 15');
    await text(pet, '#care-level', '渐渐熟悉');
    assert.equal(await pet.locator('#care-bubble').isVisible(), false);
    console.log('Care and settings verified: synced interactions, four tabs, responsive layout, keyboard navigation and restart');
  } finally {
    await app?.close();
    fs.rmSync(data, {recursive: true, force: true});
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
