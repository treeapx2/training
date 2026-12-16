#!/usr/bin/env node
// Behavioral jsdom check for rep-range-aware suggestions (see CLAUDE.md
// "Target picker" — CHANGES.md Aug 19 2026, Phase 7). Registered as
// validation bar check #17; also runnable alone via
// `npm run test:suggestion-rep-range`.
//
// Across 33 movement instances Aug 10-19 the engine's suggestion clustered
// one systematic failure: treating "missed the exact target rep count" as
// failure, when fewer reps at a heavier weight is often genuine progress.
//
// Covers:
//   - The named fixture: Chest Press, Aug 11 (135x8 @8, 135x5 @9, after a
//     120->135 jump) must yield "hold", not "down", when evaluated on
//     Aug 17.
//   - A fresh weight jump landing below the floor but in the
//     "consolidation" range (roughly target-4..target-2 reps) at RPE<=8
//     still yields "hold".
//   - The same shortfall at the SAME weight (no fresh jump) yields "down"
//     -- the consolidation carve-out is jump-specific.
//   - Reps below even the consolidation floor, or RPE>=9, still yield
//     "down" regardless of a fresh jump.
//   - The positional up->hold downgrade never fires in the first two
//     positions, even when total is small enough that "first two" and
//     "last two" would otherwise overlap.
//   - A movement marked substituted is ignored entirely when deriving
//     current working weight -- the baseline falls back to the last
//     non-substituted session, not the lighter substituted one.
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
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  }
  await new Promise((r) => window.setTimeout(r, 100));
  return { window };
}

// One session's worth of a movement's sets: earlier sets are lighter
// warmup/build filler, the last set is the "working" top-weight attempt
// (matching how a real ramp is logged) -- unless `extraTopSet` adds a
// SECOND set at the same top weight (the Chest Press fixture's fatigue
// backoff set).
function session(date, weight, reps, rpe, totalSets, extraTopSet) {
  const sets = [];
  for (let i = 0; i < totalSets; i++) {
    const isLast = i === totalSets - 1;
    sets.push({
      set: i + 1,
      weight: String(isLast ? weight : Math.max(weight - 15, 15)),
      reps: String(isLast ? reps : 10),
      rpe: isLast ? String(rpe) : "",
      note: "",
    });
  }
  if (extraTopSet) {
    sets.push({ set: totalSets + 1, weight: String(weight), reps: String(extraTopSet.reps), rpe: String(extraTopSet.rpe), note: "" });
  }
  return { id: date.length, type: "push", label: "Push", date, note: "", movements: [{ name: "Chest Press", sets, note: "", order: 0 }] };
}

async function checkChestPressFixtureYieldsHoldNotDown() {
  const { window } = await mount();
  // Aug 4: 120x10 @7 (the pre-jump baseline).
  // Aug 11: 120->135 jump. First top-weight set 135x8 @8 (a pass against
  // the 8-rep floor), second top-weight set 135x5 @9 (fatigue backoff) --
  // the FIRST set is what the session should be scored on.
  const history = [
    session("Aug 4, 2026", 120, 10, 7, 5),
    session("Aug 11, 2026", 135, 8, 8, 5, { reps: 5, rpe: 9 }),
  ];
  const result = window.suggestChip(history, "Chest Press", 10);
  console.log("Chest Press Aug 11 -> Aug 17 suggestion:", result);
  if (result !== "hold") {
    throw new Error(`expected 'hold' for the Chest Press Aug 11 fixture, got '${result}'`);
  }
  console.log("PASS: the Chest Press Aug 11 fixture (135x8 @8, 135x5 @9 after a 120->135 jump) yields hold, not down");
  window.close();
}

async function checkFreshJumpInConsolidationRangeYieldsHold() {
  const { window } = await mount();
  // 120 -> 135 jump, landing at 7 reps (below the 8-rep floor, but within
  // the target-4..target-2 = 6-8 consolidation range) at RPE 7.
  const history = [
    session("Aug 4, 2026", 120, 10, 7, 5),
    session("Aug 11, 2026", 135, 7, 7, 5),
  ];
  const result = window.suggestChip(history, "Chest Press", 10);
  if (result !== "hold") {
    throw new Error(`expected 'hold' for a fresh jump landing in the consolidation range, got '${result}'`);
  }
  console.log("PASS: a fresh weight jump landing in the 6-8 consolidation range at RPE<=8 yields hold");
  window.close();
}

