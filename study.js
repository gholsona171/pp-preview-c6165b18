/* Study tab of a course: overall ring, the part up next (or the paused test), and every
   part with its state (grouped by series on the Updated side). For a book this is the
   book's own screen, #/book/<n>, with the book's title. The report itself opens per
   pillar from the Read screen (each pillar is its own document on the server). */

import { href } from './data.js';
import { overview, groupParts, startSession, titleOf, stateOf, one, count, CONFIG } from './model.js';
import { esc, ring, statusText } from './view.js';
import { endSession } from './quiz.js';

/** One part as a tappable row: title (and pages for a book) on the left, state on the right. */
export function partRow(i) {
  return `<button class="prow ${i.status === 'focus' ? 'infocus' : i.status}"
    data-open="${esc(i.id)}" aria-label="${esc(`${i.title}${i.detail ? `, ${i.detail}` : ''}, ${statusText(i)}`)}">
    <span class="t">${esc(i.title)}${i.detail ? `<span class="d">${esc(i.detail)}</span>` : ''}</span>
    <span class="s">${esc(statusText(i))}</span></button>`;
}

export function renderStudy(el, course, go) {
  const spec = course.spec;
  const o = overview(course);
  const open = stateOf(course).open;
  const focus = o.infos.find((i) => i.id === o.focus);

  const upNext = open ? `<div class="card focus">
      <div class="label">Paused test</div>
      <div class="card-big">${esc(titleOf(course, open.currentId))}</div>
      <div class="meta2">${open.answered} of ${open.questions.length} answered · ${open.right} right</div>
      <div class="row" style="margin-top:14px">
        <button class="btn" id="resume">Resume</button>
        <button class="btn ghost" id="endnow">End and score</button>
      </div></div>`
    : focus ? `<div class="card focus">
      <div class="label">Up next</div>
      <div class="card-big">${esc(focus.title)}</div>
      <div class="meta2">${focus.count} ${focus.count === 1 ? 'question' : 'questions'}${focus.detail ? ` · ${esc(focus.detail)}` : ''} · ${CONFIG.PASS_PCT}% unlocks the next</div>
      ${focus.stats.answered ? `<div class="meta small" style="margin-top:6px">${esc(focus.gate.reason)}</div>` : ''}
      <div class="row" style="margin-top:14px">
        <button class="btn" id="startfocus">Start test</button>
        <button class="btn ghost" id="readfocus">Read · Listen</button>
      </div></div>`
    : `<div class="card focus"><div class="label">All clear</div>
      <div class="card-big">Every ${one(course)} passed</div>
      <div class="meta2">Tap any ${one(course)} below to read or revise it, or sit a mock exam.</div></div>`;

  const groups = groupParts(course, o.infos).map((g) => {
    const passed = g.items.filter((i) => i.status === 'passed').length;
    return `<h2 class="sec">${esc(g.name)} <span class="mutetxt">· ${passed} of ${g.items.length}</span></h2>
      <div class="stack tight">${g.items.map(partRow).join('')}</div>`;
  }).join('');

  const bookHead = spec.book ? `<div class="meta" style="margin-top:2px">${esc(course.policies[0]?.source ?? '')}</div>` : '';

  el.innerHTML = `<div class="top"><h1>${spec.book ? esc(spec.name) : 'Study'}</h1>
      <button class="pill-btn" id="switch">${esc(spec.name)} · switch</button></div>
    ${bookHead}
    <div class="stack" style="margin-top:8px">
      <div class="card ring-card">
        ${ring(o.passed, o.total, 96, `${o.passed} of ${count(course, o.total)} passed`)}
        <div>
          <div class="meta">of ${count(course, o.total)} passed</div>
          <div class="meta" style="margin-top:6px">Average <b class="strong">${o.accuracy === null ? '--' : `${o.accuracy}%`}</b>
            <span class="small">right</span></div>
          <div class="meta ${o.repeatMisses ? 'warntxt' : ''}" style="margin-top:6px">${o.repeatMisses
            ? `${o.repeatMisses} ${o.repeatMisses === 1 ? 'repeat miss' : 'repeat misses'} to fix` : 'No repeat misses'}</div>
        </div>
      </div>
      ${upNext}
    </div>
    ${groups}`;

  const on = (id, fn) => { const b = el.querySelector(`#${id}`); if (b) b.onclick = fn; };
  on('switch', () => go('#/'));
  on('resume', () => go(href(spec, 'test')));
  on('endnow', () => endSession(course, go));
  on('startfocus', () => { if (startSession(course)) go(href(spec, 'test')); });
  on('readfocus', () => go(href(spec, 'read', focus.id)));
  el.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => go(href(spec, 'read', b.dataset.open)); });
}
