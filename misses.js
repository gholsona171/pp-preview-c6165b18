/* "My misses" (Anton, 5 Dec 2026): a test, on the Exam tab, of every fact still unfixed —
   missed once or a repeat miss, last answer wrong — from every part of the course, mixed.

   The one rule, picked by Anton: a right answer clears a fact only when the last miss on it
   is at least a day old (WAIT_MS). Right inside that day is shown as right but is not
   recorded, so the fact stays on the list until it is answered right a day or more after
   the miss. That keeps "cleared" meaning learned, not just seen a minute ago. A wrong
   answer is always recorded: it is a real miss, the same as one in a regular test.

   Recorded answers go into the course's progress like any test answer, so the engine's
   own rules (engine.js itemStats, gate) take them as they come. When the last thing in
   a part's way was a repeat miss and it clears here, the part is marked passed here.

   One fact per question, and where a fact has more than one question, a different one from
   the question last missed, so the fact is what is tested and not the wording. Choices are
   dealt in a new order (choice-mix.js). The running test lives in the course store
   (state.drill), so leaving and coming back resumes it. */

import { href } from './data.js';
import { stateOf, titleOf, one } from './model.js';
import { itemStats, gate } from './engine.js';
import { storeFor } from './store.js';
import { passMark } from './prefs.js';
import { mixChoices } from './choice-mix.js';
import { esc, ICONS, plural } from './view.js';
import { kick } from './sync.js';
import { readCite } from './read.js';
import { explainHtml, wireExplain } from './quiz.js';

export const WAIT_MS = 24 * 60 * 60 * 1000;
export const PER_SITTING = 20;
const KEYS = 'ABCD';

/** Every unfixed fact in the course: { policyId, itemId, label, wrong, repeat, lastAt, ready, lastQ }. */
export function unfixed(course, now = Date.now()) {
  const progress = stateOf(course).progress;
  const out = [];
  for (const p of course.policies) {
    for (const item of course.items[p.id]?.items ?? []) {
      const s = itemStats(progress, item.id);
      if (!s.seen || s.resolved) continue;
      const mine = progress.answers.filter((a) => a.itemId === item.id);
      out.push({ policyId: p.id, itemId: item.id, label: item.label, wrong: s.wrong, repeat: s.leech,
        lastAt: s.lastAt, ready: now - s.lastAt >= WAIT_MS, lastQ: mine[mine.length - 1]?.questionId });
    }
  }
  return out;
}

const shuffled = (list) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** Up to PER_SITTING facts: ready repeat misses, ready single misses, then the ones still waiting. */
function deal(course) {
  const facts = unfixed(course);
  const group = (ready, repeat) => shuffled(facts.filter((f) => f.ready === ready && f.repeat === repeat));
  const picked = [...group(true, true), ...group(true, false), ...group(false, true), ...group(false, false)].slice(0, PER_SITTING);
  const questions = [];
  for (const f of picked) {
    const qs = (course.banks[f.policyId]?.questions ?? []).filter((q) => q.itemId === f.itemId);
    const fresh = qs.filter((q) => q.id !== f.lastQ);
    const q = shuffled(fresh.length ? fresh : qs)[0];
    if (q) questions.push(mixChoices(q));
  }
  return questions;
}

const saveOf = (course) => storeFor(course.spec).save();

/** The card on the Exam tab: what is waiting, and Start or Resume. */
export function missesCard(course, go) {
  const d = stateOf(course).drill;
  const facts = unfixed(course);
  const repeat = facts.filter((f) => f.repeat).length;
  const ready = facts.filter((f) => f.ready).length;
  const resume = d && !d.finished;
  const body = !facts.length && !resume
    ? `<div class="meta2" style="margin-top:6px">Nothing to fix. Every fact you miss lands here.</div>`
    : `<div class="card-big">${plural(facts.length, 'fact')} to fix</div>
      <div class="meta2" style="margin-top:6px">${plural(repeat, 'repeat miss', 'repeat misses')} · ${facts.length - repeat} missed once,
        from every ${one(course)}. ${ready} ready to clear${facts.length - ready ? `, ${facts.length - ready} clear tomorrow` : ''}.
        A fact clears when you get it right a day or more after you last missed it.</div>
      <div class="row" style="margin-top:14px"><button class="btn" id="missgo">${resume
        ? `Resume · ${d.i + 1} of ${d.questions.length}` : `Start · ${Math.min(PER_SITTING, facts.length)} questions`}</button></div>`;
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `<div class="label">My misses</div>${body}`;
  const b = el.querySelector('#missgo');
  if (b) {
    b.onclick = () => {
      const state = stateOf(course);
      if (!resume) {
        state.drill = { questions: deal(course), i: 0, choice: null, outcome: [], passed: [], finished: false };
        saveOf(course);
      }
      go(href(course.spec, 'misses'));
    };
  }
  return el;
}

