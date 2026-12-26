'use strict';

// In the RTL Mushaf, dragging the paper to the right reveals the next page.
function turnDirection(distance, velocity, width) {
  if (Math.abs(distance) >= Math.min(width * .17, 78)) return Math.sign(distance);
  if (Math.abs(distance) >= 18 && distance * velocity > 0 && Math.abs(velocity) >= .32)
    return Math.sign(distance);
  return 0;
}

class PageTurn {
  constructor(rail, strip, { current, count, show, locked, tap }) {
    this.strip = strip;
    this.current = current;
    this.count = count;
    this.show = show;
    this.locked = locked;
    this.tap = tap;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.pending = new Map();
    rail.addEventListener('pointerdown', e => this.begin(e));
    rail.addEventListener('pointermove', e => this.move(e), { passive: true });
    rail.addEventListener('pointerup', e => this.end(e, false));
    rail.addEventListener('pointercancel', e => this.end(e, true));
    rail.addEventListener('lostpointercapture', e => {
      // Taking capture from the touched word also fires a bubbling loss on that word.
      if (e.target === rail) this.end(e, true);
    });
    rail.addEventListener('click', e => {
      if ((this.dragged || this.tapped) && e.detail) e.stopPropagation();
    }, true);
    rail.addEventListener('wheel', e => this.wheel(e), { passive: false });
    window.addEventListener('resize', () => this.reset());
  }

  // Keep the destination current even while the compositor is still sliding
  // the previous page out. A second tap then advances from the right page.
  go(page, animate = false, keepTools = false) {
    const step = page - this.current();
    if (!Number.isInteger(page) || page < 1 || page > this.count) return;
    const slide = animate && Math.abs(step) === 1 && !this.reduced.matches;
    const width = slide ? this.strip.clientWidth : 0;
    const offset = slide ? this.offset() - step * width : 0;
    this.pointer = null;
    this.show(page, keepTools);
    this.settle(offset, width);
  }

  offset() {
    const matrix = getComputedStyle(this.strip).transform;
    return matrix === 'none' ? 0 : new DOMMatrixReadOnly(matrix).m41;
  }

  settle(offset, pageWidth) {
    this.animation?.cancel();
    this.animation = null;
    this.strip.style.transform = '';
    if (Math.abs(offset) < 1 || this.reduced.matches || !this.strip.animate) {
      this.flush();
      return;
    }
    const width = Math.max(1, pageWidth || this.strip.clientWidth);
    // Even a burst of key presses faster than the screen refresh must stay
    // within the two mounted neighbors.
    offset = Math.max(-2 * width, Math.min(2 * width, offset));
    const fraction = Math.abs(offset) / width;
    this.from = this.current() + Math.sign(offset) * Math.ceil(fraction);
    const animation = this.animation = this.strip.animate([
      { transform: `translate3d(${offset}px,0,0)` },
      { transform: 'translate3d(0,0,0)' }
    ], {
      duration: fraction > 1.05 ? 145 : 100 + 105 * Math.min(1, fraction),
      easing: 'cubic-bezier(.2,.72,.23,1)'
    });
    animation.onfinish = () => {
      if (this.animation !== animation) return;
      this.animation = null;
      this.flush();
    };
  }

  begin(e) {
    if (!e.isPrimary && e.pointerType === 'touch' && this.pointer) {
      // Yield a two-finger gesture to browser zoom, even if a drag had begun.
      this.dragged = true;
      this.pointer = null;
      this.settle(this.offset());
      return;
    }
    if (!e.isPrimary || e.button !== 0) return;
    this.dragged = false;
    this.tapped = false;
    if (this.locked()) return;
    this.pointer = { id:e.pointerId, x:e.clientX, y:e.clientY, last:e.clientX, time:e.timeStamp, speed:0 };
  }

  move(e) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (!this.dragged) {
      // A thumb often starts on a small vertical arc. Wait for a deliberate
      // direction instead of rejecting the entire swipe on its first sample.
      if ((Math.abs(dy) >= 24 && Math.abs(dy) > Math.abs(dx) * 1.4) || this.locked()) {
        this.dragged = true;
        this.pointer = null;
        if (!this.animation) this.flush();
        return;
      }
      if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy)) return;
      this.dragged = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      p.width = this.strip.clientWidth;
      p.origin = this.offset();
      this.animation?.cancel();
      this.animation = null;
    }
    const dt = e.timeStamp - p.time;
    if (dt > 0) {
      p.speed = .6 * (e.clientX - p.last) / dt + .4 * p.speed;
      p.last = e.clientX;
      p.time = e.timeStamp;
    }
    const target = this.current() + Math.sign(dx);
    const atEdge = target < 1 || target > this.count;
    const distance = atEdge ? dx * .15 : Math.max(-p.width, Math.min(p.width, dx));
    const offset = Math.max(-2 * p.width, Math.min(2 * p.width, p.origin + distance));
    this.strip.style.transform = `translate3d(${offset}px,0,0)`;
  }

  end(e, cancelled) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    this.pointer = null;
    if (!this.dragged) {
      // Fast flicks can be coalesced into only a down and an up event.
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!cancelled && !this.locked() && Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy)) {
        const step = turnDirection(dx, dx / Math.max(1, e.timeStamp - p.time), this.strip.clientWidth);
        this.dragged = true;
        if (step) this.go(this.current() + step, true);
      }
      // Some touch browsers drop the first click after a fling. Handle a
      // stationary touch here and ignore its optional compatibility click.
      if (!cancelled && e.pointerType === 'touch' && e.timeStamp - p.time < 500 &&
          Math.hypot(e.clientX - p.x, e.clientY - p.y) < 8) {
        this.tapped = true;
        this.tap(e.target);
      }
      if (!this.animation) this.flush();
      return;
    }
    const velocity = e.timeStamp - p.time > 85 ? 0 : p.speed;
    const step = cancelled || this.locked() ? 0 : turnDirection(e.clientX - p.x, velocity, p.width);
    const target = this.current() + step;
    if (step && target >= 1 && target <= this.count) this.go(target, true);
    else this.settle(this.offset());
  }

  wheel(e) {
    if (e.ctrlKey || this.locked() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    // One trackpad gesture includes a tail of small inertial wheel events.
    const dir = Math.sign(e.deltaX);
    if (dir !== this.wheelDir || e.timeStamp - this.wheelTime > 135) {
      this.wheelDir = dir;
      this.wheelDistance = 0;
    }
    this.wheelTime = e.timeStamp;
    if (this.wheelDistance >= 24) return;
    this.wheelDistance += Math.abs(e.deltaX) * (e.deltaMode ? 24 : 1);
    if (this.wheelDistance >= 24) this.go(this.current() - dir, true);
  }

  // A late page font must not replace visible text under the user's finger.
  whenStill(page, fn) {
    const crossing = this.animation && (page - this.current()) * (page - this.from) <= 0;
    if (crossing || (this.pointer && (this.dragged || page === this.current()))) this.pending.set(page, fn);
    else fn();
  }

  flush() {
    if (this.pointer) return;
    for (const fn of this.pending.values()) fn();
    this.pending.clear();
  }

  reset() {
    this.pointer = null;
    this.settle(0);
  }
}

if (typeof module !== 'undefined') module.exports = { PageTurn, turnDirection };
