/* Listen aloud, ported from pwa/app.js (listenUrl, cachedAudio, trimAudioCache, armAudio,
   paintAudio, loadAudio, audioPlayPause, audioSkip, audioStop, audioRemember,
   audioSession, audioPosition and the element wiring) with course-aware keys.

   The narration is fetched with the user's token from the private course-audio bucket
   (<course>/<id>.mp3), kept in this build's own audio cache under a listen/ address
   inside the app's scope, and streamed back by sw.js in byte ranges: Apple's player
   needs ranges (fed a blob, an iPad sat at "playing" with its clock frozen at 0:00).
   A sliver of silence played inside the tap unlocks the element on iOS, so the real
   file can arrive whenever it arrives. One <audio> element lives outside the screens
   (index.html), so playback carries on while the user moves around the app. */

import { SUPABASE_URL, SUPABASE_ANON_KEY, NS, AUDIO_CACHE } from './config.js';
import { authToken } from './supa.js';
import { ICONS } from './view.js';

const KEEP = 12;                       // most-recent narrations kept on the phone
const LRU_KEY = `${NS}audio-lru`;
const PREFS_KEY = `${NS}prefs`;
const SPEEDS = [1, 1.25, 1.5, 0.75];
const SKIP_BACK = 15;
const SKIP_FWD = 30;
const HINT = 'Keeps playing with your screen locked - pocket the phone and go.';

const el = () => document.getElementById('policyaudio');
const $ = (id) => document.getElementById(id);
let current = null;    // { spec, p } of the reading screen showing the card
let audioFor = null;   // "<course>/<id>" loaded into the element
let audioUrl = null;   // object URL in use when playing from memory
let seeking = false;
let pausedByUser = 0;
let playingFrom = null;

function prefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; } }
function setPref(k, v) { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs(), [k]: v })); } catch { /* not kept */ } }
const speed = () => SPEEDS[Number(prefs().audioSpeed) || 0] ?? 1;
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const keyOf = (spec, p) => `${spec.id}/${p.id}`;

/** The in-scope address the player streams from; audio_ver busts the cache on a re-narration. */
const listenUrl = (spec, p) => new URL(`listen/${spec.id}/${p.id}.mp3?v=${p.audioVer ?? 0}`, location.href).href;

