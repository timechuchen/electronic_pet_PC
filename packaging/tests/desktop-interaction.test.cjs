'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DesktopInteraction, dragPosition, hitTest } = require('../shell/desktop-interaction.cjs');

const area = { x:0, y:32, width:800, height:600 };
const origin = { x:100, y:100, width:360, height:470 };

test('hit testing uses animated alpha and controls, not the transparent window rectangle', () => {
  const bounds = { x:-850, y:40, width:200, height:400 };
  const regions = { width:100, height:200, rects:[{x:10,y:2,width:20,height:12}] };
  const mask = { width:4, height:4, bits:new Uint8Array([1 << 5, 0]) };
  assert.equal(hitTest({x:-785,y:195}, bounds, regions, mask), true);
  assert.equal(hitTest({x:-745,y:195}, bounds, regions, mask), false);
  assert.equal(hitTest({x:-825,y:48}, bounds, regions, mask), true);
  assert.equal(hitTest({x:-770,y:48}, bounds, regions, mask), false);
  assert.equal(hitTest({x:-650,y:195}, bounds, regions, mask), false);
});

test('drag coordinates clamp on small screens without skipping at a shared display edge', () => {
  const start = { x:200, y:120 };
  assert.deepEqual(dragPosition(origin, start, {x:250,y:160}, [area]), {x:150,y:140});
  assert.deepEqual(dragPosition(origin, start, {x:5,y:2}, [area]), {x:0,y:32});
  assert.deepEqual(dragPosition(origin, start, {x:799,y:630}, [area]), {x:440,y:162});
  assert.deepEqual(dragPosition(origin, start, {x:280,y:230}, [{x:0,y:32,width:320,height:320}]), {x:0,y:32});
  const other = { x:-1280, y:32, width:1280, height:800 };
  assert.equal(dragPosition(origin, start, {x:0,y:160}, [area,other]).x, -100);
  assert.equal(dragPosition(origin, start, {x:-1,y:160}, [area,other]).x, -101);
});

function fakeDesktop(t) {
  let cursor = {x:200,y:120}, bounds = {...origin}, saved = 0;
  const positions = [], sizes = [], ignored = [], hover = [];
  const window = {
    isVisible:()=>true, isMinimized:()=>false, isDestroyed:()=>false,
    getBounds:()=>({...bounds}), getContentBounds:()=>({...bounds}),
    setIgnoreMouseEvents:flag=>ignored.push(flag),
    setPosition:(x,y)=>{Object.assign(bounds,{x,y});positions.push([x,y]);},
    setSize:(width,height)=>{Object.assign(bounds,{width,height});sizes.push([width,height]);},
    getMinimumSize:()=>[220,300],
    webContents:{isCrashed:()=>false,send:(_channel,value)=>hover.push(value)},
  };
  const screen = { getCursorScreenPoint:()=>cursor, getAllDisplays:()=>[{workArea:area}], getDisplayMatching:()=>({workArea:area}) };
  const interaction = new DesktopInteraction(window, screen, ()=>saved++, ()=>{});
  t.after(()=>interaction.dispose());
  return {interaction,positions,sizes,ignored,hover,at:(x,y)=>{cursor={x,y};},saved:()=>saved};
}

test('blank space yields mouse input, press/drag holds it and full click-through overrides both', t => {
  const {interaction,ignored,hover,at} = fakeDesktop(t);
  interaction.setRegions({width:360,height:470,rects:[{x:95,y:15,width:20,height:15}]});
  assert.deepEqual(ignored, [true,false]);
  interaction.setPressed(true);
  at(300,120);
  interaction.tick();
  assert.equal(ignored.at(-1), false);
  interaction.setPressed(false);
  assert.equal(ignored.at(-1), true);

  at(200,120);
  interaction.startGesture('move');
  interaction.setClickThrough(true);
  assert.equal(ignored.at(-1), true);
  assert.equal(interaction.gesture, null);
  interaction.startGesture('move');
  assert.equal(interaction.gesture, null);
  interaction.setClickThrough(false);
  assert.equal(ignored.at(-1), false);
  assert.deepEqual(hover, [true,false,true,false,true]);
});

test('stable native coordinates do not repeat window moves, final cursor position is saved', t => {
  const {interaction,positions,sizes,at,saved} = fakeDesktop(t);
  interaction.startGesture('move');
  at(225,135);
  interaction.tick();
  interaction.tick();
  at(240,140);
  interaction.endGesture(true);
  assert.deepEqual(positions, [[125,115],[140,120]]);
  assert.equal(saved(), 1);
  interaction.startGesture('resize');
  at(170,90);
  interaction.tick();
  interaction.endGesture(true);
  assert.deepEqual(sizes, [[290,420]]);
  assert.equal(saved(), 2);
});