async function checkSameShortfallWithoutAJumpYieldsDown() {
  const { window } = await mount();
  // Same 7-rep/RPE7 shortfall as above, but the weight did NOT change
  // between sessions -- the consolidation carve-out is jump-specific, so
  // this should be a genuine down.
  const history = [
    session("Aug 4, 2026", 135, 10, 7, 5),
    session("Aug 11, 2026", 135, 7, 7, 5),
  ];
  const result = window.suggestChip(history, "Chest Press", 10);
  if (result !== "down") {
    throw new Error(`expected 'down' for the same shortfall with no fresh weight jump, got '${result}'`);
  }
  console.log("PASS: the same rep shortfall at an unchanged weight (no fresh jump) still yields down");
  window.close();
}

async function checkBelowConsolidationFloorOrHighRpeStillYieldsDown() {
  const { window } = await mount();
  // Below even the consolidation floor (5 reps < 6) despite a fresh jump.
  let history = [session("Aug 4, 2026", 120, 10, 7, 5), session("Aug 11, 2026", 135, 5, 7, 5)];
  let result = window.suggestChip(history, "Chest Press", 10);
  if (result !== "down") throw new Error(`expected 'down' below the consolidation floor even with a fresh jump, got '${result}'`);

  // Within the consolidation range (7 reps) but RPE 9 -- genuine failure.
  history = [session("Aug 4, 2026", 120, 10, 7, 5), session("Aug 11, 2026", 135, 7, 9, 5)];
  result = window.suggestChip(history, "Chest Press", 10);
  if (result !== "down") throw new Error(`expected 'down' at RPE>=9 even within the consolidation range, got '${result}'`);
  console.log("PASS: reps below the consolidation floor, or RPE>=9, still yield down despite a fresh jump");
  window.close();
}

async function checkPositionalDowngradeNeverFiresInFirstTwoPositions() {
  const { window } = await mount();
  // Small total where "first two" and "last two" would otherwise overlap
  // -- position 0 of a 2-movement session is also, trivially, in the
  // "last two". The first-two guard must win.
  if (window.applyPositionalDowngrade("up", 0, 2) !== "up") {
    throw new Error("position 0 of a 2-movement session should keep 'up' despite overlapping with 'last two'");
  }
  if (window.applyPositionalDowngrade("up", 1, 3) !== "up") {
    throw new Error("position 1 of a 3-movement session should keep 'up' despite overlapping with 'last two'");
  }
  // Sanity: position 2 of a 3-movement session (not in the first two, and
  // is in the last two) still downgrades as before.
  if (window.applyPositionalDowngrade("up", 2, 3) !== "hold") {
    throw new Error("position 2 of a 3-movement session (last two, not first two) should still downgrade to 'hold'");
  }
  console.log("PASS: the positional up->hold downgrade never fires in the first two positions, even for a small total");
  window.close();
}

async function checkSubstitutedMovementIgnoredForBaseline() {
  const { window } = await mount();
  const history = [
    session("Aug 4, 2026", 135, 10, 7, 5),
    // Aug 11: rack was short 15s, substituted down to 120 -- must not
    // become the new baseline.
    {
      id: 99,
      type: "push",
      label: "Push",
      date: "Aug 11, 2026",
      note: "",
      substituted: true,
      movements: [
        {
          name: "Chest Press",
          substituted: true,
          sets: [{ set: 1, weight: "120", reps: "10", rpe: "6", note: "" }],
          note: "",
          order: 0,
        },
      ],
    },
  ];
  const mov = { name: "Chest Press", reps: 10, increment: 15, current: "120 lb" };
  const current = window.deriveCurrentWeight(history, mov);
  console.log("deriveCurrentWeight with a substituted session in between:", current);
  if (current !== 135) {
    throw new Error(`expected the substituted session to be ignored (baseline stays 135), got ${current}`);
  }
  console.log("PASS: a movement marked substituted is ignored when deriving current working weight");
  window.close();
}

