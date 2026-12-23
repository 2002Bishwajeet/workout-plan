// ─────────────────────────────────────────────────────────────
// Apple Watch layout (css/style.css, max-width: 240px): one exercise at a
// time. Presentation only: it marks rows that renderExerciseList() already
// built, so ticks, weights and completion keep their normal code paths.
// ─────────────────────────────────────────────────────────────
import { adjustRest, paintRest, toggleRest } from './rest-timer.js';

const query = matchMedia('(max-width: 240px)');
export const isWatch = () => query.matches;

let picked = null;   // row tapped in the list; null = first unticked exercise
let lastKey = '';
let confirming = false; // Complete was tapped with exercises still open

// `doneArr` is in tick order. Called at the end of every renderExerciseList().
export function renderWatchSession(wrap, key, doneArr) {
  if (!isWatch()) return;
  const newKey = `${key}:${doneArr}`;
  const moved = newKey !== lastKey;
  if (moved) { picked = null; lastKey = newKey; }
  const rows = [...wrap.querySelectorAll('.exercise-row')];
  const rest = restControls();

  const mark = () => {
    const current = rows[picked] || rows.find(r => !r.classList.contains('done'));
    rows.forEach(r => {
      r.classList.toggle('current', r === current);
      r.role = r === current ? null : 'button';
    });
    document.getElementById('session').classList.toggle('all-done', !current);
    if (current) current.append(...rest);
    else rest.forEach(el => el.remove());
  };
  rows.forEach((row, i) => row.addEventListener('click', () => {
    if (row.classList.contains('current')) return;
    picked = i;
    mark();
    window.scrollTo(0, 0);
  }));
  mark();
  paintRest();
  document.getElementById('completeBtn').textContent = 'Complete Session';
  confirming = false;

  // Ask about rep quality straight after the tick; the next tick drops it.
  const lastRow = rows[doneArr[doneArr.length - 1]];
  const prompt = lastRow && lastRow.nextElementSibling;
  if (prompt && prompt.matches('.tor-prompt:not(.answered)')) prompt.classList.add('ask');
  document.getElementById('sessionTitle').dataset.progress = `${doneArr.length}/${rows.length}`;
  if (moved) window.scrollTo(0, 0);
}

// The Rest button beside Done, and the row that sets its length.
function restControls() {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'rest-btn tabular';
  btn.addEventListener('click', toggleRest);
  const set = document.createElement('div');
  set.className = 'rest-set';
  set.innerHTML = `<button type="button" aria-label="Shorter rest">−</button>
    <span class="rest-len tabular"></span>
    <button type="button" aria-label="Longer rest">+</button>`;
  const [less, more] = set.querySelectorAll('button');
  less.addEventListener('click', () => adjustRest(-1));
  more.addEventListener('click', () => adjustRest(1));
  return [btn, set];
}

// Complete Session with exercises still open takes a second tap. True = go on.
export function confirmFinish() {
  const open = document.querySelectorAll('#exerciseList .exercise-row:not(.done)').length;
  if (!isWatch() || !open || confirming) return true;
  confirming = true;
  document.getElementById('completeBtn').textContent = `${open} not done. Finish?`;
  return false;
}

// Ticking puts the next exercise's button under the same finger, so a double
// tap would tick two, or open a session after Complete. Drop repeat taps.
export function initWatch(onChange) {
  let last = -Infinity;
  document.querySelector('main').addEventListener('click', e => {
    if (!isWatch() || !e.target.closest('.current .ex-num, .rest-btn, .tor-btn, .btn-log, .session-card')) return;
    if (e.timeStamp - last < 1000) e.stopPropagation();
    else last = e.timeStamp;
  }, true);
  query.addEventListener('change', onChange);
}
