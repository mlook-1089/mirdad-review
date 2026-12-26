'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
require('../mushaf-index');
require('../mushaf-layout');

test('all printed pages, surah openings and verse markers are present locally in order', () => {
  const headings = [], openings = [], verses = [], families = new Set();
  assert.equal(MUSHAF_LAYOUT.length, 605);
  for (let p = 1; p <= 604; p++) {
    const [family, lines] = MUSHAF_LAYOUT[p];
    families.add(family);
    assert.equal(lines.length, p <= 2 ? 8 : 15);
    for (const line of lines) {
      if (typeof line === 'number') {
        if (line) headings.push(line);
        else openings.push(headings.at(-1));
        continue;
      }
      for (const [s, a, , end] of line) {
        const key = s + ':' + a;
        assert.equal(MUSHAF_INDEX[key], p, key);
        if (end) verses.push(key);
      }
    }
  }
  assert.equal(families.size, 47);
  assert.deepEqual(headings, Array.from({length:114}, (_, i) => i+1));
  assert.deepEqual(openings, headings.filter(n => n !== 1 && n !== 9));
  assert.equal(verses.length, 6236);
  assert.deepEqual(verses, Object.keys(MUSHAF_INDEX));
});

test('word targets match the recitation timings without counting verse or quarter markers', () => {
  const timings = require('../words-husary.json');
  const counts = new Map();
  for (const [, lines] of MUSHAF_LAYOUT.slice(1)) {
    for (const line of lines) {
      if (!Array.isArray(line)) continue;
      for (const [s,a,words] of line) {
        const key = s + ':' + a;
        counts.set(key, (counts.get(key) || 0) + Array.from(words).length);
      }
    }
  }
  for (const key of Object.keys(MUSHAF_INDEX)) {
    const [s,a] = key.split(':');
    assert.equal(counts.get(key), timings[s-1][a-1].length / 2, key);
  }
});
