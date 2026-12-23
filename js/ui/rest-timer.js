// ─────────────────────────────────────────────────────────────
// Rest timer. Phone: the strip that appears after a tick. Watch: a button on
// the current exercise (js/ui/watch.js), so a rest can start after every set.
// Runs off the clock, not ticks: the page pauses when the wrist drops.
// ─────────────────────────────────────────────────────────────
import { isWatch } from './watch.js';

const KEY = 'protocol_rest_secs'; // a setting of this device, not training data
const STEP = 15, MIN = 15, MAX = 300;

let end = null;    // timestamp the rest is over; null = not running
let handle = null;

export const clampRest = s => Math.min(MAX, Math.max(MIN, Math.round(s / STEP) * STEP));
export const fmtRest = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

let secs = 90;
try { secs = clampRest(Number(localStorage.getItem(KEY)) || 90); } catch {}

const left = () => Math.max(0, Math.round((end - Date.now()) / 1000));

export function paintRest() {
  const running = end !== null;
  const over = running && left() === 0;
  const btn = document.querySelector('.rest-btn');
  if (btn) {
    btn.textContent = !running ? 'Rest' : over ? 'Go' : fmtRest(left());
    btn.classList.toggle('running', running && !over);
    btn.classList.toggle('over', over);
    document.querySelector('.rest-len').textContent = `Rest ${fmtRest(secs)}`;
  }
  document.getElementById('restTimer').hidden = !running || isWatch();
  document.getElementById('restTimerLabel').textContent = over ? 'Go' : `Rest  ${left()}s`;
  document.getElementById('restTimerBar').style.width = `${Math.min(100, (left() / secs) * 100)}%`;
  if (!over) return;
  clearInterval(handle);
  // The phone strip goes away. The watch keeps "Go" up until the next tap,
  // because the wrist may have been down when the time ran out.
  if (!isWatch()) handle = setTimeout(stopRest, 800);
}

export function startRest() {
  clearInterval(handle);
  end = Date.now() + secs * 1000;
  handle = setInterval(paintRest, 1000);
  paintRest();
}

export function stopRest() {
  clearInterval(handle);
  end = null;
  paintRest();
}

// Tap: start; tap while it counts: stop; tap on "Go": start the next rest.
export function toggleRest() {
  if (end !== null && left() > 0) stopRest();
  else startRest();
}

// Changes the length for next time, and the rest that is running now.
export function adjustRest(dir) {
  const next = clampRest(secs + dir * STEP);
  if (end !== null && left() > 0) end += (next - secs) * 1000;
  secs = next;
  try { localStorage.setItem(KEY, secs); } catch {}
  paintRest();
}
