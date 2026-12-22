// ─────────────────────────────────────────────────────────────
// Apple Watch layout (css/style.css, max-width: 240px): one exercise at a
// time. Presentation only: it marks rows that renderExerciseList() already
// built, so ticks, weights and completion keep their normal code paths.
// ─────────────────────────────────────────────────────────────
const query = matchMedia('(max-width: 240px)');
export const isWatch = () => query.matches;

let picked = null;   // row tapped in the list; null = first unticked exercise
let lastKey = '';

// `doneArr` is in tick order. Called at the end of every renderExerciseList().
export function renderWatchSession(wrap, key, doneArr) {
  if (!isWatch()) return;
  const newKey = `${key}:${doneArr}`;
  if (newKey !== lastKey) { picked = null; lastKey = newKey; window.scrollTo(0, 0); }
  const rows = [...wrap.querySelectorAll('.exercise-row')];

  const mark = () => {
    const current = rows[picked] || rows.find(r => !r.classList.contains('done'));
    rows.forEach(r => {
      r.classList.toggle('current', r === current);
      r.role = r === current ? null : 'button';
    });
    document.getElementById('session').classList.toggle('all-done', !current);
  };
  rows.forEach((row, i) => row.addEventListener('click', () => {
    if (row.classList.contains('current')) return;
    picked = i;
    mark();
    window.scrollTo(0, 0);
  }));
  mark();

  // Ask about rep quality straight after the tick; the next tick drops it.
  const lastRow = rows[doneArr[doneArr.length - 1]];
  const prompt = lastRow && lastRow.nextElementSibling;
  if (prompt && prompt.matches('.tor-prompt:not(.answered)')) prompt.classList.add('ask');
  document.getElementById('sessionTitle').dataset.progress = `${doneArr.length}/${rows.length}`;
}

// Ticking puts the next exercise's button under the same finger, so a double
// tap would tick two. Drop repeat taps on the committing buttons.
export function initWatch(onChange) {
  let last = -Infinity;
  document.getElementById('session').addEventListener('click', e => {
    if (!isWatch() || !e.target.closest('.current .ex-num, .tor-btn, .btn-log')) return;
    if (e.timeStamp - last < 1000) e.stopPropagation();
    else last = e.timeStamp;
  }, true);
  query.addEventListener('change', onChange);
}