// A probe set above the owner's own recorded targetWeight is not the
// session's verdict (Oct 12 2026 notes review). The real Oct 5 2026 shape:
// Seated Row ran four sets up to 150 cleanly and then one 165x5 @ RPE 9 to see
// whether the next step was there. The engine scored the session "165, 5 reps,
// RPE 9", fired the RPE>=9 down rule, and put Oct 10's star on 135 — two steps
// below a weight that had never failed. "not sure why we targeted 135 - need
// to hit at least 150 on the seated rows and lat pulldowns from now on."
async function checkProbeAboveTargetWithholdsUpInsteadOfForcingDown() {
  const { window } = await mount();

  // A completed session at the planned 150, plus one failed attempt at 165.
  const probeSession = (date) => ({
    id: date.length, type: "pull", label: "Pull", date, note: "",
    movements: [{
      name: "Seated Row", note: "", order: 0, targetWeight: 150, chipChoice: "hold",
      sets: [
        { set: 1, weight: "135", reps: "10", rpe: "6", note: "" },
        { set: 2, weight: "150", reps: "10", rpe: "7", note: "" },
        { set: 3, weight: "150", reps: "10", rpe: "7", note: "" },
        { set: 4, weight: "150", reps: "10", rpe: "8", note: "" },
        { set: 5, weight: "165", reps: "5", rpe: "9", note: "" },
      ],
    }],
  });
  const clean = (date, weight) => ({
    id: date.length, type: "pull", label: "Pull", date, note: "",
    movements: [{
      name: "Seated Row", note: "", order: 0, targetWeight: weight, chipChoice: "hold",
      sets: [1, 2, 3].map((n) => ({ set: n, weight: String(weight), reps: "10", rpe: "7", note: "" })),
    }],
  });

  const hist = [probeSession("Oct 5, 2026"), clean("Sep 29, 2026", 150)];
  const sums = window.movementSessionSummaries(hist, "Seated Row", 10);

  // The session is scored on the planned weight that was actually worked.
  if (sums[0].topWeight !== 150 || sums[0].topReps !== 10 || sums[0].topRpe !== 7) {
    throw new Error(`the probe session must be scored on the worked 150x10 @7, got ${sums[0].topWeight}x${sums[0].topReps} @${sums[0].topRpe}`);
  }
  if (!sums[0].hitFloor) throw new Error("a completed session at the planned weight must read as a pass");
  if (sums[0].probeWeight !== 165) {
    throw new Error(`the probe must be recorded as 165, got ${sums[0].probeWeight}`);
  }
  console.log("PASS: a set above targetWeight is scored as a probe, not as the session's top weight");

  // The baseline is the worked weight, never the failed probe.
  const mov = { name: "Seated Row", reps: 10, increment: 15, current: "135 lb" };
  if (window.deriveCurrentWeight(hist, mov) !== 150) {
    throw new Error(`expected a 150 baseline, got ${window.deriveCurrentWeight(hist, mov)}`);
  }

  // And the call is `hold`, not `down` (the old bug) and not `up` (the probe
  // is evidence 165 is not there yet) — two clean 150x10 @7 sessions would
  // otherwise satisfy the up rule outright.
  const got = window.suggestChip(hist, "Seated Row", 10);
  if (got !== "hold") {
    throw new Error(`expected hold after a failed probe above target, got ${got}`);
  }
  console.log("PASS: a failed probe withholds up rather than forcing down");

  // Without the probe, those same two sessions DO suggest up — so the
  // withholding is the probe's doing, not an unrelated block.
  const noProbe = [clean("Oct 5, 2026", 150), clean("Sep 29, 2026", 150)];
  if (window.suggestChip(noProbe, "Seated Row", 10) !== "up") {
    throw new Error("two clean sessions at target and RPE<=7 must still suggest up");
  }
  console.log("PASS: the same history without a probe still suggests up");

  // A heavier single set that CLEARS the floor is not a probe — it is a new
  // top weight and must count.
  const cleared = JSON.parse(JSON.stringify(probeSession("Oct 5, 2026")));
  cleared.movements[0].sets[4] = { set: 5, weight: "165", reps: "10", rpe: "7", note: "" };
  const clearedSums = window.movementSessionSummaries([cleared, clean("Sep 29, 2026", 150)], "Seated Row", 10);
  if (clearedSums[0].probeWeight != null || clearedSums[0].topWeight !== 165) {
    throw new Error(`a heavier set that clears the floor is a new top weight, got ${clearedSums[0].topWeight} probe=${clearedSums[0].probeWeight}`);
  }
  console.log("PASS: a heavier set that clears the rep floor counts as a new top weight, not a probe");

  // Two sets above target is not one probe — that is a session that drifted
  // heavy, and its failure is real.
  const drifted = JSON.parse(JSON.stringify(probeSession("Oct 5, 2026")));
  drifted.movements[0].sets.push({ set: 6, weight: "165", reps: "4", rpe: "9", note: "" });
  const driftedSums = window.movementSessionSummaries([drifted, clean("Sep 29, 2026", 150)], "Seated Row", 10);
  if (driftedSums[0].probeWeight != null) {
    throw new Error("two sets above target must not read as a single probe");
  }
  if (window.suggestChip([drifted, clean("Sep 29, 2026", 150)], "Seated Row", 10) !== "down") {
    throw new Error("a session that drifted heavy and failed twice still yields down");
  }
  console.log("PASS: two failed sets above target is a real failure, not a probe");

  // A record with no targetWeight at all (anything before the target picker,
  // Aug 10 2026) keeps its old scoring.
  const legacy = JSON.parse(JSON.stringify(probeSession("Oct 5, 2026")));
  delete legacy.movements[0].targetWeight;
  const legacySums = window.movementSessionSummaries([legacy, clean("Sep 29, 2026", 150)], "Seated Row", 10);
  if (legacySums[0].probeWeight != null || legacySums[0].topWeight !== 165) {
    throw new Error("a record with no targetWeight must keep its original scoring");
  }
  console.log("PASS: records predating the target picker are scored exactly as before");
  window.close();
}

