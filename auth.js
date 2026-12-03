/* Sign-in, the device lock, revocation and the update push, ported from pwa/app.js
   (doAuth, claimThisDevice, enforceAccess, obeyMinBuild, the sign-out wiring).
   No sign-up and no buying here: accounts are made by the master on the archive side.

   Wiping: every key this build owns starts with NS; the device id is shared on purpose
   and is never wiped. Only the prod build (WIPE_LEGACY) also clears the archive side's
   copy of the account, because there the two share one sign-in. The test copy never
   touches the live app's storage. The page is then reloaded, so nothing of the old
   account survives in memory either; the reason rides across in sessionStorage. */

import { signIn, signOut, rpc, db, deviceId, deviceLabel } from './supa.js';
import { NS, BUILD, TEST_COPY, WIPE_LEGACY, LEGACY, AUDIO_CACHE } from './config.js';
import { clearAllContent } from './content-cache.js';
import { esc } from './view.js';

const MSG_KEY = `${NS}authmsg`;

async function wipeLocal() {
  try {
    const mine = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(NS)) mine.push(k);
    }
    mine.forEach((k) => localStorage.removeItem(k));
    if (WIPE_LEGACY) LEGACY.localStorage.forEach((k) => localStorage.removeItem(k));
  } catch { /* storage refused: nothing was kept either */ }
  await clearAllContent().catch(() => {});
  if (WIPE_LEGACY) await clearAllContent(LEGACY.indexedDB).catch(() => {});
  if ('caches' in window) {
    await caches.delete(AUDIO_CACHE).catch(() => {});
    if (WIPE_LEGACY) await caches.delete(LEGACY.audioCache).catch(() => {});
  }
}

/** Signs out, clears this account from the phone, and starts the app over on the
    sign-in screen with `message` shown there. */
export async function leave(message = '') {
  signOut();
  await wipeLocal();
  try { if (message) sessionStorage.setItem(MSG_KEY, message); } catch { /* shown nowhere, still signed out */ }
  location.replace(location.pathname + location.search);
}

/* The device lock, client side. The server refuses content to any device but the
   registered one regardless; this says WHY the screen would otherwise be empty. */
export async function claimThisDevice() {
  try {
    const r = await rpc('claim_device', { p_device_id: deviceId(), p_label: deviceLabel() });
    if (r?.ok) return true;
    await leave(`This account is locked to ${r?.holder ? `another device (${r.holder})` : 'another device'}.`
      + ' Ask the person who sold you access to release it, then sign in again.');
    return false;
  } catch {
    // Offline at boot: the server still refuses content if this device lost the slot.
    return true;
  }
}

/* Revoke means revoked (Anton, 22 Sep 2026): on every open and sync the phone asks
   whether access still stands; a no scrubs everything local and says so. Offline
   fails open: a basement is not a revocation. */
export async function enforceAccess() {
  try {
    const state = await rpc('my_access');
    if (state === 'ok') return true;
    await leave(state === 'expired'
      ? 'Your access has expired. Renew with the person who sold you access, then sign in again.'
      : 'Your access has been revoked. If you believe this is a mistake, contact the person who sold you access.');
    return false;
  } catch { return true; }
}

/* The master's update push. app_release.min_build is the floor; a phone below it reloads
   into the newest build now. Once per app-open per floor, so it can never loop. Read
   only: this app never writes app_release or app_settings. */
export async function obeyMinBuild() {
  let floor = 0;
  try {
    const rows = await db('app_release?select=min_build&limit=1');
    floor = Number(rows?.[0]?.min_build) || 0;
  } catch { return; }
  if (floor <= BUILD || !navigator.onLine) return;
  try {
    if (sessionStorage.getItem(`${NS}forced`) === String(floor)) return;
    sessionStorage.setItem(`${NS}forced`, String(floor));
  } catch { return; }
  navigator.serviceWorker?.getRegistration?.().then((r) => r?.update()).catch(() => {});
  location.reload();
}

/** The sign-in screen. `onIn` runs once this device holds the account's slot. */
export function renderSignIn(root, onIn) {
  let msg = '';
  try { msg = sessionStorage.getItem(MSG_KEY) || ''; sessionStorage.removeItem(MSG_KEY); } catch { /* none */ }
  root.innerHTML = `<main><div style="padding:56px 4px 0">
      <div class="eyebrow">Policy Prep</div>
      <div class="hero">Sign in</div>
    </div>
    <form class="stack" id="authform" style="padding-top:28px" novalidate>
      ${TEST_COPY ? '<div class="card"><div class="label" style="color:var(--warn)">Test copy</div><div class="meta2" style="margin-top:4px">This is a private test copy. Sign in with the account you already have.</div></div>' : ''}
      <input class="search" id="email" type="email" autocomplete="username" placeholder="Email" aria-label="Email">
      <input class="search" id="password" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password">
      <button class="btn big wide" id="signin" type="submit">Sign in</button>
      <div class="meta2" id="authmsg" role="status">${esc(msg)}</div>
    </form></main>`;
  const say = (t) => { root.querySelector('#authmsg').textContent = t; };
  root.querySelector('#authform').onsubmit = async (e) => {
    e.preventDefault();
    // Lowercased: Supabase stores emails lowercase, and a phone keyboard capitalises.
    const email = root.querySelector('#email').value.trim().toLowerCase();
    const password = root.querySelector('#password').value;
    if (!email || !password) { say('Email and password, please.'); return; }
    say('Signing in...');
    const btn = root.querySelector('#signin');
    btn.disabled = true;
    try {
      const d = await signIn(email, password);
      if (!d.access_token) { say('That account is not ready yet. Check your email, then sign in.'); btn.disabled = false; return; }
      if (!(await claimThisDevice())) return;
      onIn();
    } catch (err) { say(err.message); btn.disabled = false; }
  };
}
