// ─────────────────────────────────────────────────────────────
// Pure decisions behind completing a session — extracted from
// js/render/session.js so they can run under node --test.
// No DOM, no Store; sessionsForWeek is static programme data.
// ─────────────────────────────────────────────────────────────
import { sessionsForWeek } from './data/sessions.js';

// Session log/in-progress key for (cycle, week, sessionId). Cycle 1 keeps the
// original `${week}-${id}` form (back-compat with every entry logged before
// `cycle` existed); cycle 2+ is prefixed so a restarted programme's Week 1
// never collides with the first run's Week 1.
export function sessionKeyFor(cycle, week, id) {
  return (cycle && cycle > 1) ? `${cycle}-${week}-${id}` : `${week}-${id}`;
}

// Sessions logged in one run of the programme. A session counts once, however
// often it was logged, and earlier cycles don't count.
export function cycleProgress(log, cycle) {
  const logged = new Set(log.map(l => l.sessionKey));
  let done = 0, total = 0;
  for (let w = 1; w <= 12; w++) for (const s of sessionsForWeek(w)) {
    total++;
    if (logged.has(sessionKeyFor(cycle, w, s.id))) done++;
  }
  return { done, total };
}

// "6-8" → 7, "5" → 5, "AMRAP-1" → 1 (first numbers found); no digits → 8.
export function parseAvgReps(reps) {
  const m = String(reps).match(/\d+/g);
  return m ? (parseInt(m[0]) + (m[1] ? parseInt(m[1]) : parseInt(m[0]))) / 2 : 8;
}

// Estimated tonnage for a session; weightOf resolves an exercise to a
// numeric load (BW / unset contribute nothing).
export function sessionVolume(exercises, weightOf) {
  return exercises.reduce((a, e) => {
    const w = weightOf(e);
    if (typeof w !== 'number' || w === 0) return a;
    return a + w * parseAvgReps(e.reps) * e.sets;
  }, 0);
}

// Which week a completion belongs to and whether it advances the week.
//
// Skip-the-optional path: re-completing an already-logged session once every
// REQUIRED day of the week is in means the next training week has started —
// the completion is logged under that next week. Did-everything path: filling
// the last session of the week (Upper+ included) advances too. Both capped
// at the 12-week block.
export function completionPlan(startWeek, session, loggedKeys, cycle = 1) {
  const keyFor = (w, id) => sessionKeyFor(cycle, w, id);
  const coreDone = sessionsForWeek(startWeek)
    .filter(ws => !ws.optional)
    .every(ws => loggedKeys.has(keyFor(startWeek, ws.id)));
  const startingNextWeek = coreDone && startWeek < 12
    && loggedKeys.has(keyFor(startWeek, session.id));
  const week = startingNextWeek ? startWeek + 1 : startWeek;
  const key = keyFor(week, session.id);

  const after = new Set(loggedKeys); after.add(key);
  const finishing = week < 12
    && sessionsForWeek(week).every(ws => after.has(keyFor(week, ws.id)));
  // Also advance when all required (non-optional) sessions are done, even if
  // optional sessions were skipped — Upper+ is optional so skipping it is fine.
  const coreJustFinished = !finishing && week < 12
    && sessionsForWeek(week)
        .filter(ws => !ws.optional)
        .every(ws => after.has(keyFor(week, ws.id)));
  const finalWeek = (finishing || coreJustFinished) ? week + 1 : week;
  return { week, key, startingNextWeek, finishing: finishing || coreJustFinished, finalWeek };
}
