import { Store } from './store.js';
import { initStatus, setStatus } from './ui/status.js';
import { initSetupModal, openSetup } from './ui/setup-modal.js';
import { initDashboard, setDate, sessionToOpen, renderDashboardHero, renderWeekGrid, renderCalisthenics, renderAdherence, renderBodyweight, renderCoachReminders } from './render/dashboard.js';
import { renderProgramme } from './render/programme.js';
import { renderWeights } from './render/weights.js';
import { renderLog } from './render/log.js';
import { renderStats } from './render/stats.js';
import { initSession, openSession, renderExerciseList, getActiveSession } from './render/session.js';
import { initWatch, isWatch } from './ui/watch.js';

function showView(name) {
  if (isWatch() && name === 'log') name = 'dashboard'; // history stays on the phone
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(name).classList.add('active');
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAll() {
  setDate();
  if (!Store.state) return;
  document.body.classList.toggle('readonly', !Store.editable);
  renderDashboardHero();
  renderCoachReminders();
  renderAdherence();
  renderWeekGrid();
  renderCalisthenics();
  renderBodyweight();
  renderWeights();
  renderProgramme();
  renderLog();
  renderStats();
  if (getActiveSession()) renderExerciseList();
}

initStatus(Store);
Store.onRender = renderAll;
initDashboard(openSession);
initSession(showView);
initSetupModal(renderAll);
initWatch(renderAll);

document.querySelectorAll('.nav button').forEach(b => {
  b.addEventListener('click', () => showView(b.dataset.view));
});

// Batched ticks must not die with the tab: flush pending state the moment
// the page is hidden or torn down (keepalive request survives unload).
window.addEventListener('pagehide', () => Store.flushNow());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { Store.flushNow(); return; }
  Store.refresh()?.then(openToday);
});

// The watch keeps the page around for days: on a new day, go to its session.
let openedOn = new Date().toDateString();
function openToday() {
  const today = new Date().toDateString();
  if (!isWatch() || today === openedOn) return;
  openedOn = today;
  setDate();
  renderWeekGrid();
  const id = sessionToOpen();
  if (id) openSession(id);
  else showView('dashboard');
}

async function boot() {
  const retry = document.getElementById('bootRetry');
  retry.hidden = true;
  setDate();
  document.getElementById('bootStatus').textContent = 'Loading…';
  try {
    await Store.load();
    renderAll();
    const open = isWatch() && sessionToOpen();
    if (open) openSession(open);
    document.getElementById('boot').classList.add('hidden');
  } catch (e) {
    document.getElementById('bootStatus').textContent = `Failed: ${e.message}`;
    retry.hidden = !isWatch();
  }
}
document.getElementById('bootRetry').addEventListener('click', boot);
boot();