// The live log, not a fixture. What is pinned here is the PROBE MECHANISM on
// the frozen Oct 5 records, not the weight those movements sit at today — the
// owner training is what moves that, and an assertion on today's derivation
// goes stale by design (see CLAUDE.md, "Still open"). Oct 5 scored a 165 probe
// over a clean 150; the invariant is that the probe never drags the baseline
// below the weight that was actually planned and met.
async function checkOct5ProbeInTheCommittedLog() {
  const { window } = await mount();
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  [["Seated Row", 15], ["Lat Pulldown", 15]].forEach(([name, increment]) => {
    const sums = window.movementSessionSummaries(hist, name, 10);
    const oct5 = sums.find((x) => x.date === "Oct 5, 2026");
    if (!oct5) throw new Error(`no Oct 5 session found for ${name}`);
    if (oct5.probeWeight !== 165) {
      throw new Error(`${name} Oct 5 should record a 165 probe, got ${oct5.probeWeight}`);
    }
    if (oct5.topWeight !== 150 || !oct5.hitFloor) {
      throw new Error(`${name} Oct 5 should score as a clean 150, got ${oct5.topWeight} floor=${oct5.hitFloor}`);
    }
    const derived = window.deriveCurrentWeight(hist, { name, reps: 10, increment, current: "135 lb" });
    if (!(derived >= 150)) {
      throw new Error(`${name} must never derive below the 150 it planned and met on Oct 5 ("need to hit at least 150 ... from now on"), got ${derived}`);
    }
    const call = window.suggestChip(hist, name, 10);
    if (call === "down") {
      throw new Error(`${name} must not suggest down off a probe session`);
    }
    console.log(`PASS: ${name} scores Oct 5 as a 150 + probe, derives ${derived} (>= 150), suggests ${call}`);
  });
  window.close();
}

