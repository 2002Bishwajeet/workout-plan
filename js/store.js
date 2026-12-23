import { defaultState } from './data/default-state.js';
import { setStatus } from './ui/status.js';
import { WORKER_URL } from './config.js';

// Ticks batch for up to a minute; anchor events (complete session, weight
// edit, week advance) pass { flush: true } and commit the whole batch at once.
const BATCH_MS = 60000;

export const Store = {
  state: null,
  sha: null,
  password: null,
  saveTimer: null,
  pending: [], // { mutator, message } for each change not saved yet
  dirty: false,
  onRender: null,
  _saveChain: null,

  readPassword() {
    try { return localStorage.getItem('protocol_password'); }
    catch { return null; }
  },

  savePassword(pwd) {
    localStorage.setItem('protocol_password', pwd);
    this.password = pwd;
  },

  clearPassword() {
    localStorage.removeItem('protocol_password');
    this.password = null;
  },

  get editable() { return !!this.password; },

  async load() {
    this.password = this.readPassword();
    setStatus('saving', 'Loading');
    const res = await fetch(`${WORKER_URL}/state`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    this.state = body.state || defaultState();
    this.sha   = body.sha;
    // Changes that never reached the server survive a reload.
    for (const p of this.pending) p.mutator(this.state);
    if (!body.state && this.password) {
      await this.save('Initial state');
    } else {
      setStatus(!this.password ? 'offline' : this.dirty ? 'pending' : 'synced');
    }
    return this.state;
  },

  // Pick up what another device saved (a tick on the watch, an edit on the
  // phone) when this page comes back into view. Queued behind any save, and
  // quiet: if it fails, the state on screen stays and the next save reports it.
  refresh() {
    if (!this.state) return;
    if (this.dirty) return this.save();
    this._saveChain = (this._saveChain || Promise.resolve()).then(async () => {
      if (this.pending.length) return;
      try {
        const res = await fetch(`${WORKER_URL}/state`);
        if (!res.ok) return;
        const body = await res.json();
        if (!body.state || body.sha === this.sha) return;
        this.state = body.state;
        this.sha = body.sha;
        for (const p of this.pending) p.mutator(this.state); // made while loading
        if (this.onRender) this.onRender();
      } catch (err) {
        console.error('Refresh failed:', err);
      }
    });
    return this._saveChain;
  },

  // A mutator can run again on newer state (see load), so write it as "make it
  // so" rather than "toggle", and take the time and the choice outside it.
  update(mutator, message, opts = {}) {
    if (!this.state || !this.password) return;
    mutator(this.state);
    this.dirty = true;
    this.pending.push({ mutator, message });
    setStatus('pending');
    if (this.onRender) this.onRender();
    if (opts.flush) {
      clearTimeout(this.saveTimer);
      this.save();
    } else {
      this.scheduleSave();
    }
  },

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), BATCH_MS);
  },

  // Best-effort flush when the page is being hidden/closed: whatever is
  // pending goes out now via a keepalive fetch, which survives unload.
  flushNow() {
    if (!this.dirty || !this.state || !this.password) return;
    clearTimeout(this.saveTimer);
    this.save(null, { keepalive: true });
  },

  // Subject = the latest (most significant) action; every earlier action in
  // the batch is preserved as a body line, so the journal loses nothing.
  composeMessage(msgs) {
    if (!msgs.length) return 'Update state';
    if (msgs.length === 1) return msgs[0];
    return msgs[msgs.length - 1] + '\n\n'
      + msgs.slice(0, -1).map(m => '- ' + m).join('\n');
  },

  // Queued rather than fired directly: a flush (weight edit, complete session)
  // can land while a previous save is still in flight (e.g. two quick taps on
  // the +/- stepper). Firing both at once means the second reaches the Worker
  // with the sha the first is about to invalidate, gets rejected with 409, and
  // its edit is reloaded away. Chaining onto the prior save's promise means
  // each save only starts once the last one has updated `this.sha`.
  save(forceMsg, opts = {}) {
    this._saveChain = (this._saveChain || Promise.resolve())
      .then(() => this._doSave(forceMsg, opts));
    return this._saveChain;
  },

  async _doSave(forceMsg, opts = {}) {
    if (!this.state || !this.password) return;
    const batch = this.pending.slice();
    if (!forceMsg && !batch.length) return; // an earlier save in the queue took it all
    setStatus('saving');
    const msg = forceMsg || this.composeMessage(batch.map(p => p.message));
    try {
      const res = await fetch(`${WORKER_URL}/state`, {
        method: 'POST',
        headers: { 'X-App-Password': this.password, 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: this.state, sha: this.sha, message: msg }),
        keepalive: !!opts.keepalive
      });
      // Stale write — newer state on the server (e.g. another device committed
      // since we loaded). Never clobber it: load() replays the pending changes on
      // the fresh state, then they are saved. One retry, so this can't loop.
      if (res.status === 409 && !opts.retry) {
        await this.load();
        if (this.onRender) this.onRender();
        return this._doSave(null, { ...opts, retry: true });
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      const { sha } = await res.json();
      this.sha = sha;
      // Only drop what this save carried — actions logged mid-flight stay pending.
      this.pending = this.pending.slice(batch.length);
      this.dirty = this.pending.length > 0;
      if (this.dirty) this.scheduleSave();
      setStatus(this.dirty ? 'pending' : 'synced');
    } catch (err) {
      console.error('Save failed:', err);
      setStatus('error', err.message);
    }
  }
};

export function getWeight(key) {
  if (!Store.state) return null;
  for (const cat of Object.values(Store.state.working_weights)) {
    const found = cat.find(w => w.key === key);
    if (found) return found;
  }
  return null;
}

export function exerciseWeight(e) {
  if (e.weight !== undefined) return e.weight;
  if (e.weightKey) {
    const w = getWeight(e.weightKey);
    return w ? w.weight : '—';
  }
  return '—';
}

export function fmtWeight(val, unit) {
  if (val === 'BW' || unit === 'BW') return 'BW';
  if (val === '—' || val === 0 || val === undefined || val === null) return '— kg';
  return `${val} kg`;
}
