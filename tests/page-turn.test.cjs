const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PageTurn, turnDirection } = require('../page-turn.js');

global.window = { addEventListener() {} };
global.matchMedia = () => ({ matches: false });
global.getComputedStyle = () => ({ transform: 'none' });

function reader() {
  const events = {};
  const rail = {
    addEventListener(name, listener) { events[name] = listener; },
    setPointerCapture() {}
  };
  const strip = {
    clientWidth: 390, style: {},
    animate() { return { cancel() { this.cancelled = true; } }; }
  };
  const state = { page: 3, locked: false, taps: 0 };
  const pager = new PageTurn(rail, strip, {
    count: 604, current: () => state.page, locked: () => state.locked,
    show(page, tools) { state.page = page; state.tools = tools; },
    tap() { state.taps++; }
  });
  function pointer(name, x, time, options = {}) {
    events[name]({ isPrimary: true, button: 0, pointerId: 1, pointerType: 'touch',
      currentTarget: rail, target: rail, clientX: x, clientY: 200, timeStamp: time, ...options });
  }
  return { pager, state, events, pointer, strip };
}

test('RTL gestures accept long drags and short flicks, ignoring jitter and short reversals', () => {
  assert.equal(turnDirection(90, 0, 390), 1);
  assert.equal(turnDirection(-90, 0, 390), -1);
  assert.equal(turnDirection(-37, -.5, 390), -1);
  assert.equal(turnDirection(37, -.5, 390), 0);
  assert.equal(turnDirection(16, 1, 390), 0);
  assert.equal(turnDirection(37, .2, 390), 0);
});

test('rapid turns advance immediately, preserving the toolbar and ignoring stale finishes', () => {
  const { pager, state } = reader();
  pager.go(4, true, true);
  const first = pager.animation;
  let painted = 0;
  pager.whenStill(4, () => painted++);
  pager.go(state.page + 1, true, true);
  pager.go(state.page + 1, true, true);
  assert.equal(state.page, 6);
  assert.equal(state.tools, true);
  assert.equal(first.cancelled, true);
  first.onfinish();
  assert.equal(painted, 0);
  pager.go(state.page - 1, true, true);
  pager.animation.onfinish();
  assert.equal(state.page, 5);
  assert.equal(painted, 1);
});

test('dragging from a word retains capture and defers late text until after the turn', () => {
  const { pager, pointer, state, strip } = reader();
  pointer('pointerdown', 40, 0);
  pointer('pointermove', 165, 80);
  pointer('lostpointercapture', 165, 82, { target: {} });
  assert.match(strip.style.transform, /125px/);
  let ready = false;
  pager.whenStill(4, () => { ready = true; });
  pointer('pointerup', 170, 90);
  assert.equal(state.page, 4);
  assert.equal(ready, false);
  pager.animation.onfinish();
  assert.equal(ready, true);
  assert.equal(state.taps, 0);
});

test('vertical scroll, cancelled gestures and the recording lock leave the page unchanged', () => {
  const { pointer, state } = reader();
  pointer('pointerdown', 40, 0);
  pointer('pointermove', 48, 30, { clientY: 240 });
  pointer('pointerup', 180, 90);
  pointer('pointerdown', 40, 100);
  pointer('pointermove', 150, 130);
  pointer('pointercancel', 150, 140);
  state.locked = true;
  pointer('pointerdown', 40, 200);
  pointer('pointermove', 150, 230);
  pointer('pointerup', 150, 240);
  assert.equal(state.page, 3);
  assert.equal(state.taps, 0);
});

test('touch releases activate once, with or without a browser click', () => {
  const { pointer, events, state } = reader();
  pointer('pointerdown', 80, 10);
  pointer('pointerup', 81, 60);
  assert.equal(state.taps, 1);
  let stopped = 0;
  events.click({ detail: 1, stopPropagation() { stopped++; } });
  events.click({ detail: 0, stopPropagation() { stopped++; } });
  assert.equal(stopped, 1);
});

test('reduced motion and book limits apply to indexed and adjacent pages', () => {
  const { pager, state } = reader();
  pager.reduced.matches = true;
  pager.go(1);
  pager.go(0, true);
  assert.equal(state.page, 1);
  pager.go(603);
  pager.go(604, true);
  pager.go(605, true);
  assert.equal(state.page, 604);
  assert.equal(pager.animation, null);
});

test('a trackpad gesture turns once, then reverses immediately', () => {
  const { events, state } = reader();
  const wheel = (deltaX, timeStamp) => events.wheel({ deltaX, deltaY: 0, timeStamp, preventDefault() {} });
  wheel(-14, 0);
  wheel(-18, 20);
  wheel(-32, 50);
  assert.equal(state.page, 4);
  wheel(32, 80);
  assert.equal(state.page, 3);
});

test('a thumb may drift vertically for the first few samples of a horizontal swipe', () => {
  const { pointer, state } = reader();
  pointer('pointerdown', 80, 0);
  pointer('pointermove', 85, 16, { clientY: 209 });
  pointer('pointermove', 91, 32, { clientY: 216 });
  pointer('pointermove', 118, 48, { clientY: 220 });
  pointer('pointerup', 227, 80, { clientY: 231 });
  assert.equal(state.page, 4);
  assert.equal(state.taps, 0);
});

test('a flick with coalesced pointer moves still advances once without opening tools', () => {
  const { pointer, state } = reader();
  pointer('pointerdown', 260, 0);
  pointer('pointerup', 215, 45);
  assert.equal(state.page, 2);
  assert.equal(state.taps, 0);
});

test('a second finger cancels an in-progress turn for pinch zoom', () => {
  const { pointer, state } = reader();
  pointer('pointerdown', 42, 0);
  pointer('pointermove', 166, 90);
  pointer('pointerdown', 250, 96, { isPrimary:false, pointerId:2 });
  pointer('pointerup', 181, 140);
  assert.equal(state.page, 3);
  assert.equal(state.taps, 0);
});