// A CONFIGURED REP TARGET THE MOVEMENT NEVER REACHES IS A SILENT DEAD END
// (CHANGES-2026-12-15, Phase 2).
//
// Reverse Fly was configured reps: 12 and had logged exactly 10 on every set
// at 15 lb since September -- 28 consecutive sets, RPE 6-7, never once short
// of its own pace. The engine scored 10 against a 12-rep target as a miss
// every session, so the movement could never hit the floor, never qualify for
// `up`, and sat on `hold` forever. It never failed; it just never qualified.
// Same failure mode as the Calf Raise rep-target fix in September.
//
// Asserted as the invariant rather than as "Reverse Fly suggests up today",
// which would go stale the moment the owner takes the chip and moves to 20:
// the configured target must be a rep count the movement actually reaches at
// its own working weight, so a qualifying session is possible at all.
async function checkConfiguredRepsAreReachable() {
  const { window } = await mount();
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const mov = window.movementDefFor("Reverse Fly");
  if (!mov) throw new Error("no library definition for Reverse Fly");
  const derived = window.deriveCurrentWeight(hist, mov);
  if (!(derived > 0)) throw new Error("Reverse Fly has no derived baseline");

  const sums = window.movementSessionSummaries(hist, "Reverse Fly", mov.reps);
  const recent = sums.slice(0, 3);
  if (recent.length < 3) throw new Error("expected at least three Reverse Fly sessions in the log");
  const qualifying = recent.filter((x) => x.hitTarget).length;
  if (qualifying === 0) {
    throw new Error(
      `Reverse Fly's configured ${mov.reps}-rep target is not reached in any of its last ` +
        "three sessions, so it can never qualify for anything -- the dead end is back",
    );
  }
  if (!recent.every((x) => x.hitFloor)) {
    throw new Error("Reverse Fly should clear its own rep floor in every recent session");
  }
  const call = window.suggestChip(hist, "Reverse Fly", mov.reps);
  if (call === "down") {
    throw new Error(`Reverse Fly suggests ${call} despite clearing its rep floor every session`);
  }
  console.log(
    `PASS: Reverse Fly's ${mov.reps}-rep target is reached in ${qualifying}/3 recent sessions ` +
      `at ${derived} lb, and it suggests ${call} rather than being stuck`,
  );
  window.close();
}

// ONE QUALIFYING SET IS NOT AN `UP` (CHANGES-2026-12-15, Phase 3).
//
// Over Nov 15 - Dec 13 six of the seven `up` stars came from a session where
// only the FIRST set at the top weight reached 10 reps, and both `up` chips
// the owner took went on to fail at RPE 9 and come back down the session
// after -- Skull Crusher ("25 is too heavy") and Rope Pushdown (52.5x8,8,4).
// A single qualifying set means the weight is AT its limit, not past it.
//
// The negative control is the point of this check: the identical sessions
// with every top-weight set at 10 MUST produce `up`, or the fixture would
// pass for the wrong reason (any rule that never says up would satisfy it).
async function checkOneQualifyingSetIsNotAnUp() {
  const { window } = await mount();
  // Two clean-looking sessions at the same weight and a comfortable RPE: the
  // shape that used to earn an `up` off its first set alone.
  const shortfall = [
    session("Aug 4, 2026", 135, 10, 6, 4, { reps: 7, rpe: 7 }),
    session("Aug 11, 2026", 135, 10, 6, 4, { reps: 6, rpe: 7 }),
  ];
  const call = window.suggestChip(shortfall, "Chest Press", 10);
  if (call === "up") {
    throw new Error(
      "a session whose first top-weight set hits 10 and whose remaining sets fall short must not suggest up",
    );
  }
  // It must still clear the floor -- this is about withholding an increase,
  // not about reading a good session as a failure.
  if (call === "down") {
    throw new Error(`expected the shortfall fixture to hold, not to read as a failure (got ${call})`);
  }
  const sums = window.movementSessionSummaries(shortfall, "Chest Press", 10);
  if (sums[0].hitTarget) {
    throw new Error("a session with a short second set at the top weight must not score as hitTarget");
  }
  if (!sums[0].hitFloor) {
    throw new Error("hitFloor still reads the FIRST set, so this session must clear the floor");
  }

  // NEGATIVE CONTROL: every top-weight set at target, same weight, same RPE.
  const clean = [
    session("Aug 4, 2026", 135, 10, 6, 4, { reps: 10, rpe: 7 }),
    session("Aug 11, 2026", 135, 10, 6, 4, { reps: 10, rpe: 7 }),
  ];
  const cleanCall = window.suggestChip(clean, "Chest Press", 10);
  if (cleanCall !== "up") {
    throw new Error(
      `the control (every top-weight set at 10) must still suggest up, got ${cleanCall} -- ` +
        "without this the shortfall assertion proves nothing",
    );
  }
  console.log(
    `PASS: one qualifying top-weight set yields ${call}, while every set at target still yields up`,
  );
  window.close();
}