/** Records one answer. Returns 'cleared' | 'wait' | 'miss'. */
function record(course, q, n) {
  const state = stateOf(course);
  const now = Date.now();
  const correct = n === q.answer;
  const s = itemStats(state.progress, q.itemId);
  const unfixedNow = s.seen > 0 && !s.resolved;
  if (correct && unfixedNow && now - s.lastAt < WAIT_MS) return 'wait';
  state.progress.answers.push({ at: now, policyId: q.policyId, itemId: q.itemId, questionId: q.id,
    choice: Array.isArray(q.order) ? q.order[n] : n, correct });
  if (!correct) return 'miss';
  // A repeat miss may have been the last thing between this part and a pass.
  const id = q.policyId;
  const g = gate(id, course.items[id], state.progress, course.banks[id], false, passMark());
  if (g.passed && !state.passed[id]) {
    state.passed[id] = { at: now, pct: g.bestPct, mark: g.mark };
    state.drill.passed.push(id);
  }
  return 'cleared';
}

const VERDICT = {
  cleared: '<b class="ok">Correct. Cleared.</b>',
  wait: '<b class="ok">Correct.</b> You missed this less than a day ago, so it clears when you get it right again tomorrow or later.',
};

/** #/misses: the running test, or its summary once finished. */
export function renderMisses(el, course, go) {
  const spec = course.spec;
  const state = stateOf(course);
  const d = state.drill;
  if (!d || !d.questions.length) { state.drill = null; saveOf(course); return go(href(spec, 'exam')); }
  if (d.finished) return summary(el, course, go);
  const q = d.questions[d.i];
  const answered = d.choice !== null;
  const last = d.i === d.questions.length - 1;
  const res = d.outcome[d.i];
  const cls = (n) => (!answered ? '' : n === q.answer ? ' right' : n === d.choice ? ' wrong' : '');

  el.classList.add('qscreen');
  el.innerHTML = `<div class="qhead">
      <div class="track" aria-hidden="true"><i style="flex:${d.i + (answered ? 1 : 0) || 0.001}"></i><b style="flex:${d.questions.length - d.i - (answered ? 1 : 0) || 0.001}"></b></div>
      <div class="qline"><span>My misses</span><span>Q${d.i + 1} of ${d.questions.length}</span></div>
      <div class="review-tag">${esc(titleOf(course, q.policyId))}</div>
    </div>
    <div class="stack tight">
      <div class="stem">${esc(q.stem)}</div>
      ${q.choices.map((c, n) => `<button class="choice${cls(n)}" data-n="${n}" ${answered ? 'disabled' : ''}>
        <span class="k">${KEYS[n]}</span><span>${esc(c)}</span></button>`).join('')}
      ${answered ? `<div class="feedback" role="status">
        ${VERDICT[res] ?? `<b class="no">Not this time.</b> The answer is ${KEYS[q.answer]}.`}
        ${esc(q.why || '')}
        ${q.cite ? `<div class="cite">"${esc(q.cite)}"</div>
          <button class="citelink" id="readcite">Read it in ${esc(titleOf(course, q.policyId))} ›</button>` : ''}</div>
        ${explainHtml(q)}` : ''}
    </div>
    <div class="qfoot">
      <button class="iconbtn" id="pause" aria-label="Pause">${ICONS.pause}</button>
      <button class="btn big" style="flex:1" id="next" ${answered ? '' : 'disabled'}>${last ? 'Finish' : 'Next question'}</button>
    </div>`;
  window.scrollTo(0, 0);

  el.querySelectorAll('[data-n]').forEach((b) => {
    b.onclick = () => {
      if (d.choice !== null) return;
      const n = Number(b.dataset.n);
      d.outcome[d.i] = record(course, q, n);
      d.choice = n;
      saveOf(course);
      renderMisses(el, course, go);
    };
  });
  el.querySelector('#pause').onclick = () => { kick(spec); go(href(spec, 'exam')); };
  const rc = el.querySelector('#readcite');
  if (rc) {
    rc.onclick = () => {
      readCite(spec, q.policyId, q.cite, { hash: href(spec, 'misses'), label: 'Back to the question' });
      go(href(spec, 'read', q.policyId));
    };
  }
  wireExplain(el, q);
  el.querySelector('#next').onclick = () => {
    if (last) d.finished = true;
    else { d.i++; d.choice = null; }
    saveOf(course);
    if (last) kick(spec);
    renderMisses(el, course, go);
  };
  return undefined;
}

function summary(el, course, go) {
  const spec = course.spec;
  const d = stateOf(course).drill;
  const n = (k) => d.outcome.filter((o) => o === k).length;
  el.innerHTML = `<div class="top"><h1>My misses</h1></div>
    <div class="stack" style="margin-top:8px">
      <div class="card">
        <div class="score">${n('cleared')} cleared</div>
        <div class="meta" style="margin-top:8px">${d.outcome.length} questions. ${n('wait') ? `${n('wait')} right, clearing tomorrow. ` : ''}${n('miss') ? `${n('miss')} missed again.` : ''}</div>
      </div>
      ${d.passed.length ? `<div class="card focus"><div class="label">Passed</div>
        <div class="meta2" style="margin-top:4px">${d.passed.map((id) => esc(titleOf(course, id))).join(', ')}: the last repeat miss is cleared.</div></div>` : ''}
      <div class="row"><button class="btn" id="done">Back to Exam</button></div>
    </div>`;
  window.scrollTo(0, 0);
  el.querySelector('#done').onclick = () => { stateOf(course).drill = null; saveOf(course); go(href(spec, 'exam')); };
  return undefined;
}
