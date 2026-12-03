/* Offline shell for the new app (home, Updated, books), ported from pwa/sw.js.
   Course content lives in IndexedDB (content-cache.js); downloaded narration lives in
   AUDIO_CACHE and is streamed from here (see listen below).

   archive/ (the live app as it is today) sits inside this worker's scope with its own
   worker and its own caches. This worker never answers anything under archive/, and
   only ever deletes old copies of its OWN shell, so neither can break the other.
   Prod: the shell cache is 'policy-prep-b<BUILD>', which purges the old live app's
   'policy-prep-b49' on activation; the archive's cache is 'policy-prep-archive-b..',
   which this prefix does not match.

   tools/build.mjs rewrites the ENV line for dist/prod; tools/check-shell.mjs fails if
   SHELL and the folder disagree or if these names drift from config.js. */
const ENV = 'test';
const BUILD = 100;
const NAMES = {
  test: { shell: 'pptest-shell-', audio: 'pptest-audio-v1' },
  prod: { shell: 'policy-prep-b', audio: 'pp2-audio-v1' },
};
const CACHE = `${NAMES[ENV].shell}${BUILD}`;
const AUDIO_CACHE = NAMES[ENV].audio;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'ui.css',
  'app.js', 'audio.js', 'auth.js', 'config.js', 'content-cache.js', 'data.js', 'engine.js', 'home.js',
  'mock-exam.js', 'model.js', 'pdfview.js', 'prefs.js', 'progress.js', 'quiz.js', 'read.js',
  'report.js', 'settings.js', 'signin.js', 'store.js', 'study.js', 'supa.js', 'sync.js', 'view.js'];

const SCOPE = new URL('./', self.location.href).pathname;
const ARCHIVE = `${SCOPE}archive/`;

/* Half a build is worse than an old one: every module is fetched with the HTTP cache
   bypassed so a fresh file can never run beside a stale one (pwa/sw.js, 21 Aug 2026). */
const RELOAD = (req) => fetch(req, { cache: 'reload' });

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => RELOAD(new Request(u, { cache: 'reload' }))
        .then((res) => (res.ok ? c.put(u, res) : null)))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith(NAMES[ENV].shell) && k !== CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/* Narration, streamed from the device in byte ranges, the way Apple's player needs it. */
let held = { url: null, buf: null };   // the file being played, kept between range requests

async function listen(req) {
  if (held.url !== req.url) {
    const hit = await (await caches.open(AUDIO_CACHE)).match(req.url);
    if (!hit) return new Response('', { status: 404 });
    held = { url: req.url, buf: await hit.arrayBuffer() };
  }
  const { buf } = held;
  const size = buf.byteLength;
  const base = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!m) return new Response(buf, { status: 200, headers: { ...base, 'Content-Length': String(size) } });
  let start;
  let end;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }   // last N bytes
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) {
    return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
  });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Never touch Supabase or any other origin: a cached API answer would show stale scores.
  if (url.origin !== self.location.origin) return;
  // The archive answers for itself (its own worker, or the network before that installs).
  if (url.pathname.startsWith(ARCHIVE) || url.pathname === ARCHIVE.slice(0, -1)) return;
  if (url.pathname.startsWith(`${SCOPE}listen/`)) { e.respondWith(listen(e.request)); return; }
  // Network first so a deployed fix arrives; this build's own cache when there is no signal.
  e.respondWith(
    RELOAD(e.request)
      .then((res) => {
        const copy = res.clone();
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: false })
        .then((r) => r || c.match('index.html')))),
  );
});