// THE BASELINE NEEDS EVERY SET AT THE TOP WEIGHT, NOT THE FIRST
// (CHANGES-2026-12-17, Phase 2). The counterpart of
// checkOneQualifyingSetIsNotAnUp above: Dec 15 tightened `up` to require the
// target rep count on every top-weight set, but left deriveCurrentWeight
// reading the first set alone -- so the baseline could sit at a weight the
// suggestion engine would refuse to advance TO.
async function checkBaselineNeedsEveryTopSet() {
  const { window } = await mount();

  // Two sessions HELD at 120, then one session that touches 135 on its first
  // top-weight set and loses it. Under the old rule the 135 session qualified
  // off that one set and the baseline read 135 — a weight never completed.
  //
  // The fixture needs the lower held weight in the window: with every session
  // at 135, nothing qualifies and `baselineFrom` falls back to the most recent
  // top weight, which is 135 either way. That fallback is deliberate (see
  // CLAUDE.md, "Current working weight") and this rule does not touch it, so a
  // fixture without a held weight underneath proves nothing.
  const brittle = [
    session("Aug 4, 2026", 120, 10, 7, 4, { reps: 10, rpe: 7 }),
    session("Aug 11, 2026", 120, 10, 7, 4, { reps: 10, rpe: 7 }),
    session("Aug 17, 2026", 135, 10, 7, 4, { reps: 5, rpe: 9 }),
  ];
  const sums = window.movementSessionSummaries(brittle, "Chest Press", 10);
  if (sums[0].topWeight !== 135) {
    throw new Error(`expected the 135 session first in the window, got ${sums[0].topWeight}`);
  }
  if (!sums[0].hitFloor) {
    throw new Error("hitFloor must still read the first set — no `down` scoring may move");
  }
  if (sums[0].hitFloorAllSets) {
    throw new Error("a session losing the top weight after set one must not establish it");
  }
  const base = window.deriveCurrentWeight(brittle, { name: "Chest Press", reps: 10, increment: 15 });
  if (base !== 120) {
    throw new Error(
      `expected the baseline to fall back to the held 120, got ${base}` +
        (base === 135 ? " — 135 was never completed for a session" : ""),
    );
  }

  // NEGATIVE CONTROL: the same weight held across every top-weight set must
  // still establish it. Without this the assertion above proves nothing —
  // it would pass on a rule that simply never establishes anything.
  const held = [
    session("Aug 4, 2026", 135, 10, 7, 4, { reps: 10, rpe: 7 }),
    session("Aug 11, 2026", 135, 10, 7, 4, { reps: 10, rpe: 7 }),
  ];
  const heldBase = window.deriveCurrentWeight(held, { name: "Chest Press", reps: 10, increment: 15 });
  if (heldBase !== 135) {
    throw new Error(`a weight held across every top-weight set must establish it, got ${heldBase}`);
  }
  console.log(
    `PASS: a top weight lost after set one derives the held ${base}, while one held across every set still derives 135`,
  );
  window.close();
}

