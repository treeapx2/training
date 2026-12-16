#!/usr/bin/env node
// Behavioral jsdom check for superset-aware progression (see CLAUDE.md
// "Target picker" — CHANGES.md Sep 8 2026, Phase 2). Registered as
// validation bar check #18; also runnable alone via
// `npm run test:superset-progression`.
//
// Two real bugs, both of which made the engine read a deliberate choice as a
// regression:
//
//   1. Current working weight came from the most recent logged session with
//      no awareness of superset context. But the owner matches weights across
//      a free-weight superset (to avoid rack trips) and places supersets last
//      (to finish a muscle group under fatigue) — those sets are
//      intentionally sub-maximal. Hammer Curl's best is 25, yet a
//      weight-matched superset round at 15 was setting the baseline, so its
//      repeated `suggested: up` pointed at 20 instead of 30.
//   2. "Target reps at RPE 8" satisfied no rule — not the up rule (RPE <= 7
//      twice) and no down rule — so a lift parked there could never be
//      suggested up. Seated Row and Lat Pulldown sat at 135x10 for seven
//      sessions, including position-1 attempts.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");

async function mount() {
  const html = fs.readFileSync(indexPath, "utf8");
  const dom = new JSDOM(html, {
    url: "https://example.invalid/",
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const errors = [];
  window.onerror = (msg) => errors.push(String(msg));
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  }
  await new Promise((r) => window.setTimeout(r, 100));
  return { window, errors };
}

// One session containing one movement, all sets at the same weight/reps/rpe.
// `supersetId` present means the movement was performed as half of a pair.
function session(date, name, weight, reps, rpe, opts) {
  const o = opts || {};
  const sets = [1, 2, 3].map((n) => ({
    set: n,
    weight: String(weight),
    reps: String(reps),
    rpe: String(rpe),
    note: "",
  }));
  const mov = { name, sets, note: "", order: 0 };
  if (o.supersetId) mov.supersetId = o.supersetId;
  if (o.substituted) mov.substituted = true;
  return {
    id: date,
    type: o.type || "pull",
    label: o.label || "Pull",
    date,
    note: "",
    movements: [mov],
  };
}

async function checkSupersetHistoryDoesNotLowerTheBaseline() {
  const { window, errors } = await mount();
  if (errors.length) throw new Error("jsdom errors on mount: " + errors.join("; "));

  // The real Hammer Curl shape: 25 solo in early August, then two
  // weight-matched superset rounds that drop to 20 and 15.
  // Mirrors the committed log: 25x8 @7 (Jul 30), 20x10 @7 (Aug 5),
  // 25x10 @7 (Aug 9), then two weight-matched superset rounds at 20 and 15.
  const history = [
    session("Jul 30, 2026", "Hammer Curl", 25, 8, 7),
    session("Aug 5, 2026", "Hammer Curl", 20, 10, 7),
    session("Aug 9, 2026", "Hammer Curl", 25, 10, 7),
    session("Aug 15, 2026", "Hammer Curl", 20, 10, 7, { supersetId: "link_1" }),
    session("Aug 19, 2026", "Hammer Curl", 15, 10, 5, { supersetId: "link_2" }),
  ];
  const mov = { name: "Hammer Curl", reps: 10, steps: window.DUMBBELL_STEPS, current: "20 lb" };

  // Guard the fixture itself: the most recent session really is the 15 lb
  // superset round, so a derived 25 can only come from excluding it.
  const all = window.movementSessionSummaries(history, "Hammer Curl", 10);
  if (all[0].topWeight !== 15) {
    throw new Error(`fixture broken: expected the most recent session to be the 15 lb superset round, got ${all[0].topWeight}`);
  }
  if (!all[0].inSuperset) throw new Error("fixture broken: most recent session should be flagged inSuperset");

  const derived = window.deriveCurrentWeight(history, mov);
  if (derived !== 25) {
    throw new Error(`expected Hammer Curl to derive 25 (its best solo session), got ${derived}`);
  }
  console.log("PASS: superset-only recent history derives 25, not the 15 lb weight-matched superset round");

  // The suggestion under that corrected baseline is up — which is what the
  // owner was "ignoring": the call was right, the weight under it was wrong.
  const suggested = window.suggestChip(history, "Hammer Curl", 10);
  if (suggested !== "up") {
    throw new Error(`expected up on the corrected solo history, got ${suggested}`);
  }
  console.log("PASS: the suggestion off solo history is up (the baseline was the bug, not the call)");
  window.close();
}

async function checkBestQualifyingSessionInTheLastThree() {
  const { window, errors } = await mount();
  const mov = { name: "Seated Row", reps: 10, increment: 15, current: "135 lb" };

  // A one-off dip — rack availability, fatigue, late placement — must not
  // reset the baseline, because the window is scored by its best session.
  const dip = [
    session("Aug 5, 2026", "Seated Row", 135, 10, 7),
    session("Aug 9, 2026", "Seated Row", 135, 10, 7),
    session("Aug 15, 2026", "Seated Row", 120, 10, 7),
  ];
  if (window.deriveCurrentWeight(dip, mov) !== 135) {
    throw new Error(`a single dip reset the baseline: got ${window.deriveCurrentWeight(dip, mov)}, expected 135`);
  }
  console.log("PASS: a one-off dip inside the window does not lower the baseline (135)");

  // But it is a WINDOW, not an all-time max: a weight three sessions back has
  // aged out, so a genuine sustained deload does move the baseline down.
  const deload = [
    session("Jul 1, 2026", "Seated Row", 150, 10, 7),
    session("Aug 5, 2026", "Seated Row", 120, 10, 7),
    session("Aug 9, 2026", "Seated Row", 120, 10, 7),
    session("Aug 15, 2026", "Seated Row", 120, 10, 7),
  ];
  if (window.deriveCurrentWeight(deload, mov) !== 120) {
    throw new Error(`expected an aged-out 150 to leave the window, got ${window.deriveCurrentWeight(deload, mov)}`);
  }
  console.log("PASS: the window is the last three sessions, not an all-time max (a sustained deload still lands)");

  // Nothing in the window reached the rep-range floor -> use the most recent
  // top weight, not the window's heaviest failed attempt.
  const allMissed = [
    session("Aug 5, 2026", "Seated Row", 150, 4, 9),
    session("Aug 9, 2026", "Seated Row", 135, 5, 9),
    session("Aug 15, 2026", "Seated Row", 120, 5, 9),
  ];
  if (window.deriveCurrentWeight(allMissed, mov) !== 120) {
    throw new Error(`expected a fully-missed window to fall back to the most recent top weight (120), got ${window.deriveCurrentWeight(allMissed, mov)}`);
  }
  console.log("PASS: a window where nothing hit the rep floor falls back to the most recent top weight");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkSubstitutedSessionsAreExcluded() {
  const { window, errors } = await mount();
  const mov = { name: "Seated Row", reps: 10, increment: 15, current: "135 lb" };

  // Specified Aug 19 (Phase 5/7) — confirming it is actually applied, as
  // Phase 2 item 3 asks.
  const history = [
    session("Aug 5, 2026", "Seated Row", 135, 10, 7),
    session("Aug 9, 2026", "Seated Row", 135, 10, 7),
    session("Aug 15, 2026", "Seated Row", 105, 10, 6, { substituted: true }),
  ];
  const derived = window.deriveCurrentWeight(history, mov);
  if (derived !== 135) {
    throw new Error(`a substituted session lowered the baseline: got ${derived}, expected 135`);
  }
  const summaries = window.movementSessionSummaries(history, "Seated Row", 10);
  if (summaries.some((s) => s.topWeight === 105)) {
    throw new Error("a substituted session is still present in movementSessionSummaries");
  }
  console.log("PASS: substituted sessions are excluded from derivation (confirmed, per Phase 2 item 3)");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkSupersetOnlyMovementStillProgresses() {
  const { window, errors } = await mount();
  // A movement that lives permanently inside a superset has no solo history
  // to fall back to. Its superset sessions are then used — see
  // progressionSummaries' flagged deviation — scored by the window's BEST
  // session, so a weight-matched round can raise but never lower it.
  const history = [
    session("Aug 5, 2026", "Hammer Curl", 25, 10, 7, { supersetId: "link_1" }),
    session("Aug 9, 2026", "Hammer Curl", 20, 10, 7, { supersetId: "link_2" }),
    session("Aug 15, 2026", "Hammer Curl", 20, 10, 6, { supersetId: "link_3" }),
  ];
  const mov = { name: "Hammer Curl", reps: 10, steps: window.DUMBBELL_STEPS, current: "20 lb" };
  const derived = window.deriveCurrentWeight(history, mov);
  if (derived !== 25) {
    throw new Error(`expected a superset-only movement to still derive its best (25), got ${derived}`);
  }
  console.log("PASS: a superset-only movement derives from its best superset session, not a frozen BLOCK.current");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkRpe8PlateauSuggestsUp() {
  const { window, errors } = await mount();

  // The real Seated Row shape: parked at 135x10, RPE 8 / 8 / 7.
  const plateau = [
    session("Jul 25, 2026", "Seated Row", 120, 10, 7),
    session("Aug 9, 2026", "Seated Row", 135, 10, 7),
    session("Aug 15, 2026", "Seated Row", 135, 10, 8),
    session("Aug 19, 2026", "Seated Row", 135, 10, 8),
  ];
  const suggested = window.suggestChip(plateau, "Seated Row", 10);
  if (suggested !== "up") {
    throw new Error(`expected three consecutive target-rep sessions at RPE <= 8 to suggest up, got ${suggested}`);
  }
  console.log("PASS: three consecutive sessions parked at target reps / RPE 8 suggest up (plateau broken)");

  // Two is not three — the rule needs a real streak, so this still holds.
  const twoOnly = [
    session("Aug 15, 2026", "Seated Row", 135, 10, 8),
    session("Aug 19, 2026", "Seated Row", 135, 10, 8),
  ];
  if (window.suggestChip(twoOnly, "Seated Row", 10) !== "hold") {
    throw new Error(`expected two RPE-8 sessions to still hold, got ${window.suggestChip(twoOnly, "Seated Row", 10)}`);
  }
  console.log("PASS: two RPE-8 sessions is not a plateau yet (still hold)");

  // A FRESH jump landing at RPE 8 must still hold, not up — the Aug 19
  // consolidation rule. This is what the same-weight requirement protects.
  const freshJump = [
    session("Aug 5, 2026", "Seated Row", 120, 10, 7),
    session("Aug 9, 2026", "Seated Row", 120, 10, 7),
    session("Aug 15, 2026", "Seated Row", 135, 10, 8),
  ];
  if (window.suggestChip(freshJump, "Seated Row", 10) !== "hold") {
    throw new Error(`expected a fresh jump at RPE 8 to hold, got ${window.suggestChip(freshJump, "Seated Row", 10)}`);
  }
  console.log("PASS: a freshly increased weight at RPE 8 still holds (consolidation, not a plateau)");

  // RPE 9 is a genuine failure signal and still outranks the plateau rule.
  const rpe9 = [
    session("Aug 9, 2026", "Seated Row", 135, 10, 8),
    session("Aug 15, 2026", "Seated Row", 135, 10, 8),
    session("Aug 19, 2026", "Seated Row", 135, 10, 9),
  ];
  if (window.suggestChip(rpe9, "Seated Row", 10) !== "down") {
    throw new Error(`expected RPE 9 to still suggest down, got ${window.suggestChip(rpe9, "Seated Row", 10)}`);
  }
  console.log("PASS: an RPE-9 session still suggests down, outranking the plateau rule");

  // A plateau at reps BELOW target isn't a plateau — the rule is about a lift
  // parked at its target, not one stuck short of it.
  const shortOfTarget = [
    session("Aug 9, 2026", "Seated Row", 135, 8, 8),
    session("Aug 15, 2026", "Seated Row", 135, 8, 8),
    session("Aug 19, 2026", "Seated Row", 135, 8, 8),
  ];
  if (window.suggestChip(shortOfTarget, "Seated Row", 10) !== "hold") {
    throw new Error(`expected a sub-target plateau to hold, got ${window.suggestChip(shortOfTarget, "Seated Row", 10)}`);
  }
  console.log("PASS: three sessions short of target reps hold rather than suggesting up");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkAgainstRealHistory() {
  const { window, errors } = await mount();
  const history = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));

  // The four movements the work order names, against the committed log.
  // These pin DERIVATIONS, not suggestions. A derivation encodes the bug that
  // was fixed and stays true as long as the history containing it does; a
  // suggestion is a moment-in-time call that changes the moment the owner acts
  // on it.
  //
  // This file used to assert Seated Row and Lat Pulldown suggest `up`, which
  // documented the RPE-8 plateau they were stuck in. On Sep 11 the owner took
  // that jump and hit 150x10 ` RPE 8 on both, so they now derive 150 and
  // correctly say `hold` — consolidate a brand-new weight rather than jump
  // again off one RPE-8 session. The assertion had frozen "the plateau hasn't
  // been broken yet" into a test, and broke when the feature worked. The
  // plateau RULE is pinned by checkRpe8PlateauSuggestsUp above, on a synthetic
  // fixture that can't go stale.
  // A FROZEN derived weight goes stale the same way a frozen suggestion does,
  // and did: this asserted Calf Raise derives 45, which was right until the
  // owner hit 50x15x3 on Dec 13 2026 — the 15-rep floor at 50 the baseline had
  // been waiting for. The test broke because the lift progressed, which is not
  // a defect to catch.
  //
  // So the assertion is the DIRECTIONAL guarantee Phase 4 actually makes: a
  // baseline is never lower than the best weight the movement has worked to its
  // rep floor in either window. Stated as a lower bound, progression can only
  // make it more true, while both original bugs still fail it — Calf Raise
  // deriving 40 against a qualifying 45 superset round, and Hammer Curl
  // deriving 15 against a qualifying solo 25.
  const bestQualifying = (name, reps) => {
    const floorReps = Math.max(reps - 2, 1);
    const rows = [];
    history.forEach((session) => {
      const m = (session.movements || []).find((x) => x.name === name);
      if (!m || !m.sets || !m.sets.length) return;
      if (m.substituted || m.deload) return;
      const sets = m.sets.filter((x) => parseFloat(x.weight) > 0);
      if (!sets.length) return;
      const top = Math.max(...sets.map((x) => parseFloat(x.weight)));
      const first = sets.find((x) => parseFloat(x.weight) === top);
      rows.push({
        ts: new Date(session.date).getTime(),
        top,
        reps: parseInt(first.reps, 10) || 0,
        inSuperset: !!m.supersetId,
      });
    });
    rows.sort((a, b) => b.ts - a.ts);
    // The two windows are scored separately on purpose — that separation is
    // the thing under test (see deriveCurrentWeight's own note on why a single
    // max over the last three sessions of any kind is not sufficient).
    const bestOf = (list) => {
      const q = list.slice(0, 3).filter((r) => r.reps >= floorReps).map((r) => r.top);
      return q.length ? Math.max(...q) : 0;
    };
    return Math.max(
      bestOf(rows.filter((r) => !r.inSuperset)),
      bestOf(rows.filter((r) => r.inSuperset)),
    );
  };
  const expected = [
    // All three live in a pre-seeded pair and would otherwise derive from
    // weight-matched sub-maximal work.
    { name: "Hammer Curl", reps: 10, steps: true, current: "20 lb" },
    { name: "Goblet Squat", reps: 10, steps: true, current: "50 lb" },
    // Phase 4: was deriving 40 with a `down` suggestion off stale solo data.
    { name: "Calf Raise", reps: 15, increment: 5, current: "45 lb", notSuggested: "down" },
  ];
  expected.forEach((e) => {
    const mov = {
      name: e.name,
      reps: e.reps,
      current: e.current,
      ...(e.steps ? { steps: window.DUMBBELL_STEPS } : { increment: e.increment }),
    };
    const floorBound = bestQualifying(e.name, e.reps);
    if (!(floorBound > 0)) {
      throw new Error(`${e.name}: no qualifying session in the log, so this proves nothing`);
    }
    const got = window.deriveCurrentWeight(history, mov);
    if (got < floorBound) {
      throw new Error(
        `${e.name}: derived ${got} against real history, below the ${floorBound} it has already worked to its rep floor`,
      );
    }
    if (e.notSuggested != null) {
      const call = window.suggestChip(history, e.name, e.reps);
      if (call === e.notSuggested) {
        throw new Error(`${e.name}: must never suggest ${e.notSuggested} against real history`);
      }
    }
  });
  console.log(
    "PASS: against the committed log — no baseline sits below a weight already worked to its rep floor, Calf Raise never down",
  );
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkSupersetRoundsCanRaiseTheBaseline() {
  const { window, errors } = await mount();
  if (errors.length) throw new Error("jsdom errors on mount: " + errors.join("; "));

  // The Calf Raise bug (CHANGES-2026-09-13, Phase 4). It has lived in the
  // Goblet Squat superset since Aug 10, so excluding superset sessions
  // outright threw away its best and cleanest work and fell back to stale
  // solo data — deriving 40 and suggesting `down` off 45x15 ` RPE 6.
  //
  // Note what is NOT the cause, despite a reasonable suspicion: rep-range
  // bounds. `reps: 15` is a single lower bound, not a 15-20 range, and both
  // sessions below score as clean passes. They were discarded before scoring
  // ever mattered.
  const history = [
    // Stale solo history: the top set missed the 15-rep target.
    session("Aug 7, 2026", "Calf Raise", 45, 10, 6, { type: "legs", label: "Legs" }),
    session("Jul 29, 2026", "Calf Raise", 40, 20, 6, { type: "legs", label: "Legs" }),
    // Recent superset rounds — the real, clean work.
    session("Aug 25, 2026", "Calf Raise", 45, 15, 6, { type: "legs", label: "Legs", supersetId: "seed_2" }),
    session("Sep 3, 2026", "Calf Raise", 45, 15, 6, { type: "legs", label: "Legs", supersetId: "seed_2" }),
  ];
  const mov = { name: "Calf Raise", reps: 15, increment: 5, current: "45 lb" };

  // Guard the premise: those superset sessions really do score as passes.
  const all = window.movementSessionSummaries(history, "Calf Raise", 15);
  const sep3 = all.find((s) => s.date === "Sep 3, 2026");
  if (!sep3.hitFloor || !sep3.hitTarget) {
    throw new Error("fixture premise broken: 45x15 against a 15-rep target should score as a pass");
  }
  if (!sep3.inSuperset) throw new Error("fixture premise broken: Sep 3 should be flagged inSuperset");

  const derived = window.deriveCurrentWeight(history, mov);
  if (derived !== 45) {
    throw new Error(`expected Calf Raise to derive 45 from its superset rounds, got ${derived}`);
  }
  const suggested = window.suggestChip(history, "Calf Raise", 15);
  if (suggested === "down") {
    throw new Error("Calf Raise must not suggest down off two clean 45x15 sessions");
  }
  console.log(`PASS: superset rounds RAISE the baseline — Calf Raise derives 45 and suggests ${suggested}, not down`);

  // ...but they still can't lower it. Same movement, superset rounds
  // deliberately weight-matched down to 35: the solo baseline holds.
  const matchedDown = [
    session("Aug 7, 2026", "Calf Raise", 45, 15, 6, { type: "legs", label: "Legs" }),
    session("Aug 25, 2026", "Calf Raise", 35, 15, 6, { type: "legs", label: "Legs", supersetId: "seed_2" }),
    session("Sep 3, 2026", "Calf Raise", 35, 15, 6, { type: "legs", label: "Legs", supersetId: "seed_2" }),
  ];
  if (window.deriveCurrentWeight(matchedDown, mov) !== 45) {
    throw new Error(
      `a weight-matched superset round lowered the baseline: got ${window.deriveCurrentWeight(matchedDown, mov)}, expected 45`,
    );
  }
  console.log("PASS: a weight-matched superset round still cannot lower the baseline");

  // And a superset session can never produce a `down`, however it went —
  // sub-maximal output run last under fatigue is not a regression.
  const badSupersetRound = [
    session("Aug 25, 2026", "Calf Raise", 45, 15, 6, { type: "legs", label: "Legs" }),
    session("Sep 3, 2026", "Calf Raise", 45, 5, 9, { type: "legs", label: "Legs", supersetId: "seed_2" }),
  ];
  const call = window.suggestChip(badSupersetRound, "Calf Raise", 15);
  if (call === "down") {
    throw new Error("a superset session must never produce a down suggestion");
  }
  console.log(`PASS: a poor superset round yields ${call}, never down`);

  // The same poor session run SOLO is a genuine signal and still reads down.
  const badSoloRound = [
    session("Aug 25, 2026", "Calf Raise", 45, 15, 6, { type: "legs", label: "Legs" }),
    session("Sep 3, 2026", "Calf Raise", 45, 5, 9, { type: "legs", label: "Legs" }),
  ];
  if (window.suggestChip(badSoloRound, "Calf Raise", 15) !== "down") {
    throw new Error("a poor SOLO session should still suggest down — the guard must be superset-specific");
  }
  console.log("PASS: the same session run solo still suggests down — the guard is superset-specific");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// "lot of recs to go up weight even though im clearly not ready for that"
// — Seated Row, Oct 5 2026. The plateau rule above cannot stop firing on its
// own: holding the weight at RPE 7 extends the same-weight streak it reads, so
// once it fires it re-fires every session. Leg Press was starred `up` on
// Sep 9, Sep 15, Oct 3 and Oct 9 against a flag that says not to add weight.
//
// Every record already carries `suggested` and `chipChoice`. This check pins
// that they are read back.
async function checkRepeatedlyRejectedUpGoesQuiet() {
  const { window } = await mount();

  // A parked lift: same weight, target reps, RPE 7 — the plateau shape.
  const parked = (date, opts) => {
    const o = opts || {};
    const sets = [1, 2, 3].map((n) => ({ set: n, weight: "185", reps: "10", rpe: "7", note: "" }));
    const mov = { name: "Leg Press", sets, note: "", order: 0, targetWeight: 185 };
    if (o.suggested) mov.suggested = o.suggested;
    if (o.chose) mov.chipChoice = o.chose;
    return { id: date.length, type: "legs", label: "Legs", date, note: "", movements: [mov] };
  };

  // Baseline: three parked sessions with no audit trail at all (records from
  // before the target picker) still plateau-break to `up`.
  const noTrail = [parked("Oct 9, 2026"), parked("Oct 3, 2026"), parked("Sep 15, 2026")];
  if (window.suggestChip(noTrail, "Leg Press", 10) !== "up") {
    throw new Error("the plateau rule must still fire when there is no audit trail to read");
  }
  console.log("PASS: with no recorded suggestion history, the plateau rule is unchanged");

  // One rejection is noise, not evidence — a late slot, or an off day.
  const once = [
    parked("Oct 9, 2026", { suggested: "up", chose: "hold" }),
    parked("Oct 3, 2026"),
    parked("Sep 15, 2026"),
  ];
  if (window.suggestChip(once, "Leg Press", 10) !== "up") {
    throw new Error("a single rejection must not silence the suggestion");
  }
  console.log("PASS: one rejected up is treated as noise");

  // Two is a pattern.
  const twice = [
    parked("Oct 9, 2026", { suggested: "up", chose: "hold" }),
    parked("Oct 3, 2026", { suggested: "up", chose: "hold" }),
    parked("Sep 15, 2026"),
  ];
  if (window.suggestChip(twice, "Leg Press", 10) !== "hold") {
    throw new Error(`two rejections at the same weight must silence up, got ${window.suggestChip(twice, "Leg Press", 10)}`);
  }
  console.log("PASS: up starred and turned down twice at the same weight goes quiet");

  // The suppression has to SURVIVE the record it produces. The next session
  // writes `suggested: hold`, which would break any consecutive-run test and
  // let `up` back in immediately — the whole point is that it doesn't.
  const after = [parked("Oct 12, 2026", { suggested: "hold", chose: "hold" }), ...twice];
  if (window.suggestChip(after, "Leg Press", 10) !== "hold") {
    throw new Error("suppression must outlive the hold record it produces");
  }
  console.log("PASS: suppression survives the session it produced, instead of flipping back next time");

  // Taking the chip even once clears it — engaging with the call is the
  // opposite of rejecting it.
  const accepted = [
    parked("Oct 9, 2026", { suggested: "up", chose: "up" }),
    parked("Oct 3, 2026", { suggested: "up", chose: "hold" }),
    parked("Sep 15, 2026", { suggested: "up", chose: "hold" }),
  ];
  if (window.suggestChip(accepted, "Leg Press", 10) !== "up") {
    throw new Error("accepting the chip once must clear the suppression");
  }
  console.log("PASS: accepting up once clears the suppression");

  // And it is tied to the WEIGHT, so moving off that weight clears it too.
  const moved = JSON.parse(JSON.stringify(twice));
  moved.forEach((sess) => {
    sess.movements[0].targetWeight = 170;
    sess.movements[0].sets.forEach((st) => { st.weight = "170"; });
  });
  moved.unshift(parked("Oct 12, 2026"));
  if (window.suggestChip(moved, "Leg Press", 10) !== "up") {
    throw new Error("rejections at a different weight must not silence up at this one");
  }
  console.log("PASS: the suppression is tied to the weight it was rejected at");
  window.close();
}

// The live log. Asserted as INVARIANTS rather than as a frozen list of which
// movements are currently suppressed — the Sep 8 2026 lesson, relearned here:
// check #18 originally snapshotted suggestions against the log and went red
// the moment the owner progressed a lift. It did exactly that again on Oct 22,
// when Pec Fly stopped registering as rejected because the owner accepted the
// chip on Oct 12 and moved to 165. That is the guard working, not a
// regression, so the test must not demand it stay suppressed.
async function checkRejectedUpAgainstRealHistory() {
  const { window } = await mount();
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const rack = [5, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50];
  const src = fs.readFileSync(path.join(repoRoot, "src/app.jsx"), "utf8");

  // Every default movement, read off the authored BLOCK lists.
  const defaults = ["legs", "push", "pull"].flatMap((type) => {
    const block = src.match(new RegExp(`\\b${type}: \\{[\\s\\S]*?movements: \\[([\\s\\S]*?)\\n      \\]`));
    return [...block[1].matchAll(/\{([^}]*)\}/g)].map((m) => {
      const body = m[1];
      const mov = { name: /name: "([^"]+)"/.exec(body)[1] };
      const reps = /\breps: (\d+)/.exec(body);
      mov.reps = reps ? Number(reps[1]) : 10;
      const inc = /\bincrement: (\d+)/.exec(body);
      if (inc) mov.increment = Number(inc[1]);
      if (/steps: DUMBBELL_STEPS/.test(body)) mov.steps = rack;
      const cur = /\bcurrent: "([^"]*)"/.exec(body);
      mov.current = cur ? cur[1] : "";
      return mov;
    });
  });
  // 18 since RDL joined the Legs defaults on Dec 6 2026.
  if (defaults.length !== 18) {
    throw new Error(`expected the 18 default movements, parsed ${defaults.length}`);
  }

  // THE invariant: a suppressed movement is never starred up. Everything else
  // about which movements are suppressed is the owner's business, not the
  // test's.
  let suppressed = 0;
  let starredUp = 0;
  defaults.forEach((mov) => {
    const sums = window.movementSessionSummaries(hist, mov.name, mov.reps);
    const derived = window.deriveCurrentWeight(hist, mov);
    const call = window.applyCeilingDowngrade(window.suggestChip(hist, mov.name, mov.reps), mov, derived);
    if (window.recentlyRejectedUp(sums)) {
      suppressed++;
      if (call === "up") {
        throw new Error(`${mov.name} has repeated rejected up suggestions and must not be starred up`);
      }
    }
    if (call === "up") {
      starredUp++;
      // And an `up` that IS starred must be a real step, never a no-op.
      if (window.stepWeight(mov, derived, 1) <= derived) {
        throw new Error(`${mov.name} is starred up at ${derived} but has nothing heavier to step to`);
      }
    }
  });
  console.log(`PASS: ${suppressed} of ${defaults.length} defaults are suppressed, and none of them is starred up`);

  // The guard must not have flattened every suggestion to hold — if it has,
  // it is suppressing rather than filtering.
  if (starredUp === 0) {
    throw new Error("no default movement is starred up at all — the guard is over-firing");
  }
  if (starredUp === defaults.length) {
    throw new Error("every movement is starred up — the guard is not firing at all");
  }
  console.log(`PASS: ${starredUp} of ${defaults.length} defaults are still starred up, so the guard filters rather than silences`);

  // One real-log case pinned on FROZEN history rather than on today's call:
  // Pec Fly was starred up at 150 and held on both Oct 4 and Oct 6, then
  // accepted on Oct 12 and taken to 165. Those three records cannot change,
  // and together they document the "accepting the chip clears it" path.
  const pecFly = (date) => {
    const sess = hist.find((e) => e.date === date);
    return sess && (sess.movements || []).find((m) => m.name === "Pec Fly");
  };
  const rejections = ["Oct 4, 2026", "Oct 6, 2026"].map(pecFly);
  if (!rejections.every((m) => m && m.suggested === "up" && m.chipChoice === "hold")) {
    throw new Error("expected Pec Fly to record up->hold on both Oct 4 and Oct 6 2026");
  }
  const accepted = pecFly("Oct 12, 2026");
  if (!accepted || accepted.suggested !== "up" || accepted.chipChoice !== "up") {
    throw new Error("expected Pec Fly to record up->up on Oct 12 2026");
  }
  // Evaluated against history TRUNCATED at Oct 12, so this documents what the
  // Oct 12 acceptance did at the time. Run against the whole live log it would
  // flip the moment the owner declines `up` twice again at the new weight —
  // which is the mechanism working, not a regression. (Pec Fly did exactly
  // that at 165 on Nov 27 and Dec 1.)
  const throughOct12 = hist.filter((e) => new Date(e.date) <= new Date("Oct 12, 2026"));
  if (window.recentlyRejectedUp(window.movementSessionSummaries(throughOct12, "Pec Fly", 10))) {
    throw new Error("Pec Fly accepted the chip on Oct 12 and must not register as rejected as of that date");
  }
  console.log("PASS: Pec Fly's two rejections then an acceptance clears the suppression (real log, as of Oct 12)");
  window.close();
}

async function main() {
  await checkSupersetHistoryDoesNotLowerTheBaseline();
  await checkBestQualifyingSessionInTheLastThree();
  await checkSubstitutedSessionsAreExcluded();
  await checkSupersetOnlyMovementStillProgresses();
  await checkRpe8PlateauSuggestsUp();
  await checkSupersetRoundsCanRaiseTheBaseline();
  await checkRepeatedlyRejectedUpGoesQuiet();
  await checkRejectedUpAgainstRealHistory();
  await checkAgainstRealHistory();
  console.log("ALL PASS");
}

main().catch((err) => {
  console.error("FAIL:", err.stack || err.message);
  process.exit(1);
});
