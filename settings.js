/* Settings: this person's own study settings, the same ones the archive side has
   (pwa/app.js: the "Yours" card in index.html 215-235, paintSettings 1350-1360, the
   prefSpeak / prefPass / prefUnlock handlers 1931-1971). In prod they are stored under
   the archive's key, so one setting applies on both sides.

   House rule (owner, binding): the pass rules are constants in engine.js; the only
   personal dials are the pass mark (50-100) and these switches. Nothing else goes here.
   Password, account and the master tools stay on the archive side (link below).
   Replay the tour runs the welcome tour again (tour.js). */

import { setPref, speakOn, setSpeak, unlockedAll, passMark } from './prefs.js';
import { esc } from './view.js';
import { startTour } from './tour.js';
import { rpc } from './supa.js';

const toggle = (id, on, label) => `<button class="toggle" id="${id}" aria-pressed="${on}">
    <span>${esc(label)}</span><span class="sw" aria-hidden="true"></span></button>`;

/** Draws Settings in `el`. `back` is the address to return to. */
export function renderSettings(el, back, go) {
  el.innerHTML = `<div class="top"><button class="pill-btn" id="back" data-tour="st-back">‹ Back</button></div>
    <h1 class="hero" style="font-size:28px;margin:8px 0 16px">Settings</h1>
    <div class="stack">
      <div class="card stack tight" data-tour="st-speak">
        <div class="label">Yours</div>
        ${toggle('prefSpeak', speakOn(), 'Read questions and answers aloud')}
        <div class="meta small">Uses the phone's own voice. Off unless you switch it on.</div>
      </div>
      <div class="card stack tight" data-tour="st-pass">
        <label class="label" for="prefPass">My pass mark (percent)</label>
        <input class="search" type="number" id="prefPass" min="50" max="100" inputmode="numeric" value="${passMark()}">
        <div class="meta small">The score a sitting needs before a section can clear, for you alone. 90 is the
          standard and the default. Every cleared section keeps a record of the score and the mark it was cleared with.</div>
      </div>
      <div class="card stack tight" data-tour="st-unlock">
        ${toggle('prefUnlock', unlockedAll(), 'Let me study any section, in any order')}
        <div class="meta small">Locked order is how the course is meant to be taken: one section until it is
          clear. Switch this on if you only want one particular area.</div>
      </div>
      <a class="btn quiet wide" href="archive/" style="text-decoration:none" data-tour="st-account">Password &amp; account (Archive side)</a>
      <button class="btn quiet wide" id="replaytour" data-tour="st-tour">Replay the tour</button>
      <div id="actslot"></div>
      <div class="meta small" id="setmsg" role="status"></div>
    </div>`;
  window.scrollTo(0, 0);
  const $ = (id) => el.querySelector(`#${id}`);
  const flip = (b) => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); return on; };
  $('back').onclick = () => go(back || '#/');
  $('replaytour').onclick = () => startTour(go);
  // The owner's Activity screen: the link is added only for a master account.
  rpc('is_master').then((m) => {
    if (m === true && $('actslot')) $('actslot').innerHTML = '<a class="btn quiet wide" href="#/activity" style="text-decoration:none">Activity</a>';
  }).catch(() => {});
  $('prefSpeak').onclick = function () { setSpeak(flip(this)); };
  $('prefUnlock').onclick = function () { setPref('unlockAll', flip(this)); };
  // Clamped 50-100 on the way in, exactly as pwa (app.js:1965), so a typo can neither
  // make sections free nor make them impossible.
  $('prefPass').onchange = function () {
    const n = Math.min(100, Math.max(50, Number(this.value) || 90));
    this.value = n;
    setPref('passMark', n);
    $('setmsg').textContent = `Pass mark ${n}%.`;
  };
}
