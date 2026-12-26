'use strict';
/* مِرْداد — Service Worker للعمل بدون إنترنت.
   يُخزّن ملفات التطبيق والنموذج ومكتبة ONNX عند أول زيارة ليعمل لاحقًا بلا شبكة. */

const APP = 'mirdad-app-v52';
const RUNTIME = 'mirdad-rt-v35';
const MUSHAF = 'mirdad-mushaf-v1';
const APP_FILES = [
  './',
  './index.html','./reader-panel.css?v=51','./ui.css?v=51', './common.js?v=51','./portal.css?v=52','./schedule.js?v=46',
  './style.css?v=51','./entry.js?v=51','./surah-frame.svg','./mark.svg',
  './fonts/alexandria.woff2','./fonts/amiri.woff2','./fonts/amiri-bold.woff2','./fonts/amiri-quran.woff2',
  './fonts/ibm-plex-sans-arabic.woff2','./fonts/ibm-plex-sans-arabic-bold.woff2',
  './app.js?v=52','./listen.js?v=48','./listen.css?v=51','./offline.js?v=52','./reader-tools.js?v=52',
  './hifz-data.js?v=46','./hifz-engine.js?v=46','./hifz-draw.js?v=46','./plan-logo-r.png','./plan-logo-m.png',
  './asr-worker.js?v=44',
  './quran-data.js',
  './quran-engine.js?v=44',
  './quran-helpers.js?v=31',
  './quran-match.js?v=44',
  './live-audio.js?v=44',
  './capture-worklet.js?v=44',
  './mushaf-index.js?v=31',
  './page-turn.js?v=52','./mushaf-view.js?v=52',
  './manifest.json'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(APP);
    await Promise.all(APP_FILES.map(url => cache.add(url).catch(() => null)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== 'mirdad-engine-v1' && k !== APP && k !== RUNTIME && k !== MUSHAF && !k.startsWith('mirdad-quran-asr-')).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if(url.origin===self.location.origin&&url.pathname.startsWith('/mirdad-runtime/')){
    e.respondWith(caches.open('mirdad-engine-v1').then(async c=>(await c.match(req))||new Response('',{status:404})));return;
  }
  if(url.hostname==='huggingface.co'&&url.pathname.includes('/Abdou/quran-asr-small/'))return;
  // Mushaf pages (JSON from sard-rasd via jsdelivr-gh) and QCF fonts (tarteel): cache-first for offline tasmee'.
  const isMushafPage = url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/sard-rasd') && url.pathname.includes('/public/data/mushaf/');
  const isMushafFont = url.hostname === 'static-cdn.tarteel.ai' ||
    (url.hostname === 'cdn.jsdelivr.net' && url.pathname.endsWith('/QCF4_QBSML.woff2'));
  if (isMushafPage || isMushafFont) {
    e.respondWith(cacheFirstRemote(req, MUSHAF));
    return;
  }
  if (url.hostname === 'huggingface.co' || url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(swr(req, RUNTIME));
    return;
  }

  // Admin and teacher pages: always network, never cached — avoids stale shells.
  const isAdminArea = url.origin === self.location.origin &&
    (url.pathname.startsWith('/admin') || url.pathname.startsWith('/teacher') ||
     url.pathname === '/admin.html' || url.pathname === '/teacher.html' ||
     url.pathname === '/admin.js' || url.pathname === '/teacher.js' || url.pathname === '/xlsx.js');
  if (isAdminArea) { e.respondWith(fetch(req)); return; }
  if (url.origin === self.location.origin && req.mode==='navigate') {
    e.respondWith(fetch(req).catch(()=>cacheFirst(req)));return;
  }
  if (url.origin === self.location.origin) {
    e.respondWith(cacheFirst(req));
    return;
  }
});

async function cacheFirst(req) {
  const cache = await caches.open(APP);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const old = await cache.match(req,{ignoreSearch:true});
    if(old)return old;
    if(req.mode!=='navigate')throw e;
    const shell = await cache.match('./index.html');
    if (shell) return shell;
    throw e;
  }
}

async function swr(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const fetchPromise = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await fetchPromise) || new Response('offline', { status: 503 });
}

// Cache-first for the mushaf's JSON pages and QCF fonts — once downloaded they are
// kept so the student can continue even without internet.
async function cacheFirstRemote(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone()).catch(()=>{});
    return res;
  } catch (e) {
    return new Response('offline', { status: 503 });
  }
}