async function cachedAudio(spec, p) {
  const cache = await caches.open(AUDIO_CACHE);
  const key = listenUrl(spec, p);
  let res = await cache.match(key);
  if (!res) {
    const token = await authToken();
    const live = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/course-audio/${spec.id}/${p.id}.mp3`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!live.ok) {
      throw new Error(live.status === 400 || live.status === 404
        ? 'No narration on file for this one yet.' : 'Could not fetch the narration. Are you online?');
    }
    await cache.put(key, live.clone());
    res = live;
    trim(cache, spec, p);
  }
  return res;
}

/** Oldest listens leave the phone first; a superseded version of the one just fetched goes too. */
async function trim(cache, spec, p) {
  try {
    const order = JSON.parse(localStorage.getItem(LRU_KEY) || '[]');
    const keep = [...new Set([keyOf(spec, p), ...order])].slice(0, KEEP);
    localStorage.setItem(LRU_KEY, JSON.stringify(keep));
    for (const req of await cache.keys()) {
      const m = new URL(req.url).pathname.match(/\/listen\/([^/]+)\/([^/]+)\.mp3$/);
      if (!m) { await cache.delete(req); continue; }
      const k = `${m[1]}/${decodeURIComponent(m[2])}`;
      const ver = Number(new URL(req.url).searchParams.get('v')) || 0;
      if (!keep.includes(k) || (k === keyOf(spec, p) && ver !== (p.audioVer ?? 0))) await cache.delete(req);
    }
  } catch { /* a full cache is survivable; a crashed player is not */ }
}

const SILENCE = (() => {
  const n = 800;
  const b = new Uint8Array(44 + n);
  const v = new DataView(b.buffer);
  const tag = (at, s) => { for (let i = 0; i < s.length; i++) b[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + n, true); tag(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  tag(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
})();

const say = (t) => { const m = $('audmsg'); if (m) m.textContent = t; };

/** Draws the card from the element's real state. */
function paint() {
  const a = el();
  if (!a || !$('audplay') || !current) return;
  const loaded = audioFor === keyOf(current.spec, current.p) && a.duration > 0;
  $('audplay').textContent = loaded && !a.paused ? 'Pause' : loaded && a.currentTime > 1 ? 'Resume' : 'Play';
  for (const id of ['audseek', 'audback', 'audfwd', 'audstop']) $(id).disabled = !loaded;
  $('audseek').max = String(loaded ? Math.floor(a.duration) : 0);
  if (!seeking) $('audseek').value = String(loaded ? Math.floor(a.currentTime) : 0);
  $('audcur').textContent = clock(seeking ? Number($('audseek').value) : loaded ? a.currentTime : 0);
  $('auddur').textContent = loaded ? clock(a.duration) : '--:--';
}

function watchdog(key) {
  const a = el();
  const pauses = pausedByUser;
  playingFrom = null;
  setTimeout(() => {
    const progressed = playingFrom !== null && a.currentTime - playingFrom > 0.5;
    if (audioFor !== key || pausedByUser !== pauses || progressed) return;
    say('The narration has not started. Tap Play to try again.');
  }, 12000);
}

async function inMemory(res) {
  const bytes = await res.clone().arrayBuffer();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  return audioUrl;
}

async function load(spec, p) {
  const a = el();
  const key = keyOf(spec, p);
  const streamed = !!navigator.serviceWorker?.controller;
  a.src = SILENCE;                // still inside the tap: this is the unlock
  a.play().catch(() => {});
  $('audplay').disabled = true;
  say('Loading the narration...');
  let src;
  try {
    const res = await cachedAudio(spec, p);
    if (!current || keyOf(current.spec, current.p) !== key) return;   // they moved on mid-download
    src = streamed ? listenUrl(spec, p) : await inMemory(res);
  } catch (e) {
    say(e.message);
    if ($('audplay')) $('audplay').disabled = false;
    return;
  }
  if (streamed) {
    // A stream that fails before a single sound falls back to memory, once.
    a.addEventListener('error', async () => {
      if (audioFor !== key || playingFrom !== null) return;
      a.src = await inMemory(await cachedAudio(spec, p));
      a.play().catch(() => {});
    }, { once: true });
  }
  audioFor = key;
  const pos = Number((prefs().audioPos ?? {})[key]) || 0;
  if (pos > 5) a.addEventListener('loadedmetadata', () => { a.currentTime = pos - 3; }, { once: true });
  a.pause();
  a.src = src;
  a.defaultPlaybackRate = a.playbackRate = speed();
  session(spec, p);
  say(HINT);
  $('audplay').disabled = false;   // before play(): on iOS that promise can stay pending forever
  paint();
  watchdog(key);
  a.play().catch((e) => say(`Ready - tap Play to start. (${e.name})`));
}

function playPause() {
  if (!current) return;
  const a = el();
  const key = keyOf(current.spec, current.p);
  if (audioFor !== key) { load(current.spec, current.p); return; }
  if (a.paused) {
    watchdog(key);
    a.play().catch((e) => say(`This device would not start the audio (${e.name}).`));
  } else { pausedByUser++; a.pause(); }
}

function skip(seconds) {
  const a = el();
  if (!(a.duration > 0)) return;
  a.currentTime = Math.min(Math.max(0, a.currentTime + seconds), a.duration - 0.5);
  paint();
}

/** Stop is pause plus back to the start, and the saved place is forgotten. */
function stop() {
  const a = el();
  pausedByUser++;
  a.pause();
  if (a.duration > 0) a.currentTime = 0;
  if (audioFor) { const pos = { ...(prefs().audioPos ?? {}) }; delete pos[audioFor]; setPref('audioPos', pos); }
  paint();
}

function remember() {
  const a = el();
  if (!audioFor || !(a.duration > 0)) return;
  const pos = { ...(prefs().audioPos ?? {}) };
  if (a.currentTime > a.duration - 20) delete pos[audioFor];
  else pos[audioFor] = Math.floor(a.currentTime);
  setPref('audioPos', pos);
}

/** Lock screen and Control Center: title, play/pause, stop, skips, scrubber. */
function session(spec, p) {
  if (!('mediaSession' in navigator)) return;
  const a = el();
  const ms = navigator.mediaSession;
  ms.metadata = new MediaMetadata({
    title: p.title, artist: 'Policy Prep', album: spec.book ? spec.name : 'Policy Prep',
    artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
  const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported here */ } };
  on('play', () => a.play());
  on('pause', () => { pausedByUser++; a.pause(); });
  on('stop', () => stop());
  on('seekbackward', (d) => skip(-(d.seekOffset || SKIP_BACK)));
  on('seekforward', (d) => skip(d.seekOffset || SKIP_FWD));
  on('seekto', (d) => { a.currentTime = d.seekTime; paint(); });
}

function position() {
  if (!('mediaSession' in navigator)) return;
  const a = el();
  try {
    navigator.mediaSession.playbackState = audioFor && !a.paused ? 'playing' : 'paused';
    if (audioFor && a.duration > 0 && navigator.mediaSession.setPositionState) {
      navigator.mediaSession.setPositionState({ duration: a.duration, playbackRate: a.playbackRate, position: Math.min(a.currentTime, a.duration) });
    }
  } catch { /* a lock screen that cannot show position is not worth a crash */ }
}

/** The Listen card of one part, drawn into `slot`. Without narration: "Audio coming". */
export function mountAudio(slot, spec, p) {
  if (!slot) return;
  current = { spec, p };
  if (!p.hasAudio) {
    slot.innerHTML = `<div class="card audio"><div class="disc">${ICONS.audio}</div>
      <div><div class="strong" style="font-size:15px">Listen</div><div class="meta small">Audio coming. Reading works now.</div></div></div>`;
    return;
  }
  slot.innerHTML = `<div class="card listen stack tight">
      <div class="label">Listen</div>
      <input type="range" id="audseek" min="0" max="0" step="1" value="0" disabled aria-label="Position in the narration">
      <div class="row between small mutetxt"><span id="audcur">0:00</span><span id="auddur">--:--</span></div>
      <div class="audctl">
        <button class="btn quiet" id="audback" aria-label="Back 15 seconds">-15s</button>
        <button class="btn" id="audplay">Play</button>
        <button class="btn quiet" id="audstop">Stop</button>
        <button class="btn quiet" id="audfwd" aria-label="Forward 30 seconds">+30s</button>
        <button class="btn quiet" id="audspeed" aria-label="Playback speed">${speed()}x</button>
      </div>
      <div class="meta small" id="audmsg">${HINT}</div></div>`;
  // Reopening the one already loaded leaves it playing; any other part stops it.
  if (audioFor && audioFor !== keyOf(spec, p)) {
    const a = el();
    a.pause(); a.removeAttribute('src'); a.load();
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
    audioFor = null;
  }
  $('audplay').onclick = playPause;
  $('audback').onclick = () => skip(-SKIP_BACK);
  $('audfwd').onclick = () => skip(SKIP_FWD);
  $('audstop').onclick = stop;
  $('audspeed').onclick = () => {
    const i = ((Number(prefs().audioSpeed) || 0) + 1) % SPEEDS.length;
    setPref('audioSpeed', i);
    el().defaultPlaybackRate = el().playbackRate = SPEEDS[i];
    $('audspeed').textContent = `${SPEEDS[i]}x`;
  };
  // Dragging shows where you would land; letting go is the jump.
  $('audseek').addEventListener('input', () => { seeking = true; paint(); });
  $('audseek').addEventListener('change', () => {
    if (el().duration > 0) el().currentTime = Number($('audseek').value);
    seeking = false;
    paint();
  });
  paint();
}

/* The element's own events, wired once. */
function wire() {
  const a = el();
  if (!a) return;
  for (const ev of ['play', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'seeked', 'ratechange']) {
    a.addEventListener(ev, () => { paint(); position(); });
  }
  a.addEventListener('playing', () => { playingFrom = a.currentTime; if (audioFor) say(HINT); });
  a.addEventListener('seeked', () => { if (!a.paused) playingFrom = a.currentTime; });
  a.addEventListener('error', () => { if (audioFor) say(`This device could not play the narration (error ${a.error?.code}).`); });
  a.addEventListener('timeupdate', () => { if (!audioFor) return; remember(); paint(); });
}
wire();

