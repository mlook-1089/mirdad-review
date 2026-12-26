'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

test('the offline download and service worker use the same app cache', () => {
  const version = read('sw.js').match(/const APP = '(mirdad-app-v\d+)'/)[1];
  assert.ok(read('offline.js').includes("caches.open('" + version + "')"));
});

test('the student shell caches matching versions of its scripts, styles and local assets', () => {
  const worker = read('sw.js').split('const APP_FILES = [')[1].split('];')[0];
  const files = new Set([...worker.matchAll(/'\.\/([^']*)'/g)].map(m => m[1]));
  const html = read('index.html');
  const assets = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:href|src)="\/?([^"]+)"/g)].map(m => m[1]);
  const styles = assets.filter(file => file.includes('.css')).map(file => read(file.split('?')[0]));
  for (const css of styles) {
    for (const match of css.matchAll(/url\(["']?\/?((?:fonts\/)?[\w-]+\.(?:woff2|webp|svg))["']?\)/g)) assets.push(match[1]);
  }
  for (const name of assets) assert.ok(files.has(name), name + ' missing from service worker');
  for (const file of files) {
    if (file) assert.ok(fs.existsSync(path.resolve(__dirname, '..', file.split('?')[0])), file);
  }
});
