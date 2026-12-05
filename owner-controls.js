/* #/controls (masters only, Anton 5 Dec 2026): the owner's app-wide controls from the
   archive's Settings, brought to the Updated side so the archive is no longer needed for
   anything (archive/index.html "Updates" and "Switches" cards, archive/app.js
   saveSettings and pushbuild):

   - Push this build to every phone: sets app_release.min_build (this side's floor, read by
     auth.js obeyMinBuild) to this build. Needs migration 042 (master may update
     app_release); before it, the write is refused and the screen says so.
   - Keep the database awake (app_settings.keepalive).
   - The switches everyone obeys: allow_self_signup, show_pdf, require_read_first
     (app_settings, read by prefs.js pullSwitches on every sync).

   Both tables only let a master update them (RLS). A refused write comes back as success
   with no rows, so an empty answer is treated as the refusal it is. */

import { db, rpc } from './supa.js';
import { esc } from './view.js';
import { BUILD } from './config.js';
import { pullSwitches } from './prefs.js';

const SWITCHES = [
  ['keepalive', 'Keep the database awake',
    'The free database naps after a week of total silence. A daily ping prevents that. Turn this off once the plan is upgraded or enough people use the app every day.'],
  ['allow_self_signup', 'Let strangers create their own account', 'Off: only people you add on the Customers screen can sign in.'],
  ['show_pdf', 'Offer the original PDF', 'The Open the original PDF button on every policy.'],
  ['require_read_first', 'Make them read the policy before testing it', 'A policy\'s test stays shut until its reading has been opened.'],
];

const toggle = (id, on, label) => `<button class="toggle" data-sw="${id}" aria-pressed="${on}">
    <span>${esc(label)}</span><span class="sw" aria-hidden="true"></span></button>`;

export async function renderControls(el, go) {
  el.innerHTML = '<div class="loading">Loading</div>';
  let master = false;
  try { master = (await rpc('is_master')) === true; } catch { master = false; }
  if (!master) { el.innerHTML = '<div class="loading">Not available</div>'; return; }
  let set = {};
  let floor = 0;
  try {
    const [a, b] = await Promise.all([
      db(`app_settings?select=${SWITCHES.map(([k]) => k).join(',')}&limit=1`),
      db('app_release?select=min_build&limit=1'),
    ]);
    set = a?.[0] ?? {};
    floor = Number(b?.[0]?.min_build) || 0;
  } catch (e) {
    el.innerHTML = `<div class="loading">Could not load the controls. ${esc(e.message)}</div>`;
    return;
  }

  el.innerHTML = `<div class="top"><button class="pill-btn" id="back">‹ Back</button></div>
    <h1 class="hero" style="font-size:28px;margin:8px 0 6px">App controls</h1>
    <div class="meta small" style="margin-bottom:14px">Only you see this. Everything here applies to everyone using the app.</div>
    <div class="stack">
      <div class="card stack tight">
        <div class="label">Updates</div>
        <div class="meta small">This is build ${BUILD}. Phones are made to update when they are below build ${floor || 'none'}.
          Push makes every phone below build ${BUILD} reload into the newest one the next time it opens or syncs.</div>
        <button class="btn ghost wide" id="push">Push this build to every phone</button>
        <div class="meta small tealtxt" id="pushmsg" role="status"></div>
      </div>
      <div class="card stack">
        <div class="label">Switches</div>
        ${SWITCHES.map(([k, label, why]) => `<div class="stack tight">${toggle(k, set[k] === true, label)}
          <div class="meta small">${esc(why)}</div></div>`).join('')}
        <button class="btn wide" id="save">Save switches</button>
        <div class="meta small tealtxt" id="savemsg" role="status"></div>
      </div>
      <div class="meta small">Reading aloud, the pass mark and the rest of each person's own settings are theirs, in their own Settings.</div>
    </div>`;
  window.scrollTo(0, 0);
  const $ = (id) => el.querySelector(`#${id}`);
  $('back').onclick = () => go('#/settings');
  el.querySelectorAll('[data-sw]').forEach((b) => {
    b.onclick = () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); $('savemsg').textContent = 'Not saved yet.'; };
  });
  const offline = (e) => (navigator.onLine ? e.message : 'Needs a connection. Try again on signal.');

  $('save').onclick = async () => {
    const body = { updated_at: new Date().toISOString() };
    el.querySelectorAll('[data-sw]').forEach((b) => { body[b.dataset.sw] = b.getAttribute('aria-pressed') === 'true'; });
    $('save').disabled = true;
    $('savemsg').textContent = 'Saving...';
    try {
      const rows = await db('app_settings?id=eq.true', { method: 'PATCH', body, prefer: 'return=representation' });
      if (!Array.isArray(rows) || !rows.length) throw new Error('Only the master account can change these.');
      await pullSwitches();
      $('savemsg').textContent = 'Saved. Every phone picks this up on its next sync.';
    } catch (e) { $('savemsg').textContent = offline(e); }
    $('save').disabled = false;
  };

  $('push').onclick = async () => {
    const b = $('push');
    if (b.dataset.armed !== '1') {
      b.dataset.armed = '1';
      b.textContent = 'Sure? Every phone reloads';
      setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Push this build to every phone'; }, 4000);
      return;
    }
    b.disabled = true;
    $('pushmsg').textContent = 'Setting the floor...';
    try {
      const rows = await db('app_release?id=eq.true', { method: 'PATCH', body: { min_build: BUILD }, prefer: 'return=representation' });
      if (!Array.isArray(rows) || !rows.length) throw new Error('The database did not accept it (it needs the one-time owner permission).');
      $('pushmsg').textContent = `Done. Every phone below build ${BUILD} reloads itself on its next open or sync.`;
    } catch (e) { $('pushmsg').textContent = offline(e); }
    b.disabled = false;
  };
}