// The same rule against the COMMITTED LOG, as an invariant rather than a list
// of today's numbers — a real-log assertion about a derived weight goes stale
// the moment the owner trains (see CLAUDE.md, check #18's history). The
// invariant: a derived baseline is either a weight some session actually held
// across every top-weight set, or the most recent top weight when nothing in
// the window qualified at all.
async function checkBaselineInvariantAgainstTheLog() {
  const { window } = await mount();
  const log = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const src = fs.readFileSync(path.join(repoRoot, "src", "app.jsx"), "utf8");
  const steps = /const DUMBBELL_STEPS = \[([^\]]+)\]/.exec(src)[1]
    .split(",")
    .map((n) => Number(n.trim()));
  const movs = [];
  const re = /\{ name: "([^"]+)",([\s\S]*?)\},?\n/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const body = m[2];
    if (!/target:/.test(body)) continue;
    const mov = { name: m[1] };
    const get = (r) => {
      const hit = r.exec(body);
      return hit ? Number(hit[1]) : undefined;
    };
    const inc = get(/increment: (\d+(?:\.\d+)?)/);
    if (inc !== undefined) mov.increment = inc;
    if (/steps: DUMBBELL_STEPS/.test(body)) mov.steps = steps;
    const reps = get(/reps: (\d+)/);
    if (reps !== undefined) mov.reps = reps;
    const cur = /current: "([^"]*)"/.exec(body);
    if (cur) mov.current = cur[1];
    movs.push(mov);
  }
  if (movs.length < 25) throw new Error(`only parsed ${movs.length} movements`);
  if (movs.some((x) => x.reps === undefined)) {
    throw new Error("a movement parsed with no reps target — the probe would score everything alike");
  }

  // A baseline is legitimate two ways, and only two: it is a weight some
  // session HELD across every top-weight set, or it is a documented
  // no-qualifier fallback — the most recent top weight in its own window.
  // There are TWO windows, solo and superset, scored separately so a superset
  // round can raise a baseline but never lower it (see CLAUDE.md, "Current
  // working weight"), so the fallback can come from the newest SOLO session
  // rather than the newest session overall.
  //
  // Shoulder Press (DB) is exactly that case and is why this is spelled out:
  // its only solo session is May 15 at 70x10,10,5,5 — reached and lost — and
  // its only other session is a 20 lb superset round in October. 70 is the
  // solo fallback. Phase 2 did not create that (the old rule reached 70 by a
  // different route) and does not fix it; the movement is already flagged as
  // sitting above the rack ceiling.
  let establishedCount = 0;
  let fallbackCount = 0;
  movs.forEach((mov) => {
    const base = window.deriveCurrentWeight(log, mov);
    const sums = window.movementSessionSummaries(log, mov.name, mov.reps);
    if (!sums.length) return;
    if (sums.some((s) => s.hitFloorAllSets && s.topWeight === base)) {
      establishedCount++;
      return;
    }
    const newestSolo = sums.find((s) => !s.inSuperset);
    const newestPaired = sums.find((s) => s.inSuperset);
    const fallbacks = [newestSolo, newestPaired]
      .filter(Boolean)
      .map((s) => s.topWeight);
    if (fallbacks.includes(base)) {
      fallbackCount++;
      return;
    }
    throw new Error(
      `${mov.name} derives ${base}, which no session held across every top-weight ` +
        `set and which is not either window's most recent top weight (${fallbacks.join(", ")})`,
    );
  });
  if (establishedCount < 10) {
    throw new Error(
      `only ${establishedCount} baselines come from a fully-held session — the rule is filtering too hard`,
    );
  }
  console.log(
    `PASS: all ${establishedCount + fallbackCount} derived baselines are held weights (${establishedCount}) or the no-qualifier fallback (${fallbackCount})`,
  );
  window.close();
}

async function main() {
  await checkChestPressFixtureYieldsHoldNotDown();
  await checkOneQualifyingSetIsNotAnUp();
  await checkBaselineNeedsEveryTopSet();
  await checkBaselineInvariantAgainstTheLog();
  await checkConfiguredRepsAreReachable();
  await checkFreshJumpInConsolidationRangeYieldsHold();
  await checkSameShortfallWithoutAJumpYieldsDown();
  await checkBelowConsolidationFloorOrHighRpeStillYieldsDown();
  await checkPositionalDowngradeNeverFiresInFirstTwoPositions();
  await checkSubstitutedMovementIgnoredForBaseline();
  await checkProbeAboveTargetWithholdsUpInsteadOfForcingDown();
  await checkOct5ProbeInTheCommittedLog();
  console.log("ALL PASS");
}

main().catch((err) => {
  console.error("FAIL:", err.stack || err.message);
  process.exit(1);
});
