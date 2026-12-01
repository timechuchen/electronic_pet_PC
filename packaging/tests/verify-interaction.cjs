'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('playwright');

async function until(read, expected) {
  for (let i = 0; i < 80; i++) {
    if (JSON.stringify(await read()) === JSON.stringify(expected)) return;
    await delay(25);
  }
  assert.deepEqual(await read(), expected);
}

async function verify() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lanluo-interaction-'));
  let app;
  try {
    app = await electron.launch({args:[path.resolve(__dirname,'../shell'), '--no-board', `--test-data=${data}`]});
    const pet = await app.firstWindow();
    const errors = [];
    pet.on('pageerror', error => errors.push(error.message));
    await pet.waitForFunction(() => window.petDiagnostics?.().ready);
    const win = await app.browserWindow(pet);
    const area = await app.evaluate(({screen}) => screen.getPrimaryDisplay().workArea);
    await app.evaluate(({screen}) => {
      globalThis.testPointer = screen.getCursorScreenPoint();
      screen.getCursorScreenPoint = () => globalThis.testPointer;
    });
    await win.evaluate(w => {
      const previous = w.setIgnoreMouseEvents.bind(w);
      w.setIgnoreMouseEvents = ignore => { w.testIgnoring = ignore; previous(ignore); };
      w.focus();
    });
    const move = (x,y) => app.evaluate((_,point) => { globalThis.testPointer = point; }, {x,y});
    const bounds = () => win.evaluate(w => w.getContentBounds());
    const ignore = () => win.evaluate(w => w.testIgnoring);
    const point = async (u,v) => {
      const b = await bounds();
      await move(b.x + Math.floor(u*b.width), b.y + Math.floor(v*b.height));
    };
    const grip = pet.locator('#desktop-drag');
    const toolbar = pet.locator('#desktop-bar');
    const toolbarRect = () => toolbar.evaluate(el => el.getBoundingClientRect().toJSON());
    const gripPoint = async locator => {
      const r = await locator.boundingBox();
      const b = await bounds();
      const local = {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2)};
      const screen = {x:b.x+local.x,y:b.y+local.y};
      await move(screen.x,screen.y);
      await until(ignore,false);
      await pet.mouse.move(local.x,local.y);
      return screen;
    };
    await move(area.x,area.y);
    for (const size of [[360,470],[220,300]]) {
      await win.evaluate((w,{area,size}) => w.setBounds({x:area.x+24,y:area.y+30,width:size[0],height:size[1]}), {area,size});
      await pet.waitForFunction(([w,h]) => innerWidth===w && innerHeight===h, size);
      await point(.5,.5);           // opaque model
      await until(ignore,false);
      await point(.05,.5);          // transparent canvas
      await until(ignore,true);

      const start = await gripPoint(grip);
      const before = await bounds();
      await pet.mouse.down();
      await pet.waitForFunction(() => document.body.classList.contains('desktop-moving'));
      await move(start.x+72,start.y+45);
      const after = {...before,x:before.x+72,y:before.y+45};
      await until(bounds,after);
      await delay(80);
      assert.deepEqual(await bounds(),after);
      await pet.mouse.up();
      await pet.waitForFunction(() => !document.body.classList.contains('desktop-moving'));
      await move(start.x+105,start.y+70);
      await delay(60);
      assert.deepEqual(await bounds(),after);
    }

    // A zoom out updates the silhouette, keeping the body interactive.
    await win.evaluate(w => w.setSize(360,470));
    await pet.waitForFunction(() => innerWidth===360);
    await point(.5,.5);
    await until(ignore,false);
    await pet.mouse.move(180,235);
    await pet.mouse.down();
    await point(.05,.5);
    await delay(50);
    assert.equal(await ignore(),false, 'an orbit press must keep mouse input until release');
    await pet.mouse.up();
    await until(ignore,true);
    await point(.5,.28);
    await until(ignore,false);
    const beforeZoom = await toolbarRect();
    await pet.mouse.move(180,235);
    await pet.mouse.wheel(0,600);
    await pet.waitForFunction(top => document.getElementById('desktop-bar').getBoundingClientRect().top > top + 20, beforeZoom.top);
    await until(ignore,true);
    await point(.5,.5);
    await until(ignore,false);

    const smallToolbar = await toolbarRect();
    await pet.mouse.wheel(0,-600);
    await pet.waitForFunction(top => document.getElementById('desktop-bar').getBoundingClientRect().top < top - 20, smallToolbar.top);
    await pet.mouse.wheel(0,600);
    await pet.waitForFunction(top => Math.abs(document.getElementById('desktop-bar').getBoundingClientRect().top - top) < 10, smallToolbar.top);

    const drag = await gripPoint(grip);
    await pet.mouse.down();
    await pet.waitForFunction(() => document.body.classList.contains('desktop-moving'));
    await move(drag.x, area.y);
    await until(async () => (await bounds()).y, area.y);
    await pet.mouse.up();
    await pet.waitForFunction(() => !document.body.classList.contains('desktop-moving'));
    const edgeBounds = await bounds();
    const edgeMenu = await toolbarRect();
    assert(edgeBounds.y + edgeMenu.top >= area.y && edgeBounds.y + edgeMenu.bottom <= area.y + area.height);

    // Simulate a work-area boundary cutting through the old toolbar position.
    const clippedTop = Math.ceil(edgeMenu.bottom);
    await app.evaluate(({screen}, top) => {
      globalThis.originalDisplayMatching = screen.getDisplayMatching;
      screen.getDisplayMatching = rect => {
        const display = globalThis.originalDisplayMatching.call(screen, rect);
        const area = display.workArea;
        return {...display, workArea:{...area, y:top, height:area.y+area.height-top}};
      };
    }, edgeBounds.y + clippedTop);
    await win.evaluate(w => w.emit('move'));
    await pet.waitForFunction(top => document.getElementById('desktop-bar').getBoundingClientRect().top > top + 40, clippedTop);
    const movedMenu = await toolbarRect();
    assert(movedMenu.top > edgeBounds.height / 2, 'the toolbar should move below the model when there is no space above');

    const care = pet.getByRole('button',{name:'照料',exact:true});
    await gripPoint(care);
    await care.click();
    const panel = pet.locator('#care-panel');
    await panel.waitFor({state:'visible'});
    await pet.waitForFunction(({top,bottom}) => {
      const rect = document.getElementById('care-panel').getBoundingClientRect();
      return rect.top >= top && rect.bottom <= bottom;
    }, {top:clippedTop,bottom:edgeBounds.height});
    await pet.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    await app.evaluate(({screen}) => { screen.getDisplayMatching = globalThis.originalDisplayMatching; });
    await win.evaluate(w => w.emit('move'));
    await pet.waitForFunction(top => Math.abs(document.getElementById('desktop-bar').getBoundingClientRect().top-top) < 10, edgeMenu.top);
    await point(.5,.5);
    await until(ignore,false);

    await pet.evaluate(() => window.lanluoDesktop.send({type:'clickThrough'}));
    await until(ignore,true);
    await point(.5,.5);
    assert.equal(await ignore(),true);
    await pet.evaluate(() => window.lanluoDesktop.send({type:'clickThrough'}));
    await until(ignore,false);

    // Programmatic resizing works even though the transparent native window
    // no longer exposes its rectangular resize border to other applications.
    const resize = pet.locator('#desktop-resize');
    const start = await gripPoint(resize);
    const before = await bounds();
    await pet.mouse.down();
    await pet.waitForFunction(() => document.body.classList.contains('desktop-resizing'));
    await move(start.x-45,start.y-60);
    await until(bounds,{...before,width:before.width-45,height:before.height-60});
    await pet.mouse.up();
    assert.deepEqual(errors,[]);
    console.log('Desktop interaction verified: two window sizes, toolbar follows zoom and fits above or below the model, care panel, click-through and resize');
  } finally {
    await app?.close();
    fs.rmSync(data,{recursive:true,force:true});
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
