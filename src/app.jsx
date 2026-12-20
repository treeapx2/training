const { useState, useEffect, useRef, useMemo } = React;

// Stamped by scripts/build.js at build time (string-replaced post-compile —
// see build.js) so a stale cached build is identifiable on the device
// instead of silently running fixed-but-not-yet-deployed code.
const BUILD_INFO = { sha: "__BUILD_SHA__", builtAt: "__BUILD_TIME__" };
// The short sha a finished record carries as `build`, or undefined when the
// build script never replaced the placeholder. Compared against a string
// built at runtime so the build step's literal replace cannot rewrite it.
function buildShaForRecord() {
  const sha = BUILD_INFO.sha;
  if (!sha || sha === "__BUILD" + "_SHA__" || sha === "unknown") return undefined;
  return sha;
}
function formatBuildStamp() {
  const d = new Date(BUILD_INFO.builtAt);
  const when = isNaN(d.getTime())
    ? BUILD_INFO.builtAt
    : d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
  return "build " + BUILD_INFO.sha + " · " + when;
}

// Shared dumbbell rack: 5 lb plates to 50, plus one 12 lb pair as the only
// exception to the 5 lb step (see CHANGES.md Aug 19 2026, Phase 1 — chips
// were offering weights the rack doesn't actually have, e.g. Skull Crusher
// bouncing 12 -> 15 -> 20). Every free-weight (dumbbell) movement uses this
// `steps` array instead of a fixed `increment`; machine/cable movements are
// unaffected and keep their plain `increment`.
const DUMBBELL_STEPS = [5, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50];

// ── Block State ───────────────────────────────────────────────────────────────
const BLOCK = {
  // Authored in the training project and handed in as data (see CLAUDE.md
  // "Scope boundary"). `flags` left this object on Dec 16 2026: training
  // constraints, schedule and injury notes are personal customization, not
  // app content, and the app is meant to be shareable. They live in the
  // training project now — see CLAUDE.md, "Personal content".
  sessions: {
    legs: {
      label: "Legs",
      color: "#3B6D11",
      bg: "#EAF3DE",
      rest: "opener 150s \u00b7 movement 2 120s \u00b7 movements 3\u20134 90s \u00b7 superset 60s after each pair \u00b7 60s between sets at the established weight",
      movements: [
        { name: "Leg Press", current: "185 lb", increment: 15, reps: 10, sets: 5, target: "TEST 200 — once, fresh, with legs leading. 185×10 at RPE 7 across all three top sets on both 10/25 and 12/13. The unracking objection has been open since July and has never actually been tested; one attempt settles it. ABORT RULE: if getting the carriage off the hinges is what stops the set rather than the working reps, stop there and record it — 185 is then terminal on this machine and the progression becomes a 3-second eccentric at 185, which was proposed in September and has never been run." },
        { name: "RDL", current: "25 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 3, target: "First exposure since April ran 25×10×3 @ RPE 6 flat on 12/13 — comfortable on the day, but the note records immediate hamstring soreness and heavy DOMS after. HOLD 25 for two to three sessions; the second exposure is the honest read, not the first. Capped at 3 sets under the posterior rule (see Leg Curl). Placed second so it runs fresh and splits the two quad movements. Low-back and knee flags apply." },
        { name: "Leg Extension", current: "165 lb", increment: 15, reps: 10, sets: 5, target: "165×10 @ RPE 7 across 10/9, 10/19 and 10/25. 12/3 ran 150 easing back in." },
        { name: "Leg Curl", current: "105 lb", increment: 15, reps: 10, sets: 3, target: "Dropped to 3 sets on 12/15/2026. The 12/13 note asks to keep the posterior chain at three sets at low-medium weight until tolerance builds — \"seems to be something my body reacts to\" — and that session ran 75×10×3 @ RPE 6-7 on a `down` chip. This confirms the 10/9 note that it gets uncomfortable by the end of the third set no matter the weight: the limiter is set count, not load. The engine still derives 105 from 10/9 and 10/25, so the hold chip reads heavier than the owner is choosing to work. That gap is deliberate." },
        { name: "Goblet Squat", current: "50 lb", steps: DUMBBELL_STEPS, single: true, reps: 10, sets: 4, target: "50×10 @ RPE 6 across three sessions, all inside the Calf Raise superset. 50 is the top of the rack, so no increase is offered." },
        { name: "Calf Raise", current: "50 lb", increment: 5, reps: 15, sets: 4, target: "50×15×3 @ RPE 6-8 on 12/13 — the 15-rep floor at 50 the baseline had been waiting for, so it moves 45 → 50. 15 reps confirmed as the target (owner, 12/6/2026), which is exactly why the earlier 50×10 sessions (10/19, 10/25) correctly did not count: heavier, but short of the floor." },
      ]
    },
    push: {
      label: "Push",
      color: "#185FA5",
      bg: "#E6F1FB",
      rest: "opener 150s \u00b7 movement 2 120s \u00b7 movements 3\u20134 90s \u00b7 superset 60s after each pair \u00b7 60s between sets at the established weight",
      movements: [
        { name: "DB Bench Press", current: "50 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 5, floor: 45, target: "50×10 @ RPE 6-7 (11/22, 11/27). 50 is the top of the rack, so no increase is offered — progress here means reps. Opener and the primary chest movement." },
        { name: "Skull Crusher", current: "25 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 4, target: "Alternating 20 and 25: 25×8 @ RPE 7 (11/22, 12/1), 20×10 @ RPE 6 (11/16, 11/27). The 11/22 note reads \"25 is too heavy\" — 25 is there for 8, not yet for 10. Runs second, ahead of Pec Fly and the pushdowns, because it drops every time it follows them (9/8)." },
        { name: "Pec Fly", current: "165 lb", increment: 15, reps: 10, sets: 4, target: "165×10 @ RPE 6-7 confirmed (11/22, 11/27). An increase was offered at 165 and declined twice (11/27, then 12/1 at RPE 8-9), so it is suppressed until the chip is taken or the weight moves." },
        { name: "Rope Pushdown", current: "47.5 lb", increment: 5, reps: 10, sets: 4, target: "Worked at 47.5 — 12/10 ran 47.5×10×4 @ RPE 7-8, the cleanest session in weeks. The engine derives 52.5 off 12/6's FIRST set at that weight (52.5×8 @8, 8 @8, then 4 @9), so the hold chip reads 52.5 while the session reads 47.5. 52.5 has now been tapped twice (11/27, 12/10) and worked neither time — the divergence the 12/15 work order asked to start recording." },
        { name: "Lateral Raise", current: "15 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 4, target: "15 — 15×10×4 @ RPE 6-7 (11/27, 12/6). Rep target corrected from 12 to 10, which is what was blocking an increase. TEST 20 once a qualifying session registers. Leads the superset." },
        { name: "Shoulder Press", current: "75 lb", increment: 15, reps: 10, sets: 4, target: "HOLD 75 — 75×8 @ RPE 6-7 across 11/22, 11/27, 12/1 and 12/6. 12/10 took the chip to 90 and ran 90×8,8,6,6 @ RPE 6,7,8,8: reps decayed and RPE hit 8, so that was a failed probe, not a new baseline. REP TARGET HELD AT 10 (owner, 12/16): correcting it to 8 would drop the rep floor to 6, which makes that 90×8,8,6,6 session qualify as established and puts 90 on the hold chip beside this prose. The 8-vs-10 correction lands once the next push session settles 75 vs 90. Build to 10 across all sets at 75, then 90." }
      ]
    },
    pull: {
      label: "Pull",
      color: "#3C3489",
      bg: "#EEEDFE",
      rest: "opener 150s \u00b7 movement 2 120s \u00b7 movements 3\u20134 90s \u00b7 superset 60s after each pair \u00b7 60s between sets at the established weight",
      movements: [
        { name: "Seated Row", current: "165 lb", increment: 15, reps: 10, sets: 5, floor: 150, target: "165×10 @ RPE 7 (11/30) and 165×8 @ RPE 7 (11/18) — the engine suggests 180. Run it FIRST." },
        { name: "Lat Pulldown", current: "165 lb", increment: 15, reps: 10, sets: 4, floor: 150, target: "165×8 @ RPE 8 (11/18, 11/30), with 150×10 @ RPE 6 in between. Build clean 10s at 165." },
        { name: "Cable Curl", current: "57.5 lb", increment: 5, reps: 10, sets: 4, target: "57.5×8 @ RPE 7 (11/18, 11/23), inside the Hammer Curl superset. Runs third now rather than last. Uses the thin silver bar; Dumbbell Curl is the substitute when it is taken." },
        { name: "Hammer Curl", current: "25 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 4, target: "25×10 @ RPE 6 (11/23) down to 25×4 (11/30) depending on which half of the pair it runs. Order within the pair is interchangeable — whichever goes second is the hard one." },
        { name: "DB Row", current: "50 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 4, target: "50×8 @ RPE 6-7 (10/31, 11/30). 50 is the top of the rack, so no increase is offered. Hand-linked with Reverse Fly most sessions — supersetted for time, not matched for load." },
        { name: "Reverse Fly", current: "15 lb/hand", steps: DUMBBELL_STEPS, reps: 10, sets: 4, target: "15×10 @ RPE 6, stable. Supplementary to DB Row; a plateau here is expected. Never share weight with DB Row — they are three rack steps apart. Rep target corrected 12→10 on 12/15/2026: all 28 of the last sets at 15 logged exactly 10 reps, so a 12-rep target scored every session as a miss and the movement could never qualify for anything." }
      ]
    }
  }
};

// ── Movement metadata ──────────────────────────────────────────────────────────
// Muscle group definitions — three groups per session type, two default
// movements each, matching the session architecture in CHANGES.md Sep 8 2026,
// Phase 3. Optional-add movements (Phase 4) are listed alongside the defaults
// in whichever group they belong to, so a movement added to a session still
// gets a real group chip instead of falling through to "Other".
//
// The group labels themselves come from Phase 3's tables (Quads / Posterior /
// Calves, Chest / Triceps / Shoulders, Back / Upper back / Biceps), replacing
// the older Quad / Hamstring / Glute / Calf and Bicep / Rear Delt splits —
// Goblet Squat in particular moves from "Glute" to "Posterior" there.
const MUSCLE_GROUPS = {
  legs: [
    {
      label: "Quads",
      movements: ["Leg Press", "Leg Extension"],
    },
    {
      label: "Posterior",
      movements: ["Leg Curl", "Goblet Squat", "RDL", "Glute Bridge"],
    },
    {
      label: "Calves",
      movements: ["Calf Raise"],
    },
  ],
  push: [
    {
      label: "Chest",
      movements: [
        "DB Bench Press",
        "Pec Fly",
        "Chest Press",
        "Flat DB Press",
        "Incline DB Press",
        "Floor Press",
      ],
    },
    {
      label: "Triceps",
      movements: ["Rope Pushdown", "Skull Crusher", "OHE"],
    },
    {
      label: "Shoulders",
      movements: ["Shoulder Press", "Lateral Raise", "Shoulder Press (DB)"],
    },
  ],
  pull: [
    {
      label: "Back",
      movements: ["Seated Row", "Lat Pulldown"],
    },
    {
      label: "Upper back",
      movements: ["DB Row", "Reverse Fly", "Rows"],
    },
    {
      label: "Biceps",
      movements: ["Cable Curl", "Hammer Curl", "Zottman Curl", "Dumbbell Curl"],
    },
  ],
};
const MOVEMENT_GROUP = {};
Object.keys(MUSCLE_GROUPS).forEach((t) =>
  MUSCLE_GROUPS[t].forEach((g) =>
    g.movements.forEach((n) => {
      MOVEMENT_GROUP[n] = g.label;
    }),
  ),
);
function groupLabelFor(name) {
  return MOVEMENT_GROUP[name] || "Other";
}
const ORDER_KEY = "at_group_order_v2";
function loadGroupOrders() {
  try {
    const r = localStorage.getItem(ORDER_KEY);
    if (r) return JSON.parse(r);
  } catch {}
  const defaults = {};
  Object.keys(MUSCLE_GROUPS).forEach((type) => {
    defaults[type] = MUSCLE_GROUPS[type].map((_, i) => i);
  });
  return defaults;
}
function saveGroupOrders(orders) {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(orders));
  } catch {}
}
const DRAFT_KEY = "at_session_draft";
// Cardio finisher — first-class fields. machine is a fixed dropdown,
// defaulted to Stairmaster (see CHANGES.md Aug 10 2026, Phase 5 — it came
// through empty on a real record while duration/level/rpe were all filled)
// but still fully changeable; duration/level/rpe are numeric, entered
// consistent with how strength sets are logged (rpe, not a closed
// easy/moderate/hard enum). Older records may still carry the retired
// `effort` string — hasCardioData/formatCardio keep reading it so history
// doesn't crash or silently drop it; new entries always write rpe instead.
const EMPTY_CARDIO = {
  machine: "Stairmaster",
  duration: "",
  level: "",
  rpe: "",
  // Cardio skip (CHANGES.md Sep 8 2026, Phase 7), mirroring the per-movement
  // skip: a finisher deliberately skipped with a reason is distinguishable
  // from one that was never tracked.
  skipped: false,
  skipReason: "",
};
const CARDIO_MACHINE_OPTIONS = [
  "Stairmaster",
  "Recumbent bike",
  "Spin bike",
  "Elliptical",
  "Treadmill (incline walk)",
  "Rower",
  "Other",
];
function hasCardioData(cardio) {
  return !!(
    cardio &&
    // A deliberately skipped finisher is data, not an absence — that is the
    // whole point of Phase 7 (CHANGES.md Sep 8 2026): cardio was skipped
    // outright on Aug 25 ("stairmaster taken") and the session simply lost
    // its finisher, indistinguishable from one that was never tracked.
    (cardio.skipped ||
      cardio.duration ||
      cardio.level ||
      cardio.rpe ||
      cardio.effort ||
      // machine alone only counts if it's been changed away from the
      // default (Stairmaster) — the default by itself isn't "entered"
      // cardio data, it's just the pre-filled dropdown value. A machine
      // that isn't "Stairmaster" (including older records with a
      // free-typed value) is a deliberate choice either way.
      (cardio.machine && cardio.machine !== "Stairmaster"))
  );
}
// A skipped finisher must not carry performance data (CHANGES-2026-09-13,
// Phase 6). The Sep 8 record went out with skipped: true, skipReason
// "machine in use" AND duration: 13, level: 4 — the owner had entered the
// numbers before the machine turned out to be taken, and marking it skipped
// left them behind.
//
// Sanitising happens at the WRITE boundary rather than when the skip is
// tapped, deliberately: the entry fields are hidden while a movement is
// skipped anyway, so keeping the values in session state costs nothing on
// screen and makes "un-skip" non-destructive if the owner changes their mind
// mid-session. Only what reaches the permanent record is cleaned.
//
// The read side is already defensive — formatCardio short-circuits on a skip
// and getCardioHistory drops skipped entries — so records already written in
// the inconsistent shape (the Sep 8 one is on the phone, not yet synced here)
// display and chart correctly without being rewritten. sessions.json is never
// migrated.
// THE WEIGHT ACTUALLY LIFTED, when it differs from the chip that was tapped
// (CHANGES-2026-12-15, Phase 3).
//
// From the Nov 15 - Dec 13 review: 7 of the 51 "accepted" suggestions were
// never lifted at their target, so real chip acceptance is 65% rather than the
// 75% the records imply. Rope Pushdown on 11/27 is the shape of it — the 52.5
// chip was tapped and then 47.5 was worked. `targetWeight` records the
// decision and the sets record the session, but nothing recorded the gap, so
// the suggestion engine could not be evaluated honestly.
//
// The HEAVIEST logged weight, not the modal one. The question this field
// answers is "was the weight that was tapped actually lifted", and a two-weight
// ramp logs more sets at the established weight than at the target on a 4-set
// movement — so the modal reading called an ordinary complete session a
// divergence. The heaviest set is the one that settles it: reach the planned
// weight and there is nothing to record.
function workedWeightFrom(sets) {
  let top = null;
  (sets || []).forEach((st) => {
    const w = parseFloat(st.weight);
    if (!(w > 0)) return;
    if (top == null || w > top) top = w;
  });
  return top;
}

function cardioForRecord(cardio) {
  if (!cardio || !cardio.skipped) return cardio;
  return {
    machine: cardio.machine,
    skipped: true,
    skipReason: cardio.skipReason || "",
  };
}
function formatCardio(cardio) {
  if (!hasCardioData(cardio)) return "";
  if (cardio.skipped) {
    return "skipped \u2014 " + (cardio.skipReason || "no reason given");
  }
  return [
    cardio.machine,
    cardio.duration ? cardio.duration + " min" : "",
    cardio.level ? "L" + cardio.level : "",
    cardio.rpe ? "RPE " + cardio.rpe : cardio.effort || "",
  ]
    .filter(Boolean)
    .join(" · ");
}
// Cardio progress tracking (see CHANGES.md Aug 19 2026, Phase 6 — "are we
// tracking stairmaster progress?"). Cardio has been logged as structured
// fields since Aug 2 but was never surfaced beyond the individual session.
// getCardioHistory flattens every session's cardio finisher into one
// chronological (oldest first) list; groupCardioByMachine buckets it so
// progress on one machine isn't diluted by entries from another — "the
// signal that matters: output at a given RPE. Duration and level rising
// while RPE stays flat is aerobic progress."
function getCardioHistory(history) {
  const entries = [];
  history.forEach((session) => {
    if (!hasCardioData(session.cardio)) return;
    // A skipped finisher has nothing to contribute to a trend — it stays out
    // of the chart while remaining visible in the session record and the
    // handoff. This guard is what keeps an already-written inconsistent
    // record (skipped with a duration still attached) off the chart, since
    // those can't be fixed retroactively without rewriting sessions.json.
    if (session.cardio.skipped) return;
    entries.push({
      date: session.date,
      ts: parseSessionDate(session.date).getTime(),
      machine: session.cardio.machine || "Other",
      duration: session.cardio.duration || "",
      level: session.cardio.level || "",
      rpe: session.cardio.rpe || "",
      effort: session.cardio.effort || "",
    });
  });
  entries.sort((a, b) => a.ts - b.ts);
  return entries;
}
function groupCardioByMachine(entries) {
  const groups = {};
  entries.forEach((e) => {
    if (!groups[e.machine]) groups[e.machine] = [];
    groups[e.machine].push(e);
  });
  return groups;
}
// ---------------------------------------------------------------------------
// Progress report (CHANGES-2026-12-16, Phase 1)
//
// These figures are DESCRIPTIVE and deliberately do not share the suggestion
// engine's exclusions. `deriveCurrentWeight` and `suggestChip` skip superset
// rounds that would lower a baseline, `deload` sessions and `substituted`
// ones, because they are PRESCRIPTIVE — they answer "what should today's
// target be". The report answers "what happened", so it excludes nothing.
// Do not "reconcile" the two: a light day really did happen, and a report
// that hid it would be lying about the log.
//
// Everything here derives from the session array the app already holds, so it
// recomputes on every sync. No new data source, no fifth tab.
const REPORT_MIN_SESSIONS = 6; // gain needs a trend, not two points
const REPORT_STALL_SESSIONS = 5; // sessions since the last increase
const PLACEMENT_EARLY_MAX = 2; // positions 1-2
const PLACEMENT_LATE_MIN = 5; // position 5 or later
const PLACEMENT_MIN_OBS = 8; // split across both buckets
// Equipment is NOT derivable from the data — `increment: 5` covers both the
// calf-raise machine and the cable stack — so it is assigned per movement.
// Every name ever logged must appear here or it falls through to "Other" and
// drops out of the equipment medians; check #28 asserts there is no "Other".
const MOVEMENT_EQUIPMENT = {
  "Leg Press": "Machine",
  "Leg Extension": "Machine",
  "Leg Curl": "Machine",
  "Calf Raise": "Machine",
  "Pec Fly": "Machine",
  "Chest Press": "Machine",
  "Shoulder Press": "Machine",
  "Seated Row": "Machine",
  "Lat Pulldown": "Machine",
  "Rope Pushdown": "Cable",
  "Cable Curl": "Cable",
  "DB Bench Press": "Dumbbell",
  "Skull Crusher": "Dumbbell",
  "Lateral Raise": "Dumbbell",
  "Goblet Squat": "Dumbbell",
  RDL: "Dumbbell",
  "DB Row": "Dumbbell",
  "Reverse Fly": "Dumbbell",
  "Hammer Curl": "Dumbbell",
  "Zottman Curl": "Dumbbell",
  "Dumbbell Curl": "Dumbbell",
  OHE: "Dumbbell",
  "Glute Bridge": "Dumbbell",
  "Incline DB Press": "Dumbbell",
  "Flat DB Press": "Dumbbell",
  "Floor Press": "Dumbbell",
  Rows: "Dumbbell",
  "Shoulder Press (DB)": "Dumbbell",
};
const EQUIPMENT_COLOR = {
  Machine: "#185FA5",
  Cable: "#7A5C00",
  Dumbbell: "#3B6D11",
  Other: "#999",
};
function equipmentFor(name) {
  return MOVEMENT_EQUIPMENT[name] || "Other";
}
function round1(n) {
  return Math.round(n * 10) / 10;
}
function medianOf(values) {
  if (!values.length) return null;
  const a = values.slice().sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}
// The working weight for one session: the heaviest weight logged with a rep
// count. Deliberately rep-count-blind — a movement that went from ten reps to
// six at the same load reads FLAT here, which is why the methodology note says
// so and why the rep ladder exists for movements at a rack ceiling.
function sessionWorkingWeight(mov) {
  let top = null;
  (mov.sets || []).forEach((st) => {
    const w = parseFloat(st.weight);
    const r = parseInt(st.reps, 10);
    if (!(w > 0) || !(r > 0)) return;
    if (top == null || w > top) top = w;
  });
  return top;
}
// One row per session the movement was worked in, oldest first. `position` is
// the movement's index in that session's own list — where it actually ran, not
// where the defaults declare it.
function reportWorkingSeries(history, movName) {
  const out = [];
  (history || []).forEach((session) => {
    (session.movements || []).forEach((mov, i) => {
      if (mov.name !== movName) return;
      const w = sessionWorkingWeight(mov);
      if (w == null) return;
      out.push({
        date: session.date,
        ts: parseSessionDate(session.date).getTime(),
        weight: w,
        position: i + 1,
      });
    });
  });
  out.sort((a, b) => a.ts - b.ts);
  return out;
}
function reportMovementNames(history) {
  const seen = {};
  (history || []).forEach((s) =>
    (s.movements || []).forEach((m) => {
      if (m.name) seen[m.name] = true;
    }),
  );
  return Object.keys(seen);
}
// A PR is a session whose working weight exceeded the movement's previous
// best. The first session establishes the baseline and is never a PR — there
// is nothing yet to beat. Same convention as `sessionsSinceIncrease`.
function reportMovementRows(history) {
  const rows = [];
  reportMovementNames(history).forEach((name) => {
    const series = reportWorkingSeries(history, name);
    if (series.length < REPORT_MIN_SESSIONS) return;
    const first = series[0].weight;
    const current = series[series.length - 1].weight;
    let peak = first;
    let lastIncrease = null;
    let running = first;
    series.forEach((pt, i) => {
      if (pt.weight > peak) peak = pt.weight;
      if (i > 0 && pt.weight > running) {
        lastIncrease = i;
        running = pt.weight;
      }
    });
    const since = lastIncrease == null ? 0 : series.length - 1 - lastIncrease;
    rows.push({
      movement: name,
      equipment: equipmentFor(name),
      sessions: series.length,
      first,
      peak,
      current,
      gain_pct: first > 0 ? round1(((current - first) / first) * 100) : 0,
      sessions_since_increase: since,
      stalled: since >= REPORT_STALL_SESSIONS,
    });
  });
  rows.sort((a, b) => b.gain_pct - a.gain_pct || a.movement.localeCompare(b.movement));
  return rows;
}
function reportEquipmentMedians(rows) {
  const buckets = {};
  rows.forEach((r) => {
    if (!buckets[r.equipment]) buckets[r.equipment] = [];
    buckets[r.equipment].push(r.gain_pct);
  });
  const out = {};
  Object.keys(buckets).forEach((k) => {
    out[k] = {
      movements: buckets[k].length,
      median_gain_pct: round1(medianOf(buckets[k])),
    };
  });
  return out;
}
function reportPrsByMonth(history) {
  const months = {};
  reportMovementNames(history).forEach((name) => {
    const series = reportWorkingSeries(history, name);
    if (!series.length) return;
    let running = series[0].weight;
    series.forEach((pt, i) => {
      if (i === 0 || !(pt.weight > running)) return;
      running = pt.weight;
      const d = parseSessionDate(pt.date);
      const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      months[key] = (months[key] || 0) + 1;
    });
  });
  return months;
}
// Mean working weight in positions 1-2 against position 5 or later. Needs
// observations in BOTH buckets, so a movement that has only ever run late
// says nothing rather than reading as a 0% effect.
function reportPlacement(history) {
  const out = [];
  reportMovementNames(history).forEach((name) => {
    const series = reportWorkingSeries(history, name);
    const early = series.filter((p) => p.position <= PLACEMENT_EARLY_MAX);
    const late = series.filter((p) => p.position >= PLACEMENT_LATE_MIN);
    if (early.length + late.length < PLACEMENT_MIN_OBS) return;
    if (!early.length || !late.length) return;
    const mean = (a) => a.reduce((x, p) => x + p.weight, 0) / a.length;
    const e = mean(early);
    const l = mean(late);
    if (!(l > 0)) return;
    out.push({
      movement: name,
      equipment: equipmentFor(name),
      early: round1(e),
      late: round1(l),
      earlyN: early.length,
      lateN: late.length,
      advantage_pct: round1(((e - l) / l) * 100),
    });
  });
  out.sort((a, b) => b.advantage_pct - a.advantage_pct);
  return out;
}
function reportSessionsByMonth(history) {
  const months = {};
  (history || []).forEach((s) => {
    const d = parseSessionDate(s.date);
    if (isNaN(d.getTime())) return;
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    months[key] = (months[key] || 0) + 1;
  });
  return months;
}
function reportRecentPrCount(months, n) {
  const keys = Object.keys(months).sort();
  return keys.slice(-n).reduce((a, k) => a + months[k], 0);
}
// One sentence stating what the numbers currently say, generated from them.
// Never hardcoded: the whole point of computing this in-app rather than
// shipping the frozen dashboard is that it stays true after the next sync.
function reportHeadline(report) {
  const m = report.equipmentMedians.Machine;
  const d = report.equipmentMedians.Dumbbell;
  if (!report.rows.length) return "Not enough logged history yet to read a trend.";
  if (!m || !d) {
    const best = report.rows[0];
    return (
      best.movement +
      " has gained the most, " +
      round1(best.gain_pct) +
      "% over " +
      plural(best.sessions, "session") +
      "."
    );
  }
  const stalled = report.rows.filter((r) => r.stalled).length;
  const gap = m.median_gain_pct - d.median_gain_pct;
  const lead = gap >= 0 ? "Machine" : "Dumbbell";
  const trail = gap >= 0 ? "dumbbell" : "machine";
  return (
    lead +
    " movements have gained a median " +
    round1(Math.abs(gap >= 0 ? m.median_gain_pct : d.median_gain_pct)) +
    "% against " +
    round1(Math.abs(gap >= 0 ? d.median_gain_pct : m.median_gain_pct)) +
    "% for " +
    trail +
    " ones, and " +
    stalled +
    " of " +
    report.rows.length +
    " tracked movements have not increased in " +
    plural(REPORT_STALL_SESSIONS, "session") +
    " or more."
  );
}
function buildProgressReport(history) {
  const rows = reportMovementRows(history);
  const prsByMonth = reportPrsByMonth(history);
  const report = {
    sessions: (history || []).length,
    rows,
    equipmentMedians: reportEquipmentMedians(rows),
    prsByMonth,
    sessionsByMonth: reportSessionsByMonth(history),
    recentPrs: reportRecentPrCount(prsByMonth, 2),
    placement: reportPlacement(history),
  };
  report.headline = reportHeadline(report);
  return report;
}
function saveDraft(type, movements, note, sessionDate, cardio, timer) {
  try {
    const draft = {
      type,
      note,
      cardio: hasCardioData(cardio) ? cardio : null,
      sessionDate,
      // Session timer (CHANGES.md Sep 8 2026, Phase 5). Saved as accumulated
      // ms plus the running stretch's start timestamp, so a reload or an
      // iOS background freeze resumes with the right elapsed time rather
      // than however long the app happened to be in the foreground.
      timer: timer || null,
      date: sessionDate
        ? new Date(sessionDate + "T12:00:00").toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : new Date().toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
      movements: movements.map((m) => ({
        name: m.name,
        _group: m._group,
        _loggedSets: m._loggedSets || [],
        note: m._exerciseNote || "",
        targetWeight: m._targetWeight != null ? m._targetWeight : null,
        chipChoice: m._chipChoice || null,
        suggested: m._suggested || null,
        supersetId: m.supersetId || null,
        skipped: m._skipped || false,
        skipReason: m._skipped ? m._skipReason || "" : "",
        substituted: m._substituted || false,
        deload: m._deload || false,
        swappedFor: m._swappedFor || "",
        ladderStage: m._ladderStage != null ? m._ladderStage : null,
        ceiling: m._ceiling || null,
      })),
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (e) {
    console.error("saveDraft error:", e);
  }
}
function loadDraft() {
  try {
    const r = localStorage.getItem(DRAFT_KEY);
    if (r) return JSON.parse(r);
  } catch {}
  return null;
}
function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}
function rotateGroupOrder(order) {
  return [...order.slice(1), order[0]];
}
function buildOrderedMovements(type, groupOrder, blockMovements) {
  const groups = MUSCLE_GROUPS[type];
  const result = [];
  groupOrder.forEach((i) => {
    const group = groups[i];
    group.movements.forEach((name) => {
      const m = blockMovements.find((m) => m.name === name);
      if (m)
        result.push({
          ...m,
          _group: group.label,
        });
    });
  });
  blockMovements.forEach((m) => {
    if (!result.find((r) => r.name === m.name))
      result.push({
        ...m,
        _group: "Other",
      });
  });
  return result;
}
// ── Supersets ────────────────────────────────────────────────────────────────
// Pre-seeded pairs (see CHANGES.md Aug 19 2026, Phase 3c) — the program's
// prose already calls these out ("Superset with X" in BLOCK.target). Applied
// at session-build time, not baked into BLOCK.sessions[type].movements'
// declared order itself: reordering here is a session-construction concern,
// while that array's order is authored training content (see CLAUDE.md
// "Scope boundary") — none of these pairs are adjacent in it today.
//
// Revised again Sep 8 2026 (CHANGES.md Phase 3) to EXACTLY ONE pre-seeded
// pair per session type, always in the final two slots — the superset is now
// the third muscle group of a three-group session, placed last by design so
// that group gets finished under fatigue (which is also why Phase 2 excludes
// superset sessions from baseline derivation). Rope Pushdown <-> Skull
// Crusher and Cable Curl <-> Reverse Fly are gone; Legs gains its first
// pre-seeded pair. Manual linking of any adjacent pair stays available.
//
// The Aug 19 revision's reasoning still holds for what's here: no
// machine+machine pairs ("no supersets with machines out of respect for the
// gym goers"), and Shoulder Press <-> Lateral Raise remains the one
// machine-inclusive pair the owner explicitly endorsed.
// Pull carries TWO pre-seeded pairs as of Dec 6 2026. The design had been
// exactly one per session type, but the owner hand-links DB Row + Reverse Fly
// in 5 of the last 8 pull sessions, so pre-seeding it just saves the tap they
// were taking anyway. They are deliberately NOT weight-matched -- three rack
// steps apart, so `stepDistance` keeps shared weight off by default (see
// "Supersets" -> shared weight).
// Lateral Raise leads the shoulder pair (owner, Dec 20 2026: raises "have
// always gone first ... I just havent been able to swap them in the app").
// Every push record before this logged the pair in the reverse of the order
// it was actually run.
const SUPERSET_PAIRS = [
  ["Lateral Raise", "Shoulder Press"],
  ["Cable Curl", "Hammer Curl"],
  ["DB Row", "Reverse Fly"],
  ["Goblet Squat", "Calf Raise"],
];
// Moves the second movement of each known pair to sit immediately after the
// first (a superset renders as one combined card, which requires the two
// movements to be adjacent in sessionMovements) and assigns both a shared
// supersetId. Pre-seeded pairs are unlinkable like any other — this only
// establishes the default.
function seedSupersets(movements) {
  const list = movements.slice();
  SUPERSET_PAIRS.forEach(([nameA, nameB], pairIdx) => {
    const idxA = list.findIndex((m) => m.name === nameA);
    const idxB = list.findIndex((m) => m.name === nameB);
    if (idxA === -1 || idxB === -1) return;
    const supersetId = "seed_" + pairIdx;
    const [movB] = list.splice(idxB, 1);
    const newIdxA = list.findIndex((m) => m.name === nameA);
    list.splice(newIdxA + 1, 0, movB);
    list[newIdxA] = { ...list[newIdxA], supersetId };
    list[newIdxA + 1] = { ...list[newIdxA + 1], supersetId };
  });
  return list;
}
// ── Movement library ──────────────────────────────────────────────────────────
// Every movement ever logged is available as an optional add, not just the
// current defaults (CHANGES.md Sep 8 2026, Phase 4). sessions.json holds 27
// distinct movement names: the Phase 3 session defaults cover 17, Chest Press
// is a selectable alternate for the chest slot, and the remaining 9 are
// optional adds. DB Bench Press was one of these until Phase 3 — it had been
// logged twice as prose inside a zero-set movement note purely because it
// wasn't selectable, which is the concrete cost of a closed movement list.
//
// SCOPE BOUNDARY (see CLAUDE.md): `target` prose is authored in the training
// project, not invented here. Chest Press keeps the target it already had.
// The nine optional adds have never had one authored, so their `target` says
// so outright and carries only facts already in the log. Their `reps` is the
// program's usual 10 for the same reason — a placeholder, not a prescription.
// `current` is a no-history fallback only, and every one of these has history.
//
// DO NOT MERGE OR RENAME (Phase 4 item 4): `Rows` and `DB Row`,
// `Flat DB Press` and `DB Bench Press`, `Shoulder Press` and
// `Shoulder Press (DB)` may well be the same lift in practice, but merging
// would rewrite history. They stay distinct; consolidation is the owner's call.
//
// Several of these are from an earlier home-gym setup and may not be
// performable at the current gym — listed regardless, the owner decides.
// Shoulder Press (DB) in particular was logged at 70 lb per hand, above the
// current rack's 50 lb ceiling, so its chips snap to what the rack actually
// has. Worth confirming with the owner.
const NO_COACH_TARGET =
  "NO COACH TARGET AUTHORED YET \u2014 optional add, restored to the library " +
  "Sep 8 2026 (CHANGES.md Phase 4). The numbers below are from the log, not a " +
  "prescription.";
const OPTIONAL_MOVEMENTS = [
  { name: "Chest Press", current: "120 lb", increment: 15, reps: 10, target: "Alternate only \u2014 DB Bench Press is the primary chest movement now." },
  { name: "Zottman Curl", current: "20 lb", steps: DUMBBELL_STEPS, reps: 10, target: "Chase 10 reps @ 20 (stuck at 6) \u2014 slow eccentric. Dropped from the Pull defaults Sep 8 2026 (skipped three of the last four Pull sessions: time, time, \"biceps crushed from superset\"); still available as an optional add." },
  { name: "OHE", current: "20 lb", steps: DUMBBELL_STEPS, single: true, reps: 10, target: NO_COACH_TARGET + " Overhead extension; max 20, last logged May 2026." },
  { name: "Shoulder Press (DB)", current: "70 lb", steps: DUMBBELL_STEPS, reps: 10, target: NO_COACH_TARGET + " Max 70 per hand, last logged May 15 2026 \u2014 above the current rack's 50 lb ceiling, so the chips snap to 50. Distinct from the machine Shoulder Press by design; do not merge." },
  { name: "Glute Bridge", current: "35 lb", steps: DUMBBELL_STEPS, single: true, reps: 10, target: NO_COACH_TARGET + " Max 35, last logged Apr 24 2026." },
  { name: "Incline DB Press", current: "40 lb", steps: DUMBBELL_STEPS, reps: 10, target: NO_COACH_TARGET + " Max 40, last logged Mar 29 2026." },
  { name: "Flat DB Press", current: "45 lb", steps: DUMBBELL_STEPS, reps: 10, target: NO_COACH_TARGET + " Max 45, last logged Mar 29 2026. Distinct from DB Bench Press by design; do not merge." },
  { name: "Floor Press", current: "35 lb", steps: DUMBBELL_STEPS, reps: 10, target: NO_COACH_TARGET + " Max 35, last logged Mar 16 2026." },
  { name: "Rows", current: "35 lb", steps: DUMBBELL_STEPS, reps: 10, target: NO_COACH_TARGET + " Max 35, last logged Mar 16 2026. Distinct from DB Row by design; do not merge." },
  { name: "Dumbbell Curl", current: "25 lb/hand", steps: DUMBBELL_STEPS, reps: 10, target: NO_COACH_TARGET + " Defined in-app on Oct 5 2026 and logged the same session (25\u00d78 @ RPE 7-8, superset with Hammer Curl); promoted from a device-local custom definition to the library Oct 12 2026 so it survives a reinstall. Kept distinct from Hammer Curl and Zottman Curl \u2014 merging is the owner's call, not the app's." }
];

// Movements the owner defines in-app (Phase 4 item 1). Persisted so a new
// definition survives a reload, and merged into the library below.
const CUSTOM_MOVEMENTS_KEY = "at_custom_movements_v1";
function loadCustomMovements() {
  try {
    const raw = localStorage.getItem(CUSTOM_MOVEMENTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function saveCustomMovements(list) {
  try {
    localStorage.setItem(CUSTOM_MOVEMENTS_KEY, JSON.stringify(list));
  } catch (e) {
    console.error("saveCustomMovements error:", e);
  }
}

// The whole library, first definition per name winning: session defaults,
// then the optional adds, then anything the owner defined in-app. Every
// entry carries a _group label so an added movement gets a real group chip
// instead of falling through to "Other".
function getMovementLibrary(customs) {
  const out = [];
  const seen = {};
  const add = (m, source) => {
    if (!m || !m.name || seen[m.name]) return;
    seen[m.name] = true;
    out.push({ ...m, _group: m._group || groupLabelFor(m.name), _source: source });
  };
  Object.keys(BLOCK.sessions).forEach((t) =>
    BLOCK.sessions[t].movements.forEach((m) => add(m, "default")),
  );
  OPTIONAL_MOVEMENTS.forEach((m) => add(m, "optional"));
  (customs || []).forEach((m) => add(m, "custom"));
  return out;
}
// Resolve one movement name to its definition. Used when adding a movement to
// a session and when rebuilding a resumed draft — a draft can contain a
// movement that isn't in BLOCK's session list at all (an optional add or a
// custom definition), which a BLOCK-only lookup would silently strip of its
// steps/increment/reps and leave with dead chips.
function movementDefFor(name, customs) {
  return getMovementLibrary(customs).find((m) => m.name === name) || null;
}

// One-tap alternates for a movement whose equipment is taken (Dec 6 2026).
// The cardio finisher has offered a machine switch ahead of the skip reasons
// since Sep 8; a strength movement had only "skip". The log shows the owner
// improvising the switch by hand instead: Oct 5 and Nov 30 both swap Cable
// Curl for a dumbbell curl because the thin silver bar was in use, one of
// them by defining a brand-new movement mid-session.
//
// Candidates are the library's other movements in the SAME muscle group,
// minus whatever is already in today's session. Same group is the whole
// criterion — what makes a swap valid is training the same thing, and
// anything finer would be a programming judgement this repo does not get to
// make (see Scope boundary).
//
// Ordered by what the owner has actually done most recently, not by position
// in OPTIONAL_MOVEMENTS. That ordering is arbitrary and it got this wrong on
// the one case there is evidence for: Cable Curl's first alternate came back
// as Zottman Curl (last logged in the spring) ahead of Dumbbell Curl, which
// is what the owner reached for on Oct 5 and Nov 30 2026 when the silver bar
// was in use. A never-logged movement sorts last but stays reachable.
function swapCandidatesFor(mov, sessionMovements, customs, history) {
  if (!mov) return [];
  const group = mov._group || groupLabelFor(mov.name);
  if (!group || group === "Other") return [];
  const taken = {};
  (sessionMovements || []).forEach((m) => {
    taken[m.name] = true;
  });
  const lastSeen = {};
  (history || []).forEach((h) => {
    const t = new Date(h.date).getTime();
    if (!(t > 0)) return;
    (h.movements || []).forEach((m) => {
      if (!lastSeen[m.name] || t > lastSeen[m.name]) lastSeen[m.name] = t;
    });
  });
  return getMovementLibrary(customs)
    .filter(
      (m) => !taken[m.name] && (m._group || groupLabelFor(m.name)) === group,
    )
    .sort((a, b) => (lastSeen[b.name] || 0) - (lastSeen[a.name] || 0));
}

// Builds a fresh sessionMovements array for a session type, re-attaching any
// previously logged sets and exercise note (keyed by movement name, via
// carryMap) so resuming a draft keeps logged data instead of discarding it.
// Pre-seeded superset pairs (see above) are applied fresh each time — only
// called for a brand-new session start, never for draft resume, which
// restores whatever pairing/unlinking was already saved with the draft.
function buildSessionMovements(type, carryMap) {
  const withGroups = BLOCK.sessions[type].movements.map((m) => {
    const mov = {
      ...m,
      _group: groupLabelFor(m.name),
    };
    const carry = (carryMap && carryMap[m.name]) || {};
    mov._loggedSets = carry.loggedSets || [];
    mov._exerciseNote = carry.note || "";
    return mov;
  });
  return seedSupersets(withGroups);
}
// Single stable storage key — never changes
const SYNC_KEY = "at_sync_cfg_v1";
const SYNC_DEFAULTS = {
  token: "",
  repo: "treeapx2/training",
  path: "sessions.json",
  branch: "main",
  auto: true,
};
function loadSyncCfg() {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    return raw
      ? {
          ...SYNC_DEFAULTS,
          ...JSON.parse(raw),
        }
      : {
          ...SYNC_DEFAULTS,
        };
  } catch (e) {
    return {
      ...SYNC_DEFAULTS,
    };
  }
}
function saveSyncCfg(cfg) {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
    return true;
  } catch (e) {
    return false;
  }
}
// Last-sync tracking, shown on the Session tab near the sync panel.
// Extends the existing at_sync_last key rather than adding a new one, but
// splits what it tracks into two independent things:
//   - at/direction: when + which direction the last STAMP-WORTHY sync
//     succeeded. Only advances on a successful manual pull+merge, manual
//     push, auto-push after finish, replace-from-remote, or a mount-time
//     pull that actually merged >=1 new session. A mount-time pull that
//     succeeds with nothing new to merge does NOT advance this — the app
//     was opened, not synced, so the displayed time shouldn't move.
//   - ok/err: the outcome of the MOST RECENT attempt of any kind,
//     including failures and no-op mount-time pulls, so a broken sync is
//     visible ("last attempt failed") without silently looking healthy
//     just because someone opened the app.
const SYNC_LAST_KEY = "at_sync_last";
function recordSyncOutcome(direction, ok, err, stamp) {
  try {
    const prev = loadSyncLast() || {};
    const next = {
      at: stamp ? new Date().toISOString() : prev.at || null,
      direction: stamp ? direction : prev.direction || null,
      ok,
      err: ok ? "" : err || "",
    };
    localStorage.setItem(SYNC_LAST_KEY, JSON.stringify(next));
  } catch (e) {}
}
function loadSyncLast() {
  try {
    const r = localStorage.getItem(SYNC_LAST_KEY);
    if (r) return JSON.parse(r);
  } catch {}
  return null;
}
function formatSyncLast(last) {
  const d = last && last.at ? new Date(last.at) : null;
  let base;
  if (!d || isNaN(d.getTime())) {
    base = "Never synced";
  } else {
    const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    base =
      "Last synced: " + date + ", " + time + (last.direction ? " (" + last.direction + ")" : "");
  }
  if (last && last.ok === false) base += " · last attempt failed";
  return base;
}
function b64encode(str) {
  return btoa(unescape(encodeURIComponent(str)));
}
function mergeSessions(a, b) {
  const out = [];
  const seenKey = new Set();
  const seenId = new Set();
  [...(a || []), ...(b || [])].forEach((r) => {
    if (!r) return;
    if (r.type && r.date) {
      // Primary key: type+date. Never dedup on id alone — legacy data has id
      // collisions across genuinely different sessions, which would drop data.
      const key = r.type + "|" + r.date;
      if (seenKey.has(key)) return;
      seenKey.add(key);
      out.push(r);
      return;
    }
    // Fallback only for malformed records missing type or date
    if (r.id != null) {
      if (seenId.has(r.id)) return;
      seenId.add(r.id);
      out.push(r);
    }
  });
  out.sort((x, y) => new Date(y.date) - new Date(x.date));
  return out;
}
async function syncPull(cfg) {
  if (!cfg || !cfg.repo || !cfg.path)
    return {
      ok: false,
      err: "not configured",
    };
  const url =
    "https://raw.githubusercontent.com/" +
    cfg.repo +
    "/" +
    cfg.branch +
    "/" +
    cfg.path +
    "?t=" +
    Date.now();
  try {
    const r = await fetch(url, {
      cache: "no-store",
    });
    if (r.status === 404)
      return {
        ok: true,
        sessions: [],
        note: "no remote file yet",
      };
    if (!r.ok)
      return {
        ok: false,
        err: "HTTP " + r.status,
      };
    const j = await r.json();
    return {
      ok: true,
      sessions: Array.isArray(j) ? j : j.sessions || [],
    };
  } catch (e) {
    return {
      ok: false,
      err: String(e.message || e),
    };
  }
}
async function syncPush(cfg, sessions) {
  if (!cfg || !cfg.token)
    return {
      ok: false,
      err: "no token configured",
    };
  const api =
    "https://api.github.com/repos/" + cfg.repo + "/contents/" + cfg.path;
  const H = {
    Authorization: "Bearer " + cfg.token,
    Accept: "application/vnd.github+json",
  };
  const fetchSha = async () => {
    const g = await fetch(api + "?ref=" + cfg.branch, {
      headers: H,
    });
    if (g.ok) {
      const gj = await g.json();
      return { sha: gj.sha || null };
    }
    if (g.status === 401 || g.status === 403) {
      return {
        authError: "auth failed (" + g.status + ") - check token scope/expiry",
      };
    }
    return { sha: null };
  };
  const put = async (sha) => {
    const body = {
      message:
        "sync: " + sessions.length + " sessions @ " + new Date().toISOString(),
      content: b64encode(JSON.stringify(sessions, null, 2)),
      branch: cfg.branch,
    };
    if (sha) body.sha = sha;
    return fetch(api, {
      method: "PUT",
      headers: {
        ...H,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  };
  try {
    const first = await fetchSha();
    if (first.authError) return { ok: false, err: first.authError };
    let res = await put(first.sha);
    if (res.status === 409) {
      // Stale sha — another writer (auto-push racing a manual push, or vice
      // versa) updated the file in between. Refetch and retry exactly once.
      const retry = await fetchSha();
      if (retry.authError) return { ok: false, err: retry.authError };
      res = await put(retry.sha);
    }
    if (!res.ok) {
      const t = await res.text();
      return {
        ok: false,
        err: "HTTP " + res.status + " " + t.slice(0, 160),
      };
    }
    return {
      ok: true,
      count: sessions.length,
    };
  } catch (e) {
    return {
      ok: false,
      err: String(e.message || e),
    };
  }
}
const STORAGE_KEY = "at_workout_stable";
function loadData() {
  // No embedded seed data — sessions.json (via syncPull) merged with this
  // localStorage copy is the only source of history. See App's mount effect.
  try {
    const r = localStorage.getItem(STORAGE_KEY);
    if (r) {
      const saved = JSON.parse(r);
      return saved.history || [];
    }
  } catch (e) {
    console.error("loadData error:", e);
  }
  return [];
}
function saveData(history) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        history,
      }),
    );
    return true;
  } catch (e) {
    console.error("saveData error:", e);
    return false;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const sess = (type) =>
  BLOCK.sessions[type] || {
    label: type,
    color: "#888",
    bg: "#eee",
  };
function buildHandoff(history) {
  const lines = [];
  lines.push(
    "HANDOFF SUMMARY — Alex Triester | Current as of " +
      new Date().toLocaleDateString("en-US", {
        month: "numeric",
        day: "numeric",
        year: "numeric",
      }),
  );
  lines.push("\nSPLIT: Legs → Push → Pull");
  // Conditioning, schedule and injury status are NOT in this export. They
  // left the app on Dec 16 2026 and live in the training project, which is
  // where this handoff is read — so the coach already has them, and a copy
  // here could only go stale against the original. The hardcoded status line
  // this comment replaced had done exactly that: it went on describing a
  // medical precaution for weeks after the precaution was lifted.
  //
  // Comments ship. The app's script is inlined verbatim, so a detail written
  // into a comment here is as public as one rendered on screen — which is
  // how this very comment first tripped check #7.
  //
  // What stays is structure the app itself defines, stated per session type
  // rather than as one sentence — the old line said "three muscle groups x
  // two movements, one superset last", which has been wrong since Dec 6:
  // Legs is 2 quads / 3 posterior / 1 calves, and Pull carries two supersets
  // with the biceps pair at #3-4.
  lines.push("SESSION STRUCTURE:");
  Object.entries(BLOCK.sessions).forEach(([, s2]) => {
    const groups = {};
    s2.movements.forEach((m) => {
      const g = groupLabelFor(m.name);
      groups[g] = (groups[g] || 0) + 1;
    });
    const shape = Object.entries(groups)
      .map(([g, n]) => `${g} ${n}`)
      .join(", ");
    const sets = s2.movements.reduce((a, m) => a + setCountFor(m), 0);
    lines.push(`  ${s2.label}: ${shape} \u2014 ${sets} sets`);
  });
  lines.push(
    "  Ramp: established weight then target, never a third weight; superset members run every set at target.",
  );
  lines.push(
    "  Budget: ~20 working sets in 45 min of lifting, then a separate ~15 min cardio finisher.\n",
  );
  lines.push("CURRENT WORKING WEIGHTS + TARGETS:");
  Object.entries(BLOCK.sessions).forEach(([key, s]) => {
    lines.push(`\n${s.label.toUpperCase()}:`);
    s.movements.forEach((m) =>
      lines.push(`  ${m.name}: ${m.current} — ${m.target}`),
    );
  });
  // Skip counts across all of history — repeated skips of the same
  // movement are a programming signal (see CHANGES.md Phase 4), not just
  // day-of-session noise, so this looks at everything, not just recent.
  const skipCounts = {};
  history.forEach((h) => {
    h.movements.forEach((m) => {
      if (m.skipped) skipCounts[m.name] = (skipCounts[m.name] || 0) + 1;
    });
  });
  const skipEntries = Object.entries(skipCounts).sort((a, b) => b[1] - a[1]);
  if (skipEntries.length) {
    lines.push("\nSKIP COUNTS (all-time):");
    skipEntries.forEach(([name, count]) =>
      lines.push(`  ${name}: ${count}×`),
    );
  }
  // Same reasoning for swaps (Dec 6 2026): a movement repeatedly swapped out
  // is a programming signal — either its equipment is chronically taken or
  // the alternate is the better fit — and a swap used to leave no trace at
  // all. Counted by what was REPLACED, since that is the recurring obstacle.
  const swapCounts = {};
  history.forEach((h) => {
    h.movements.forEach((m) => {
      if (m.swappedFor) {
        const key = `${m.swappedFor} → ${m.name}`;
        swapCounts[key] = (swapCounts[key] || 0) + 1;
      }
    });
  });
  const swapEntries = Object.entries(swapCounts).sort((a, b) => b[1] - a[1]);
  if (swapEntries.length) {
    lines.push("\nSWAPS (all-time, equipment unavailable):");
    swapEntries.forEach(([pair, count]) => lines.push(`  ${pair}: ${count}×`));
  }
  // CHIP ACCEPTANCE (CHANGES-2026-12-15, Phase 3). Every record has carried
  // `suggested` and `chipChoice` since Aug 10 2026 precisely so suggestion
  // quality is auditable, and the Nov 15 - Dec 13 review found the raw figure
  // overstates agreement: 7 of 51 "accepted" suggestions were never lifted at
  // their target. `workedWeight` closes that gap, so both numbers are printed
  // and the second is the honest one.
  //
  // Only records written since this phase carry workedWeight, so the "not
  // lifted" count starts at zero and grows. Said outright rather than left to
  // look like a clean bill of health.
  let suggestedCount = 0;
  let takenCount = 0;
  let notLifted = 0;
  let measurable = 0;
  history.forEach((h) => {
    h.movements.forEach((m) => {
      if (!m.suggested || !m.chipChoice) return;
      suggestedCount++;
      const taken = m.suggested === m.chipChoice;
      if (taken) takenCount++;
      if (m.ladderStage != null) return; // a rep stage has no weight to diverge
      measurable++;
      if (taken && m.workedWeight) notLifted++;
    });
  });
  if (suggestedCount) {
    const pct = (n) => Math.round((n / suggestedCount) * 100);
    lines.push("\nCHIP ACCEPTANCE:");
    lines.push(`  ${takenCount}/${suggestedCount} suggestions taken (${pct(takenCount)}%)`);
    lines.push(
      `  of those, ${notLifted} were never lifted at the weight tapped` +
        ` — real acceptance ${pct(takenCount - notLifted)}%`,
    );
    lines.push(
      `  (divergence is recorded from 12/15/2026 on; ${measurable} records can show it)`,
    );
  }
  // Cardio trend, grouped by machine (see CHANGES.md Aug 19 2026, Phase 6)
  // — "the coach has been reading it out of session notes." The signal
  // that matters is output at a given RPE, so each line carries
  // duration/level next to RPE, oldest first per machine so a run of
  // entries reads as a trend rather than a shuffled list.
  const cardioByMachine = groupCardioByMachine(getCardioHistory(history));
  const cardioMachines = Object.keys(cardioByMachine).sort();
  if (cardioMachines.length) {
    lines.push("\nCARDIO TRENDS (by machine, oldest first, last 6):");
    cardioMachines.forEach((machine) => {
      lines.push(`  ${machine}:`);
      cardioByMachine[machine].slice(-6).forEach((e) => {
        let l = `    ${e.date}: ${e.duration ? e.duration + " min" : "—"}`;
        if (e.level) l += `, L${e.level}`;
        l += e.rpe ? `, RPE ${e.rpe}` : e.effort ? `, ${e.effort}` : "";
        lines.push(l);
      });
    });
  }
  const recent = history.slice(0, 6);
  if (recent.length) {
    lines.push("\nRECENT SESSIONS:");
    recent.forEach((h) => {
      lines.push(`\n${h.date} — ${h.label}`);
      h.movements.forEach((m) => {
        if (m.skipped) {
          lines.push(`  ${m.name}: SKIPPED — ${m.skipReason || "no reason given"}`);
          return;
        }
        lines.push(`  ${m.name}:`);
        m.sets.forEach((s) => {
          let l = `    S${s.set}: ${s.weight ? s.weight + " lb" : "—"} × ${s.reps || "—"} reps`;
          if (s.rpe) l += `, RPE ${s.rpe}`;
          if (s.note) l += ` — ${s.note}`;
          lines.push(l);
        });
        if (m.workedWeight && m.targetWeight) {
          lines.push(
            `    (tapped ${m.targetWeight}, worked ${m.workedWeight})`,
          );
        }
        if (m.note) lines.push(`    note: ${m.note}`);
      });
      if (hasCardioData(h.cardio))
        lines.push(`  Cardio: ${formatCardio(h.cardio)}`);
      // Session duration (CHANGES.md Sep 8 2026, Phase 5) — the coach needs
      // the 45/15 split, not just the lift log. Empty for records that
      // predate the timer, which is every session before Sep 8 2026.
      const dur = formatSessionDuration(h);
      if (dur) lines.push(`  Duration: ${dur}`);
      if (h.note) lines.push(`  Session note: ${h.note}`);
    });
  }
  return lines.join("\n");
}
function buildCoachSummary(type, setsRef, sessionNote, cardio, notesRef, skipsRef) {
  const session = BLOCK.sessions[type];
  const lines = [];
  lines.push(
    session.label +
      " — " +
      new Date().toLocaleDateString("en-US", {
        month: "numeric",
        day: "numeric",
        year: "numeric",
      }),
  );
  session.movements.forEach((mov) => {
    const sets = setsRef[mov.name] || [];
    const note = (notesRef && notesRef[mov.name]) || "";
    const skipReason = skipsRef && skipsRef[mov.name];
    if (skipReason) {
      lines.push(`${mov.name}: SKIPPED — ${skipReason}`);
      return;
    }
    if (!sets.length && !note) return;
    lines.push(mov.name + ":");
    sets.forEach((s) => {
      let l = `  S${s.set}: ${s.weight ? s.weight + " lb" : "—"} × ${s.reps || "—"} reps`;
      if (s.rpe) l += `, RPE ${s.rpe}`;
      if (s.note) l += ` — ${s.note}`;
      lines.push(l);
    });
    if (note) lines.push(`  note: ${note}`);
  });
  if (hasCardioData(cardio)) lines.push("Cardio: " + formatCardio(cardio));
  if (sessionNote) lines.push("Note: " + sessionNote);
  return lines.join("\n");
}

// ── Progress helpers ──────────────────────────────────────────────────────────
// "1 sessions" and "1 movements" were on screen in four places. Not worth a
// library; worth not shipping.
function plural(n, word, pluralWord) {
  return `${n} ${n === 1 ? word : pluralWord || word + "s"}`;
}

// Whole days between a recorded session date and today, for the staleness
// hints on the Session tab. Both ends are floored to local midnight so a
// session logged this morning reads "today" rather than "0d" and one logged
// last night reads "1d ago" rather than rounding by hours.
function daysSince(dateStr, now) {
  const then = parseSessionDate(dateStr);
  if (!then || isNaN(then.getTime())) return null;
  const a = new Date(then.getFullYear(), then.getMonth(), then.getDate());
  const today = now || new Date();
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const d = Math.round((b - a) / 86400000);
  return d >= 0 ? d : null;
}
function agoLabel(days) {
  if (days == null) return "";
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days}d ago`;
}

function parseSessionDate(dateStr) {
  return new Date(dateStr);
}

// THIS WEEK'S SESSION COUNT (CHANGES-2026-12-17, Phase 4).
//
// Four gym days a week is the target and three is the floor (owner, 12/16).
// Since Oct 1 the actual rate is 2.9/week, which misses the floor — and a
// target nobody can see during the week is a target reviewed in hindsight.
//
// Deliberately a STATUS LINE, not a score: no streak, no nagging, and a
// shortfall is never coloured as failure mid-week. A week in progress is not
// a week missed, which is why the only emphasis is on having MET something.
const WEEKLY_SESSION_TARGET = 4;
const WEEKLY_SESSION_FLOOR = 3;

// Monday 00:00 local. getDay() is 0 for Sunday, so Sunday counts back six
// days rather than forward one.
function weekStartMonday(now) {
  const today = now || new Date();
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = d.getDay();
  d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1));
  return d;
}

function weekProgress(history, now) {
  const start = weekStartMonday(now);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  // Counted off the same history everything else reads, with no new storage,
  // and keyed on type+date — the dedup rule (see CLAUDE.md), so a record that
  // arrived twice through sync cannot inflate the count.
  const seen = new Set();
  let legs = false;
  (history || []).forEach((h) => {
    const t = parseSessionDate(h.date);
    if (!t || isNaN(t.getTime())) return;
    const day = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    if (day < start || day >= end) return;
    const key = h.type + "|" + h.date;
    if (seen.has(key)) return;
    seen.add(key);
    if (h.type === "legs") legs = true;
  });
  return {
    count: seen.size,
    legs,
    target: WEEKLY_SESSION_TARGET,
    floor: WEEKLY_SESSION_FLOOR,
    metTarget: seen.size >= WEEKLY_SESSION_TARGET,
    metFloor: seen.size >= WEEKLY_SESSION_FLOOR,
  };
}
function rpeColor(rpe) {
  const r = parseFloat(rpe);
  if (!r) return "#ccc";
  if (r <= 7) return "#3B6D11";
  if (r === 8) return "#D97706";
  return "#DC2626";
}
// The chart's only key to what a dot colour means. Defined right here so it
// can't drift from rpeColor above — the plot carries no printed values at all
// now, so this legend is the whole explanation.
const RPE_LEGEND = [
  { label: "RPE \u22647", rpe: 7 },
  { label: "8", rpe: 8 },
  { label: "9+", rpe: 9 },
];
function RpeLegend({ compact }) {
  return (
    /*#__PURE__*/ <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
      }}
    >
      {RPE_LEGEND.map((e) => (
        /*#__PURE__*/ <div
          key={e.label}
          style={{ display: "flex", alignItems: "center", gap: 3 }}
        >
          <span
            style={{
              width: compact ? 6 : 7,
              height: compact ? 6 : 7,
              borderRadius: "50%",
              background: rpeColor(e.rpe),
              display: "inline-block",
            }}
          />
          <span style={{ fontSize: 9, color: "#aaa" }}>{e.label}</span>
        </div>
      ))}
    </div>
  );
}
function getMovementHistory(history, movName) {
  const pts = [];
  [...history].forEach((session) => {
    const mov = session.movements.find((m) => m.name === movName);
    if (!mov) return;
    const workingSets = mov.sets.filter(
      (s) => s.weight && parseFloat(s.weight) > 0,
    );
    if (!workingSets.length) return;
    const maxW = Math.max(...workingSets.map((s) => parseFloat(s.weight)));
    // get the RPE of the set with max weight (last one if multiple)
    const maxSets = workingSets.filter((s) => parseFloat(s.weight) === maxW);
    const topRPE = maxSets[maxSets.length - 1]?.rpe || "";
    pts.push({
      date: session.date,
      weight: maxW,
      rpe: topRPE,
      id: session.id,
      ts: parseSessionDate(session.date).getTime(),
    });
  });
  pts.sort((a, b) => a.ts - b.ts);
  return pts;
}
function getAllMovements(history) {
  const names = new Set();
  history.forEach((s) => s.movements.forEach((m) => names.add(m.name)));
  return Array.from(names).sort();
}

// The heaviest weight ever logged for a movement and the best reps at it.
// This is a FACTUAL read of history and nothing more.
//
// It used to also return a `status` verdict — "ready to test next weight (N
// sessions)" — computed from an all-time count of sessions hitting >=10 reps
// at max weight at RPE <=8, threshold 2, no window and no recency. That was a
// SECOND progression engine, written long before `suggestChip` grew the probe
// rule, the rejection memory, the rack-ceiling guard and the superset
// directionality, and it knew about none of them. Rendered on both the Block
// tab and the in-session card, it contradicted the chips on 10 of the 17
// trained movements (Dec 6 2026 review): it told DB Row to test past the
// rack's 50 lb ceiling, called Lateral Raise ready after 17 sessions parked
// at 15, and sat directly beside Leg Press's own "do NOT add weight" prose.
// Two engines on one screen is worse than a wrong one, because the reader
// cannot tell which to believe. Progression now has exactly one source:
// `movementOutlook`, below.
function getMovementPR(history, movName) {
  let maxWeight = 0;
  let bestRepsAtMax = 0;
  let bestRPEAtMax10 = null; // lowest RPE seen at max weight × 10 reps
  let prDate = "";
  [...history].forEach((session) => {
    const mov = session.movements.find((m) => m.name === movName);
    if (!mov) return;
    mov.sets.forEach((s) => {
      const w = parseFloat(s.weight);
      const r = parseInt(s.reps);
      const rpe = parseFloat(s.rpe);
      if (!w || !r) return;
      if (w > maxWeight) {
        maxWeight = w;
        bestRepsAtMax = r;
        prDate = session.date;
        bestRPEAtMax10 = r >= 10 && rpe ? rpe : null;
      } else if (w === maxWeight) {
        if (r > bestRepsAtMax) bestRepsAtMax = r;
        if (r >= 10 && rpe) {
          if (bestRPEAtMax10 === null || rpe < bestRPEAtMax10)
            bestRPEAtMax10 = rpe;
        }
        if (r >= bestRepsAtMax) prDate = session.date;
      }
    });
  });
  if (maxWeight === 0) return null;
  return {
    weight: maxWeight,
    reps: bestRepsAtMax,
    date: prDate,
    bestRpeAtTargetReps: bestRPEAtMax10,
  };
}

// ── Chart ─────────────────────────────────────────────────────────────────────
// ── Chart windowing ──────────────────────────────────────────────────────────
// Charts became unreadable as history grew — date labels overlapping, months
// of data crushed into 320px (CHANGES.md Sep 8 2026, Phase 6). Each chart now
// shows the most recent 12 points by default, with 12 / 25 / all presets and
// a pan control for going further back.
//
// Windowed by DATA POINTS, not calendar dates, and deliberately so: for a
// per-movement chart, 12 means 12 sessions CONTAINING THAT MOVEMENT. Twelve
// calendar sessions is only about four legs sessions (legs runs once a week),
// which would make leg charts far sparser than cardio charts for no reason
// the reader could see.
//
// The "all" preset exists because the zoomed-out view answers a question the
// windowed one can't: am I trending up over months.
const CHART_RANGES = [12, 25, "all"];
const DEFAULT_CHART_RANGE = 12;
// `offset` counts points back from the newest. Half-window pan steps rather
// than whole pages, so consecutive views overlap and a trend running across a
// window boundary stays readable.
function chartPanStep(range) {
  return range === "all" ? 0 : Math.max(Math.floor(range / 2), 1);
}
function maxChartOffset(total, range) {
  if (range === "all") return 0;
  return Math.max(total - range, 0);
}
function windowSlice(arr, range, offset) {
  if (range === "all" || arr.length <= range) return arr;
  const end = Math.max(arr.length - offset, 1);
  return arr.slice(Math.max(end - range, 0), end);
}
// Shared 12 / 25 / all + pan control. Rendered by both the per-movement
// progression charts and the cardio trend view so the two can't drift.
function ChartWindowControls({ total, range, offset, onRange, onOffset, compact }) {
  if (total <= DEFAULT_CHART_RANGE) return null;
  const maxOffset = maxChartOffset(total, range);
  const step = chartPanStep(range);
  const canOlder = range !== "all" && offset < maxOffset;
  const canNewer = offset > 0;
  const btn = (label, enabled, onClick, active) => (
    /*#__PURE__*/ <button
      key={label}
      onClick={enabled ? onClick : undefined}
      disabled={!enabled}
      style={{
        padding: compact ? "1px 6px" : "2px 8px",
        border: "0.5px solid " + (active ? "#111" : "#e5e5e3"),
        borderRadius: 6,
        background: active ? "#111" : "#fff",
        color: active ? "#fff" : enabled ? "#888" : "#e5e5e3",
        fontSize: 10,
        fontWeight: 600,
        cursor: enabled ? "pointer" : "default",
        lineHeight: 1.6,
      }}
    >
      {label}
    </button>
  );
  return (
    /*#__PURE__*/ <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
        padding: compact ? "2px 0 0" : "4px 0 0",
      }}
    >
      <div style={{ display: "flex", gap: 4 }}>
        {CHART_RANGES.map((r) =>
          btn(
            String(r),
            true,
            () => {
              onRange(r);
              // Keep the new window anchored to the newest data rather than
              // stranding the reader mid-history at an offset the new range
              // may not even reach.
              onOffset(0);
            },
            r === range,
          ),
        )}
      </div>
      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
        {btn("\u25c0 older", canOlder, () =>
          onOffset(Math.min(offset + step, maxOffset)),
        )}
        {btn("newer \u25b6", canNewer, () => onOffset(Math.max(offset - step, 0)))}
      </div>
    </div>
  );
}
// Density presets: roughly how many points fill the visible width. Scrolling
// covers everything beyond that, so these are a ZOOM level rather than a slice
// of history — "all" fits the whole series on screen at once, which is the
// zoomed-out view that answers "am I trending up over months".
const CHART_DENSITIES = [12, 25, "all"];
const DEFAULT_CHART_DENSITY = 12;
// Minimum horizontal room per point. Below roughly this, date labels collide —
// which is what made the charts unreadable as history grew.
const CHART_MIN_SPACING = 26;

function ChartDensityControls({ density, onDensity, compact }) {
  return (
    /*#__PURE__*/ <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 4,
        padding: compact ? "2px 0 0" : "4px 0 0",
      }}
    >
      {CHART_DENSITIES.map((d) => (
        /*#__PURE__*/ <button
          key={d}
          onClick={() => onDensity(d)}
          style={{
            padding: compact ? "1px 6px" : "2px 8px",
            border: "0.5px solid " + (d === density ? "#111" : "#e5e5e3"),
            borderRadius: 6,
            background: d === density ? "#111" : "#fff",
            color: d === density ? "#fff" : "#888",
            fontSize: 10,
            fontWeight: 600,
            cursor: "pointer",
            lineHeight: 1.6,
          }}
        >
          {d}
        </button>
      ))}
    </div>
  );
}

function MovementChart({ data, color, compact = false }) {
  // Dots only: the plot prints no data values at all. Weight is read off the
  // fixed y-axis, date off the x-axis, and RPE from dot colour via RpeLegend —
  // "the dots should have no data value but the weight and relative date
  // should be clear based on the y and x axis".
  //
  // The chart plots the WHOLE series and scrolls horizontally; `density` only
  // sets how much of it fits on screen at once. That replaced slicing the
  // series into a window with prev/next paging — "is it possible to scroll
  // across the graphs so that all time data can be viewed without switching
  // the duration?" With scrolling, panning is native and the pan buttons are
  // gone.
  const [density, setDensity] = useState(DEFAULT_CHART_DENSITY);
  const scrollRef = useRef(null);
  // Open on the most recent data, which is the end a reader starts from.
  // Re-runs on density change because the scroll width changes with it.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [density, data.length]);
  const controls = (
    /*#__PURE__*/ <ChartDensityControls
      density={density}
      onDensity={setDensity}
      compact={compact}
    />
  );
  if (data.length < 2)
    return (
      /*#__PURE__*/ <div
        style={{
          height: 80,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 11,
          color: "#bbb",
        }}
      >
        need 2+ sessions to chart
      </div>
    );
  // Room for one row of date labels under the plot. The RPE row is gone —
  // dot colour carries it, with RpeLegend as the key.
  const LABEL_H = compact ? 24 : 28;
  const DOT_AREA_H = compact ? 100 : 180;
  const H = DOT_AREA_H + LABEL_H;
  const AXIS_W = 34;
  // The visible plot area, once the fixed y-axis column is taken out. 320 is
  // the phone-width baseline the chart was originally drawn against.
  const VIEW_W = 320 - AXIS_W;
  const PAD_L = 8;
  const PAD_R = 8;
  const PAD_TOP = 10;
  const PAD_BOT = 8;
  const chartH = DOT_AREA_H - PAD_TOP - PAD_BOT;
  const n = data.length;

  // Spacing per point. At a numeric density that many points fill the visible
  // width; "all" fits the entire series instead. Either way a floor applies so
  // labels never collide — which is what the scrolling is for.
  const fitAll = density === "all";
  const rawSpacing = fitAll
    ? (VIEW_W - PAD_L - PAD_R) / Math.max(n - 1, 1)
    : (VIEW_W - PAD_L - PAD_R) / Math.max(density - 1, 1);
  const spacing = fitAll ? rawSpacing : Math.max(rawSpacing, CHART_MIN_SPACING);
  const W = Math.max(PAD_L + PAD_R + spacing * (n - 1), VIEW_W);

  // The y-axis scale spans the WHOLE series now that the whole series is
  // plotted, so scrolling never changes what a height means.
  const weights = data.map((d) => d.weight);
  const minW = Math.min(...weights);
  const maxW = Math.max(...weights);
  const span = maxW - minW || 1;
  const xs = data.map((_, k) => PAD_L + k * spacing);
  const ys = data.map(
    (d) => PAD_TOP + chartH - ((d.weight - minW) / span) * chartH,
  );

  // format short date: "Mar 7" → "3/7"
  const shortDate = (str) => {
    const d = new Date(str);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  // Show about one date label per 44px of width, so labels thin out rather
  // than overlapping when the series is zoomed out.
  const labelEvery = Math.max(Math.ceil(44 / spacing), 1);
  const gridlines = [0, 0.5, 1];

  return (
    /*#__PURE__*/ <div>
      <div style={{ display: "flex", alignItems: "flex-start" }}>
        {/* Fixed y-axis column — stays put while the plot scrolls, so the
            weight scale is always readable. It is the only place weights are
            printed now: the per-point value labels are gone. */}
        <svg
          viewBox={`0 0 ${AXIS_W} ${H}`}
          style={{ width: AXIS_W, height: H, flexShrink: 0, display: "block" }}
        >
          {gridlines.map((t, k) => (
            /*#__PURE__*/ <text
              key={k}
              x={AXIS_W - 4}
              y={PAD_TOP + chartH - t * chartH - 3}
              fontSize="9"
              fill="#bbb"
              textAnchor="end"
            >
              {Math.round(minW + t * span)}
            </text>
          ))}
        </svg>
        <div
          ref={scrollRef}
          style={{ overflowX: "auto", overflowY: "hidden", flex: 1, WebkitOverflowScrolling: "touch" }}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: W, height: H, display: "block" }}
          >
            {gridlines.map((t, k) => (
              /*#__PURE__*/ <line
                key={k}
                x1={0}
                y1={PAD_TOP + chartH - t * chartH}
                x2={W}
                y2={PAD_TOP + chartH - t * chartH}
                stroke="#e5e5e3"
                strokeWidth="0.5"
              />
            ))}
            <polyline
              points={xs.map((x, k) => `${x},${ys[k]}`).join(" ")}
              fill="none"
              stroke={color}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {data.map((d, k) => {
              const x = xs[k];
              const y = ys[k];
              const isLast = k === n - 1;
              const dotR = isLast ? 5 : 3.5;
              const dotColor = rpeColor(d.rpe);
              // Thin the date labels out from the newest backwards, so the
              // most recent session is always labelled.
              const showDate = (n - 1 - k) % labelEvery === 0;
              return (
                /*#__PURE__*/ <g key={d.id}>
                  <circle
                    cx={x}
                    cy={y}
                    r={dotR}
                    fill={dotColor}
                    stroke={dotColor}
                    strokeWidth="1.5"
                  />
                  {showDate ? (
                    /*#__PURE__*/ <text
                      x={x}
                      y={DOT_AREA_H + 13}
                      fontSize="9"
                      fill="#aaa"
                      textAnchor="middle"
                    >
                      {shortDate(d.date)}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        {controls}
        <RpeLegend compact={compact} />
      </div>
    </div>
  );
}

// ── Components ────────────────────────────────────────────────────────────────
const S = {
  card: {
    background: "#fff",
    border: "0.5px solid #e5e5e3",
    borderRadius: 14,
    padding: "14px",
    marginBottom: 10,
  },
  label: {
    fontSize: 11,
    fontWeight: 600,
    color: "#999",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    margin: "16px 0 8px",
  },
  divider: {
    height: "0.5px",
    background: "#e5e5e3",
  },
};
function Badge({ label, color, bg }) {
  return (
    /*#__PURE__*/ <span
      style={{
        fontSize: 11,
        fontWeight: 600,
        padding: "3px 9px",
        borderRadius: 20,
        background: bg,
        color,
        letterSpacing: "0.02em",
      }}
    >
      {label}
    </span>
  );
}

// Extract numeric working weight from block current string e.g. "105 lb" -> "105"
function parseCurrentWeight(current) {
  const m = current && current.match(/(\d+\.?\d*)/);
  return m ? m[1] : "";
}

// ── Target picker ────────────────────────────────────────────────────────────
// Per-session summary for a movement, most recent first. `targetReps` decides
// which of that session's sets "count": prefer the heaviest weight that hit
// targetReps; if none of that session's sets did, fall back to the heaviest
// logged regardless of reps. History doesn't record which logged sets were
// warmups vs. working sets, so "heaviest (qualifying) set" is the best
// available proxy for "the working set" throughout this section.
function movementSessionSummaries(history, movName, targetReps) {
  const out = [];
  history.forEach((session) => {
    const mov = session.movements.find((m) => m.name === movName);
    if (!mov || !mov.sets || !mov.sets.length) return;
    // Ignore movements marked substituted (Phase 5, "unavailable weight
    // fallback") entirely when deriving current working weight, set count,
    // or a suggestion — a rack-availability drop should not lower the
    // baseline (see CHANGES.md Aug 19 2026, Phase 7).
    if (mov.substituted) return;
    // Same for a deliberate light day (Dec 6 2026). `deload` is the owner
    // saying up front that today is not a test of what they can lift, so
    // reading it as regression would punish taking one — which is the whole
    // point of making a light day one tap. Note the asymmetry with supersets,
    // which are handled directionally instead (they may raise a baseline,
    // never lower it): a deload at a weight ABOVE the baseline is not a
    // thing, so there is no upside to preserve here.
    if (mov.deload) return;
    // Superset context (see CHANGES.md Sep 8 2026, Phase 2): sets performed
    // as half of a superset are deliberately sub-maximal — the owner matches
    // weights across a free-weight pair to avoid rack trips, and places
    // supersets last precisely to finish a muscle group under fatigue. Those
    // sessions must not set (or lower) the movement's own baseline.
    const inSuperset = !!mov.supersetId;
    const sets = mov.sets.filter((s) => s.weight && parseFloat(s.weight) > 0);
    if (!sets.length) return;
    // Evaluate the heaviest weight actually logged — not the heaviest
    // among sets that merely happen to meet target reps. Warmup/build sets
    // are pre-filled with the same target rep count as the working sets
    // (see buildRamp), so if the real top-weight attempt missed its reps, a
    // lighter warmup set "succeeding" at the same rep count must not mask
    // that miss.
    const floorReps = Math.max(targetReps - 2, 1);
    // A PROBE SET is not the session's verdict (Oct 12 2026 notes review).
    //
    // The owner finishes the working sets and then tries one heavier set to
    // see whether the next step is there. Scoring the session by its heaviest
    // weight read that attempt as the whole session's result: Oct 5 2026 ran
    // Seated Row 135x10 @6, 150x10 @7, 150x10 @7, 150x10 @8 and then one
    // 165x5 @9, and the engine scored it "165, 5 reps, RPE 9" — a failure.
    // Rule 1 (RPE >= 9 -> down) fired, so Oct 10 put the star on 135 for both
    // Seated Row and Lat Pulldown, two steps below a weight that had never
    // actually failed. The owner took it and logged 135: "not sure why we
    // targeted 135 - need to hit at least 150 on the seated rows and lat
    // pulldowns from now on."
    //
    // What makes a probe identifiable is the movement's OWN recorded
    // `targetWeight` — the chip the owner tapped before the first set. A set
    // heavier than that was never part of the plan, so missing it says nothing
    // about whether the plan was met. The test is deliberately narrow:
    //
    //   - the record carries a `targetWeight` (records before the target
    //     picker, Aug 10 2026, don't, and keep their old scoring);
    //   - exactly ONE set sits above it — one attempt, not a session that
    //     drifted heavy;
    //   - that set missed the rep floor (a heavier set that CLEARS the floor
    //     is not a probe at all, it is a new top weight and qualifies);
    //   - and the planned weight was itself worked to the floor, so there
    //     really is a completed session underneath the probe.
    //
    // Scoring then ignores the sets above target. Note this does NOT catch the
    // Chest Press Aug 11 fixture (135x8 @8 then 135x5 @9) — those are AT the
    // target, not above it, and are already handled by scoring the first set
    // at the top weight, below. Nor does it catch a genuine failure at the
    // planned weight, which is what the `down` rules are for.
    //
    // The probe is kept as `probeWeight`: evidence the next step up is not
    // ready yet, which suggestChip reads to withhold `up` rather than to force
    // `down`.
    const planned = parseFloat(mov.targetWeight);
    const hasPlan = !isNaN(planned) && planned > 0;
    const repsOf = (st) => parseInt(st.reps, 10) || 0;
    const aboveTarget = hasPlan ? sets.filter((st) => parseFloat(st.weight) > planned) : [];
    const workedThePlan =
      hasPlan &&
      sets.some((st) => parseFloat(st.weight) <= planned && repsOf(st) >= floorReps);
    const isProbe =
      aboveTarget.length === 1 && repsOf(aboveTarget[0]) < floorReps && workedThePlan;
    const probeWeight = isProbe ? parseFloat(aboveTarget[0].weight) : null;
    const scored = isProbe ? sets.filter((st) => parseFloat(st.weight) <= planned) : sets;
    const topWeight = Math.max(...scored.map((s) => parseFloat(s.weight)));
    // Evaluate the FIRST set logged at the top weight, not the worst across
    // every set at that weight (see CHANGES.md Aug 19 2026, Phase 7). A
    // second or third set at the same top weight is a fatigue backoff, not
    // new evidence the top weight itself failed — the Chest Press Aug 11
    // fixture is exactly this: 135x8 @8 then 135x5 @9. The first set is a
    // clean pass; scoring the session by the worst of the two (as the old
    // max-across-topSets logic did) is what produced the wrong "down" call
    // the owner had to override.
    const topSets = scored.filter((s) => parseFloat(s.weight) === topWeight);
    const topSet = topSets[0];
    const topReps = parseInt(topSet.reps, 10) || 0;
    const topRpe = parseFloat(topSet.rpe) || 0;
    // An `up` NEEDS MORE THAN THE FIRST SET (CHANGES-2026-12-15, Phase 3).
    //
    // Scoring the session on its first top-weight set is right for avoiding a
    // `down` — a second set falling off is fatigue, not evidence the weight
    // failed, which is the whole point of the Chest Press Aug 11 fixture. It
    // is the wrong bar for suggesting an INCREASE. Over Nov 15 - Dec 13, six
    // of the seven `up` stars came from a session where only the first set at
    // the top weight reached 10 reps, and both `up` chips the owner took went
    // on to fail at RPE 9 and come back down the session after: Skull Crusher
    // ("25 is too heavy") and Rope Pushdown (52.5x8,8,4).
    //
    // One qualifying set means the weight is AT its limit, not past it. So
    // `hitTarget` — which gates every path to `up` and nothing else — now
    // requires the target rep count on every working set at the top weight.
    // `hitFloor` still reads the first set alone, so none of the `down`
    // scoring moves.
    const allTopSetsHitTarget = topSets.every(
      (st) => (parseInt(st.reps, 10) || 0) >= targetReps,
    );
    out.push({
      date: session.date,
      ts: parseSessionDate(session.date).getTime(),
      topWeight,
      topReps,
      // The heaviest weight attempted and missed on top of a completed
      // session, or null. Never contributes to the baseline; withholds `up`.
      probeWeight,
      // The target picker's own audit trail, as written by finish(): what was
      // starred, what the owner actually tapped, and at what weight. Read back
      // by `recentlyRejectedUp` (see suggestChip). Undefined on records from
      // before the target picker (Aug 10 2026).
      suggestedThen: mov.suggested,
      choseThen: mov.chipChoice,
      plannedWeight: hasPlan ? planned : null,
      // A working set is "successful" once it reaches the rep range's
      // lower bound (target - 2), not only the exact target rep count —
      // 8 reps at a 10-rep target is a pass, not a miss (Phase 7).
      // hitTarget is kept separately since the "up" suggestion is
      // intentionally stricter than a plain pass — and stricter again since
      // Phase 3: EVERY set at the top weight, not just the first.
      hitTarget: allTopSetsHitTarget,
      hitFloor: topReps >= floorReps,
      // THE BASELINE NEEDS EVERY SET, NOT THE FIRST (CHANGES-2026-12-17,
      // Phase 2). Dec 15's Phase 3 tightened `up` to require the target rep
      // count on every working set at the top weight, but left derivation
      // reading the first set alone — so the two disagreed, and the baseline
      // could sit at a weight the suggestion engine would refuse to advance
      // to. Shoulder Press derived 90 off 12/10's 90x8,8,6,6 and Rope
      // Pushdown 52.5 off 12/6's 52.5x8,8,4: in both the first set carried a
      // weight the rest of the session could not.
      //
      // `hitFloor` is deliberately untouched, so NO `down` scoring moves —
      // a second set falling off is still fatigue, not failure (the Chest
      // Press Aug 11 fixture).
      hitFloorAllSets: topSets.every(
        (st) => (parseInt(st.reps, 10) || 0) >= floorReps,
      ),
      topSetCount: topSets.length,
      topRpe,
      totalSets: mov.sets.length,
      inSuperset,
    });
  });
  out.sort((a, b) => b.ts - a.ts);
  return out;
}

// Superset sessions and the baseline (CHANGES-2026-09-13, Phase 4).
//
// Sep 8 excluded superset sessions from progression outright, whenever ANY
// solo history existed. The intent was directional — "a superset round must
// never LOWER the baseline", because the owner weight-matches across a pair
// and runs it last under fatigue, so that output is deliberately sub-maximal.
// Implementing it as wholesale invisibility went too far: a superset round
// could no longer RAISE the baseline either, so a movement that lives
// permanently inside a pair got judged on stale solo data forever.
//
// That is the Calf Raise bug. It has been in the Goblet Squat superset since
// Aug 10, so its best and cleanest work — 45x15x3 @ RPE 6 (Aug 25) and
// 45x15x4 @ RPE 6-7 (Sep 3) — was discarded, and the baseline fell back to
// Jul 29's 40x20 with a `down` suggestion on top. Goblet Squat escaped the
// same fate only by luck: its stale solo sessions happen to sit at 50, its
// best. So the symptom was movement-specific while the cause was not.
//
// NOT the cause, despite the reasonable suspicion: rep-range bounds. Calf
// Raise's `reps: 15` is a single lower bound, not a 15-20 range, and
// `hitFloor`/`hitTarget` already score with >=. Both Aug 25 and Sep 3 come
// through as clean passes; they were simply thrown away before scoring
// mattered.
//
// The guarantee is now enforced by DIRECTION rather than by exclusion:
//   - deriveCurrentWeight takes the MAX qualifying weight in the window, so a
//     weight-matched superset round can only ever raise it.
//   - suggestChip refuses to return `down` off a superset session (see the
//     guard there), so sub-maximal output still can't read as regression.
// Both keep the Sep 8 fixtures green while letting real superset work count.
//
// This also retires the flagged Sep 8 deviation about superset-only movements
// falling back to `BLOCK.current`: there is no solo-preference left to fall
// back from, so the question no longer arises.
// The "hold" chip's weight — the heaviest weight that reached the rep range's
// lower bound across the last THREE eligible sessions containing this
// movement, not whatever the most recent session happened to land on
// (CHANGES.md Sep 8 2026, Phase 2). Reading only the most recent session let
// a single dip reset the baseline: a weight-matched superset round, a late
// placement, a rack substitution, or just a bad day. Real case from the log —
// Hammer Curl's best is 25 (Aug 9, 10 reps @ RPE 7), but Aug 19 was a
// weight-matched superset round at 15, so the engine derived 15 and its
// repeated `suggested: up` was pointing at 20 instead of 30. The owner was not
// disagreeing with the suggestion; the baseline under it was wrong.
//
// Taking the MAX across the window (rather than the most recent entry) is
// what enforces "a superset round must never LOWER the baseline" — see the
// note above deriveCurrentWeight on why that replaced excluding those
// sessions outright.
//
// Falls back to BLOCK.current only when the movement has never been logged.
// The best weight a window of sessions supports: the heaviest that reached the
// rep range's lower bound, or — if none did — the most recent top weight,
// rather than the window's heaviest failed attempt.
function baselineFrom(window) {
  if (!window.length) return null;
  // hitFloorAllSets, not hitFloor: establishing a working weight takes the
  // whole session at that weight, not its opening set.
  const qualifying = window.filter((s) => s.hitFloorAllSets);
  if (!qualifying.length) return window[0].topWeight;
  return Math.max(...qualifying.map((s) => s.topWeight));
}
function deriveCurrentWeight(history, mov) {
  const all = movementSessionSummaries(history, mov.name, mov.reps);
  if (!all.length) return parseFloat(parseCurrentWeight(mov.current)) || 0;
  // Two windows, three sessions each, scored separately — which is what makes
  // "never lower, may raise" hold. A straight max over the last three sessions
  // of any kind would NOT: a movement that has been in a superset for its last
  // three outings would have its solo history pushed out of the window
  // entirely, which is how Hammer Curl derived 15 against a best of 25 before
  // Sep 8, and how it started doing so again when this was first simplified.
  const solo = all.filter((s) => !s.inSuperset).slice(0, 3);
  const superset = all.filter((s) => s.inSuperset).slice(0, 3);
  const soloBase = baselineFrom(solo);
  // Superset rounds contribute only their best QUALIFYING weight, and never
  // the "nothing qualified" fallback — they may raise the baseline, never set
  // it downward.
  const ssQualifying = superset
    .filter((s) => s.hitFloorAllSets)
    .map((s) => s.topWeight);
  const ssBest = ssQualifying.length ? Math.max(...ssQualifying) : null;
  if (soloBase == null && ssBest == null) return all[0].topWeight;
  if (soloBase == null) return ssBest;
  if (ssBest == null) return soloBase;
  return Math.max(soloBase, ssBest);
}

// Today's total set count, authored per movement (CHANGES-2026-09-13, Phase 1).
//
// This REPLACES the history-derived `deriveSetCount`. Set counts are now a
// programming decision rather than something inferred from what happened to
// get logged: "Set counts are per movement, not purely positional. Default to
// 5 and reduce where timing requires it." The authored numbers are calibrated
// against real timing — Sep 8 push ran 5,4,4,4,4,4 = 25 sets in 43 minutes,
// inside the 45-minute lifting budget, and Legs gets 5,5,4,4,4 because it has
// roughly ten minutes of headroom against that budget.
//
// A movement with no authored `sets` (an optional add from the movement
// library, or one the owner defined in-app) falls back to DEFAULT_SET_COUNT.
const DEFAULT_SET_COUNT = 5;
function setCountFor(mov) {
  const n = mov && mov.sets;
  return typeof n === "number" && n > 0 ? n : DEFAULT_SET_COUNT;
}

// How many sets a movement is actually planning today, for the Session tab's
// "x/y total sets" tile. A rep ladder overrides the authored count (see
// ladderFor), so reading setCountFor alone made the denominator disagree with
// the rows on screen — DB Bench Press is authored at 5 and its ladder stage
// prescribes 4. Defined next to setCountFor so a future caller sees both.
function plannedSetCountFor(history, mov) {
  const ladder = ladderFor(history, mov);
  return ladder ? ladder.shape.sets : setCountFor(mov);
}

// "lot of recs to go up weight even though im clearly not ready for that"
// — Seated Row, Oct 5 2026.
//
// Across 158 recorded suggestions the owner accepted 62%, but of 41 `up`
// suggestions they rejected 29 (71%). The engine had no way to notice: once
// the plateau rule fires, holding the weight at RPE 7 EXTENDS the same-weight
// streak, so the rule re-fires every session forever. Leg Press was starred
// `up` on Sep 9, Sep 15, Oct 3 and Oct 9 — against a flag that says in so many
// words not to add weight, because the limiter is unracking off the hinges
// rather than the working reps.
//
// Every record already carries `suggested` and `chipChoice`; CLAUDE.md says
// that is exactly why they were persisted ("what makes suggestion quality
// auditable"). Nothing read them back. This does: if `up` was starred at this
// weight at least REJECTED_UP_LIMIT times in the recent window and the owner
// never once took it, stop starring it.
//
// Window and threshold are deliberate. Counting across a four-session window
// rather than requiring an unbroken run from the most recent session is what
// makes the silence last: a suppressed suggestion writes `hold` to the next
// record, which would immediately break a consecutive-streak test and let `up`
// return the session after. And a single rejection is not evidence — a
// movement run late, or a day the owner felt off, is exactly the sort of noise
// the two-session rules already tolerate.
//
// Tied to the WEIGHT, so it clears itself: move up voluntarily, or come back
// down to a weight with no rejections against it, and the engine suggests
// freely again. Taking the `up` chip even once also clears it, since the
// owner engaging with the call is the opposite of rejecting it.
const REJECTED_UP_WINDOW = 4;
const REJECTED_UP_LIMIT = 2;
function recentlyRejectedUp(summaries) {
  if (!summaries.length) return false;
  const weight = summaries[0].topWeight;
  const window = summaries.slice(0, REJECTED_UP_WINDOW);
  let rejected = 0;
  for (let i = 0; i < window.length; i++) {
    const s = window[i];
    if (s.plannedWeight !== weight) continue;
    if (s.suggestedThen !== "up") continue;
    if (s.choseThen === "up") return false;
    if (s.choseThen) rejected++;
  }
  return rejected >= REJECTED_UP_LIMIT;
}

// down/hold/up suggestion, evaluated against the last two sessions
// containing the movement. Rewritten Aug 19 2026 (CHANGES.md Phase 7) —
// across 33 movement instances Aug 10-19 the owner overrode the engine's
// suggestion 12 times (~36%), clustered in one failure: treating "missed
// the exact target rep count" as failure, when fewer reps at a heavier
// weight is often genuine progress (the weight just belongs in a lower rep
// range). down is now reserved for reps below the rep range's floor, or
// RPE>=9; a fresh weight jump landing in a lower-but-respectable range
// (roughly target-4..target-2 reps) at RPE<=8 reads as the load being
// consolidated, not a failure.
//
// Sep 8 2026 (CHANGES.md Phase 2) added the plateau break (isPlateaued,
// below). Sep 13 2026 (Phase 4) then replaced the blanket superset exclusion
// with the directional `notDown` guard. Rules, in evaluation order:
//   last session's (first) top-weight set at RPE >= 9        -> down
//   three consecutive sessions parked at target reps, RPE <=8 -> up
//   missed the floor, fresh jump, target-4..target-2, RPE <=8 -> hold
//   missed the floor otherwise                                -> down
//   both of the last two at exact target reps, RPE <= 7       -> up
//   reached the floor but neither up condition                -> hold
//   fewer than 2 eligible sessions                            -> hold
function suggestChip(history, movName, targetReps) {
  const summaries = movementSessionSummaries(history, movName, targetReps);
  if (summaries.length < 2) return "hold";
  const [last, prev] = summaries;
  // A superset session must never produce a `down` (CHANGES-2026-09-13,
  // Phase 4). Weight-matched output run last under fatigue is sub-maximal by
  // design, so reading it as regression is exactly the mistake Sep 8 set out
  // to prevent — this is that guarantee stated directionally, rather than by
  // hiding the session entirely and losing its upside too.
  const notDown = (call) => (call === "down" && last.inSuperset ? "hold" : call);
  // A failed probe withholds `up`; it does not force `down` (Oct 12 2026
  // notes review — see the probe-set note in movementSessionSummaries).
  //
  // Trying the next weight and not finding it there is evidence about THAT
  // weight, not about the one underneath it. So a recent failed probe
  // suppresses an increase while leaving the working weight alone. The window
  // is three sessions, matching deriveCurrentWeight's, so it clears on its own
  // after a couple of outings rather than parking the movement forever.
  const probedRecently = summaries.slice(0, 3).some((x) => x.probeWeight != null);
  // ...and so does an `up` the owner has already turned down at this weight
  // (see recentlyRejectedUp).
  const withholdUp = probedRecently || recentlyRejectedUp(summaries);
  const notUp = (call) => (call === "up" && withholdUp ? "hold" : call);
  if (last.topRpe >= 9) return notDown("down");
  if (isPlateaued(summaries)) return notUp("up");
  if (!last.hitFloor) {
    const newlyIncreased = last.topWeight > prev.topWeight;
    const consolidationFloor = Math.max(targetReps - 4, 1);
    if (newlyIncreased && last.topReps >= consolidationFloor && last.topRpe <= 8) {
      return "hold";
    }
    return notDown("down");
  }
  if (last.hitTarget && last.topRpe <= 7 && prev.hitTarget && prev.topRpe <= 7)
    return notUp("up");
  return "hold";
}

// The RPE-8 plateau trap (see CHANGES.md Sep 8 2026, Phase 2). "Target reps
// at RPE 8" satisfies neither the up rule (which wants RPE <= 7 twice running)
// nor any down rule, so a lift parked there could never be suggested up: Seated
// Row and Lat Pulldown both sat at 135x10 for seven sessions, including
// position-1 attempts, so placement wasn't the cause. Three or more consecutive
// sessions like that is consolidation, not a ceiling.
//
// INTERPRETED BROADER THAN WRITTEN, flagged deliberately: the work order says
// "target reps at RPE 8 for three or more consecutive sessions". Read strictly
// as RPE exactly 8, the rule does not fire for either movement it was written
// to fix — Seated Row's and Lat Pulldown's last three sessions are 8 / 8 / 7,
// not 8 / 8 / 8. So the test here is target reps at RPE <= 8 (i.e. not
// failing), at the SAME top weight, for the three most recent eligible
// sessions. The same-weight requirement is what keeps this from colliding with
// the Aug 19 consolidation rule, which deliberately says "hold" for a FRESH
// weight jump landing at RPE <= 8 — parked at one weight and just arrived at a
// new one are opposite situations. Tell the owner if the literal
// exactly-RPE-8 reading was meant instead.
function isPlateaued(summaries) {
  if (summaries.length < 3) return false;
  const window = summaries.slice(0, 3);
  const weight = window[0].topWeight;
  return window.every(
    (s) => s.topWeight === weight && s.hitTarget && s.topRpe > 0 && s.topRpe <= 8,
  );
}

// Positional modifier — queue position materially affects output (BLOCK.flags:
// "run the lift you want to advance FIRST"). A movement run late in the
// session is not a valid place to attempt a weight increase. The first two
// positions are never downgraded (CHANGES.md Aug 19 2026, Phase 7) — for a
// small `total` (e.g. a 2-3 movement session), "first two" and "last two"
// otherwise overlap and the very first movement could get wrongly
// downgraded.
function applyPositionalDowngrade(suggested, position, total) {
  if (position < 2) return suggested;
  const isLastTwo = position >= total - 2;
  return isLastTwo && suggested === "up" ? "hold" : suggested;
}

// How many chip positions apart two weights are for a given movement, used to
// decide whether a superset pair can plausibly share one pair of dumbbells
// (see SupersetRow). Returns Infinity when either weight is missing, so an
// unknown baseline never reads as "close enough" to link.
const SHARED_WEIGHT_MAX_STEPS = 2;
function stepDistance(mov, a, b) {
  if (!mov || !(a > 0) || !(b > 0)) return Infinity;
  if (a === b) return 0;
  // Walk from the lower weight up until it reaches or passes the higher one;
  // this uses the same snapping/clamping stepWeight does, so the distance is
  // measured in the chips the owner would actually have to tap.
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  let at = lo;
  for (let n = 1; n <= 20; n++) {
    const next = stepWeight(mov, at, 1);
    if (next <= at) return Infinity; // clamped at the ceiling before reaching hi
    at = next;
    if (at >= hi) return n;
  }
  return Infinity;
}

// "should be no up rec when we hit max available weight" — DB Row, Oct 5 2026.
//
// stepWeight clamps at the end of a `steps` array, so once a movement reaches
// the rack's heaviest pair the `up` chip renders the same number as `hold` and
// the star sits on a chip that does nothing. Goblet Squat and DB Row both live
// at the 50 lb ceiling. Starring `hold` instead is honest: there is no next
// weight to suggest, and the owner can still tap `down`.
//
// Deliberately decided from `stepWeight` rather than from a declared ceiling,
// so it tracks whatever the rack actually holds (DUMBBELL_STEPS) and applies
// equally to a plate-loaded movement that ever gains an upper bound.
//
// The test is "up isn't actually up", not "up equals hold", because those come
// apart when history sits ABOVE the rack: Shoulder Press (DB) was logged at 70
// per hand, so stepWeight snaps 70 into the array before stepping and the `up`
// chip comes back as 50 — lower than hold. Suggesting that is worse than
// suggesting a no-op.
// The floor's counterpart to applyCeilingDowngrade: with no `down` chip on
// screen, a `down` star would point at nothing.
function applyFloorDowngrade(suggested, mov, holdWeight) {
  if (suggested !== "down") return suggested;
  if (!mov || !(holdWeight > 0)) return suggested;
  return canStepDownFrom(mov, holdWeight) ? suggested : "hold";
}

function applyCeilingDowngrade(suggested, mov, holdWeight) {
  if (suggested !== "up") return suggested;
  if (!mov || !(holdWeight > 0)) return suggested;
  return stepWeight(mov, holdWeight, 1) <= holdWeight ? "hold" : suggested;
}

// ---------------------------------------------------------------------------
// REP LADDER AT A CEILING (CHANGES-2026-12-15, Phase 1)
//
// applyCeilingDowngrade (above) correctly refuses an `up` chip at the top of
// the rack. But "no increase offered" is not a progression: DB Row has logged
// 50x8,8,8,8 for four sessions running with nothing at all to aim at, and
// Goblet Squat and DB Bench Press sit the same way at 50.
//
// The owner's framing, confirmed 12/15/2026: MACHINES ARE THE VEHICLE FOR
// LOAD; FREE WEIGHTS AT A CEILING ARE THE VEHICLE FOR REPS. The 50 lb rack is
// permanent and will not change.
//
// So at a ceiling the three chips stop being weights and become rep targets.
// Same picker, same star, same persistence, same confirm-on-change — only the
// axis changes. There is deliberately no second control.
const REP_LADDER = [
  { sets: 4, reps: 8 },
  { sets: 4, reps: 10 },
  { sets: 5, reps: 10 },
  { sets: 5, reps: 10, tempo: true },
];
const LADDER_CLEAN_SESSIONS = 2;
// Stage 4 cycles back to stage 1 "retaining the slower tempo", so tempo is a
// property of how far the movement has come rather than of the slot it
// currently occupies: once earned at index 3 it is kept through every later
// lap. `stage` is therefore an ever-increasing integer, not an index.
function ladderStageShape(n) {
  const len = REP_LADDER.length;
  const i = ((n % len) + len) % len;
  const base = REP_LADDER[i];
  return {
    stage: n,
    sets: base.sets,
    reps: base.reps,
    tempo: !!base.tempo || n >= len - 1,
    label: base.sets + "×" + base.reps + (!!base.tempo || n >= len - 1 ? " · 3s" : ""),
  };
}

// Which kind of ceiling a movement is at, or null.
//
// "rack" is the existing applyCeilingDowngrade test: there is no heavier step
// to go to. Decided from stepWeight rather than a declared number so it tracks
// whatever DUMBBELL_STEPS holds, and so a plate-loaded movement that ever
// gains an upper bound is covered too.
//
// "practical" is the owner's second case: a movement can cap well below 50
// (Lateral Raise will stall at 20-25 long before the rack matters). Both
// conditions from the work order must hold — the next step up attempted and
// short of the rep floor TWICE, and the current weight holding target reps for
// at least two sessions — so a single bad day at the next weight up does not
// retire a movement's load progression.
//
// This deliberately reads the existing probe-set signal rather than adding a
// parallel one: a failed reach for the next weight is exactly what
// `probeWeight` already records.
// How many of the most recent eligible sessions the practical-ceiling test
// reads. Wide enough to hold two failed reaches and two held sessions
// side by side, narrow enough that spring history cannot decide December.
const PRACTICAL_CEILING_WINDOW = 6;
function ceilingKindFor(history, mov) {
  if (!mov) return null;
  const hold = deriveCurrentWeight(history, mov);
  if (!(hold > 0)) return null;
  const nextUp = stepWeight(mov, hold, 1);
  if (nextUp <= hold) return "rack";
  // Free weights only (Dec 20 2026 weekly review). "Machines are the vehicle
  // for load; free weights at a ceiling are the vehicle for reps" -- owner,
  // Dec 15 2026. A machine stack always has a heavier plate, so its answer to
  // a stalled weight is a load decision, not a rep ladder.
  if (!Array.isArray(mov.steps)) return null;
  // And only recent evidence. This used to count across the WHOLE log, which
  // is how Shoulder Press (a machine) went onto a 4x8 ladder on Dec 16 2026:
  // five of its six failed sessions at 90 were from May and June, and two
  // June/July sessions had actually run 90x10. Same flaw as the retired
  // all-time heuristic inside getMovementPR -- no window, no recency.
  const sums = movementSessionSummaries(history, mov.name, mov.reps).slice(
    0,
    PRACTICAL_CEILING_WINDOW,
  );
  let failedNext = 0;
  let heldTarget = 0;
  sums.forEach((s) => {
    if (s.probeWeight === nextUp || (s.topWeight === nextUp && !s.hitFloor)) {
      failedNext++;
    }
    if (s.topWeight === hold && s.hitTarget) heldTarget++;
  });
  return failedNext >= 2 && heldTarget >= 2 ? "practical" : null;
}

// Where a movement ENTERS the ladder, for history that predates it.
//
// Scoring pre-ladder sessions against a stage's set count would be unfair in
// both directions: DB Row is a superset member so its ramp already puts four
// sets at 50, while DB Bench Press is not, so two of its five sets sit at 45
// and it can never show four sets at the ceiling however well it performs. It
// does 50x10x3 — seeding that at 4x8 would be the app telling the owner to do
// less than they already do.
//
// So the seed reads REPS ONLY, and enters at the FIRST stage carrying that rep
// target: reaching 10 at the ceiling enters at 4x10 (index 1), not at the 5x10
// above it. It can therefore never over-call a set count the movement has not
// actually run, and never under-call a rep target it clearly owns. Everything
// after the seed is earned under the ladder's own prescription, where set
// count is unambiguous because the ladder is what set it.
function ladderSeedStage(history, mov, weight) {
  const recent = [];
  history.forEach((session) => {
    const m = (session.movements || []).find((x) => x.name === mov.name);
    if (!m || !m.sets || m.substituted || m.deload) return;
    const at = m.sets.filter((s) => parseFloat(s.weight) === weight);
    if (!at.length) return;
    recent.push({ ts: parseSessionDate(session.date).getTime(), sets: at });
  });
  recent.sort((a, b) => b.ts - a.ts);
  const window = recent.slice(0, 3);
  let best = 0;
  window.forEach((s) => {
    const reps = s.sets
      .map((x) => parseInt(x.reps, 10) || 0)
      .sort((a, b) => b - a);
    // Two sets at the rep count, so one strong opener doesn't seed the stage.
    if (reps.length >= 2 && reps[1] > best) best = reps[1];
  });
  let seed = 0;
  REP_LADDER.forEach((st, i) => {
    if (best >= st.reps && REP_LADDER[seed].reps < st.reps) seed = i;
  });
  return seed;
}

// The stage a movement is on today: the seed, advanced by every session that
// actually ran under the ladder.
//
// A ladder session is clean when it logged at least the stage's set count at
// the ceiling weight with at least the stage's rep target. That test is
// unambiguous for these sessions precisely because the ladder prescribed the
// set count — which is why pre-ladder history is handled by the seed instead.
//
// INTERPRETATION, flagged: the work order says "advance one stage after two
// clean sessions at the current stage" without saying whether they must be
// consecutive. A non-clean session resets the count here, on the reading that
// two clean sessions mean the stage is owned rather than occasionally reached.
// Tell the owner if a running tally was meant instead.
//
// The recorded `ladderStage` is written for audit, the same way `suggested` and
// `chipChoice` are, and is deliberately NOT trusted as the running state — the
// stage is re-derived so a device on an older build, or a record written
// before this phase, cannot strand a movement at a stale stage.
function ladderStageFor(history, mov, weight) {
  const runs = [];
  history.forEach((session) => {
    const m = (session.movements || []).find((x) => x.name === mov.name);
    if (!m || !m.sets || m.substituted || m.deload) return;
    if (m.ladderStage == null) return;
    const at = m.sets.filter((s) => parseFloat(s.weight) === weight);
    if (!at.length) return;
    runs.push({ ts: parseSessionDate(session.date).getTime(), sets: at });
  });
  runs.sort((a, b) => a.ts - b.ts);
  let stage = ladderSeedStage(history, mov, weight);
  let clean = 0;
  runs.forEach((r) => {
    const shape = ladderStageShape(stage);
    const made = r.sets.filter((x) => (parseInt(x.reps, 10) || 0) >= shape.reps).length;
    if (made >= shape.sets) {
      clean++;
      if (clean >= LADDER_CLEAN_SESSIONS) {
        stage++;
        clean = 0;
      }
    } else {
      clean = 0;
    }
  });
  return stage;
}

// The single read every ceiling-aware site goes through. Returns null for a
// movement with load still available, so every caller can treat "no ladder" as
// "behave exactly as before".
function ladderFor(history, mov) {
  if (!mov) return null;
  const kind = ceilingKindFor(history, mov);
  if (!kind) return null;
  const weight = deriveCurrentWeight(history, mov);
  if (!(weight > 0)) return null;
  const stage = ladderStageFor(history, mov, weight);
  return {
    ceiling: kind,
    weight,
    stage,
    shape: ladderStageShape(stage),
    // Stage 0 is the bottom: there is no shorter prescription than 4x8, so the
    // `down` chip there would render the same label as `hold` and do nothing —
    // exactly the no-op star applyCeilingDowngrade exists to prevent. Below
    // 4x8 the real escape is a lighter weight, so that is what `down` offers,
    // and taking it drops the movement out of the ladder for the session.
    canStepDown: stage > 0,
    // A target: taking it steps off the ladder onto a weight, so the floor
    // applies.
    weightBelow: stepTarget(mov, weight, -1),
    stageFor: (choice) =>
      ladderStageShape(
        Math.max(stage + (choice === "up" ? 1 : choice === "down" ? -1 : 0), 0),
      ),
  };
}

// THE single progression read, shared by the Block tab and the in-session
// movement card so the two can never disagree (see `getMovementPR`, above,
// for the rival engine this replaced).
//
// Everything here comes from the same functions the chips use, applied in the
// same order, so what a card advertises is exactly what tapping it will do.
// Two ways in:
//   { call }             — a suggestion already downgraded by
//                          useMovementPicker. The in-session card passes its
//                          own `suggested` prop so the text and the star on
//                          its chips are the same decision, not two.
//   { position, total }  — no live session, so apply the downgrades here. The
//                          Block tab passes the movement's index in its
//                          session's default list, which is the position it
//                          would actually open at.
// Returns null for a movement with no usable baseline, so a never-logged
// movement advertises nothing rather than guessing.
// The one place the three suggestion guards are composed, in order:
// suggestChip, then the positional downgrade (skipped when there is no queue
// slot to judge), then the rack-ceiling downgrade. useMovementPicker,
// movementOutlook and the session-wide light-day action all read through this
// so a fourth copy of the ordering can't drift from the other three — the
// same reasoning that retired the rival engine inside getMovementPR.
function movementSuggestion(history, mov, position, total) {
  let call = suggestChip(history, mov.name, mov.reps);
  if (typeof position === "number" && typeof total === "number") {
    call = applyPositionalDowngrade(call, position, total);
  }
  const hold = deriveCurrentWeight(history, mov);
  return applyFloorDowngrade(applyCeilingDowngrade(call, mov, hold), mov, hold);
}

function movementOutlook(history, mov, opts) {
  const o = opts || {};
  if (!mov) return null;
  const hold = deriveCurrentWeight(history, mov);
  if (!(hold > 0)) return null;
  // A movement at a ceiling has a rep prescription, not a weight call. Saying
  // "hold 50 lb" there is true and useless — it is the state the ladder exists
  // to give somewhere to go (CHANGES-2026-12-15, Phase 1).
  const ladder = ladderFor(history, mov);
  if (ladder) {
    return {
      call: "hold",
      hold,
      target: hold,
      unit: weightLabelFor(mov),
      ladder,
      label: `${ladder.shape.label} at ${hold} ${weightLabelFor(mov)}`,
      color: "#185FA5",
    };
  }
  const call =
    o.call || movementSuggestion(history, mov, o.position, o.total);
  const target =
    call === "up"
      ? stepWeight(mov, hold, 1)
      : call === "down"
        ? stepTarget(mov, hold, -1)
        : hold;
  const unit = weightLabelFor(mov);
  return {
    call,
    hold,
    target,
    unit,
    label:
      call === "up"
        ? `ready to test ${target} ${unit}`
        : call === "down"
          ? `back off to ${target} ${unit}`
          : `hold ${target} ${unit}`,
    color: call === "up" ? "#3B6D11" : call === "down" ? "#D97706" : "#888",
  };
}

// Steps one chip position from `value`: n=-1 down, +1 up, 0 = same. Movements
// with a `steps` array (every dumbbell movement shares DUMBBELL_STEPS, the
// rack's actual available plates) walk the array, snapping to the nearest
// entry first if `value` isn't itself in it; everything else steps by its
// fixed `increment`, clamped at the increment itself (never zero or
// negative).
// PER-MOVEMENT WEIGHT FLOOR (CHANGES-2026-12-17, Phase 1).
//
// Three notes in the log retire a weight outright — "45s and 50s only from now
// on" (DB Bench, 9/13), "need to hit at least 150 on the seated rows and lat
// pulldowns from now on" (10/10) — and the `down` chip could still offer one.
//
// A floor constrains what the app OFFERS, never what the owner can LOG. It is
// read on the way down only; manual entry of a lighter set is untouched, and a
// deliberate light day is a real thing (see `lightDay`).
//
// Deliberately NOT encoded: 5/3 "no 45s available for DB Row" and 8/16 "45s
// not available" for Goblet Squat. Those are rack availability on one day,
// which `substituted` already handles — the opposite of a retirement.
function floorFor(mov) {
  const f = mov && mov.floor;
  return typeof f === "number" && f > 0 ? f : null;
}

// True when the floor still leaves somewhere to go. Used to drop the `down`
// chip entirely rather than render one that does nothing — the same no-op the
// ceiling rules exist to prevent at the other end of the rack.
// The floor applies to a TARGET, not to every weight the app can name.
//
// It was first written into stepWeight itself, which also clamped the
// established (warm-up) weight in a two-weight ramp — so `down` from 165 on
// Seated Row produced five cold sets at 150 instead of 135, 135, 150, 150,
// 150. That is worse than the pattern it replaced. The note behind the floor
// is "need to hit at least 150 on the seated rows and lat pulldowns", which is
// about where the WORKING sets land, not a ban on ever racking 135: warming up
// beneath the floor is normal and stays available.
//
// So stepWeight stays pure mechanics and stepTarget carries the floor. Every
// site that offers the owner a target goes through stepTarget; buildRamp's
// established weight deliberately does not.
function stepTarget(mov, value, n) {
  const stepped = stepWeight(mov, value, n);
  if (n >= 0) return stepped;
  const floor = floorFor(mov);
  if (floor === null) return stepped;
  // Never clamp UPWARD. A value already under the floor means either a
  // configuration error or a weight the owner logged by hand, and raising it
  // here would silently overrule both.
  return Math.max(stepped, Math.min(floor, value));
}

function canStepDownFrom(mov, value) {
  if (!(value > 0)) return true;
  return stepTarget(mov, value, -1) < value;
}

function stepWeight(mov, value, n) {
  if (mov.steps) {
    const steps = mov.steps;
    let idx = steps.indexOf(value);
    if (idx === -1) {
      idx = 0;
      let bestDiff = Infinity;
      steps.forEach((s, i) => {
        const diff = Math.abs(s - value);
        if (diff < bestDiff) {
          bestDiff = diff;
          idx = i;
        }
      });
    }
    const newIdx = Math.min(Math.max(idx + n, 0), steps.length - 1);
    return steps[newIdx];
  }
  const inc = mov.increment || 5;
  return Math.max(value + n * inc, inc);
}

// TWO weights per exercise, never three (CHANGES-2026-09-13, Phase 1). This
// replaces the Sep 8 position-aware ramp outright, which is itself the second
// replacement of this logic — see CLAUDE.md "Target picker" for the lineage.
//
// > "there's no need for three different weights in one exercise. We are
// > starting at a heavy but established weight and then moving to a higher
// > weight."
//
// The reframe that makes this work: the sets at the ESTABLISHED weight are the
// warm-up. They are productive volume at a real load, not junk sets at a token
// weight — which is why they're typed "E" rather than the old "WU"/"B", and why
// the count of them is small and fixed rather than scaled by queue position.
//
// For target T and one increment down E:
//
//   5 sets: [E, E, T, T, T]   2 established, 3 at target
//   4 sets: [E, T, T, T]      1 established, 3 at target
//   3 sets: [T, T, T]         0 established, 3 at target
//   2 sets: [T, T]            0 established, 2 at target
//
// Generalised as "2 established at >=5 sets, 1 at exactly 4, 0 below that", so
// a movement the owner has added sets to in-session (>5) keeps the same two
// established sets rather than growing a third distinct weight. One set floors
// at [T].
//
// Validated by the owner's own log before being specified: Sep 8 push ran
// two-weight patterns throughout (DB Bench 35,35,40,40,40 @ RPE 6,6,7,7,7; Pec
// Fly 120,135,135,135 @ 6,7,8,8) and came in at 43 minutes.
//
// SUPERSET MEMBERS ARE THE ONE EXCEPTION to the table: they run all sets at
// the target weight, with no established-weight set at all. The superset
// finishes a muscle group under fatigue at the end of a session — the muscle
// is already warm, so an established round there is wasted.
//
// (This was briefly implemented the other way, on the reading that the table
// was unconditional. It isn't: the owner confirmed supersets are carved out.)
//
// Queue position no longer affects the shape at all — only set count and
// superset membership do.
function buildRamp(mov, targetWeight, opts) {
  const o = opts || {};
  // A rep ladder (CHANGES-2026-12-15, Phase 1) OVERRIDES the authored set
  // count and the movement's rep target, and runs every set at the ceiling
  // weight — there is no step below it to establish, and the whole point of
  // the stage is the rep prescription. Passed in by the caller rather than
  // derived here so buildRamp stays pure.
  const ladder = o.ladder || null;
  const setCount = Math.max(
    ladder ? ladder.shape.sets : o.setCount != null ? o.setCount : DEFAULT_SET_COUNT,
    1,
  );
  // Reading isSuperset off the caller rather than the movement keeps buildRamp
  // pure; useMovementPicker passes the movement's own supersetId through.
  const T = targetWeight;
  // stepWeight, NOT stepTarget: the established sets are the warm-up, and
  // warming up beneath a weight floor is normal. The floor governs where the
  // working sets land.
  const E = stepWeight(mov, targetWeight, -1);
  const established = ladder
    ? 0
    : o.isSuperset
      ? 0
      : setCount >= 5
        ? 2
        : setCount === 4
          ? 1
          : 0;
  const shape = [];
  for (let k = 0; k < established; k++) shape.push({ weight: E, type: "E" });
  for (let k = established; k < setCount; k++) shape.push({ weight: T, type: "W" });
  return shape.map((s) => ({
    weight: String(s.weight),
    reps: String(ladder ? ladder.shape.reps : mov.reps),
    rpe: "",
    note: "",
    type: s.type,
  }));
}
// "E" is the established weight, "W" the target. The old WU (warm-up) and B
// (build) types are gone with the three-weight ramp — an established-weight set
// is productive volume, so it reads as its own thing rather than as a warm-up.
// `type` is never persisted (finish() writes only set/weight/reps/rpe/note and
// a resumed draft rebuilds plannedSets through buildRamp), so no old record
// carries a retired type.
const SET_TYPE_COLOR = {
  E: "#185FA5",
  W: "#111",
};
const SET_TYPE_LABEL = {
  E: "E",
  W: "W",
};

// Paired dumbbell weights are logged PER HAND — the owner writes "35s" meaning
// 35 lb in each hand (CHANGES.md Sep 8 2026, Phase 4 item 3). Every weight
// field label goes through here so the rendering sites can't drift apart.
//
// `steps` alone is not enough (CHANGES-2026-09-13, Phase 5): "goblet squats
// are one dumbbell so not 'per hand'" (Sep 9). A movement using ONE dumbbell
// held in both hands carries `single: true` and reads as total weight.
//
//   machine / cable   -> "lb"        one loaded stack
//   single dumbbell   -> "lb total"  one bell, both hands (Goblet Squat)
//   paired dumbbell   -> "lb/hand"   a bell in each hand
//
// This is a LABELLING fix only — no historical record is rewritten, and the
// numbers themselves are unchanged.
//
// All 16 dumbbell movements in the library are now classified by the owner:
//
//   single (total weight): Goblet Squat, OHE, Glute Bridge
//   paired (per hand):     DB Bench Press, DB Row, Skull Crusher, Hammer Curl,
//                          Zottman Curl, Reverse Fly, Lateral Raise,
//                          Shoulder Press (DB), RDL, Incline DB Press,
//                          Flat DB Press, Floor Press, Rows
//
// Paired is the default, so only the three single ones carry `single: true`.
// A movement defined in-app picks its kind from the equipment dropdown.
function weightLabelFor(mov) {
  if (!mov || !mov.steps) return "lb";
  return mov.single ? "lb total" : "lb/hand";
}

// Compact inline input — 16px prevents iOS zoom, minimal padding
const ci = (extra = {}) => ({
  padding: "5px 6px",
  border: "0.5px solid #ddd",
  borderRadius: 6,
  fontSize: 16,
  background: "#fff",
  color: "#111",
  outline: "none",
  minWidth: 0,
  textAlign: "center",
  boxSizing: "border-box",
  ...extra,
});
// Skip reason chips (see CHANGES.md Aug 10 2026, Phase 4). "other" reveals a
// short free-text field instead of picking a fixed reason.
const SKIP_REASONS = ["machine in use", "time", "pain", "other"];
// The one-tap alternates row, shared by MovementRow's skip picker and
// SupersetRow's per-movement swap (see swapCandidatesFor).
function SwapRow({ candidates, onPick }) {
  return (
    /*#__PURE__*/ <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 6,
        marginBottom: 8,
      }}
    >
      {candidates.slice(0, 4).map((alt) => (
        /*#__PURE__*/ <button
          key={alt.name}
          onClick={() => onPick(alt)}
          style={{
            padding: "6px 10px",
            border: "0.5px solid #ddd",
            borderRadius: 8,
            background: "#fff",
            fontSize: 12,
            color: "#111",
            cursor: "pointer",
          }}
        >
          {alt.name}
        </button>
      ))}
    </div>
  );
}

function SkipPicker({ onSkip, onCancel }) {
  const [otherText, setOtherText] = useState("");
  const [showOther, setShowOther] = useState(false);
  return (
    /*#__PURE__*/ <div
      style={{
        padding: "10px 12px",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: 6,
          flexWrap: "wrap",
          marginBottom: showOther ? 6 : 0,
        }}
      >
        {SKIP_REASONS.map((reason) => (
          /*#__PURE__*/ <button
            key={reason}
            onClick={() =>
              reason === "other" ? setShowOther(true) : onSkip(reason)
            }
            style={{
              padding: "6px 10px",
              border: "0.5px solid #ddd",
              borderRadius: 8,
              background: "#fff",
              color: "#555",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {reason}
          </button>
        ))}
      </div>
      {showOther && (
        /*#__PURE__*/ <div
          style={{
            display: "flex",
            gap: 6,
          }}
        >
          <input
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            placeholder="reason..."
            style={{
              flex: 1,
              padding: "6px 8px",
              border: "0.5px solid #ddd",
              borderRadius: 8,
              fontSize: 13,
              color: "#111",
              background: "#fff",
              outline: "none",
              minWidth: 0,
            }}
          />
          <button
            onClick={() => otherText.trim() && onSkip(otherText.trim())}
            style={{
              padding: "6px 12px",
              background: "#111",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            skip
          </button>
        </div>
      )}
      <button
        onClick={onCancel}
        style={{
          marginTop: 6,
          fontSize: 11,
          color: "#aaa",
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: 0,
        }}
      >
        cancel
      </button>
    </div>
  );
}
// Down/hold/up target-weight chips (see CHANGES.md Aug 10 2026, Phase 2).
// Shared by SetLogger (single movement) and SupersetRow (linked pair —
// "each movement in a pair keeps its own target chips").
function ChipPicker({ mov, history, chipChoice, suggested, onChipTap }) {
  const hold = deriveCurrentWeight(history, mov);
  // At a ceiling the chips are REP targets, not weights (CHANGES-2026-12-15,
  // Phase 1). Read here rather than threaded in as a prop: ChipPicker already
  // takes mov and history, which is everything ladderFor needs, so all three
  // call sites stay untouched and cannot drift from each other.
  const ladder = ladderFor(history, mov);
  const chipValues = ladder
    ? {
        down: ladder.canStepDown
          ? ladder.stageFor("down").label
          : `${ladder.weightBelow} lb`,
        hold: ladder.stageFor("hold").label,
        up: ladder.stageFor("up").label,
      }
    : {
        down: stepTarget(mov, hold, -1),
        hold,
        up: stepWeight(mov, hold, 1),
      };
  // At a weight floor there is no `down` to offer, so the chip is DROPPED
  // rather than rendered as a no-op (CHANGES-2026-12-17, Phase 1) — the row
  // becomes two chips. A ladder's bottom rung is the same case one level
  // down: its `down` steps off the ladder to `weightBelow`, which a floor can
  // block too.
  const canDown = ladder
    ? ladder.canStepDown || ladder.weightBelow < ladder.weight
    : canStepDownFrom(mov, hold);
  const choices = canDown ? ["down", "hold", "up"] : ["hold", "up"];
  return (
    /*#__PURE__*/ <div>
      <div
        style={{
          display: "flex",
          gap: 8,
        }}
      >
        {choices.map((choice) => (
          /*#__PURE__*/ <button
            key={choice}
            onClick={() => onChipTap(choice)}
            style={{
              flex: 1,
              padding: "10px 0",
              border:
                chipChoice === choice ? "0.5px solid #111" : "0.5px solid #ddd",
              borderRadius: 10,
              background: chipChoice === choice ? "#111" : "#fff",
              color: chipChoice === choice ? "#fff" : "#111",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {chipValues[choice]}
            {suggested === choice ? " ★" : ""}
          </button>
        ))}
      </div>
      <div
        style={{
          display: "flex",
          gap: 8,
          marginTop: 4,
        }}
      >
        {choices.map((choice) => (
          /*#__PURE__*/ <div
            key={choice}
            style={{
              flex: 1,
              textAlign: "center",
              fontSize: 10,
              color: "#999",
            }}
          >
            {choice}
          </div>
        ))}
      </div>
      {(ladder || mov.steps) && (
        /*#__PURE__*/ <div
          style={{
            textAlign: "center",
            fontSize: 10,
            color: "#bbb",
            marginTop: 2,
          }}
        >
          {ladder
            ? `sets \u00d7 reps at ${ladder.weight} ${weightLabelFor(mov)} \u00b7 ${
                ladder.ceiling === "rack" ? "rack ceiling" : "practical ceiling"
              }`
            : mov.single
              ? "one dumbbell, total weight"
              : "lb per hand"}
        </div>
      )}
    </div>
  );
}
function SetLogger({
  mov,
  sets,
  onRpeCommit,
  onUpdate,
  onDelete,
  history,
  sessionColor,
  chipChoice,
  suggested,
  onChipTap,
  substituted,
  onUnavailable,
}) {
  const [showWhy, setShowWhy] = useState(false);
  // Same decision as the star on this card's own chips — `suggested` is the
  // value useMovementPicker already ran the downgrades over.
  const outlook = history
    ? movementOutlook(history, mov, { call: suggested })
    : null;
  const chartData = history ? getMovementHistory(history, mov.name) : [];
  return (
    /*#__PURE__*/ <div
      style={{
        background: "#f9f9f8",
        borderTop: "0.5px solid #e5e5e3",
      }}
    >
      <div
        style={{
          padding: "8px 12px",
          borderBottom: "0.5px solid #e5e5e3",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: chartData.length >= 2 || showWhy ? 6 : 0,
          }}
        >
          <button
            onClick={() => setShowWhy((v) => !v)}
            style={{
              fontSize: 11,
              color: "#aaa",
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              textDecoration: "underline",
              textDecorationStyle: "dotted",
            }}
          >
            why?
          </button>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {substituted && (
              /*#__PURE__*/ <span
                style={{
                  fontSize: 10,
                  color: "#b8860b",
                  fontWeight: 600,
                }}
              >
                substituted
              </span>
            )}
            {sets.length > 0 && (
              /*#__PURE__*/ <button
                onClick={onUnavailable}
                style={{
                  fontSize: 11,
                  color: "#aaa",
                  background: "none",
                  border: "none",
                  padding: 0,
                  cursor: "pointer",
                  textDecoration: "underline",
                  textDecorationStyle: "dotted",
                }}
              >
                unavailable
              </button>
            )}
            {outlook && (
              /*#__PURE__*/ <span
                style={{
                  fontSize: 10,
                  color: outlook.color,
                  fontWeight: 600,
                }}
              >
                {outlook.label}
              </span>
            )}
          </div>
        </div>
        {showWhy && (
          /*#__PURE__*/ <div
            style={{
              fontSize: 11,
              color: "#999",
              marginBottom: chartData.length >= 2 ? 6 : 0,
            }}
          >
            {mov.target}
          </div>
        )}
        {chartData.length >= 2 && (
          /*#__PURE__*/ <MovementChart
            data={chartData}
            color={sessionColor}
            compact={true}
          />
        )}
      </div>
      {sets.length === 0 ? (
        /*#__PURE__*/ <div
          style={{
            padding: "10px 12px",
          }}
        >
          <ChipPicker
            mov={mov}
            history={history}
            chipChoice={chipChoice}
            suggested={suggested}
            onChipTap={onChipTap}
          />
        </div>
      ) : (
        /*#__PURE__*/ <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "28px 1fr 1fr 1fr 44px",
              gap: 4,
              padding: "4px 10px 2px",
              alignItems: "center",
            }}
          >
            {["", weightLabelFor(mov), "reps", "RPE", ""].map((h, i) => (
              /*#__PURE__*/ <div
                key={i}
                style={{
                  fontSize: 10,
                  color: "#bbb",
                  textAlign: "center",
                  fontWeight: 600,
                }}
              >
                {h}
              </div>
            ))}
          </div>
          <div
            style={{
              padding: "2px 10px 8px",
            }}
          >
        {sets.map((s, i) => {
          const isLogged = !!s.logged;
          const tc = SET_TYPE_COLOR[s.type] || "#111";
          const tl = SET_TYPE_LABEL[s.type] || "S";
          const rc = rpeColor(s.rpe);
          return (
            /*#__PURE__*/ <div
              key={i}
              style={{
                marginBottom: 4,
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "28px 1fr 1fr 1fr 44px",
                  gap: 4,
                  alignItems: "center",
                  opacity: isLogged ? 0.75 : 1,
                }}
              >
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: isLogged ? rc : tc,
                    textAlign: "center",
                  }}
                >
                  {tl}
                  {i + 1}
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  value={s.weight}
                  onChange={(e) => onUpdate(i, "weight", e.target.value)}
                  disabled={isLogged}
                  style={{
                    ...ci(),
                    background: isLogged ? "#f5f5f3" : "#fff",
                  }}
                />
                <input
                  type="number"
                  inputMode="numeric"
                  value={s.reps}
                  onChange={(e) => onUpdate(i, "reps", e.target.value)}
                  disabled={isLogged}
                  style={{
                    ...ci(),
                    background: isLogged ? "#f5f5f3" : "#fff",
                  }}
                />
                <input
                  type="number"
                  inputMode="decimal"
                  placeholder="—"
                  value={s.rpe}
                  onChange={(e) => onUpdate(i, "rpe", e.target.value)}
                  onBlur={() => onRpeCommit(i)}
                  disabled={isLogged}
                  min={1}
                  max={10}
                  step={0.5}
                  style={{
                    ...ci(),
                    background: isLogged ? "#f5f5f3" : "#fff",
                    color: isLogged ? rc : "#111",
                    fontWeight: isLogged ? 700 : 400,
                  }}
                />
                {isLogged && (
                  /*#__PURE__*/ <button
                    onClick={() => onDelete(i)}
                    style={{
                      fontSize: 11,
                      color: "#ccc",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: 0,
                      textAlign: "center",
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <button
          onClick={() => onUpdate("_add", "_add", "_add")}
          style={{
            width: "100%",
            padding: "6px 0",
            marginTop: 4,
            background: "none",
            border: "0.5px dashed #ddd",
            borderRadius: 6,
            fontSize: 12,
            color: "#aaa",
            cursor: "pointer",
          }}
        >
          + add set
        </button>
      </div>
        </>
      )}
    </div>
  );
}
// Encapsulates one movement's chip/ramp/logging state (target picker +
// per-set logging). Used by MovementRow directly, and twice over — once
// per movement — by SupersetRow, so a linked pair still each "keeps its
// own sets, weight, chips, and note" (see CHANGES.md Phase 3) while
// sharing one card visually.
function useMovementPicker(mov, history, position, total, onChange) {
  // One note per exercise (not per set) — see CHANGES.md Phase 4.
  const [exerciseNote, setExerciseNote] = useState(mov._exerciseNote || "");
  useEffect(() => {
    mov._exerciseNote = exerciseNote;
    if (onChange) onChange();
  }, [exerciseNote]);

  // Skip (see CHANGES.md Aug 10 2026, Phase 4) — distinguishes a deliberate
  // skip (machine in use, time, pain, other) from a movement that's simply
  // untouched, so analysis (and the coach handoff) can tell the two apart.
  // Reversible within the session: tapping "un-skip" just clears both.
  const [skipped, setSkipped] = useState(!!mov._skipped);
  const [skipReason, setSkipReason] = useState(mov._skipReason || "");
  useEffect(() => {
    mov._skipped = skipped;
    mov._skipReason = skipped ? skipReason : "";
    if (onChange) onChange();
  }, [skipped, skipReason]);
  const handleSkip = (reason) => {
    setSkipReason(reason);
    setSkipped(true);
  };
  const handleUnskip = () => {
    setSkipped(false);
    setSkipReason("");
  };

  // Unavailable weight fallback (see CHANGES.md Aug 19 2026, Phase 5): "15s
  // not available and didnt want to push 20s" / "45s not available" / "20s
  // not available" — four notes in ten days recording a wanted weight not
  // being on the rack. `substituted` persists so a lighter session forced
  // by rack availability is distinguishable from a deliberate deload in
  // later analysis (see suggestChip/deriveCurrentWeight, Phase 7).
  const [substituted, setSubstituted] = useState(!!mov._substituted);
  useEffect(() => {
    mov._substituted = substituted;
    if (onChange) onChange();
  }, [substituted]);

  // Deliberate light day (Dec 6 2026). Set session-wide rather than per
  // movement — see SessionScreen's applyLightDay — so there is no setter
  // here; the flag rides the same mutate-then-onChange sync as the four
  // fields above so draft/resume/finish carry it without new plumbing.
  // `substituted` means the rack forced a lighter session; `deload` means the
  // owner chose one. Both are excluded from the baseline, for different
  // reasons, and the record keeps them apart.
  const [deload] = useState(!!mov._deload);
  useEffect(() => {
    mov._deload = deload;
    if (onChange) onChange();
  }, [deload]);

  // Target picker (see CHANGES.md Aug 10 2026, Phase 2). `suggested` is a
  // pure function of history + this movement's position in today's session
  // (positional downgrade — a movement run late is not a valid place to
  // attempt a weight increase), recomputed fresh each render since it's
  // cheap and history/position don't change mid-session.
  const suggested = movementSuggestion(history, mov, position, total);
  const [chipChoice, setChipChoice] = useState(mov._chipChoice || null);
  const [targetWeight, setTargetWeight] = useState(mov._targetWeight || null);

  // No chip tapped yet (fresh session, no draft) -> no planned sets; the
  // chip picker renders instead of the set-rows grid until one is chosen.
  // Shape depends on the authored set count and on superset membership (see
  // buildRamp — superset members run all sets at target). Queue position no
  // longer feeds it at all; position still drives applyPositionalDowngrade
  // below. supersetId is read straight off the movement, so linking or
  // unlinking mid-session is picked up by the regeneration effect further
  // down without threading another prop through.
  const isSuperset = !!mov.supersetId;
  // Rep ladder (CHANGES-2026-12-15, Phase 1). Null for any movement with load
  // still available, in which case every line below behaves exactly as before.
  // The derived stage is the prescription; `ladderStage` holds a stage the
  // owner has deviated to with the up/down chips, and rides the same
  // mutate-then-onChange sync as every other picker field.
  const ladder = ladderFor(history, mov);
  const [ladderStage, setLadderStage] = useState(
    mov._ladderStage != null ? mov._ladderStage : null,
  );
  useEffect(() => {
    mov._ladderStage = ladderStage;
    mov._ceiling = ladder ? ladder.ceiling : undefined;
    if (onChange) onChange();
  }, [ladderStage]);
  const ladderAt = (stage, weight) => {
    if (!ladder) return null;
    // Backing off the weight leaves the ladder for the session: the stage's
    // whole meaning is "this many sets of this many reps AT the ceiling".
    if (weight != null && weight !== ladder.weight) return null;
    if (stage == null) return null;
    return { ...ladder, shape: ladderStageShape(stage) };
  };
  const rampOpts = (stage, weight) => ({
    setCount: setCountFor(mov),
    isSuperset,
    ladder: ladderAt(stage !== undefined ? stage : ladderStage, weight),
  });
  const [plannedSets, setPlannedSets] = useState(() => {
    if (mov._targetWeight == null) return [];
    const planned = buildRamp(
      mov,
      mov._targetWeight,
      rampOpts(mov._ladderStage, mov._targetWeight),
    );
    const prior = mov._loggedSets || [];
    if (prior.length === 0) return planned.map((s) => ({ ...s, logged: false }));
    // Restore logged state from prior sets (draft resume)
    return planned.map((s, i) => {
      const match = prior[i];
      if (!match) return { ...s, logged: false };
      return {
        ...s,
        weight: match.weight || s.weight,
        reps: match.reps || s.reps,
        rpe: match.rpe || s.rpe,
        note: match.note || s.note || "",
        logged: true,
      };
    });
  });

  // Sync logged sets back to parent setsRef via effect on close
  // Parent reads plannedSets.filter(logged) via ref
  const loggedSets = plannedSets.filter((s) => s.logged);
  const done = loggedSets.length > 0;

  // Expose logged sets to parent via the sets array reference
  useEffect(() => {
    // parent passes sets[] by ref — update it
    mov._loggedSets = loggedSets.map((s, i) => ({
      set: i + 1,
      weight: s.weight,
      reps: s.reps,
      rpe: s.rpe,
      note: s.note || "",
    }));
    // Notify parent so it re-renders (warning calc + draft autosave depend on this)
    if (onChange) onChange();
  }, [plannedSets]);

  // Chips stay tappable for as long as the movement is open. Freely
  // switchable while no set has been logged; once any set carries logged
  // data, switching requires an explicit confirm — the ramp regenerates
  // around the new target, but logged sets are kept, not discarded.
  const applyTarget = (choice, newWeight, stage) => {
    const ramp = buildRamp(mov, newWeight, rampOpts(stage, newWeight));
    const prior = plannedSets.filter((s) => s.logged);
    const merged = ramp.map((s, i) => {
      const match = prior[i];
      if (!match) return { ...s, logged: false };
      return {
        ...s,
        weight: match.weight,
        reps: match.reps,
        rpe: match.rpe,
        note: match.note || "",
        logged: true,
      };
    });
    mov._chipChoice = choice;
    mov._targetWeight = newWeight;
    mov._suggested = suggested;
    setChipChoice(choice);
    setTargetWeight(newWeight);
    if (stage !== undefined) setLadderStage(stage);
    setPlannedSets(merged);
    if (onChange) onChange();
  };
  const handleChipTap = (choice) => {
    if (choice === chipChoice) return;
    // At a ceiling the weight is fixed and the chips step the REP stage
    // instead; everything downstream (confirm, ramp regeneration, logged-set
    // preservation, persistence) is the same code path.
    if (ladder) {
      const steppingOffTheBottom = choice === "down" && !ladder.canStepDown;
      if (done) {
        const ok = window.confirm(
          steppingOffTheBottom
            ? "Dropping the weight regenerates today's sets. Logged sets are kept, not discarded. Continue?"
            : "Changing the rep target regenerates today's sets. Logged sets are kept, not discarded. Continue?",
        );
        if (!ok) return;
      }
      if (steppingOffTheBottom) {
        applyTarget(choice, ladder.weightBelow, null);
        return;
      }
      applyTarget(choice, ladder.weight, ladder.stageFor(choice).stage);
      return;
    }
    const hold = deriveCurrentWeight(history, mov);
    const newWeight =
      choice === "hold"
        ? hold
        : choice === "up"
          ? stepWeight(mov, hold, 1)
          : stepTarget(mov, hold, -1);
    if (done) {
      const ok = window.confirm(
        "Changing the target weight regenerates today's ramp. Logged sets are kept, not discarded. Continue?",
      );
      if (!ok) return;
    }
    applyTarget(choice, newWeight);
  };
  // Used by SupersetRow's shared-weight picker (see CHANGES.md Aug 19 2026,
  // Phase 3a) to drive both movements in a free-weight pair to the same
  // literal weight from one tap. `skipConfirm` lets the caller show a single
  // confirm covering both movements instead of one per movement.
  const handleSetWeight = (choice, weight, skipConfirm) => {
    if (done && !skipConfirm) {
      const ok = window.confirm(
        "Changing the target weight regenerates today's ramp. Logged sets are kept, not discarded. Continue?",
      );
      if (!ok) return;
    }
    applyTarget(choice, weight);
  };

  // Linking or unlinking a movement mid-session changes its ramp shape, since
  // superset members drop the established-weight set — so the ramp
  // regenerates, silently before any set is logged and behind the usual
  // confirm once sets exist. Cancelling keeps the existing ramp; the pairing
  // still changes, only the shape is left alone.
  //
  // REORDERING no longer regenerates anything: position stopped feeding the
  // shape with the two-weight ramp, so moving a movement leaves its sets
  // untouched. The ref seeds itself on the first render so a freshly-mounted
  // movement never regenerates just for existing.
  const rampShapeKeyRef = useRef(null);
  useEffect(() => {
    const key = isSuperset ? "1" : "0";
    if (rampShapeKeyRef.current === null) {
      rampShapeKeyRef.current = key;
      return;
    }
    if (rampShapeKeyRef.current === key) return;
    rampShapeKeyRef.current = key;
    if (targetWeight == null) return;
    if (done) {
      const ok = window.confirm(
        "Linking changes this movement's set pattern. Logged sets are kept, not discarded. Regenerate?",
      );
      if (!ok) return;
    }
    applyTarget(chipChoice, targetWeight);
  }, [isSuperset]);

  // Auto-log (see CHANGES.md Aug 19 2026, Phase 4 — "selecting an RPE
  // should log the set... as soon as an RPE is set, the log action
  // executes and the button is replaced with an x"): fires on the RPE
  // field's blur, not its onChange, so a multi-keystroke decimal entry
  // (e.g. "7.5") doesn't get locked out mid-type by the row disabling
  // itself after the first keystroke. A set with no RPE entered never
  // auto-logs. The x (handleDelete) is the only way back to uncommitted —
  // it already clears both `logged` and `rpe`.
  const handleRpeCommit = (idx) => {
    setPlannedSets((prev) =>
      prev.map((s, i) =>
        i === idx && !s.logged && s.rpe !== "" && s.rpe != null
          ? { ...s, logged: true }
          : s,
      ),
    );
  };
  // Shifts the whole generated ramp to the nearest available step down, in
  // one tap, without hand-editing every set row — see CHANGES.md Aug 19
  // 2026, Phase 5. Only meaningful once a ramp exists (a chip has already
  // been tapped); re-tappable if the next weight down turns out to be
  // unavailable too. Keeps whatever chip choice was already made — it's a
  // rack-availability correction on top of the chosen target, not a new
  // target decision.
  const handleUnavailable = () => {
    if (targetWeight == null) return;
    // stepWeight, NOT stepTarget. "Unavailable" is the owner saying the rack
    // does not have the weight, which is the one case a floor must not block —
    // clamping here would leave them with a button that does nothing. It is
    // recorded as `substituted` and excluded from the baseline, so it cannot
    // retroactively lower anything either.
    const lower = stepWeight(mov, targetWeight, -1);
    applyTarget(chipChoice, lower);
    setSubstituted(true);
  };
  const handleUpdate = (idx, field, val) => {
    if (idx === "_add") {
      // append a new working set pre-filled with the target weight
      setPlannedSets((prev) => {
        const working = prev.filter((s) => s.type === "W");
        const lastWeight = working.length
          ? working[working.length - 1].weight
          : targetWeight;
        return [
          ...prev,
          {
            weight: String(lastWeight),
            reps: String(
              ladder && ladderStage != null
                ? ladderStageShape(ladderStage).reps
                : mov.reps,
            ),
            rpe: "",
            note: "",
            type: "W",
            logged: false,
          },
        ];
      });
      return;
    }
    setPlannedSets((prev) =>
      prev.map((s, i) =>
        i === idx
          ? {
              ...s,
              [field]: val,
            }
          : s,
      ),
    );
  };
  const handleDelete = (idx) => {
    setPlannedSets((prev) =>
      prev.map((s, i) =>
        i === idx
          ? {
              ...s,
              logged: false,
              rpe: "",
            }
          : s,
      ),
    );
  };

  return {
    exerciseNote,
    setExerciseNote,
    suggested,
    chipChoice,
    targetWeight,
    plannedSets,
    loggedSets,
    done,
    handleChipTap,
    handleRpeCommit,
    handleUpdate,
    handleDelete,
    skipped,
    skipReason,
    handleSkip,
    handleUnskip,
    handleSetWeight,
    substituted,
    deload,
    handleUnavailable,
    ladder,
    ladderStage,
  };
}
function MovementRow({
  mov,
  sessionColor,
  history,
  sessionType,
  position,
  total,
  onChange,
  swapCandidates,
  onSwap,
}) {
  const [open, setOpen] = useState(false);
  const [showSkipPicker, setShowSkipPicker] = useState(false);
  const {
    exerciseNote,
    setExerciseNote,
    suggested,
    chipChoice,
    plannedSets,
    loggedSets,
    done,
    handleChipTap,
    handleRpeCommit,
    handleUpdate,
    handleDelete,
    skipped,
    skipReason,
    handleSkip,
    handleUnskip,
    substituted,
    deload,
    handleUnavailable,
  } = useMovementPicker(mov, history, position, total, onChange);
  // The face of a collapsed card used to print BLOCK.current, a hand-authored
  // string that goes stale between coach updates — the exact staleness the
  // target picker was built to kill. On Dec 6 2026 Seated Row's card read
  // "135 lb" while its own chips offered 150 / 165 / 180. Show the weight this
  // movement is actually going to be worked at: the chosen target once a chip
  // has been tapped, otherwise the derived baseline. `current` survives only
  // as what it is meant to be — the fallback for a movement with no history.
  const faceOutlook = movementOutlook(history, mov, { call: suggested });
  const collapsedWeight = faceOutlook
    ? `${mov._targetWeight || faceOutlook.hold} ${faceOutlook.unit}`
    : mov.current;

  if (skipped) {
    // Skipped movements render collapsed with the reason visible — no
    // expand/log UI while skipped. Reversible: "un-skip" just clears it.
    return (
      /*#__PURE__*/ <div
        style={{
          border: "0.5px solid #e5e5e3",
          borderRadius: 10,
          marginBottom: 8,
          padding: "11px 12px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "#f9f9f8",
        }}
      >
        <div>
          <span
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: "#999",
              textDecoration: "line-through",
            }}
          >
            {mov.name}
          </span>
          <span
            style={{
              fontSize: 11,
              color: "#aaa",
              marginLeft: 8,
            }}
          >
            skipped — {skipReason}
          </span>
        </div>
        <button
          onClick={handleUnskip}
          style={{
            fontSize: 11,
            color: "#aaa",
            background: "none",
            border: "none",
            textDecoration: "underline",
            cursor: "pointer",
            padding: 0,
          }}
        >
          un-skip
        </button>
      </div>
    );
  }

  return (
    /*#__PURE__*/ <div
      style={{
        border: "0.5px solid #e5e5e3",
        borderRadius: 10,
        marginBottom: 8,
        overflow: "hidden",
      }}
    >
      <div
        onClick={() => setOpen((o) => !o)}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          padding: "11px 12px",
          cursor: "pointer",
          background: "#fff",
          userSelect: "none",
        }}
      >
        <div
          style={{
            flex: 1,
          }}
        >
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: "#111",
            }}
          >
            {mov.name}
          </div>
          <div
            style={{
              fontSize: 11,
              color: "#999",
              marginTop: 2,
            }}
          >
            {collapsedWeight}
          </div>
          {done && (
            /*#__PURE__*/ <div
              style={{
                fontSize: 11,
                color: "#666",
                marginTop: 3,
              }}
            >
              {loggedSets.length}/{plannedSets.length} sets logged
              {substituted ? " · substituted" : ""}
              {deload ? " · light day" : ""}
            </div>
          )}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexShrink: 0,
          }}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowSkipPicker((v) => !v);
              if (!open) setOpen(true);
            }}
            style={{
              fontSize: 11,
              color: "#bbb",
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: 0,
            }}
          >
            skip
          </button>
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: "50%",
              border: done ? "none" : "1.5px solid #ddd",
              background: done ? sessionColor : "transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              color: "#fff",
              fontWeight: 700,
            }}
          >
            {done
              ? loggedSets.length === plannedSets.length
                ? "✓"
                : loggedSets.length
              : ""}
          </div>
          <span
            style={{
              fontSize: 11,
              color: "#bbb",
              transform: open ? "rotate(180deg)" : "none",
              display: "inline-block",
              transition: "transform .15s",
            }}
          >
            ▼
          </span>
        </div>
      </div>
      {open && showSkipPicker && (
        /*#__PURE__*/ <>
          {/* Substitution before abandonment, the same shape the cardio
              finisher has used since Sep 8 2026 — alternates first, one tap
              each, ABOVE the skip reasons. A skipped movement is lost volume;
              a swapped one is not. Only offered before anything is logged,
              since a swap replaces the movement outright. */}
          {!done && swapCandidates && swapCandidates.length > 0 && (
            /*#__PURE__*/ <div
              style={{
                padding: "10px 12px 0",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  color: "#999",
                  marginBottom: 4,
                }}
              >
                Equipment taken? Swap instead of skipping:
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 6,
                  marginBottom: 8,
                }}
              >
                {swapCandidates.slice(0, 4).map((alt) => (
                  /*#__PURE__*/ <button
                    key={alt.name}
                    onClick={() => {
                      setShowSkipPicker(false);
                      onSwap(alt);
                    }}
                    style={{
                      padding: "6px 10px",
                      border: "0.5px solid #ddd",
                      borderRadius: 8,
                      background: "#fff",
                      fontSize: 12,
                      color: "#111",
                      cursor: "pointer",
                    }}
                  >
                    {alt.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <SkipPicker
            onSkip={(reason) => {
              handleSkip(reason);
              setShowSkipPicker(false);
            }}
            onCancel={() => setShowSkipPicker(false)}
          />
        </>
      )}
      {open && !showSkipPicker && (
        /*#__PURE__*/ <>
          <SetLogger
            mov={mov}
            sets={plannedSets}
            onRpeCommit={handleRpeCommit}
            onUpdate={handleUpdate}
            onDelete={handleDelete}
            history={history}
            sessionColor={sessionColor}
            sessionType={sessionType}
            chipChoice={chipChoice}
            suggested={suggested}
            onChipTap={handleChipTap}
            substituted={substituted}
            onUnavailable={handleUnavailable}
          />
          <div
            style={{
              padding: "0 10px 10px",
              background: "#f9f9f8",
            }}
          >
            <textarea
              value={exerciseNote}
              onChange={(e) => setExerciseNote(e.target.value)}
              placeholder="note for this exercise..."
              style={{
                width: "100%",
                padding: "6px 8px",
                border: "0.5px solid #ddd",
                borderRadius: 8,
                fontSize: 13,
                color: "#111",
                background: "#fff",
                resize: "none",
                height: 44,
                outline: "none",
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

// Two linked movements rendered as one card with interleaved set rows (see
// CHANGES.md Phase 3). Each movement keeps its own sets/weight/chips/note —
// two independent useMovementPicker instances — only the card is shared.
function SupersetRow({
  movA,
  movB,
  sessionColor,
  history,
  positionA,
  positionB,
  total,
  onChange,
  onUnlink,
  swapCandidatesA,
  swapCandidatesB,
  onSwapA,
  onSwapB,
}) {
  const [open, setOpen] = useState(false);
  const [swapping, setSwapping] = useState(null);
  const pickerA = useMovementPicker(movA, history, positionA, total, onChange);
  const pickerB = useMovementPicker(movB, history, positionB, total, onChange);
  // Shared weight for free-weight supersets (see CHANGES.md Aug 19 2026,
  // Phase 3a): "easier to keep the supersets with the same weight so im not
  // going back and forth to the rack too often" — Calf Raise, Aug 10.
  // Only offered when BOTH movements are dumbbell movements (`steps`, not
  // `increment`) — the same literal dumbbell pair has to work for both
  // exercises, which is meaningless for a machine/cable movement.
  const isFreeWeightPair = !!movA.steps && !!movB.steps;
  const sharedHold = deriveCurrentWeight(history, movA);
  // A floor on either member blocks the shared step down — the whole point of
  // the shared row is that both movements take the same literal weight. No
  // floored movement sits in an adjacent dumbbell pair today, so this is
  // latent; it is here so the shared row cannot become the one place a
  // retired weight is still offered.
  const sharedCanDown =
    canStepDownFrom(movA, sharedHold) && canStepDownFrom(movB, sharedHold);
  const sharedChoices = sharedCanDown
    ? ["down", "hold", "up"]
    : ["hold", "up"];
  // ...but only linked BY DEFAULT when the two movements actually train at
  // comparable loads (Oct 12 2026 notes review).
  //
  // Sharing was switched on for any dumbbell pair, baselined on the first
  // movement alone. The owner links DB Row (50) with Reverse Fly (15), so
  // Reverse Fly got a target of 50 lb/hand on Oct 5 and 45 on Oct 10 — more
  // than three times its working weight. The target was ignored and 15 logged
  // both times; the Oct 10 note reads "update weights for reverse flys".
  //
  // Avoiding a rack trip is only worth anything when one pair of bells can
  // plausibly serve both exercises, so the default now asks whether it can:
  // the two derived baselines must sit within SHARED_WEIGHT_MAX_STEPS of each
  // other on the shared rack. A far-apart pair starts with independent
  // pickers and the "link weights" affordance is still right there — this
  // changes the default, not what is possible.
  const sharedCloseEnough = isFreeWeightPair
    && stepDistance(movA, sharedHold, deriveCurrentWeight(history, movB)) <= SHARED_WEIGHT_MAX_STEPS;
  const [weightsLinked, setWeightsLinked] = useState(sharedCloseEnough);
  const sharedChipValues = {
    down: stepTarget(movA, sharedHold, -1),
    hold: sharedHold,
    up: stepWeight(movA, sharedHold, 1),
  };
  const handleSharedChipTap = (choice) => {
    if (choice === pickerA.chipChoice && choice === pickerB.chipChoice) return;
    const weight = sharedChipValues[choice];
    if (pickerA.done || pickerB.done) {
      const ok = window.confirm(
        "Changing the shared target weight regenerates today's ramp for both movements. Logged sets are kept, not discarded. Continue?",
      );
      if (!ok) return;
    }
    pickerA.handleSetWeight(choice, weight, true);
    pickerB.handleSetWeight(choice, weight, true);
  };
  const doneCount =
    (pickerA.loggedSets.length > 0 ? 1 : 0) +
    (pickerB.loggedSets.length > 0 ? 1 : 0);
  const rowInput = (picker, idx, field, extra) => (
    /*#__PURE__*/ <input
      type="number"
      inputMode={field === "reps" ? "numeric" : "decimal"}
      value={picker.plannedSets[idx][field]}
      onChange={(e) => picker.handleUpdate(idx, field, e.target.value)}
      onBlur={field === "rpe" ? () => picker.handleRpeCommit(idx) : undefined}
      disabled={picker.plannedSets[idx].logged}
      style={{
        ...ci(),
        background: picker.plannedSets[idx].logged ? "#f5f5f3" : "#fff",
        ...extra,
      }}
    />
  );
  const movementSetRow = (picker, mov, idx) => {
    if (idx >= picker.plannedSets.length) {
      return (
        /*#__PURE__*/ <div
          key={mov.name}
          style={{
            gridColumn: "1 / -1",
          }}
        />
      );
    }
    const s = picker.plannedSets[idx];
    const isLogged = !!s.logged;
    const rc = rpeColor(s.rpe);
    return (
      /*#__PURE__*/ <div
        key={mov.name}
        style={{
          display: "grid",
          gridTemplateColumns: "60px 1fr 1fr 1fr 40px",
          gap: 4,
          alignItems: "center",
          marginBottom: 3,
        }}
      >
        <div
          title={mov.name + " (" + weightLabelFor(mov) + ")"}
          style={{
            fontSize: 10,
            color: "#999",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {mov.name}
        </div>
        {rowInput(picker, idx, "weight")}
        {rowInput(picker, idx, "reps")}
        {rowInput(picker, idx, "rpe", {
          color: isLogged ? rc : "#111",
          fontWeight: isLogged ? 700 : 400,
        })}
        {isLogged && (
          /*#__PURE__*/ <button
            onClick={() => picker.handleDelete(idx)}
            style={{
              fontSize: 11,
              color: "#ccc",
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: 0,
            }}
          >
            ✕
          </button>
        )}
      </div>
    );
  };
  const maxSets = Math.max(
    pickerA.plannedSets.length,
    pickerB.plannedSets.length,
  );
  return (
    /*#__PURE__*/ <div
      style={{
        border: "0.5px solid #185FA5",
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      <div
        onClick={() => setOpen((o) => !o)}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "11px 12px",
          cursor: "pointer",
          background: "#EEF5FC",
          userSelect: "none",
        }}
      >
        <div
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: "#185FA5",
          }}
        >
          SUPERSET · {movA.name} + {movB.name}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          {doneCount > 0 && (
            /*#__PURE__*/ <span
              style={{
                fontSize: 11,
                color: "#185FA5",
                fontWeight: 600,
              }}
            >
              {doneCount}/2
            </span>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onUnlink();
            }}
            style={{
              fontSize: 11,
              color: "#185FA5",
              background: "none",
              border: "none",
              textDecoration: "underline",
              cursor: "pointer",
              padding: 0,
            }}
          >
            unlink
          </button>
        </div>
      </div>
      {open && (
        /*#__PURE__*/ <div
          style={{
            padding: "8px 12px 10px",
            background: "#fff",
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: "#888",
              marginBottom: 8,
            }}
          >
            Rest: none between · 60s after pair
          </div>
          {isFreeWeightPair &&
          weightsLinked &&
          (pickerA.plannedSets.length === 0 || pickerB.plannedSets.length === 0) ? (
            /*#__PURE__*/ <div
              style={{
                marginBottom: 8,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 4,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#111",
                  }}
                >
                  {movA.name} + {movB.name} (shared weight)
                </div>
                <button
                  onClick={() => setWeightsLinked(false)}
                  style={{
                    fontSize: 11,
                    color: "#185FA5",
                    background: "none",
                    border: "none",
                    textDecoration: "underline",
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  unlink weights
                </button>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                }}
              >
                {sharedChoices.map((choice) => (
                  /*#__PURE__*/ <button
                    key={choice}
                    onClick={() => handleSharedChipTap(choice)}
                    style={{
                      flex: 1,
                      padding: "10px 0",
                      border:
                        pickerA.chipChoice === choice
                          ? "0.5px solid #111"
                          : "0.5px solid #ddd",
                      borderRadius: 10,
                      background: pickerA.chipChoice === choice ? "#111" : "#fff",
                      color: pickerA.chipChoice === choice ? "#fff" : "#111",
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {sharedChipValues[choice]}
                    {pickerA.suggested === choice || pickerB.suggested === choice
                      ? " ★"
                      : ""}
                  </button>
                ))}
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  marginTop: 4,
                }}
              >
                {sharedChoices.map((choice) => (
                  /*#__PURE__*/ <div
                    key={choice}
                    style={{
                      flex: 1,
                      textAlign: "center",
                      fontSize: 10,
                      color: "#999",
                    }}
                  >
                    {choice}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /*#__PURE__*/ <>
              {pickerA.plannedSets.length === 0 && (
                /*#__PURE__*/ <div
                  style={{
                    marginBottom: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 4,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: "#111",
                      }}
                    >
                      {movA.name}
                    </div>
                    {/* Swap before the target is chosen — the pair's own
                        member is where the real case lives: the thin silver
                        bar for Cable Curl is sometimes in use, and Cable Curl
                        is half of a pre-seeded pair, so a swap offered only
                        on standalone cards would miss it. Swapping one member
                        keeps the pairing; the replacement inherits the slot
                        and the supersetId. Skip is still not offered on a
                        pair (see CLAUDE.md "Supersets"). */}
                    {swapCandidatesA && swapCandidatesA.length > 0 && (
                      /*#__PURE__*/ <button
                        onClick={() =>
                          setSwapping((v) => (v === "A" ? null : "A"))
                        }
                        style={{
                          fontSize: 11,
                          color: "#888",
                          background: "none",
                          border: "none",
                          textDecoration: "underline",
                          textDecorationStyle: "dotted",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        swap
                      </button>
                    )}
                    {isFreeWeightPair && !weightsLinked && (
                      /*#__PURE__*/ <button
                        onClick={() => setWeightsLinked(true)}
                        style={{
                          fontSize: 11,
                          color: "#185FA5",
                          background: "none",
                          border: "none",
                          textDecoration: "underline",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        link weights
                      </button>
                    )}
                  </div>
                  {swapping === "A" && (
                    /*#__PURE__*/ <SwapRow
                      candidates={swapCandidatesA}
                      onPick={(alt) => {
                        setSwapping(null);
                        onSwapA(alt);
                      }}
                    />
                  )}
                  <ChipPicker
                    mov={movA}
                    history={history}
                    chipChoice={pickerA.chipChoice}
                    suggested={pickerA.suggested}
                    onChipTap={pickerA.handleChipTap}
                  />
                </div>
              )}
              {pickerB.plannedSets.length === 0 && (
                /*#__PURE__*/ <div
                  style={{
                    marginBottom: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 4,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: "#111",
                      }}
                    >
                      {movB.name}
                    </div>
                    {swapCandidatesB && swapCandidatesB.length > 0 && (
                      /*#__PURE__*/ <button
                        onClick={() =>
                          setSwapping((v) => (v === "B" ? null : "B"))
                        }
                        style={{
                          fontSize: 11,
                          color: "#888",
                          background: "none",
                          border: "none",
                          textDecoration: "underline",
                          textDecorationStyle: "dotted",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        swap
                      </button>
                    )}
                  </div>
                  {swapping === "B" && (
                    /*#__PURE__*/ <SwapRow
                      candidates={swapCandidatesB}
                      onPick={(alt) => {
                        setSwapping(null);
                        onSwapB(alt);
                      }}
                    />
                  )}
                  <ChipPicker
                    mov={movB}
                    history={history}
                    chipChoice={pickerB.chipChoice}
                    suggested={pickerB.suggested}
                    onChipTap={pickerB.handleChipTap}
                  />
                </div>
              )}
            </>
          )}
          {pickerA.plannedSets.length > 0 && pickerB.plannedSets.length > 0 && (
            /*#__PURE__*/ <div>
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  marginBottom: 4,
                }}
              >
                {[
                  { mov: movA, picker: pickerA },
                  { mov: movB, picker: pickerB },
                ].map(({ mov, picker }) => (
                  /*#__PURE__*/ <button
                    key={mov.name}
                    onClick={picker.handleUnavailable}
                    style={{
                      fontSize: 10,
                      color: picker.substituted ? "#b8860b" : "#aaa",
                      fontWeight: picker.substituted ? 600 : 400,
                      background: "none",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      textDecoration: "underline",
                      textDecorationStyle: "dotted",
                    }}
                  >
                    {mov.name}
                    {picker.substituted ? " substituted" : " unavailable"}
                  </button>
                ))}
              </div>
              {/* Column header — SupersetRow had none, and the weight column
                  needs a unit now that dumbbell weights are labelled per hand
                  (CHANGES.md Sep 8 2026, Phase 4 item 3). A mixed pair can
                  disagree on the unit, so the header stays plain "lb" there
                  and the per-hand note below names the movement it applies
                  to. */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "60px 1fr 1fr 1fr 40px",
                  gap: 4,
                  padding: "0 0 2px",
                  alignItems: "center",
                }}
              >
                {[
                  "",
                  weightLabelFor(movA) === weightLabelFor(movB)
                    ? weightLabelFor(movA)
                    : "lb",
                  "reps",
                  "RPE",
                  "",
                ].map((h, i) => (
                  /*#__PURE__*/ <div
                    key={i}
                    style={{
                      fontSize: 10,
                      color: "#bbb",
                      textAlign: "center",
                      fontWeight: 600,
                    }}
                  >
                    {h}
                  </div>
                ))}
              </div>
              {weightLabelFor(movA) !== weightLabelFor(movB) && (
                /*#__PURE__*/ <div
                  style={{
                    fontSize: 10,
                    color: "#bbb",
                    marginBottom: 4,
                  }}
                >
                  {movA.name} in {weightLabelFor(movA)} · {movB.name} in{" "}
                  {weightLabelFor(movB)}
                </div>
              )}
              {Array.from({ length: maxSets }).map((_, i) => (
                /*#__PURE__*/ <div
                  key={i}
                  style={{
                    marginBottom: 6,
                  }}
                >
                  <div
                    style={{
                      fontSize: 10,
                      color: "#bbb",
                      fontWeight: 600,
                      marginBottom: 2,
                    }}
                  >
                    Set {i + 1}
                  </div>
                  {movementSetRow(pickerA, movA, i)}
                  {movementSetRow(pickerB, movB, i)}
                </div>
              ))}
              <button
                onClick={() => {
                  pickerA.handleUpdate("_add", "_add", "_add");
                  pickerB.handleUpdate("_add", "_add", "_add");
                }}
                style={{
                  width: "100%",
                  padding: "6px 0",
                  marginTop: 2,
                  background: "none",
                  border: "0.5px dashed #ddd",
                  borderRadius: 6,
                  fontSize: 12,
                  color: "#aaa",
                  cursor: "pointer",
                }}
              >
                + add round
              </button>
            </div>
          )}
          <div
            style={{
              marginTop: 6,
            }}
          >
            <textarea
              value={pickerA.exerciseNote}
              onChange={(e) => pickerA.setExerciseNote(e.target.value)}
              placeholder={`note for ${movA.name}...`}
              style={{
                width: "100%",
                padding: "6px 8px",
                border: "0.5px solid #ddd",
                borderRadius: 8,
                fontSize: 13,
                color: "#111",
                background: "#f9f9f8",
                resize: "none",
                height: 36,
                outline: "none",
                marginBottom: 6,
              }}
            />
            <textarea
              value={pickerB.exerciseNote}
              onChange={(e) => pickerB.setExerciseNote(e.target.value)}
              placeholder={`note for ${movB.name}...`}
              style={{
                width: "100%",
                padding: "6px 8px",
                border: "0.5px solid #ddd",
                borderRadius: 8,
                fontSize: 13,
                color: "#111",
                background: "#f9f9f8",
                resize: "none",
                height: 36,
                outline: "none",
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Session timer ────────────────────────────────────────────────────────────
// "would be helpful to automatically start a timer when a session is selected
// — would need pause and resume functionality and a record of the total
// workout time — this would be for the full session" (Cable Curl note, Aug
// 26; CHANGES.md Sep 8 2026, Phase 5).
//
// Shape: accumulated milliseconds per PHASE plus, while running, the wall
// clock the current stretch started at. Storing a start timestamp rather than
// a running counter is what makes the timer survive app backgrounding and
// reload — iOS freezes timers in a backgrounded PWA, so a tick-based counter
// would silently under-count a session the owner walked away from. On resume
// the elapsed time is recomputed from the clock, not replayed.
//
// Two phases because the budget has two parts: 45 minutes of lifting, then a
// separate ~15-minute cardio finisher that is NOT inside the lifting budget.
// Tracking them separately is what makes the 45/15 split visible instead of a
// single 60-minute total.
const LIFTING_TARGET_MIN = 45;
const CARDIO_TARGET_MIN = 15;
const EMPTY_TIMER = {
  // "lifting" while the clock is measuring; "cardio" once the lifting block is
  // closed. The clock does NOT run during the cardio phase — see
  // timerCardioStarted.
  phase: "lifting",
  liftingMs: 0,
  running: false,
  startedAt: null,
  // Cardio reminder bookkeeping (CHANGES-2026-09-13, Phase 3). Lives on the
  // timer so it rides the existing draft persistence — a reminder dismissed
  // before the app was backgrounded stays dismissed when it comes back.
  remindersDismissed: 0,
  lastReminderMin: 0,
};
function startedTimer(now) {
  return { ...EMPTY_TIMER, running: true, startedAt: now != null ? now : Date.now() };
}
// Milliseconds banked in each phase, including the stretch currently running.
function timerElapsed(timer, now) {
  const t = timer || EMPTY_TIMER;
  const at = now != null ? now : Date.now();
  const live = t.running && t.startedAt ? Math.max(at - t.startedAt, 0) : 0;
  return { liftingMs: t.liftingMs + live };
}
// Bank the running stretch into its phase and stop the clock. Every
// transition (pause, phase switch, finish) goes through this so a running
// stretch can never be dropped or double-counted.
function timerBanked(timer, now) {
  const t = timer || EMPTY_TIMER;
  const e = timerElapsed(t, now);
  return { ...t, liftingMs: e.liftingMs, running: false, startedAt: null };
}
function timerPaused(timer, now) {
  return timerBanked(timer, now);
}
function timerResumed(timer, now) {
  const t = timer || EMPTY_TIMER;
  if (t.running) return t;
  return { ...t, running: true, startedAt: now != null ? now : Date.now() };
}
// Close the lifting block and STOP the clock. The cardio block is not timed:
// its minutes come from what the owner enters in the cardio finisher, which is
// the number they actually did.
//
// The clock used to keep running through cardio, and because it counts wall
// time (deliberately, so a backgrounded session isn't under-counted) a session
// finished later banked all of it as cardio. The Sep 13 record went out with
// cardioMin: 3151 — about 52 hours — against an entered duration of 13,
// and that total reached the coach handoff. Nothing bounded the cardio phase
// the way the 45-minute reminder nudges the lifting one.
//
// Total session length is now the lifting clock plus the entered cardio
// minutes. Irreversible within a session by design — the split is a record of
// what happened, not a mode toggle.
function timerCardioStarted(timer, now) {
  const banked = timerBanked(timer, now);
  return { ...banked, phase: "cardio" };
}
// Cardio minutes for the record: the owner's entered duration, not a clock. A
// skipped finisher contributes nothing.
function cardioMinutesFrom(cardio) {
  if (!cardio || cardio.skipped) return 0;
  const n = parseFloat(cardio.duration);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

// The 45-minute cardio reminder (CHANGES-2026-09-13, Phase 3).
//
// > "Instead of automatically switching to cardio, add a reminder at 45 mins
// > that asks me to switch to cardio."
//
// The problem it solves is a measurement one: the owner lifted straight
// through the cardio block on Sep 9, so `liftingMin` recorded 52 when actual
// lifting was ~39 — the stairmaster time was banked as lifting. Nothing
// switches automatically; the prompt only asks.
//
// "If dismissed, do not nag repeatedly — at most one further reminder, well
// later." So: fires at 45 minutes of LIFTING time, and if dismissed, once
// more CARDIO_REMINDER_GAP_MIN later, then never again. Both the count and
// the lifting-minute mark of the last dismissal live on the timer, so this
// survives backgrounding and reload like everything else there.
//
// Derived from elapsed time rather than scheduled, which is what makes
// backgrounding work: an app that comes back at minute 50 finds the reminder
// already due instead of having missed a timer that never fired.
const CARDIO_REMINDER_GAP_MIN = 15;
const MAX_CARDIO_REMINDERS = 2;
function cardioReminderDue(timer, elapsed) {
  const t = timer || EMPTY_TIMER;
  if (t.phase !== "lifting") return false;
  const dismissed = t.remindersDismissed || 0;
  if (dismissed >= MAX_CARDIO_REMINDERS) return false;
  const mins = (elapsed ? elapsed.liftingMs : 0) / 60000;
  if (dismissed === 0) return mins >= LIFTING_TARGET_MIN;
  const since = t.lastReminderMin || LIFTING_TARGET_MIN;
  return mins >= since + CARDIO_REMINDER_GAP_MIN;
}
function timerReminderDismissed(timer, elapsed) {
  const t = timer || EMPTY_TIMER;
  return {
    ...t,
    remindersDismissed: (t.remindersDismissed || 0) + 1,
    lastReminderMin: (elapsed ? elapsed.liftingMs : 0) / 60000,
  };
}
function formatDuration(ms) {
  const total = Math.max(Math.round(ms / 1000), 0);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + String(s).padStart(2, "0");
}
// Minutes, rounded, for the persisted record and the handoff.
function durationMinutes(ms) {
  return Math.max(Math.round(ms / 60000), 0);
}
// Plausibility guard for recorded durations.
//
// Stopping the clock at the cardio transition prevents NEW bad values, but the
// Sep 13 record already carries durationMin: 3197 (about 53 hours) and the log
// is never rewritten — see CLAUDE.md "Scope boundary" and the dedup rule.
// Filtering at read time is safer than mutating history: it is reversible, it
// can't corrupt anything, and it keeps the record honest about what was
// actually stored.
//
// Three hours is well above any real session (the budget is 45 minutes of
// lifting plus a ~15-minute finisher) and well below a timer left running
// overnight, so it separates the two cleanly without needing to be precise.
//
// ANY aggregate over durations — an average, a chart, a trend — must filter
// through isPlausibleDuration first. There are no such aggregates today; this
// is the gate for when there are.
const MAX_PLAUSIBLE_SESSION_MIN = 180;
function isPlausibleDuration(entry) {
  return (
    !!entry &&
    entry.durationMin != null &&
    entry.durationMin > 0 &&
    entry.durationMin <= MAX_PLAUSIBLE_SESSION_MIN
  );
}

// The timing fields a finished record should actually carry, given the clock's
// banked lifting minutes and the minutes entered in the finisher.
//
// Sep 13 2026 stopped the clock at the cardio transition, which bounded the
// CARDIO phase. The lifting phase is still unbounded: "start cardio" and
// "finish" are both owner actions, and the cardio reminder goes quiet after
// MAX_CARDIO_REMINDERS. So a session the owner walks away from without
// pressing either banks wall time indefinitely — Sep 28 2026 went out with
// liftingMin 1404 (23 hours), and Oct 4's note records the other half of the
// same problem: "forgot to stop lifting time. subtract cardio time."
//
// A clock reading past MAX_PLAUSIBLE_SESSION_MIN is not a long session, it is
// a forgotten one, and its real value is unknowable. So the record carries NO
// lifting or total figure rather than a false one — the same choice
// `cardioForRecord` makes for a skipped finisher, and the same reason
// durationMin is omitted when the clock never ran: a record must not claim a
// duration it does not have. The entered cardio minutes are kept, since those
// are typed rather than timed and stay trustworthy.
//
// This is prevention at the write boundary; `isPlausibleDuration` stays as the
// read-side guard for the records already written this way (Sep 28), and for
// any that arrive from a device running an older build.
function sessionTimingFor(liftingMin, cardioMin) {
  const lifting = liftingMin > 0 ? liftingMin : 0;
  const cardio = cardioMin > 0 ? cardioMin : 0;
  if (lifting > MAX_PLAUSIBLE_SESSION_MIN) {
    return {
      durationMin: undefined,
      liftingMin: undefined,
      cardioMin: cardio > 0 ? cardio : undefined,
      overran: true,
    };
  }
  const total = lifting + cardio;
  return {
    durationMin: total > 0 ? total : undefined,
    liftingMin: total > 0 ? lifting : undefined,
    cardioMin: cardio > 0 ? cardio : undefined,
    overran: false,
  };
}

// One line of session duration for display sites that have a record, not a
// live timer. Returns "" when the record predates the timer (Phase 5) — every
// session logged before Sep 8 2026 does — so nothing renders a bare "0 min".
//
// An implausible total renders as a visible OUTLIER rather than as a number:
// presenting 3197 minutes as a duration would be asserting something false.
// The lifting figure rides along when it is itself plausible, since the
// lifting clock is usually the trustworthy half — on Sep 13 it correctly read
// 46 minutes and only the cardio phase ran away.
function formatSessionDuration(entry) {
  if (!entry || entry.durationMin == null) return "";
  if (!isPlausibleDuration(entry)) {
    const lift =
      entry.liftingMin != null && entry.liftingMin <= MAX_PLAUSIBLE_SESSION_MIN
        ? " \u00b7 " + entry.liftingMin + "m lifting logged"
        : "";
    return "\u26a0 timer overran" + lift;
  }
  const parts = [];
  if (entry.liftingMin != null) parts.push(entry.liftingMin + "m lifting");
  if (entry.cardioMin) parts.push(entry.cardioMin + "m cardio");
  if (!parts.length) return entry.durationMin + " min";
  return entry.durationMin + " min (" + parts.join(" + ") + ")";
}

// ── Add movement ─────────────────────────────────────────────────────────────
// "Every movement ever logged must be available as an optional add, not just
// the current defaults" (CHANGES.md Sep 8 2026, Phase 4). Two paths: pick an
// existing library movement, or define a new one. A new definition persists
// (loadCustomMovements/saveCustomMovements) so it's there next session.
const EQUIPMENT_OPTIONS = [
  { label: "Dumbbell pair (per hand)", value: "dumbbell" },
  { label: "Single dumbbell (total weight)", value: "dumbbell-single" },
  { label: "Machine (15 lb plates)", value: "machine" },
  { label: "Cable (5 lb stack)", value: "cable" },
];
function equipmentConfigFor(value) {
  if (value === "machine") return { increment: 15 };
  if (value === "cable") return { increment: 5 };
  // Both dumbbell kinds walk the same rack array; `single` only changes how
  // the weight is labelled (see weightLabelFor).
  if (value === "dumbbell-single") return { steps: DUMBBELL_STEPS, single: true };
  return { steps: DUMBBELL_STEPS };
}
function AddMovementPicker({ sessionType, present, customs, onAdd, onCancel }) {
  const [defining, setDefining] = useState(false);
  const [name, setName] = useState("");
  const [group, setGroup] = useState("");
  const [equipment, setEquipment] = useState("dumbbell");
  const [reps, setReps] = useState("10");
  const library = getMovementLibrary(customs).filter((m) => !present.includes(m.name));
  // Movements belonging to this session type's own muscle groups first —
  // everything else stays listed (the owner decides what belongs where, not
  // the app), just below a divider.
  const typeGroups = (MUSCLE_GROUPS[sessionType] || []).map((g) => g.label);
  const forThisType = library.filter((m) => typeGroups.includes(m._group));
  const others = library.filter((m) => !typeGroups.includes(m._group));
  const groupOptions = typeGroups.concat(["Other"]);
  const submitNew = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const def = {
      name: trimmed,
      current: "",
      reps: parseInt(reps, 10) || 10,
      target: "Defined in-app " + new Date().toLocaleDateString("en-US") + ". No coach target authored.",
      _group: group || groupOptions[0],
      ...equipmentConfigFor(equipment),
    };
    onAdd(def, true);
  };
  const rowBtn = (m) => (
    /*#__PURE__*/ <button
      key={m.name}
      onClick={() => onAdd(m, false)}
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        width: "100%",
        padding: "9px 10px",
        marginBottom: 4,
        background: "#fff",
        border: "0.5px solid #ddd",
        borderRadius: 8,
        fontSize: 13,
        color: "#111",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <span>{m.name}</span>
      <span style={{ fontSize: 10, color: "#bbb", fontWeight: 600 }}>
        {m._group}
        {m._source === "custom" ? " · custom" : ""}
      </span>
    </button>
  );
  return (
    /*#__PURE__*/ <div
      style={{
        border: "0.5px solid #ddd",
        borderRadius: 10,
        padding: 10,
        marginTop: 8,
        background: "#f9f9f8",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 700, color: "#666", textTransform: "uppercase", letterSpacing: "0.08em" }}>
          {defining ? "Define a movement" : "Add a movement"}
        </div>
        <button
          onClick={onCancel}
          style={{ fontSize: 11, color: "#999", background: "none", border: "none", cursor: "pointer" }}
        >
          cancel
        </button>
      </div>
      {defining ? (
        /*#__PURE__*/ <div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="movement name..."
            style={{ width: "100%", padding: "8px 10px", border: "0.5px solid #ddd", borderRadius: 8, fontSize: 16, marginBottom: 6, boxSizing: "border-box" }}
          />
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            style={{ width: "100%", padding: "8px 10px", border: "0.5px solid #ddd", borderRadius: 8, fontSize: 16, marginBottom: 6, background: "#fff", boxSizing: "border-box" }}
          >
            {groupOptions.map((g) => (
              /*#__PURE__*/ <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <select
            value={equipment}
            onChange={(e) => setEquipment(e.target.value)}
            style={{ width: "100%", padding: "8px 10px", border: "0.5px solid #ddd", borderRadius: 8, fontSize: 16, marginBottom: 6, background: "#fff", boxSizing: "border-box" }}
          >
            {EQUIPMENT_OPTIONS.map((o) => (
              /*#__PURE__*/ <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            type="number"
            inputMode="numeric"
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            placeholder="target reps"
            style={{ width: "100%", padding: "8px 10px", border: "0.5px solid #ddd", borderRadius: 8, fontSize: 16, marginBottom: 8, boxSizing: "border-box" }}
          />
          <button
            onClick={submitNew}
            disabled={!name.trim()}
            style={{
              width: "100%",
              padding: "10px 0",
              background: name.trim() ? "#111" : "#e5e5e3",
              color: name.trim() ? "#fff" : "#bbb",
              border: "none",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              cursor: name.trim() ? "pointer" : "default",
            }}
          >
            add to session
          </button>
        </div>
      ) : (
        /*#__PURE__*/ <div>
          {forThisType.map(rowBtn)}
          {others.length > 0 && (
            /*#__PURE__*/ <div style={{ fontSize: 10, color: "#bbb", fontWeight: 600, margin: "8px 0 4px" }}>
              OTHER SESSIONS
            </div>
          )}
          {others.map(rowBtn)}
          {!library.length && (
            /*#__PURE__*/ <div style={{ fontSize: 12, color: "#999", padding: "4px 0 8px" }}>
              Every movement in the library is already in this session.
            </div>
          )}
          <button
            onClick={() => setDefining(true)}
            style={{
              width: "100%",
              padding: "8px 0",
              marginTop: 4,
              background: "none",
              border: "0.5px dashed #ddd",
              borderRadius: 8,
              fontSize: 12,
              color: "#888",
              cursor: "pointer",
            }}
          >
            + define a new movement
          </button>
        </div>
      )}
    </div>
  );
}

// ── Screens ───────────────────────────────────────────────────────────────────
function SessionScreen({ history, setHistory, syncLast, onSynced }) {
  const [active, setActive] = useState(null);
  const [sessionNote, setSessionNote] = useState("");
  const [sessionDate, setSessionDate] = useState(
    () => new Date().toISOString().split("T")[0],
  );
  const [lastFinished, setLastFinished] = useState(null);
  const [autoPushStatus, setAutoPushStatus] = useState(null);
  const [cardio, setCardio] = useState(EMPTY_CARDIO);
  const [copied, setCopied] = useState(false);
  const [groupOrders, setGroupOrders] = useState(null);
  const [sessionMovements, setSessionMovements] = useState([]);
  const [draft, setDraft] = useState(null);
  const [draftChecked, setDraftChecked] = useState(false);
  // Movement library (see AddMovementPicker) — customs are loaded once on
  // mount alongside the group orders and draft.
  const [customMovements, setCustomMovements] = useState([]);
  const [addingMovement, setAddingMovement] = useState(false);
  // Session timer (CHANGES.md Sep 8 2026, Phase 5). `timer` is the persisted
  // shape; `timerNow` exists only to re-render the running clock once a
  // second — the elapsed time itself is always recomputed from wall clock,
  // never accumulated tick by tick.
  // Cardio skip picker visibility (CHANGES.md Sep 8 2026, Phase 7). The skip
  // itself lives on `cardio` so it rides the existing draft/finish plumbing.
  const [cardioSkipping, setCardioSkipping] = useState(false);
  const [timer, setTimer] = useState(EMPTY_TIMER);
  const [timerNow, setTimerNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !timer.running) return;
    const id = setInterval(() => setTimerNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active, timer.running]);
  const [tick, setTick] = useState(0);
  const bumpTick = () => setTick((t) => t + 1);
  // Bumped to remount the movement pickers when something outside them has
  // rewritten their `mov._*` fields — today only the light-day action. Not a
  // general refresh: everything else flows through the pickers themselves.
  const [pickerNonce, setPickerNonce] = useState(0);
  const [restOpen, setRestOpen] = useState(false);
  useEffect(() => {
    const go = loadGroupOrders();
    const dr = loadDraft();
    setGroupOrders(go);
    setCustomMovements(loadCustomMovements());
    if (dr) setDraft(dr);
    setDraftChecked(true);
  }, []);

  // Auto-save draft whenever session movements change OR any set is logged (tick)
  useEffect(() => {
    if (!active) return;
    saveDraft(active, sessionMovements, sessionNote, sessionDate, cardio, timer);
  }, [sessionMovements, sessionNote, active, tick, sessionDate, cardio, timer]);
  const startSession = (type) => {
    BLOCK.sessions[type].movements.forEach((m) => {
      delete m._loggedSets;
    });
    setSessionMovements(buildSessionMovements(type, null));
    setActive(type);
    setAddingMovement(false);
    // "Timer starts automatically when a session is started."
    setTimer(startedTimer());
    setTimerNow(Date.now());
    setLastFinished(null);
    setAutoPushStatus(null);
    setSessionNote("");
    setCardio(EMPTY_CARDIO);
    setCardioSkipping(false);
    setSessionDate(new Date().toISOString().split("T")[0]);
  };
  const resumeDraft = () => {
    if (!draft) return;
    // Rebuild sessionMovements from draft, re-attach block movement data.
    // Order follows draft.movements (preserves any manual reorder from before
    // the app closed), not BLOCK's default order.
    const blockMovs = BLOCK.sessions[draft.type].movements;
    blockMovs.forEach((m) => {
      delete m._loggedSets;
    });
    // Resolve each drafted movement against the WHOLE library, not just this
    // session type's BLOCK list — a draft can contain an optional add or a
    // custom definition (CHANGES.md Sep 8 2026, Phase 4), and a BLOCK-only
    // lookup would silently strip its steps/increment/reps and leave the
    // resumed card with dead chips.
    const customs = loadCustomMovements();
    const restored = draft.movements.map((dm) => {
      const blockMov = blockMovs.find((m) => m.name === dm.name) ||
        movementDefFor(dm.name, customs) || {
          name: dm.name,
          current: "",
          target: "",
        };
      blockMov._loggedSets = dm._loggedSets || [];
      blockMov._exerciseNote = dm.note || "";
      blockMov._targetWeight = dm.targetWeight != null ? dm.targetWeight : null;
      blockMov._chipChoice = dm.chipChoice || null;
      blockMov._suggested = dm.suggested || null;
      blockMov._skipped = dm.skipped || false;
      blockMov._skipReason = dm.skipReason || "";
      blockMov._substituted = dm.substituted || false;
      blockMov._deload = dm.deload || false;
      blockMov._ladderStage = dm.ladderStage != null ? dm.ladderStage : null;
      blockMov._ceiling = dm.ceiling || undefined;
      blockMov._swappedFor = dm.swappedFor || "";
      return {
        ...blockMov,
        _group: dm._group,
        supersetId: dm.supersetId || null,
      };
    });
    setSessionMovements(restored);
    setActive(draft.type);
    // A resumed draft keeps whatever the timer was doing when the app closed:
    // still running (and now counting the time the app was away), or still
    // paused. A draft from before Phase 5 has no timer — start a fresh one
    // rather than pretending to know when that session began.
    setTimer(draft.timer || startedTimer());
    setTimerNow(Date.now());
    setSessionNote(draft.note || "");
    setCardio(draft.cardio || EMPTY_CARDIO);
    setCardioSkipping(false);
    if (draft.sessionDate) setSessionDate(draft.sessionDate);
    setDraft(null);
  };
  const discardDraft = () => {
    setDraft(null);
    clearDraft();
  };
  const moveMovementUp = (idx) => {
    if (idx <= 0) return;
    setSessionMovements((prev) => {
      const a = [...prev];
      [a[idx - 1], a[idx]] = [a[idx], a[idx - 1]];
      return a;
    });
    bumpTick();
  };
  const moveMovementDown = (idx) => {
    setSessionMovements((prev) => {
      if (idx >= prev.length - 1) return prev;
      const a = [...prev];
      [a[idx + 1], a[idx]] = [a[idx], a[idx + 1]];
      return a;
    });
    bumpTick();
  };
  // A linked pair moves as ONE block: the two movements have to stay adjacent
  // or they stop rendering as a combined card at all (see `renderGroups`).
  // Until now a pair could not be moved by any means — the `pair` render
  // branch carried no controls, so repositioning a superset meant unlink,
  // move twice, relink, and the ramps regenerate on each link change. The
  // owner pulls the biceps superset ahead of DB Row + Reverse Fly in 6 of the
  // last 10 pull sessions (Dec 6 2026 review), so this was a routine action
  // with no affordance for it. Implemented as lifting the neighbour over the
  // pair rather than two swaps, so the pair is never transiently split.
  const movePairUp = (idxA) => {
    if (idxA <= 0) return;
    setSessionMovements((prev) => {
      if (idxA <= 0 || idxA + 1 > prev.length - 1) return prev;
      const a = [...prev];
      const [above] = a.splice(idxA - 1, 1);
      a.splice(idxA + 1, 0, above);
      return a;
    });
    bumpTick();
  };
  // Swaps the two members of a pair in place (Dec 20 2026 weekly review).
  // The owner has always run raises before the shoulder press but could not
  // say so in the app -- the arrows move a pair only as a whole -- so every
  // push record logged that pair backwards, and queue position is data here.
  // Offered only before either member has a logged set: the combined card is
  // keyed on the members' order, so a swap remounts both pickers, which seed
  // from the movement exactly as a draft resume does. Before anything is
  // logged there is nothing a remount could misplace.
  const swapPairOrder = (idxA) => {
    setSessionMovements((prev) => {
      if (idxA < 0 || idxA + 1 > prev.length - 1) return prev;
      const a = [...prev];
      if (!a[idxA].supersetId || a[idxA].supersetId !== a[idxA + 1].supersetId)
        return prev;
      [a[idxA], a[idxA + 1]] = [a[idxA + 1], a[idxA]];
      return a;
    });
    bumpTick();
  };
  const movePairDown = (idxA) => {
    setSessionMovements((prev) => {
      if (idxA + 2 > prev.length - 1) return prev;
      const a = [...prev];
      const [below] = a.splice(idxA + 2, 1);
      a.splice(idxA, 0, below);
      return a;
    });
    bumpTick();
  };
  // Adds a library movement (or a freshly defined one) to the end of today's
  // session — CHANGES.md Sep 8 2026, Phase 4. Appended rather than inserted:
  // position drives the ramp shape now (Phase 1), so where a movement lands
  // is a real training decision, left to the owner's reorder controls.
  // The definition is cloned, never referenced — BLOCK/library entries are
  // shared consts and the session mutates _-prefixed fields onto its own copy.
  const addMovement = (def, isNew) => {
    if (isNew) {
      const next = loadCustomMovements()
        .filter((m) => m.name !== def.name)
        .concat([def]);
      saveCustomMovements(next);
      setCustomMovements(next);
    }
    setSessionMovements((prev) => {
      if (prev.some((m) => m.name === def.name)) return prev;
      return prev.concat([
        {
          ...def,
          _group: def._group || groupLabelFor(def.name),
          _loggedSets: [],
          _exerciseNote: "",
          _targetWeight: null,
          _chipChoice: null,
          _suggested: null,
          _skipped: false,
          _skipReason: "",
          _substituted: false,
          _deload: false,
          _swappedFor: "",
          supersetId: null,
        },
      ]);
    });
    setAddingMovement(false);
    bumpTick();
  };
  // Superset linking (see CHANGES.md Phase 3) — an annotation on the
  // existing flat list, not a nested structure. Links this movement with
  // the one immediately below it; unlinking (pre-seeded pairs included)
  // just clears supersetId on both — no logged data is touched either way.
  const linkWithNext = (idx) => {
    setSessionMovements((prev) => {
      if (idx + 1 >= prev.length) return prev;
      const supersetId = "link_" + Date.now();
      const a = prev.slice();
      a[idx] = { ...a[idx], supersetId };
      a[idx + 1] = { ...a[idx + 1], supersetId };
      return a;
    });
    bumpTick();
  };
  // One-tap light day (Dec 6 2026). A lighter session has always been
  // expressible — tap `down` on every movement — but that is six or seven
  // taps plus a decision at each one, so in practice a light day was logged
  // as a normal session with weights hand-edited downward, which reads back
  // as regression.
  //
  // This sets every movement's target one step below its own derived
  // baseline in one tap and marks each `deload`, which keeps the session out
  // of the baseline window (see movementSessionSummaries). So taking a light
  // day costs nothing in future suggestions, which is the point: the app
  // should not punish a deload it was told about in advance.
  //
  // Only offered before the first set is logged — a light day is a decision
  // made walking in, and gating it there means no confirm dialog and no
  // reconciling half a session of logged work against new targets. The
  // pickers hold their chip choice in local state seeded from `mov._*`, so
  // the nonce in their React key remounts them to re-read it; safe precisely
  // because there is nothing logged to lose.
  const applyLightDay = () => {
    if (totalSets > 0) return;
    sessionMovements.forEach((m, i) => {
      if (m._skipped) return;
      const hold = deriveCurrentWeight(history, m);
      if (!(hold > 0)) return;
      const next = stepTarget(m, hold, -1);
      m._suggested = movementSuggestion(history, m, i, sessionMovements.length);
      m._chipChoice = "down";
      m._targetWeight = next;
      m._deload = true;
    });
    setPickerNonce((n) => n + 1);
    bumpTick();
  };
  // Reversible the same way skip is: clears the targets rather than stepping
  // them back up, so every movement returns to its unchosen chip row and the
  // owner picks again from the engine's own suggestion.
  const clearLightDay = () => {
    if (totalSets > 0) return;
    sessionMovements.forEach((m) => {
      m._chipChoice = null;
      m._targetWeight = null;
      m._deload = false;
    });
    setPickerNonce((n) => n + 1);
    bumpTick();
  };
  // Swap a movement for an alternate from the same muscle group, in place
  // (Dec 6 2026). The cardio finisher has offered this ahead of its skip
  // reasons since Sep 8; a strength movement had only "skip", so the log
  // shows the swap being improvised by hand — Oct 5 defined "Dumbbell Curl"
  // as a brand-new custom movement mid-session because the thin silver bar
  // for cable curls was in use, which then had to be promoted into the
  // library by hand (see Movement library).
  //
  // Keeps the slot and any superset membership — the point is that the
  // session's shape is unchanged and only the equipment moved. `swappedFor`
  // records what was unavailable, so "the silver bar is taken a lot" is
  // answerable the way SKIP COUNTS made repeated skips answerable; the
  // alternative, recording nothing, is what made the Oct 5 swap invisible.
  const swapMovement = (idx, def) => {
    setSessionMovements((prev) => {
      const old = prev[idx];
      if (!old || !def) return prev;
      const a = prev.slice();
      a[idx] = {
        ...def,
        _group: def._group || groupLabelFor(def.name),
        _loggedSets: [],
        _exerciseNote: "",
        _targetWeight: null,
        _chipChoice: null,
        _suggested: null,
        _skipped: false,
        _skipReason: "",
        _substituted: false,
        _deload: !!old._deload,
        _swappedFor: old.name,
        supersetId: old.supersetId || null,
      };
      return a;
    });
    bumpTick();
  };
  const unlinkSuperset = (supersetId) => {
    setSessionMovements((prev) =>
      prev.map((m) =>
        m.supersetId === supersetId ? { ...m, supersetId: null } : m,
      ),
    );
    bumpTick();
  };

  // Move entire group up/down — find group boundary and swap group blocks
  const reorderGroups = (newGo) => {
    const loggedMap = {};
    sessionMovements.forEach((m) => {
      loggedMap[m.name] = m._loggedSets || [];
    });
    const newOrders = {
      ...groupOrders,
      [active]: newGo,
    };
    setGroupOrders(newOrders);
    saveGroupOrders(newOrders);
    const rebuilt = buildOrderedMovements(
      active,
      newGo,
      BLOCK.sessions[active].movements,
    );
    rebuilt.forEach((m) => {
      m._loggedSets = loggedMap[m.name] || [];
    });
    setSessionMovements(rebuilt);
  };
  const moveGroupUp = (groupLabel) => {
    const go = groupOrders[active];
    const groups = MUSCLE_GROUPS[active];
    const idx = go.findIndex((i) => groups[i].label === groupLabel);
    if (idx <= 0) return;
    const newGo = [...go];
    [newGo[idx - 1], newGo[idx]] = [newGo[idx], newGo[idx - 1]];
    reorderGroups(newGo);
  };
  const moveGroupDown = (groupLabel) => {
    const go = groupOrders[active];
    const groups = MUSCLE_GROUPS[active];
    const idx = go.findIndex((i) => groups[i].label === groupLabel);
    if (idx >= go.length - 1) return;
    const newGo = [...go];
    [newGo[idx], newGo[idx + 1]] = [newGo[idx + 1], newGo[idx]];
    reorderGroups(newGo);
  };
  const saveCurrentOrder = () => {
    if (!active || !groupOrders) return;
    // Rotate group order for next session
    const newGo = rotateGroupOrder(groupOrders[active]);
    const newOrders = {
      ...groupOrders,
      [active]: newGo,
    };
    setGroupOrders(newOrders);
    saveGroupOrders(newOrders);
  };
  const finish = () => {
    const s = BLOCK.sessions[active];
    const movements = sessionMovements
      .map((m) => {
      // What was actually worked, recorded only when it differs from the chip
      // (see workedWeightFrom) — so an untouched record stays exactly as it was.
      const planned = m._targetWeight != null ? Number(m._targetWeight) : null;
      const worked = workedWeightFrom(m._loggedSets);
      const divergedWeight =
        worked != null && planned != null && worked !== planned ? String(worked) : undefined;
      return {
        name: m.name,
        sets: m._loggedSets || [],
        note: m._exerciseNote || "",
        order: sessionMovements.indexOf(m),
        targetWeight:
          m._targetWeight != null ? String(m._targetWeight) : undefined,
        chipChoice: m._chipChoice || undefined,
        suggested: m._suggested || undefined,
        supersetId: m.supersetId || undefined,
        skipped: m._skipped || undefined,
        skipReason: m._skipped ? m._skipReason || "" : undefined,
        substituted: m._substituted || undefined,
        deload: m._deload || undefined,
        swappedFor: m._swappedFor || undefined,
        // Stage 0 is a real stage and falsy, so this tests for null rather
        // than truthiness — the usual `|| undefined` would drop it.
        ladderStage: m._ladderStage != null ? m._ladderStage : undefined,
        ceiling: m._ceiling || undefined,
        workedWeight: divergedWeight,
      };
      })
      .filter((m) => m.sets.length > 0 || m.note || m.skipped);
    const formattedDate = new Date(
      sessionDate + "T12:00:00",
    ).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    // Bank whatever the clock is still running before reading it, so the
    // final stretch isn't dropped (CHANGES.md Sep 8 2026, Phase 5).
    const finalTimer = timerBanked(timer);
    const liftingMin = durationMinutes(finalTimer.liftingMs);
    // Not a clock — the minutes the owner entered in the finisher.
    const cardioMin = cardioMinutesFrom(cardio);
    // A runaway lifting clock is recorded as unknown, not as a number (see
    // sessionTimingFor).
    const timing = sessionTimingFor(liftingMin, cardioMin);
    const entry = {
      id: Date.now(),
      type: active,
      label: s.label,
      date: formattedDate,
      note: sessionNote,
      cardio: hasCardioData(cardio) ? cardioForRecord(cardio) : undefined,
      // Session duration, split so the 45/15 budget is visible rather than
      // collapsed into one number. Omitted entirely (like `cardio`) when the
      // clock never ran, so a record can't claim a bogus 0-minute session —
      // and omitted the same way when the clock overran (sessionTimingFor).
      durationMin: timing.durationMin,
      liftingMin: timing.liftingMin,
      cardioMin: timing.cardioMin,
      // Which build wrote this record (Dec 20 2026 weekly review). Without it
      // a review cannot tell "the owner didn't use a feature" from "the phone
      // didn't have it yet" -- the Dec 7 hand-made curl swap, the day after
      // the swap button shipped, is the case that asked. Omitted when the
      // placeholder was never replaced (an unbuilt source run).
      build: buildShaForRecord(),
      movements,
    };
    const updated = [entry, ...history];
    setHistory(updated);
    const saved = saveData(updated);
    (() => {
      const cfg = loadSyncCfg();
      if (cfg.auto && cfg.token) {
        setAutoPushStatus({ state: "pending" });
        syncPush(cfg, updated).then((r) => {
          recordSyncOutcome("push", r.ok, r.err, r.ok);
          if (onSynced) onSynced();
          setAutoPushStatus(
            r.ok ? { state: "ok" } : { state: "error", err: r.err || "" },
          );
        });
      }
    })();
    // Save this session order as the new default for this type
    saveCurrentOrder();
    const setsForSummary = {};
    const notesForSummary = {};
    const skipsForSummary = {};
    movements.forEach((m) => {
      setsForSummary[m.name] = m.sets;
      notesForSummary[m.name] = m.note;
      if (m.skipped) skipsForSummary[m.name] = m.skipReason || "no reason given";
    });
    const summary = buildCoachSummary(
      active,
      setsForSummary,
      sessionNote,
      cardio,
      notesForSummary,
      skipsForSummary,
    );
    setLastFinished({
      entry,
      summary,
      saved,
    });
    setDraft(null);
    clearDraft();
    setActive(null);
  };
  const copyToCoach = (text) => {
    navigator.clipboard.writeText(text).catch(() => {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    });
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  if (!active) {
    if (!draftChecked)
      return (
        /*#__PURE__*/ <div
          style={{
            padding: 24,
            textAlign: "center",
            fontSize: 13,
            color: "#aaa",
          }}
        >
          Loading...
        </div>
      );
    if (draft) {
      const s = BLOCK.sessions[draft.type] || {
        color: "#888",
        bg: "#eee",
        label: draft.type,
      };
      const draftLabel = s.label;
      const loggedCount = draft.movements.reduce(
        (a, m) => a + (m._loggedSets?.length || 0),
        0,
      );
      return (
        /*#__PURE__*/ <div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: "#111",
              marginBottom: 4,
            }}
          >
            Resume session?
          </div>
          <div
            style={{
              fontSize: 12,
              color: "#999",
              marginBottom: 16,
            }}
          >
            You have an unfinished session from {draft.date}.
          </div>
          <div
            style={{
              ...S.card,
              marginBottom: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 4,
              }}
            >
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: "#111",
                }}
              >
                {draftLabel} · {draft.date}
              </div>
              <Badge label={draftLabel} color={s.color} bg={s.bg} />
            </div>
            <div
              style={{
                fontSize: 12,
                color: "#999",
              }}
            >
              {plural(draft.movements.length, "movement")} ·{" "}
              {plural(loggedCount, "set")} logged
            </div>
          </div>
          <div
            style={{
              display: "flex",
              gap: 8,
            }}
          >
            <button
              onClick={discardDraft}
              style={{
                flex: 1,
                padding: 10,
                border: "0.5px solid #ddd",
                borderRadius: 10,
                background: "#fff",
                fontSize: 13,
                color: "#999",
                cursor: "pointer",
              }}
            >
              discard
            </button>
            <button
              onClick={resumeDraft}
              style={{
                flex: 2,
                padding: 10,
                border: "none",
                borderRadius: 10,
                background: "#111",
                color: "#fff",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              resume session
            </button>
          </div>
        </div>
      );
    }
    if (lastFinished) {
      const s = BLOCK.sessions[lastFinished.entry.type];
      return (
        /*#__PURE__*/ <div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 14,
            }}
          >
            <div
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: "#111",
              }}
            >
              Session saved ✓
            </div>
            <Badge label={lastFinished.entry.label} color={s.color} bg={s.bg} />
          </div>
          {!lastFinished.saved && (
            /*#__PURE__*/ <div
              style={{
                background: "#FAECE7",
                borderRadius: 10,
                padding: "10px 12px",
                marginBottom: 12,
                fontSize: 12,
                color: "#993C1D",
              }}
            >
              ⚠️ Storage save failed — copy summary below before closing
            </div>
          )}
          {autoPushStatus?.state === "error" && (
            /*#__PURE__*/ <div
              style={{
                background: "#FAECE7",
                borderRadius: 10,
                padding: "10px 12px",
                marginBottom: 12,
                fontSize: 12,
                color: "#993C1D",
              }}
            >
              ⚠️ Auto-sync to GitHub failed — {autoPushStatus.err || "unknown error"}
              . Push manually from the Sync panel.
            </div>
          )}
          <div
            style={{
              ...S.card,
              marginBottom: 10,
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "#999",
                marginBottom: 8,
              }}
            >
              Copy to Coach
            </div>
            <pre
              style={{
                fontSize: 11,
                color: "#444",
                background: "#f5f5f3",
                borderRadius: 8,
                padding: 10,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                maxHeight: 240,
                overflowY: "auto",
                marginBottom: 10,
              }}
            >
              {lastFinished.summary}
            </pre>
            <button
              onClick={() => copyToCoach(lastFinished.summary)}
              style={{
                width: "100%",
                padding: 10,
                background: copied ? "#3B6D11" : "#111",
                color: "#fff",
                border: "none",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
                transition: "background .2s",
              }}
            >
              {copied
                ? "✓ copied — paste into coach chat"
                : "copy session summary"}
            </button>
          </div>
          <button
            onClick={() => setLastFinished(null)}
            style={{
              width: "100%",
              padding: 10,
              border: "0.5px solid #ddd",
              borderRadius: 10,
              background: "#fff",
              fontSize: 13,
              color: "#666",
              cursor: "pointer",
            }}
          >
            done
          </button>
        </div>
      );
    }
    const lastByType = {};
    [...history]
      .sort((a, b) => parseSessionDate(b.date) - parseSessionDate(a.date))
      .forEach((h) => {
        if (!lastByType[h.type]) lastByType[h.type] = h;
      });
    const week = weekProgress(history);
    return (
      /*#__PURE__*/ <div>
        {/* Above the start buttons, because the decision made here is "do I
            train today?" before it is "which one?". Monday-to-Sunday. */}
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <span
            style={{
              fontSize: 11,
              color: "#999",
              textTransform: "uppercase",
              letterSpacing: 0.4,
            }}
          >
            This week
          </span>
          <span
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: week.metTarget ? "#3B6D11" : "#111",
            }}
          >
            {week.count} of {week.target}
          </span>
          {/* The floor reads distinctly from the target, so a week at three
              is neither failure nor success. Below the floor it states the
              number plainly rather than marking a shortfall — no red, no
              judgement on a week still in progress. */}
          <span
            style={{
              fontSize: 11,
              color: week.metFloor ? "#185FA5" : "#aaa",
            }}
          >
            {week.metTarget
              ? "target met"
              : week.metFloor
                ? "floor met"
                : `floor ${week.floor}`}
          </span>
          {/* Legs is the one session that survives at the floor, and the
              most-missed: once per 1.8 weeks against a stated once a week. */}
          <span
            style={{
              fontSize: 11,
              color: week.legs ? "#3B6D11" : "#aaa",
            }}
          >
            {week.legs ? "legs \u2713" : "legs not yet"}
          </span>
        </div>
        <div style={S.label}>Start session</div>
        <div
          style={{
            display: "flex",
            gap: 8,
            marginBottom: 16,
          }}
        >
          {["legs", "push", "pull"].map((t) => {
            // How long since this type last ran, on the button that starts
            // it. The decision the owner makes here is "which one today?",
            // and the dates were a scroll away under "Last session per type".
            // It matters most for Legs, which is a once-a-week slot driven by
            // the hockey schedule.
            const days = lastByType[t] ? daysSince(lastByType[t].date) : null;
            // The hint sits BELOW the button, not inside it: the button's
            // text is its accessible name, and "Legs 3d ago" is a worse name
            // than "Legs" for the thing that starts a legs session.
            return (
              /*#__PURE__*/ <div
                key={t}
                style={{
                  flex: 1,
                }}
              >
                <button
                  onClick={() => startSession(t)}
                  style={{
                    width: "100%",
                    padding: "12px 0",
                    border: "0.5px solid #ddd",
                    borderRadius: 10,
                    background: "#fff",
                    fontSize: 13,
                    fontWeight: 600,
                    color: BLOCK.sessions[t].color,
                    cursor: "pointer",
                  }}
                >
                  {BLOCK.sessions[t].label}
                </button>
                <div
                  style={{
                    fontSize: 10,
                    color: "#aaa",
                    textAlign: "center",
                    marginTop: 4,
                  }}
                >
                  {days == null ? "never run" : agoLabel(days)}
                </div>
              </div>
            );
          })}
        </div>
        <div style={S.label}>Last session per type</div>
        {["legs", "push", "pull"].map((t) => {
          const entry = lastByType[t];
          const s = BLOCK.sessions[t];
          if (!entry)
            return (
              /*#__PURE__*/ <div
                key={t}
                style={{
                  ...S.card,
                  opacity: 0.5,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span
                    style={{
                      fontSize: 13,
                      color: "#999",
                    }}
                  >
                    {s.label}
                  </span>
                  <Badge label="no sessions" color={s.color} bg={s.bg} />
                </div>
              </div>
            );
          return (
            /*#__PURE__*/ <div key={t} style={S.card}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 4,
                }}
              >
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: "#111",
                  }}
                >
                  {entry.label} · {entry.date}
                </div>
                <Badge label={entry.label} color={s.color} bg={s.bg} />
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: "#999",
                }}
              >
                {plural(entry.movements.length, "movement")} ·{" "}
                {plural(
                  entry.movements.reduce((a, m) => a + m.sets.length, 0),
                  "set",
                )}
              </div>
            </div>
          );
        })}
        <div
          style={{
            fontSize: 11,
            color: "#999",
            textAlign: "center",
            marginTop: 10,
          }}
        >
          {formatSyncLast(syncLast)}
        </div>
        <SyncPanel
          history={history}
          setHistory={setHistory}
          onSynced={onSynced}
        />
      </div>
    );
  }
  const session = BLOCK.sessions[active];
  const totalSets = sessionMovements.reduce(
    (a, m) => a + (m._loggedSets || []).length,
    0,
  );
  const doneMov = sessionMovements.filter(
    (m) => (m._loggedSets || []).length > 0,
  ).length;
  // Derived rather than stored: `_deload` already rides the draft, so a
  // resumed light day comes back marked without a second field to keep in
  // step with it.
  const lightDay = sessionMovements.some((m) => m._deload);
  const plannedSetTotal = sessionMovements.reduce(
    (a, m) => a + (m._skipped ? 0 : plannedSetCountFor(history, m)),
    0,
  );
  // Live timer readout. timerNow is only a re-render trigger; the elapsed
  // time is always recomputed from the wall clock (see the Session timer
  // helpers) so a backgrounded PWA doesn't under-count.
  const elapsed = timerElapsed(timer, timer.running ? timerNow : undefined);
  const overBudget =
    timer.phase === "lifting" && elapsed.liftingMs >= LIFTING_TARGET_MIN * 60000;
  // Non-blocking cardio reminder (CHANGES-2026-09-13, Phase 3) — asks, never
  // switches on its own.
  const remindCardio = cardioReminderDue(timer, elapsed);
  // Group consecutive movements sharing a supersetId into a pair for
  // SupersetRow; everything else renders as a single MovementRow. Pairing
  // only takes effect when the two are adjacent — see seedSupersets.
  const renderGroups = [];
  for (let i = 0; i < sessionMovements.length; ) {
    const m = sessionMovements[i];
    const next = sessionMovements[i + 1];
    if (m.supersetId && next && next.supersetId === m.supersetId) {
      renderGroups.push({ kind: "pair", movA: m, movB: next, idxA: i, idxB: i + 1 });
      i += 2;
    } else {
      renderGroups.push({ kind: "single", mov: m, idx: i });
      i += 1;
    }
  }
  return (
    /*#__PURE__*/ <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 14,
        }}
      >
        <div
          style={{
            fontSize: 16,
            fontWeight: 600,
            color: "#111",
          }}
        >
          {session.label}
        </div>
        <input
          type="date"
          value={sessionDate}
          onChange={(e) => setSessionDate(e.target.value)}
          style={{
            fontSize: 12,
            fontWeight: 600,
            padding: "4px 8px",
            borderRadius: 20,
            background: session.bg,
            color: session.color,
            border: "none",
            outline: "none",
          }}
        />
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 10,
          marginBottom: 14,
        }}
      >
        {/* The rest protocol is five "·"-separated clauses and wrapped to
            four lines at the top of every session, pushing the clock and the
            first movement down the page on a phone. It is reference the
            owner already knows, so it collapses to its first clause behind
            the same tap-to-expand the coach prose uses. Authored content is
            untouched — only how much of it is on screen by default. */}
        <button
          onClick={() => setRestOpen((v) => !v)}
          style={{
            fontSize: 11,
            color: "#888",
            flex: 1,
            textAlign: "left",
            background: "none",
            border: "none",
            padding: 0,
            cursor: "pointer",
            lineHeight: 1.45,
          }}
        >
          rest{" "}
          {restOpen ? session.rest : String(session.rest).split(" · ")[0]}
          {!restOpen && String(session.rest).includes(" · ") && (
            /*#__PURE__*/ <span style={{ color: "#bbb" }}> · more</span>
          )}
        </button>
      </div>
      {/* The clock follows you down the page.
          A session is logged set by set with the phone in one hand, so the
          header scrolls out of view inside the first movement — taking the
          elapsed time with it, which is the one number the 45-minute lifting
          budget is measured against, and the number the cardio reminder is
          about to interrupt you over. It used to sit beside the rest target
          up there; now it is pinned, and it is the ONLY clock, so a pinned
          bar and a header can never show different times. */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "7px 10px",
          // The shell sets viewport-fit=cover and apple-mobile-web-app-capable,
          // so in the installed PWA the viewport runs underneath the status
          // bar: pinned at top 0, this bar's own background covers that strip
          // and its contents need pushing clear of it. Padding rather than a
          // top offset, so the bar reads as one solid surface up to the screen
          // edge instead of leaving a translucent gap. env() resolves to 0
          // wherever there is no inset, so Safari and desktop are unaffected.
          paddingTop: "calc(7px + env(safe-area-inset-top, 0px))",
          marginBottom: 14,
          background: "rgba(249,249,248,0.93)",
          backdropFilter: "saturate(180%) blur(12px)",
          WebkitBackdropFilter: "saturate(180%) blur(12px)",
          border: "0.5px solid #e5e5e3",
          borderRadius: 10,
        }}
      >
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: session.color,
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            background: session.bg,
            padding: "2px 6px",
            borderRadius: 6,
            whiteSpace: "nowrap",
          }}
        >
          {session.label}
        </span>
        <span
          style={{
            fontSize: 17,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            color: overBudget ? "#b8860b" : "#111",
            whiteSpace: "nowrap",
          }}
        >
          {formatDuration(elapsed.liftingMs)}
        </span>
        <span
          style={{
            fontSize: 10,
            color: "#bbb",
            fontWeight: 600,
            flex: 1,
            whiteSpace: "nowrap",
            overflow: "hidden",
          }}
        >
          {!timer.running
            ? timer.phase === "cardio"
              ? "final"
              : "paused"
            : timer.phase === "cardio"
              ? "cardio"
              : "/ " + LIFTING_TARGET_MIN + "m"}
        </span>
        {timer.phase === "lifting" && (
          /*#__PURE__*/ <button
            onClick={() =>
              setTimer((t) => (t.running ? timerPaused(t) : timerResumed(t)))
            }
            style={{
              fontSize: 11,
              color: "#888",
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              textDecoration: "underline",
              textDecorationStyle: "dotted",
              whiteSpace: "nowrap",
            }}
          >
            {timer.running ? "pause" : "resume"}
          </button>
        )}
        {timer.phase === "lifting" && (
          /*#__PURE__*/ <button
            onClick={() => {
              setTimer((t) => timerCardioStarted(t));
              setTimerNow(Date.now());
            }}
            style={{
              fontSize: 11,
              color: "#888",
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              textDecoration: "underline",
              textDecorationStyle: "dotted",
              whiteSpace: "nowrap",
            }}
          >
            start cardio
          </button>
        )}
      </div>
      {remindCardio && (
        /*#__PURE__*/ <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "10px 12px",
            marginBottom: 14,
            border: "0.5px solid #e0c060",
            borderRadius: 10,
            background: "#FEF8E7",
          }}
        >
          <div style={{ fontSize: 12, color: "#7a5c00", flex: 1 }}>
            {LIFTING_TARGET_MIN} min of lifting — switch to cardio?
          </div>
          <div style={{ display: "flex", gap: 10, flexShrink: 0 }}>
            <button
              onClick={() => {
                setTimer((t) => timerReminderDismissed(t, timerElapsed(t)));
              }}
              style={{
                fontSize: 12,
                color: "#8a7030",
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                textDecoration: "underline",
                textDecorationStyle: "dotted",
              }}
            >
              not yet
            </button>
            <button
              onClick={() => {
                setTimer((t) => timerCardioStarted(t));
                setTimerNow(Date.now());
              }}
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "#fff",
                background: "#b8860b",
                border: "none",
                borderRadius: 8,
                padding: "5px 10px",
                cursor: "pointer",
              }}
            >
              start cardio
            </button>
          </div>
        </div>
      )}
      <div
        style={{
          display: "flex",
          gap: 8,
          marginBottom: 14,
        }}
      >
        {/* Shown as progress against the session's own plan. These read
            "0" and "0" for the whole first movement otherwise, which is two
            tiles of screen saying nothing; the denominators come from the
            authored set counts, so they are available before a single chip
            is tapped. */}
        {[
          ["movements", `${doneMov}/${sessionMovements.length}`],
          ["total sets", `${totalSets}/${plannedSetTotal}`],
        ].map(([l, v]) => (
          /*#__PURE__*/ <div
            key={l}
            style={{
              flex: 1,
              background: "#f5f5f3",
              borderRadius: 10,
              padding: 10,
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 22,
                fontWeight: 500,
                color: "#111",
              }}
            >
              {v}
            </div>
            <div
              style={{
                fontSize: 11,
                color: "#999",
                marginTop: 2,
              }}
            >
              {l}
            </div>
          </div>
        ))}
      </div>
      {totalSets === 0 && !lightDay && (
        /*#__PURE__*/ <button
          onClick={applyLightDay}
          style={{
            width: "100%",
            fontSize: 12,
            fontWeight: 600,
            color: "#b8860b",
            background: "#fffbf0",
            border: "1px solid #f0e0b8",
            borderRadius: 10,
            padding: "9px 10px",
            marginBottom: 12,
            cursor: "pointer",
          }}
        >
          light day — one step down on everything
        </button>
      )}
      {lightDay && (
        /*#__PURE__*/ <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 11,
            background: "#fffbf0",
            border: "1px solid #f0e0b8",
            borderRadius: 10,
            padding: "9px 10px",
            marginBottom: 12,
          }}
        >
          <span
            style={{
              flex: 1,
              color: "#8a6d1f",
              lineHeight: 1.4,
            }}
          >
            <b>Light day.</b> Every target is one step below its usual working
            weight, and today won't count toward future suggestions.
          </span>
          {totalSets === 0 && (
            /*#__PURE__*/ <button
              onClick={clearLightDay}
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "#b8860b",
                background: "transparent",
                border: "1px solid #e0d0a8",
                borderRadius: 8,
                padding: "4px 9px",
                cursor: "pointer",
              }}
            >
              undo
            </button>
          )}
        </div>
      )}
      {renderGroups.map((g) => {
        if (g.kind === "pair") {
          const pairGroup =
            g.movA._group === g.movB._group
              ? g.movA._group || "Other"
              : `${g.movA._group || "Other"} / ${g.movB._group || "Other"}`;
          const pairFirst = g.idxA === 0;
          const pairLast = g.idxB === sessionMovements.length - 1;
          const pairSwappable =
            !(g.movA._loggedSets || []).length &&
            !(g.movB._loggedSets || []).length;
          return (
            /*#__PURE__*/ <div
              key={g.movA.name + "+" + g.movB.name + "#" + pickerNonce}
              style={{
                marginTop: 10,
              }}
            >
              {/* Same header a single movement gets: group chip, queue
                  position, reorder. A pair spans two slots, so the position
                  reads as a range and the arrows move both at once. */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  margin: "0 0 4px",
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: session.color,
                    textTransform: "uppercase",
                    letterSpacing: "0.08em",
                    background: session.bg,
                    padding: "2px 6px",
                    borderRadius: 6,
                  }}
                >
                  {pairGroup}
                </span>
                <div
                  style={{
                    flex: 1,
                    height: "0.5px",
                    background: "#e5e5e3",
                  }}
                />
                <span
                  style={{
                    fontSize: 10,
                    color: "#bbb",
                    marginRight: 4,
                    fontWeight: 600,
                  }}
                >
                  #{g.idxA + 1}–{g.idxB + 1}
                </span>
                {pairSwappable && (
                  <button
                    onClick={() => swapPairOrder(g.idxA)}
                    aria-label={"swap order: " + g.movB.name + " first"}
                    title={g.movB.name + " first"}
                    data-pair-swap="1"
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: 12,
                      color: "#bbb",
                      padding: "2px 4px",
                      lineHeight: 1,
                    }}
                  >
                    ⇅
                  </button>
                )}
                <button
                  onClick={() => movePairUp(g.idxA)}
                  disabled={pairFirst}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: pairFirst ? "default" : "pointer",
                    fontSize: 12,
                    color: pairFirst ? "#e5e5e3" : "#bbb",
                    padding: "2px 4px",
                    lineHeight: 1,
                  }}
                >
                  ▲
                </button>
                <button
                  onClick={() => movePairDown(g.idxA)}
                  disabled={pairLast}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: pairLast ? "default" : "pointer",
                    fontSize: 12,
                    color: pairLast ? "#e5e5e3" : "#bbb",
                    padding: "2px 4px",
                    lineHeight: 1,
                  }}
                >
                  ▼
                </button>
              </div>
              <SupersetRow
                movA={g.movA}
                movB={g.movB}
                sessionColor={session.color}
                history={history}
                positionA={g.idxA}
                positionB={g.idxB}
                total={sessionMovements.length}
                onChange={bumpTick}
                onUnlink={() => unlinkSuperset(g.movA.supersetId)}
                swapCandidatesA={swapCandidatesFor(
                  g.movA,
                  sessionMovements,
                  loadCustomMovements(),
                  history,
                )}
                swapCandidatesB={swapCandidatesFor(
                  g.movB,
                  sessionMovements,
                  loadCustomMovements(),
                  history,
                )}
                onSwapA={(alt) => swapMovement(g.idxA, alt)}
                onSwapB={(alt) => swapMovement(g.idxB, alt)}
              />
            </div>
          );
        }
        const { mov, idx } = g;
        const nextMov = sessionMovements[idx + 1];
        const canLink = !!nextMov && !nextMov.supersetId;
        return (
          /*#__PURE__*/ <div
            key={mov.name + "#" + pickerNonce}
            style={{
              marginTop: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                margin: "0 0 4px",
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: session.color,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  background: session.bg,
                  padding: "2px 6px",
                  borderRadius: 6,
                }}
              >
                {mov._group || "Other"}
              </span>
              <div
                style={{
                  flex: 1,
                  height: "0.5px",
                  background: "#e5e5e3",
                }}
              />
              <span
                style={{
                  fontSize: 10,
                  color: "#bbb",
                  marginRight: 4,
                  fontWeight: 600,
                }}
              >
                #{idx + 1}
              </span>
              <button
                onClick={() => moveMovementUp(idx)}
                disabled={idx === 0}
                style={{
                  background: "none",
                  border: "none",
                  cursor: idx === 0 ? "default" : "pointer",
                  fontSize: 12,
                  color: idx === 0 ? "#e5e5e3" : "#bbb",
                  padding: "2px 4px",
                  lineHeight: 1,
                }}
              >
                ▲
              </button>
              <button
                onClick={() => moveMovementDown(idx)}
                disabled={idx === sessionMovements.length - 1}
                style={{
                  background: "none",
                  border: "none",
                  cursor:
                    idx === sessionMovements.length - 1 ? "default" : "pointer",
                  fontSize: 12,
                  color:
                    idx === sessionMovements.length - 1 ? "#e5e5e3" : "#bbb",
                  padding: "2px 4px",
                  lineHeight: 1,
                }}
              >
                ▼
              </button>
            </div>
            <MovementRow
              mov={mov}
              sessionColor={session.color}
              history={history}
              sessionType={active}
              position={idx}
              total={sessionMovements.length}
              onChange={bumpTick}
              swapCandidates={swapCandidatesFor(
                mov,
                sessionMovements,
                loadCustomMovements(),
                history,
              )}
              onSwap={(alt) => swapMovement(idx, alt)}
            />
            {canLink && (
              /*#__PURE__*/ <button
                onClick={() => linkWithNext(idx)}
                style={{
                  width: "100%",
                  padding: "4px 0",
                  marginTop: -6,
                  background: "none",
                  border: "none",
                  fontSize: 11,
                  color: "#bbb",
                  cursor: "pointer",
                }}
              >
                ⛓ link with {nextMov.name}
              </button>
            )}
          </div>
        );
      })}
      {addingMovement ? (
        /*#__PURE__*/ <AddMovementPicker
          sessionType={active}
          present={sessionMovements.map((m) => m.name)}
          customs={customMovements}
          onAdd={addMovement}
          onCancel={() => setAddingMovement(false)}
        />
      ) : (
        /*#__PURE__*/ <button
          onClick={() => setAddingMovement(true)}
          style={{
            width: "100%",
            padding: "8px 0",
            marginTop: 10,
            background: "none",
            border: "0.5px dashed #ddd",
            borderRadius: 8,
            fontSize: 12,
            color: "#aaa",
            cursor: "pointer",
          }}
        >
          + add movement
        </button>
      )}
      <div style={S.label}>Session note</div>
      <textarea
        value={sessionNote}
        onChange={(e) => setSessionNote(e.target.value)}
        style={{
          width: "100%",
          padding: "9px 10px",
          border: "0.5px solid #ddd",
          borderRadius: 10,
          fontSize: 16,
          color: "#111",
          background: "#fff",
          resize: "none",
          height: 72,
          outline: "none",
        }}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginTop: 12,
        }}
      >
        <div style={S.label}>Cardio finisher</div>
        {!cardio.skipped && !cardioSkipping && (
          /*#__PURE__*/ <button
            onClick={() => setCardioSkipping(true)}
            style={{
              fontSize: 11,
              color: "#aaa",
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              textDecoration: "underline",
              textDecorationStyle: "dotted",
            }}
          >
            skip
          </button>
        )}
      </div>
      {cardio.skipped ? (
        /*#__PURE__*/ <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "9px 10px",
            marginBottom: 14,
            border: "0.5px solid #ddd",
            borderRadius: 10,
            background: "#f9f9f8",
          }}
        >
          <span style={{ fontSize: 12, color: "#999" }}>
            skipped — {cardio.skipReason || "no reason given"}
          </span>
          <button
            onClick={() =>
              setCardio((c) => ({ ...c, skipped: false, skipReason: "" }))
            }
            style={{
              fontSize: 11,
              color: "#888",
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              textDecoration: "underline",
              textDecorationStyle: "dotted",
            }}
          >
            un-skip
          </button>
        </div>
      ) : cardioSkipping ? (
        /*#__PURE__*/ <div style={{ marginBottom: 14 }}>
          {/* Substitution before abandonment (CHANGES.md Sep 8 2026, Phase 7).
              Cardio was skipped outright on Aug 25 ("stairmaster taken") when
              switching machines would have kept the finisher, so the machine
              alternatives are offered here, one tap each, ABOVE the skip
              reasons — the dropdown already existed, it just wasn't in front
              of the owner at the moment they were deciding to give up. */}
          <div style={{ fontSize: 11, color: "#999", marginBottom: 4 }}>
            Machine taken? Switch instead of skipping:
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 6,
              marginBottom: 8,
            }}
          >
            {CARDIO_MACHINE_OPTIONS.filter((m) => m !== cardio.machine).map((m) => (
              /*#__PURE__*/ <button
                key={m}
                onClick={() => {
                  setCardio((c) => ({ ...c, machine: m, skipped: false, skipReason: "" }));
                  setCardioSkipping(false);
                }}
                style={{
                  padding: "6px 10px",
                  border: "0.5px solid #ddd",
                  borderRadius: 8,
                  background: "#fff",
                  fontSize: 12,
                  color: "#111",
                  cursor: "pointer",
                }}
              >
                {m}
              </button>
            ))}
          </div>
          <SkipPicker
            onSkip={(reason) => {
              setCardio((c) => ({ ...c, skipped: true, skipReason: reason }));
              setCardioSkipping(false);
            }}
            onCancel={() => setCardioSkipping(false)}
          />
        </div>
      ) : (
        /*#__PURE__*/ <>
      <div
        style={{
          fontSize: 11,
          color: "#999",
          marginBottom: 4,
        }}
      >
        Machine
      </div>
      <select
        value={cardio.machine}
        onChange={(e) =>
          setCardio((c) => ({
            ...c,
            machine: e.target.value,
          }))
        }
        style={{
          width: "100%",
          padding: "9px 10px",
          border: "0.5px solid #ddd",
          borderRadius: 10,
          fontSize: 16,
          color: "#111",
          background: "#fff",
          outline: "none",
          marginBottom: 8,
        }}
      >
        <option value=""></option>
        {CARDIO_MACHINE_OPTIONS.map((m) => (
          /*#__PURE__*/ <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <div
        style={{
          display: "flex",
          gap: 8,
          marginBottom: 14,
        }}
      >
        {[
          ["duration", "min"],
          ["level", "level"],
          ["rpe", "rpe"],
        ].map(([field, fieldLabel]) => (
          /*#__PURE__*/ <div
            key={field}
            style={{
              flex: 1,
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: "#999",
                marginBottom: 4,
              }}
            >
              {fieldLabel}
            </div>
            <input
              type="number"
              inputMode="numeric"
              value={cardio[field]}
              onChange={(e) =>
                setCardio((c) => ({
                  ...c,
                  [field]: e.target.value,
                }))
              }
              style={{
                width: "100%",
                padding: "9px 10px",
                border: "0.5px solid #ddd",
                borderRadius: 10,
                fontSize: 16,
                color: "#111",
                background: "#fff",
                outline: "none",
                minWidth: 0,
              }}
            />
          </div>
        ))}
      </div>
        </>
      )}
      <div
        style={{
          display: "flex",
          gap: 8,
          marginTop: 10,
        }}
      >
        <button
          onClick={() => setActive(null)}
          style={{
            flex: 1,
            padding: 10,
            border: "0.5px solid #ddd",
            borderRadius: 10,
            background: "#fff",
            fontSize: 13,
            color: "#666",
            cursor: "pointer",
          }}
        >
          cancel
        </button>
        <button
          onClick={finish}
          style={{
            flex: 2,
            padding: 10,
            border: "none",
            borderRadius: 10,
            background: "#111",
            color: "#fff",
            fontSize: 13,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          finish session
        </button>
      </div>
    </div>
  );
}
function BlockScreen({ history }) {
  const [openMovement, setOpenMovement] = useState(null);
  const toggleMovement = (name) => {
    setOpenMovement((prev) => (prev === name ? null : name));
  };
  return (
    /*#__PURE__*/ <div>
      {["legs", "push", "pull"].map((key) => {
        const s = BLOCK.sessions[key];
        return (
          /*#__PURE__*/ <div key={key} style={S.card}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 10,
              }}
            >
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: "#111",
                }}
              >
                {s.label}
              </span>
              <Badge
                label={plural(s.movements.length, "movement")}
                color={s.color}
                bg={s.bg}
              />
            </div>
            {s.movements.map((m, i) => {
              const pr = getMovementPR(history, m.name);
              // No live session here, so pass the movement's index in its own
              // default list — the position it would actually open at.
              const outlook = movementOutlook(history, m, {
                position: i,
                total: s.movements.length,
              });
              const chartData = getMovementHistory(history, m.name);
              const isOpen = openMovement === m.name;
              return (
                /*#__PURE__*/ <div key={m.name}>
                  {i > 0 && /*#__PURE__*/ <div style={S.divider} />}
                  <div
                    onClick={() => toggleMovement(m.name)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      padding: "9px 0",
                      cursor: "pointer",
                      userSelect: "none",
                    }}
                  >
                    <div
                      style={{
                        flex: 1,
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 500,
                          color: "#111",
                        }}
                      >
                        {m.name}
                      </div>
                      {outlook && (
                        /*#__PURE__*/ <div
                          style={{
                            fontSize: 10,
                            color: outlook.color,
                            marginTop: 3,
                            fontWeight: 500,
                          }}
                        >
                          {outlook.label}
                        </div>
                      )}
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        marginLeft: 12,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            color: "#111",
                          }}
                        >
                          {outlook
                            ? `${outlook.hold} ${outlook.unit}`
                            : m.current}
                        </div>
                        {pr && (
                          /*#__PURE__*/ <div
                            style={{
                              fontSize: 11,
                              color: "#888",
                              marginTop: 1,
                            }}
                          >
                            best: {pr.weight} {weightLabelFor(m)} × {pr.reps}
                          </div>
                        )}
                      </div>
                      <span
                        style={{
                          fontSize: 11,
                          color: "#ccc",
                          transform: isOpen ? "rotate(180deg)" : "none",
                          display: "inline-block",
                          transition: "transform .15s",
                        }}
                      >
                        ▼
                      </span>
                    </div>
                  </div>
                  {isOpen && (
                    /*#__PURE__*/ <div
                      style={{
                        paddingBottom: 8,
                      }}
                    >
                      {m.target && (
                        /*#__PURE__*/ <div
                          style={{
                            fontSize: 11,
                            color: "#777",
                            lineHeight: 1.5,
                            marginBottom: 10,
                          }}
                        >
                          {m.target}
                        </div>
                      )}
                      <MovementChart data={chartData} color={s.color} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// Group sessions into Mon–Sun weeks
function groupByWeek(history) {
  const weeks = {};
  [...history].forEach((session) => {
    const d = parseSessionDate(session.date);
    const day = d.getDay(); // 0=Sun
    const mon = new Date(d);
    mon.setDate(d.getDate() - ((day + 6) % 7));
    mon.setHours(0, 0, 0, 0);
    const key = mon.toISOString().split("T")[0];
    if (!weeks[key])
      weeks[key] = {
        monDate: mon,
        sessions: [],
      };
    weeks[key].sessions.push(session);
  });
  // sort weeks newest first
  return Object.entries(weeks)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, val]) => ({
      key,
      ...val,
    }));
}

// Detect new PRs within a session: highest weight × reps for a movement
// vs all sessions before it
function getSessionPRs(session, history) {
  const sessionTs = parseSessionDate(session.date).getTime();
  const prior = history.filter(
    (h) => parseSessionDate(h.date).getTime() < sessionTs,
  );
  const prs = [];
  session.movements.forEach((mov) => {
    mov.sets.forEach((s) => {
      const w = parseFloat(s.weight);
      const r = parseInt(s.reps);
      if (!w || !r) return;
      // best prior weight for this movement
      let priorMax = 0;
      prior.forEach((h) => {
        const m = h.movements.find((m) => m.name === mov.name);
        if (!m) return;
        m.sets.forEach((ps) => {
          const pw = parseFloat(ps.weight);
          if (pw > priorMax) priorMax = pw;
        });
      });
      if (w > priorMax && priorMax > 0) {
        // only add once per movement per session
        if (!prs.find((p) => p.name === mov.name && p.weight === w)) {
          prs.push({
            name: mov.name,
            weight: w,
            reps: r,
          });
        }
      }
    });
  });
  return prs;
}
function WeekCard({ week, history, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const [openSession, setOpenSession] = useState(null);
  const totalSets = week.sessions.reduce(
    (a, s) => a + s.movements.reduce((b, m) => b + m.sets.length, 0),
    0,
  );
  const allPRs = week.sessions.flatMap((s) =>
    getSessionPRs(s, history).map((pr) => ({
      ...pr,
      session: s.label,
      date: s.date,
    })),
  );
  const monStr = week.monDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const sunDate = new Date(week.monDate);
  sunDate.setDate(week.monDate.getDate() + 6);
  const sunStr = sunDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const typeColors = {
    legs: "#3B6D11",
    push: "#185FA5",
    pull: "#3C3489",
  };
  const typeBgs = {
    legs: "#EAF3DE",
    push: "#E6F1FB",
    pull: "#EEEDFE",
  };
  return (
    /*#__PURE__*/ <div
      style={{
        border: "0.5px solid #e5e5e3",
        borderRadius: 14,
        marginBottom: 10,
        overflow: "hidden",
      }}
    >
      <div
        onClick={() => setOpen((o) => !o)}
        style={{
          padding: "12px 14px",
          background: "#f9f9f8",
          cursor: "pointer",
          userSelect: "none",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: "#111",
            }}
          >
            {monStr} — {sunStr}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 11,
                color: "#999",
              }}
            >
              {plural(week.sessions.length, "session")} ·{" "}
              {plural(totalSets, "set")}
            </span>
            <span
              style={{
                fontSize: 11,
                color: "#bbb",
                transform: open ? "rotate(180deg)" : "none",
                display: "inline-block",
                transition: "transform .15s",
              }}
            >
              ▼
            </span>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            gap: 6,
            marginTop: 8,
            flexWrap: "wrap",
          }}
        >
          {week.sessions.map((s) => (
            /*#__PURE__*/ <Badge
              key={s.id}
              label={`${s.label} ${s.date.split(",")[0]}`}
              color={typeColors[s.type] || "#888"}
              bg={typeBgs[s.type] || "#eee"}
            />
          ))}
        </div>
        {allPRs.length > 0 && (
          /*#__PURE__*/ <div
            style={{
              marginTop: 8,
              display: "flex",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            {allPRs.map((pr, i) => (
              /*#__PURE__*/ <div
                key={i}
                style={{
                  background: "#FEF3C7",
                  borderRadius: 6,
                  padding: "2px 8px",
                  fontSize: 10,
                  fontWeight: 600,
                  color: "#92400E",
                }}
              >
                🏆 {pr.name} {pr.weight} lb × {pr.reps}
              </div>
            ))}
          </div>
        )}
      </div>
      {open && (
        /*#__PURE__*/ <div
          style={{
            padding: "10px 14px 14px",
          }}
        >
          {week.sessions.map((session) => {
            const sessColor = typeColors[session.type] || "#888";
            const sessBg = typeBgs[session.type] || "#eee";
            const sessionPRs = getSessionPRs(session, history);
            const isOpen = openSession === session.id;
            const totalSessionSets = session.movements.reduce(
              (a, m) => a + m.sets.length,
              0,
            );
            const allNotes = session.movements.flatMap((m) =>
              m.sets
                .filter((s) => s.note)
                .map((s) => ({
                  mov: m.name,
                  note: s.note,
                })),
            );
            return (
              /*#__PURE__*/ <div
                key={session.id}
                style={{
                  border: "0.5px solid #e5e5e3",
                  borderRadius: 10,
                  marginBottom: 8,
                  overflow: "hidden",
                }}
              >
                <div
                  onClick={() => setOpenSession(isOpen ? null : session.id)}
                  style={{
                    padding: "10px 12px",
                    cursor: "pointer",
                    userSelect: "none",
                    background: "#fff",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: "#111",
                      }}
                    >
                      {session.label} · {session.date}
                    </div>
                    {formatSessionDuration(session) && (
                      /*#__PURE__*/ <div
                        style={{
                          fontSize: 10,
                          color: "#bbb",
                          marginTop: 1,
                        }}
                      >
                        ⏱ {formatSessionDuration(session)}
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          color: "#999",
                        }}
                      >
                        {plural(totalSessionSets, "set")}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          color: "#bbb",
                          transform: isOpen ? "rotate(180deg)" : "none",
                          display: "inline-block",
                          transition: "transform .15s",
                        }}
                      >
                        ▼
                      </span>
                    </div>
                  </div>
                  {sessionPRs.length > 0 && (
                    /*#__PURE__*/ <div
                      style={{
                        display: "flex",
                        gap: 6,
                        marginTop: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      {sessionPRs.map((pr, i) => (
                        /*#__PURE__*/ <div
                          key={i}
                          style={{
                            background: "#FEF3C7",
                            borderRadius: 6,
                            padding: "2px 8px",
                            fontSize: 10,
                            fontWeight: 600,
                            color: "#92400E",
                          }}
                        >
                          🏆 {pr.name} {pr.weight} lb
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {isOpen && (
                  /*#__PURE__*/ <div
                    style={{
                      padding: "10px 12px",
                      background: "#f9f9f8",
                      borderTop: "0.5px solid #e5e5e3",
                    }}
                  >
                    {session.movements.map((mov) => (
                      /*#__PURE__*/ <div
                        key={mov.name}
                        style={{
                          marginBottom: 10,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: "#333",
                            marginBottom: 4,
                          }}
                        >
                          {mov.name}
                        </div>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 4,
                          }}
                        >
                          {mov.sets.map((s, i) => {
                            const rpe = parseFloat(s.rpe);
                            const dotC = rpeColor(s.rpe);
                            return (
                              /*#__PURE__*/ <div
                                key={i}
                                style={{
                                  background: "#fff",
                                  border: `1px solid ${dotC}`,
                                  borderRadius: 6,
                                  padding: "3px 7px",
                                  fontSize: 11,
                                }}
                              >
                                <span
                                  style={{
                                    color: "#111",
                                  }}
                                >
                                  {s.weight}×{s.reps}
                                </span>
                                {s.rpe && (
                                  /*#__PURE__*/ <span
                                    style={{
                                      color: dotC,
                                      fontWeight: 600,
                                      marginLeft: 3,
                                    }}
                                  >
                                    {s.rpe}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {mov.skipped && (
                          /*#__PURE__*/ <div
                            style={{
                              fontSize: 11,
                              color: "#aaa",
                              marginTop: 3,
                            }}
                          >
                            skipped — {mov.skipReason || "no reason given"}
                          </div>
                        )}
                        {mov.sets
                          .filter((s) => s.note)
                          .map((s, i) => (
                            /*#__PURE__*/ <div
                              key={i}
                              style={{
                                fontSize: 11,
                                color: "#999",
                                fontStyle: "italic",
                                marginTop: 3,
                              }}
                            >
                              S{s.set}: {s.note}
                            </div>
                          ))}
                        {mov.note && (
                          /*#__PURE__*/ <div
                            style={{
                              fontSize: 11,
                              color: "#999",
                              fontStyle: "italic",
                              marginTop: 3,
                            }}
                          >
                            {mov.note}
                          </div>
                        )}
                      </div>
                    ))}
                    {session.note && (
                      /*#__PURE__*/ <div
                        style={{
                          borderTop: "0.5px solid #e5e5e3",
                          paddingTop: 8,
                          marginTop: 4,
                          fontSize: 12,
                          color: "#666",
                          fontStyle: "italic",
                        }}
                      >
                        {session.note}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
// Cardio trend, grouped by machine (see CHANGES.md Aug 19 2026, Phase 6).
// A plain chronological table rather than a chart: MovementChart is
// weight-specific (fixed "lb" axis), and comparing duration/level/RPE
// side-by-side per entry reads more directly as a table than a line chart
// would for three loosely-related units.
function CardioTrendCard({ history }) {
  const byMachine = groupCardioByMachine(getCardioHistory(history));
  const machines = Object.keys(byMachine).sort();
  if (!machines.length) return null;
  return (
    /*#__PURE__*/ <div
      style={{
        ...S.card,
        marginTop: 4,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontWeight: 600,
          color: "#111",
          marginBottom: 8,
        }}
      >
        Cardio trend
      </div>
      {machines.map((machine) => (
        /*#__PURE__*/ <CardioMachineTable
          key={machine}
          machine={machine}
          all={byMachine[machine]}
        />
      ))}
    </div>
  );
}
// One machine's cardio rows, windowed like the movement charts (CHANGES.md
// Sep 8 2026, Phase 6). Its own window state, not the card's: Stairmaster has
// far more entries than the machines used once or twice, so a shared offset
// would mean something different in each table.
function CardioMachineTable({ machine, all }) {
  const [range, setRange] = useState(DEFAULT_CHART_RANGE);
  const [offset, setOffset] = useState(0);
  // Oldest first within the window, so a run of rows reads top-to-bottom as
  // progress (duration/level rising while RPE holds flat).
  const entries = windowSlice(all, range, offset);
  return (
    /*#__PURE__*/ <div
      style={{
        marginBottom: 10,
      }}
    >
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "#666",
                marginBottom: 4,
              }}
            >
              {machine}
            </div>
            {entries.map((e, i) => (
              /*#__PURE__*/ <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  fontSize: 11,
                  padding: "3px 0",
                  borderBottom:
                    i < entries.length - 1 ? "0.5px solid #f0f0ee" : "none",
                }}
              >
                <span
                  style={{
                    color: "#999",
                    width: 72,
                    flexShrink: 0,
                  }}
                >
                  {e.date}
                </span>
                <span
                  style={{
                    flex: 1,
                    color: "#111",
                  }}
                >
                  {e.duration ? e.duration + " min" : "—"}
                </span>
                <span
                  style={{
                    flex: 1,
                    color: "#111",
                  }}
                >
                  {e.level ? "L" + e.level : "—"}
                </span>
                <span
                  style={{
                    fontWeight: 600,
                    color: e.rpe ? rpeColor(e.rpe) : "#999",
                  }}
                >
                  {e.rpe ? "RPE " + e.rpe : e.effort || "—"}
                </span>
              </div>
            ))}
      <ChartWindowControls
        total={all.length}
        range={range}
        offset={offset}
        onRange={setRange}
        onOffset={setOffset}
        compact={true}
      />
    </div>
  );
}
// Charts here are plain divs with percentage widths rather than measured SVG:
// a bar whose length is a percentage reflows with the column at any width, so
// the "no horizontal page scroll at 390px" constraint holds without measuring
// clientWidth at all. The per-movement progression charts stay SVG because
// they plot a scatter against two axes; a ranked bar does not need one.
function ReportFigure({ value, label }) {
  return (
    /*#__PURE__*/ <div
      style={{
        flex: "1 1 68px",
        background: "#f5f5f3",
        borderRadius: 10,
        padding: "10px 8px",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 18, fontWeight: 500, color: "#111" }}>{value}</div>
      <div style={{ fontSize: 10, color: "#999", marginTop: 2, lineHeight: 1.3 }}>
        {label}
      </div>
    </div>
  );
}
function EquipmentLegend({ kinds }) {
  return (
    /*#__PURE__*/ <div
      style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "8px 0 2px" }}
    >
      {kinds.map((k) => (
        /*#__PURE__*/ <span
          key={k}
          style={{ fontSize: 10, color: "#888", display: "flex", alignItems: "center", gap: 4 }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 2,
              background: EQUIPMENT_COLOR[k] || EQUIPMENT_COLOR.Other,
              display: "inline-block",
            }}
          />
          {k}
        </span>
      ))}
    </div>
  );
}
// Gain by movement — the central finding. Sorted descending, coloured by
// equipment, so the machine/dumbbell split reads off the colour alone.
function ReportGainChart({ rows }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => Math.abs(r.gain_pct)), 1);
  const kinds = [];
  rows.forEach((r) => {
    if (kinds.indexOf(r.equipment) < 0) kinds.push(r.equipment);
  });
  return (
    /*#__PURE__*/ <div>
      <EquipmentLegend kinds={kinds} />
      {rows.map((r) => (
        /*#__PURE__*/ <div
          key={r.movement}
          style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}
        >
          <div
            style={{
              width: 92,
              flex: "0 0 92px",
              fontSize: 10,
              color: "#555",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={r.movement}
          >
            {r.movement}
          </div>
          <div style={{ flex: 1, minWidth: 0, height: 13, position: "relative" }}>
            <div
              style={{
                width: Math.max((Math.abs(r.gain_pct) / max) * 100, 1.5) + "%",
                height: "100%",
                borderRadius: 3,
                background: EQUIPMENT_COLOR[r.equipment] || EQUIPMENT_COLOR.Other,
                opacity: r.stalled ? 0.55 : 1,
              }}
            />
          </div>
          <div
            style={{
              flex: "0 0 40px",
              fontSize: 10,
              color: "#111",
              textAlign: "right",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {round1(r.gain_pct)}%
          </div>
        </div>
      ))}
      <div style={{ fontSize: 10, color: "#aaa", marginTop: 6 }}>
        Faded bars have not increased in {REPORT_STALL_SESSIONS} sessions or more.
      </div>
    </div>
  );
}
// PRs per month with sessions per month as a second series, so a quiet month
// reads as "fewer sessions" rather than "lost progress".
function ReportMonthChart({ report }) {
  const keys = Object.keys(report.sessionsByMonth).sort();
  const [range, setRange] = useState(DEFAULT_CHART_RANGE);
  const [offset, setOffset] = useState(0);
  if (!keys.length) return null;
  const shown = windowSlice(keys, range, offset);
  const maxPr = Math.max(...shown.map((k) => report.prsByMonth[k] || 0), 1);
  const maxSess = Math.max(...shown.map((k) => report.sessionsByMonth[k] || 0), 1);
  return (
    /*#__PURE__*/ <div>
      <ChartWindowControls
        total={keys.length}
        range={range}
        offset={offset}
        onRange={(r) => {
          setRange(r);
          setOffset(0);
        }}
        onOffset={setOffset}
        compact
      />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "6px 0 4px" }}>
        {[
          ["PRs", "#185FA5"],
          ["sessions", "#d8d8d4"],
        ].map(([l, c]) => (
          /*#__PURE__*/ <span
            key={l}
            style={{ fontSize: 10, color: "#888", display: "flex", alignItems: "center", gap: 4 }}
          >
            <span
              style={{ width: 8, height: 8, borderRadius: 2, background: c, display: "inline-block" }}
            />
            {l}
          </span>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 88 }}>
        {shown.map((k) => {
          const pr = report.prsByMonth[k] || 0;
          const sess = report.sessionsByMonth[k] || 0;
          return (
            /*#__PURE__*/ <div
              key={k}
              style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center" }}
              title={k + ": " + plural(pr, "PR") + ", " + plural(sess, "session")}
            >
              <div
                style={{
                  width: "100%",
                  height: 66,
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  gap: 1,
                }}
              >
                <div
                  style={{
                    flex: 1,
                    height: Math.max((pr / maxPr) * 100, pr ? 3 : 0) + "%",
                    background: "#185FA5",
                    borderRadius: "2px 2px 0 0",
                  }}
                />
                <div
                  style={{
                    flex: 1,
                    height: Math.max((sess / maxSess) * 100, sess ? 3 : 0) + "%",
                    background: "#d8d8d4",
                    borderRadius: "2px 2px 0 0",
                  }}
                />
              </div>
              <div style={{ fontSize: 8, color: "#aaa", marginTop: 3, whiteSpace: "nowrap" }}>
                {k.slice(5)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
// Diverging bars around a centre line: right of centre means the movement
// went heavier when it ran early, left means it went heavier when it ran late.
function ReportPlacementChart({ rows }) {
  if (!rows.length) {
    return (
      /*#__PURE__*/ <div style={{ fontSize: 11, color: "#999" }}>
        No movement yet has {PLACEMENT_MIN_OBS} sessions split across both an early and a
        late slot.
      </div>
    );
  }
  const max = Math.max(...rows.map((r) => Math.abs(r.advantage_pct)), 1);
  return (
    /*#__PURE__*/ <div>
      {rows.map((r) => {
        const pos = r.advantage_pct >= 0;
        const w = Math.max((Math.abs(r.advantage_pct) / max) * 100, 1.5);
        return (
          /*#__PURE__*/ <div
            key={r.movement}
            style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}
            title={r.movement + ": " + r.early + " early (" + r.earlyN + ") vs " + r.late + " late (" + r.lateN + ")"}
          >
            <div
              style={{
                flex: "0 0 92px",
                fontSize: 10,
                color: "#555",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {r.movement}
            </div>
            <div style={{ flex: 1, minWidth: 0, display: "flex", height: 13 }}>
              <div style={{ flex: 1, display: "flex", justifyContent: "flex-end" }}>
                {!pos && (
                  /*#__PURE__*/ <div
                    style={{ width: w + "%", background: "#B03030", borderRadius: "3px 0 0 3px" }}
                  />
                )}
              </div>
              <div style={{ width: 1, background: "#ccc" }} />
              <div style={{ flex: 1, display: "flex" }}>
                {pos && (
                  /*#__PURE__*/ <div
                    style={{ width: w + "%", background: "#3B6D11", borderRadius: "0 3px 3px 0" }}
                  />
                )}
              </div>
            </div>
            <div
              style={{
                flex: "0 0 44px",
                fontSize: 10,
                color: "#111",
                textAlign: "right",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {pos ? "+" : ""}
              {round1(r.advantage_pct)}%
            </div>
          </div>
        );
      })}
      <div style={{ fontSize: 10, color: "#aaa", marginTop: 6 }}>
        Right of centre: heavier when run in the first {PLACEMENT_EARLY_MAX} positions.
      </div>
    </div>
  );
}
// Eight columns will not fit 390px, so the TABLE scrolls inside its own
// container. The page itself still never scrolls sideways, which is the
// constraint that matters.
function ReportTable({ rows }) {
  if (!rows.length) return null;
  const th = {
    textAlign: "right",
    fontSize: 9,
    fontWeight: 600,
    color: "#999",
    padding: "0 0 4px 8px",
    whiteSpace: "nowrap",
  };
  const td = {
    textAlign: "right",
    fontSize: 11,
    color: "#333",
    padding: "3px 0 3px 8px",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
  };
  return (
    /*#__PURE__*/ <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
      <table style={{ borderCollapse: "collapse", minWidth: "100%" }}>
        <thead>
          <tr>
            <th style={{ ...th, textAlign: "left", padding: "0 0 4px 0" }}>movement</th>
            <th style={{ ...th, textAlign: "left" }}>kit</th>
            <th style={th}>sess</th>
            <th style={th}>first</th>
            <th style={th}>peak</th>
            <th style={th}>now</th>
            <th style={th}>gain</th>
            <th style={th}>since ↑</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            /*#__PURE__*/ <tr key={r.movement} style={{ borderTop: "0.5px solid #f0f0ee" }}>
              <td style={{ ...td, textAlign: "left", padding: "3px 0", color: "#111" }}>
                {r.movement}
                {r.stalled && <span style={{ color: "#B03030", marginLeft: 4 }}>•</span>}
              </td>
              <td style={{ ...td, textAlign: "left", color: EQUIPMENT_COLOR[r.equipment] }}>
                {r.equipment.slice(0, 4).toLowerCase()}
              </td>
              <td style={td}>{r.sessions}</td>
              <td style={td}>{r.first}</td>
              <td style={td}>{r.peak}</td>
              <td style={td}>{r.current}</td>
              <td style={td}>{round1(r.gain_pct)}%</td>
              <td style={td}>{r.sessions_since_increase}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ fontSize: 10, color: "#aaa", marginTop: 6 }}>
        <span style={{ color: "#B03030" }}>•</span> stalled — no increase in{" "}
        {REPORT_STALL_SESSIONS} sessions or more.
      </div>
    </div>
  );
}
function ReportSection({ title, children }) {
  return (
    /*#__PURE__*/ <div style={{ ...S.card, marginBottom: 10 }}>
      <div style={{ ...S.label, margin: "0 0 8px" }}>{title}</div>
      {children}
    </div>
  );
}
function ProgressReport({ history }) {
  const report = useMemo(() => buildProgressReport(history), [history]);
  const em = report.equipmentMedians;
  const fmt = (k) => (em[k] ? round1(em[k].median_gain_pct) + "%" : "—");
  return (
    /*#__PURE__*/ <div>
      <div style={{ ...S.card, marginBottom: 10 }}>
        <div style={{ fontSize: 14, color: "#111", lineHeight: 1.45, marginBottom: 12 }}>
          {report.headline}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <ReportFigure value={report.sessions} label="sessions logged" />
          <ReportFigure value={fmt("Machine")} label="machine median gain" />
          <ReportFigure value={fmt("Dumbbell")} label="dumbbell median gain" />
          <ReportFigure value={report.recentPrs} label="PRs, last 2 months" />
        </div>
      </div>
      <ReportSection title="Gain by movement">
        <ReportGainChart rows={report.rows} />
      </ReportSection>
      <ReportSection title="PR rate by month">
        <ReportMonthChart report={report} />
      </ReportSection>
      <ReportSection title="Placement effect">
        <ReportPlacementChart rows={report.placement} />
      </ReportSection>
      <CardioTrendCard history={history} />
      <ReportSection title="Movement detail">
        <ReportTable rows={report.rows} />
      </ReportSection>
      <details style={{ ...S.card, marginBottom: 10 }}>
        <summary style={{ ...S.label, margin: 0, cursor: "pointer" }}>Methodology</summary>
        <div style={{ fontSize: 11, color: "#666", lineHeight: 1.55, marginTop: 10 }}>
          <p style={{ margin: "0 0 8px" }}>
            Working weight for a session is the heaviest weight logged with a rep count.
            Gain is (latest − first) ÷ first. Peak is the highest ever reached, so it
            differs from the current weight wherever one was reached and then backed off.
          </p>
          <p style={{ margin: "0 0 8px" }}>
            <strong>Gain ignores rep count by design.</strong> A movement that went from
            ten reps to six at the same load reads flat here. That is also why movements
            at the dumbbell rack's ceiling progress on reps instead — see the rep ladder.
          </p>
          <p style={{ margin: "0 0 8px" }}>
            A movement needs {REPORT_MIN_SESSIONS} logged sessions to appear. Stalled
            means {REPORT_STALL_SESSIONS} or more sessions since the working weight last
            exceeded its previous best; a movement that has never increased counts as
            zero rather than as its whole history. A PR is a session that exceeded the
            previous best, so a movement's first session is never one.
          </p>
          <p style={{ margin: "0 0 8px" }}>
            Placement compares the mean working weight in positions 1–
            {PLACEMENT_EARLY_MAX} against position {PLACEMENT_LATE_MIN} or later, and
            needs {PLACEMENT_MIN_OBS} observations split across both.
          </p>
          <p style={{ margin: 0 }}>
            <strong>These figures describe what happened.</strong> They are not the
            suggestion engine's view and deliberately exclude nothing — superset rounds,
            light days and rack substitutions are all counted, where the chip engine
            leaves them out because it is deciding what to lift next rather than
            recording what was lifted.
          </p>
        </div>
      </details>
    </div>
  );
}
function ProgressScreen({ history }) {
  const [showHandoff, setShowHandoff] = useState(false);
  // Collapsed by default: 43 weeks of log pushed every finding below the fold,
  // and the report above it is what the tab is now for.
  const [showWeeks, setShowWeeks] = useState(false);
  const [copied, setCopied] = useState(false);
  const weeks = groupByWeek(history);
  const handoffText = buildHandoff(history);
  const copyHandoff = () => {
    navigator.clipboard
      .writeText(handoffText)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        const ta = document.createElement("textarea");
        ta.value = handoffText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
  };
  const sessionsByType = {
    legs: 0,
    push: 0,
    pull: 0,
  };
  history.forEach((h) => {
    if (sessionsByType[h.type] !== undefined) sessionsByType[h.type]++;
  });
  const totalSets = history.reduce(
    (a, s) => a + s.movements.reduce((b, m) => b + m.sets.length, 0),
    0,
  );
  return (
    /*#__PURE__*/ <div>
      <ProgressReport history={history} />
      <div
        style={{
          display: "flex",
          gap: 8,
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        {[
          ["sessions", history.length],
          ["sets", totalSets],
          ["legs", sessionsByType.legs],
          ["push", sessionsByType.push],
          ["pull", sessionsByType.pull],
        ].map(([l, v]) => (
          /*#__PURE__*/ <div
            key={l}
            style={{
              flex: "1 1 60px",
              background: "#f5f5f3",
              borderRadius: 10,
              padding: "10px 8px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 20,
                fontWeight: 500,
                color: "#111",
              }}
            >
              {v}
            </div>
            <div
              style={{
                fontSize: 10,
                color: "#999",
                marginTop: 2,
              }}
            >
              {l}
            </div>
          </div>
        ))}
      </div>
      {weeks.length > 0 && (
        /*#__PURE__*/ <div style={{ ...S.card, marginBottom: 10 }}>
          <div
            onClick={() => setShowWeeks((v) => !v)}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              cursor: "pointer",
            }}
          >
            <div style={{ ...S.label, margin: 0 }}>Weekly breakdown</div>
            <div style={{ fontSize: 11, color: "#999" }}>
              {plural(weeks.length, "week")} {showWeeks ? "▾" : "▸"}
            </div>
          </div>
          {showWeeks && (
            /*#__PURE__*/ <div style={{ marginTop: 10 }}>
              {weeks.map((week, i) => (
                /*#__PURE__*/ <WeekCard
                  key={week.key}
                  week={week}
                  history={history}
                  defaultOpen={i === 0}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <div
        style={{
          ...S.card,
          marginTop: 4,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 4,
          }}
        >
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: "#111",
            }}
          >
            Coach handoff
          </div>
          <button
            onClick={() => setShowHandoff((o) => !o)}
            style={{
              fontSize: 11,
              color: "#999",
              background: "none",
              border: "none",
              cursor: "pointer",
            }}
          >
            {showHandoff ? "hide" : "preview"}
          </button>
        </div>
        <div
          style={{
            fontSize: 12,
            color: "#999",
            marginBottom: 10,
          }}
        >
          Copy into a new Claude chat to resume coaching.
        </div>
        {showHandoff && (
          /*#__PURE__*/ <pre
            style={{
              fontSize: 10,
              color: "#555",
              background: "#f5f5f3",
              borderRadius: 8,
              padding: 10,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              maxHeight: 200,
              overflowY: "auto",
              marginBottom: 10,
            }}
          >
            {handoffText}
          </pre>
        )}
        <button
          onClick={copyHandoff}
          style={{
            width: "100%",
            padding: 10,
            background: copied ? "#3B6D11" : "#111",
            color: "#fff",
            border: "none",
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 500,
            cursor: "pointer",
            transition: "background .2s",
          }}
        >
          {copied ? "✓ copied to clipboard" : "copy handoff summary"}
        </button>
      </div>
    </div>
  );
}
function SyncPanel({ history, setHistory, onSynced }) {
  const [cfg, setCfg] = useState(() => loadSyncCfg());
  // Expanded by default until a token is configured — collapsed-by-default
  // meant most people never found this panel at all.
  const [show, setShow] = useState(() => !loadSyncCfg().token);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const upd = (k, v) => {
    const next = {
      ...cfg,
      [k]: v,
    };
    setCfg(next);
    saveSyncCfg(next);
  };
  const doPush = async () => {
    setBusy(true);
    setStatus("pushing...");
    const r = await syncPush(cfg, history);
    recordSyncOutcome("push", r.ok, r.err, r.ok);
    if (onSynced) onSynced();
    setStatus(r.ok ? "✓ pushed " + r.count + " sessions" : "✗ " + r.err);
    setBusy(false);
  };
  const doPull = async () => {
    setBusy(true);
    setStatus("pulling...");
    const r = await syncPull(cfg);
    recordSyncOutcome("pull", r.ok, r.err, r.ok);
    if (onSynced) onSynced();
    if (!r.ok) {
      setStatus("✗ " + r.err);
      setBusy(false);
      return;
    }
    const merged = mergeSessions(history, r.sessions);
    const added = merged.length - history.length;
    setHistory(merged);
    saveData(merged);
    setStatus("✓ pulled " + r.sessions.length + ", merged +" + added);
    setBusy(false);
  };
  const doReplaceFromRemote = async () => {
    if (
      !window.confirm(
        "Replace local history with sessions.json from GitHub? This overwrites everything on this device, including anything not yet pushed, and can't be undone.",
      )
    )
      return;
    setBusy(true);
    setStatus("replacing from remote...");
    const r = await syncPull(cfg);
    recordSyncOutcome("pull", r.ok, r.err, r.ok);
    if (onSynced) onSynced();
    if (!r.ok) {
      setStatus("✗ " + r.err);
      setBusy(false);
      return;
    }
    setHistory(r.sessions);
    saveData(r.sessions);
    setStatus("✓ replaced local with " + r.sessions.length + " remote sessions");
    setBusy(false);
  };
  const inp = {
    width: "100%",
    padding: "8px 10px",
    border: "0.5px solid #ddd",
    borderRadius: 8,
    fontSize: 16,
    color: "#111",
    background: "#fff",
    outline: "none",
    marginBottom: 6,
  };
  const btn = (extra) => ({
    flex: 1,
    padding: "10px 12px",
    border: "none",
    borderRadius: 8,
    fontSize: 13,
    fontWeight: 600,
    color: "#fff",
    cursor: busy ? "default" : "pointer",
    opacity: busy ? 0.6 : 1,
    ...extra,
  });
  return (
    /*#__PURE__*/ <div
      style={{
        border: "0.5px solid #e5e5e3",
        borderRadius: 12,
        padding: 12,
        marginTop: 12,
        background: "#fafafa",
      }}
    >
      <div
        onClick={() => setShow((v) => !v)}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: "pointer",
        }}
      >
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            color: "#666",
          }}
        >
          Sync · GitHub
        </span>
        <span
          style={{
            fontSize: 12,
            color: "#999",
          }}
        >
          {show ? "▲" : "▼"}
        </span>
      </div>
      {show && (
        /*#__PURE__*/ <div
          style={{
            marginTop: 10,
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: "#888",
              marginBottom: 8,
              lineHeight: 1.4,
            }}
          >
            Fine-grained PAT, Contents: read+write, this repo only. Stored on
            this device only - never committed.
          </div>
          <input
            type="password"
            value={cfg.token}
            placeholder="github_pat_..."
            onChange={(e) => upd("token", e.target.value.trim())}
            style={inp}
          />
          <input
            value={cfg.repo}
            placeholder="owner/repo"
            onChange={(e) => upd("repo", e.target.value.trim())}
            style={inp}
          />
          <input
            value={cfg.path}
            placeholder="sessions.json"
            onChange={(e) => upd("path", e.target.value.trim())}
            style={inp}
          />
          <input
            value={cfg.branch}
            placeholder="main"
            onChange={(e) => upd("branch", e.target.value.trim())}
            style={inp}
          />
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              color: "#555",
              margin: "4px 0 10px",
            }}
          >
            <input
              type="checkbox"
              checked={!!cfg.auto}
              onChange={(e) => upd("auto", e.target.checked)}
            />
            Auto-push when a session is finished
          </label>
          <div
            style={{
              display: "flex",
              gap: 8,
            }}
          >
            <button
              onClick={doPush}
              disabled={busy}
              style={btn({
                background: "#111",
              })}
            >
              push now
            </button>
            <button
              onClick={doPull}
              disabled={busy}
              style={btn({
                background: "#555",
              })}
            >
              pull + merge
            </button>
          </div>
          <button
            onClick={doReplaceFromRemote}
            disabled={busy}
            style={{
              width: "100%",
              padding: "8px 12px",
              border: "0.5px solid #E8B4A6",
              borderRadius: 8,
              background: "#fff",
              fontSize: 12,
              fontWeight: 600,
              color: "#B91C1C",
              cursor: busy ? "default" : "pointer",
              opacity: busy ? 0.6 : 1,
              marginTop: 8,
            }}
          >
            replace local from remote
          </button>
          <div
            style={{
              fontSize: 10,
              color: "#aaa",
              marginTop: 4,
              lineHeight: 1.4,
            }}
          >
            Destructive — overwrites this device's history with
            sessions.json. mergeSessions is additive-only, so a local delete
            can't otherwise be undone by pulling; use this when you deleted a
            session by mistake and the repo still has it.
          </div>
          {status && (
            /*#__PURE__*/ <div
              style={{
                fontSize: 12,
                marginTop: 8,
                color: status.indexOf("✗") === 0 ? "#B91C1C" : "#3B6D11",
                wordBreak: "break-word",
              }}
            >
              {status}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function HistoryScreen({ history, setHistory }) {
  const [open, setOpen] = useState({});
  const toggle = (id) =>
    setOpen((o) => ({
      ...o,
      [id]: !o[id],
    }));
  const del = (target) => {
    // Match the exact record (id collisions exist in legacy data, so id alone is unsafe)
    let removed = false;
    const updated = history.filter((h) => {
      if (removed) return true;
      const same =
        h === target ||
        (h.id === target.id &&
          h.type === target.type &&
          h.date === target.date);
      if (same) {
        removed = true;
        return false;
      }
      return true;
    });
    setHistory(updated);
    saveData(updated);
  };
  if (!history.length)
    return (
      /*#__PURE__*/ <div
        style={{
          textAlign: "center",
          padding: "40px 16px",
          color: "#aaa",
          fontSize: 13,
        }}
      >
        No sessions logged yet.
      </div>
    );
  return (
    /*#__PURE__*/ <div>
      <div
        style={{
          fontSize: 12,
          color: "#999",
          marginBottom: 12,
        }}
      >
        {history.length} session{history.length !== 1 ? "s" : ""} logged
      </div>
      {history.map((entry) => {
        const s = sess(entry.type);
        const totalSets = entry.movements.reduce(
          (a, m) => a + m.sets.length,
          0,
        );
        const isOpen = open[entry.id];
        return (
          /*#__PURE__*/ <div
            key={entry.id}
            style={{
              border: "0.5px solid #e5e5e3",
              borderRadius: 10,
              marginBottom: 8,
              overflow: "hidden",
            }}
          >
            <div
              onClick={() => toggle(entry.id)}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "11px 12px",
                background: "#f9f9f8",
                cursor: "pointer",
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: "#111",
                  }}
                >
                  {entry.label} · {entry.date}
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: "#999",
                    marginTop: 2,
                  }}
                >
                  {plural(entry.movements.length, "movement")} ·{" "}
                  {plural(totalSets, "set")}
                  {formatSessionDuration(entry)
                    ? " · ⏱ " + formatSessionDuration(entry)
                    : ""}
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Badge label={entry.label} color={s.color} bg={s.bg} />
                <span
                  style={{
                    fontSize: 11,
                    color: "#bbb",
                    transform: isOpen ? "rotate(180deg)" : "none",
                    display: "inline-block",
                    transition: "transform .15s",
                  }}
                >
                  ▼
                </span>
              </div>
            </div>
            {isOpen && (
              /*#__PURE__*/ <div
                style={{
                  padding: "12px",
                  background: "#fff",
                }}
              >
                {entry.movements.map((m) => (
                  /*#__PURE__*/ <div
                    key={m.name}
                    style={{
                      marginBottom: 10,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#333",
                        marginBottom: 4,
                      }}
                    >
                      {m.name}
                    </div>
                    {m.skipped && (
                      /*#__PURE__*/ <div
                        style={{
                          fontSize: 12,
                          color: "#aaa",
                          padding: "2px 0",
                        }}
                      >
                        skipped — {m.skipReason || "no reason given"}
                      </div>
                    )}
                    {m.sets.map((s, i) => (
                      /*#__PURE__*/ <div
                        key={i}
                        style={{
                          fontSize: 12,
                          color: "#777",
                          padding: "2px 0",
                        }}
                      >
                        S{s.set}: {s.weight ? s.weight + " lb" : "—"} × {s.reps || "—"} reps{s.rpe ? ` · RPE ${s.rpe}` : ""}
                        {s.note ? (
                          /*#__PURE__*/ <span
                            style={{ fontStyle: "italic", color: "#aaa" }}
                          >
                            {" · "}
                            {s.note}
                          </span>
                        ) : (
                          ""
                        )}
                      </div>
                    ))}
                    {m.note && (
                      /*#__PURE__*/ <div
                        style={{
                          fontSize: 12,
                          color: "#aaa",
                          fontStyle: "italic",
                          padding: "2px 0",
                        }}
                      >
                        {m.note}
                      </div>
                    )}
                  </div>
                ))}
                {hasCardioData(entry.cardio) && (
                  /*#__PURE__*/ <div
                    style={{
                      fontSize: 12,
                      color: "#3B6D11",
                      borderTop: "0.5px solid #eee",
                      paddingTop: 8,
                      marginTop: 4,
                    }}
                  >
                    🏃 {formatCardio(entry.cardio)}
                  </div>
                )}
                {entry.note && (
                  /*#__PURE__*/ <div
                    style={{
                      fontSize: 12,
                      color: "#999",
                      borderTop: "0.5px solid #eee",
                      paddingTop: 8,
                      marginTop: 4,
                      fontStyle: "italic",
                    }}
                  >
                    {entry.note}
                  </div>
                )}
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        "Delete this session? This can't be undone.",
                      )
                    )
                      del(entry);
                  }}
                  style={{
                    marginTop: 10,
                    padding: "5px 12px",
                    border: "0.5px solid #D85A30",
                    borderRadius: 8,
                    background: "none",
                    color: "#D85A30",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  delete session
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── App ───────────────────────────────────────────────────────────────────────
const TABS = ["session", "block", "progress", "history"];
function App() {
  const [tab, setTab] = useState("session");
  const [history, setHistory] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [syncLast, setSyncLast] = useState(() => loadSyncLast());
  const refreshSyncLast = () => setSyncLast(loadSyncLast());
  useEffect(() => {
    const saved = loadData();
    const cfg = loadSyncCfg();
    const hasRemote = !!(cfg.repo && cfg.path);
    // No local history yet and a remote is configured: sessions.json is the
    // only source of truth in that case, so hold the loading state until the
    // pull resolves instead of flashing an empty history first.
    const waitingOnRemote = saved.length === 0 && hasRemote;
    if (!waitingOnRemote) {
      setHistory(saved);
      setLoaded(true);
    }
    if (hasRemote) {
      syncPull(cfg).then((r) => {
        let resolved = saved;
        let addedCount = 0;
        if (r.ok && r.sessions && r.sessions.length) {
          const merged = mergeSessions(saved, r.sessions);
          addedCount = merged.length - saved.length;
          if (addedCount > 0) {
            resolved = merged;
            saveData(merged);
          }
        }
        // Opening the app silently pulls in the background — only count it
        // as a "sync" worth stamping if it actually merged something new.
        recordSyncOutcome("pull", r.ok, r.err, r.ok && addedCount > 0);
        refreshSyncLast();
        if (waitingOnRemote) {
          setHistory(resolved);
          setLoaded(true);
        } else if (resolved !== saved) {
          setHistory(resolved);
        }
      });
    }
  }, []);
  if (!loaded)
    return (
      /*#__PURE__*/ <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: 200,
          fontSize: 13,
          color: "#aaa",
        }}
      >
        Loading...
      </div>
    );
  return (
    /*#__PURE__*/ <div
      style={{
        maxWidth: 480,
        margin: "0 auto",
        padding: "12px 12px 40px",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: 3,
          marginBottom: 16,
          background: "#f0ede8",
          borderRadius: 10,
          padding: 4,
        }}
      >
        {TABS.map((t) => (
          /*#__PURE__*/ <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              flex: 1,
              padding: "8px 0",
              border: "none",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: tab === t ? 600 : 400,
              background: tab === t ? "#fff" : "transparent",
              color: tab === t ? "#111" : "#888",
              cursor: "pointer",
              boxShadow: tab === t ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              transition: "all .15s",
            }}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {tab === "session" && (
        /*#__PURE__*/ <SessionScreen
          history={history}
          setHistory={setHistory}
          syncLast={syncLast}
          onSynced={refreshSyncLast}
        />
      )}
      {tab === "block" && /*#__PURE__*/ <BlockScreen history={history} />}
      {tab === "progress" && (
        /*#__PURE__*/ <ProgressScreen history={history} />
      )}
      {tab === "history" && (
        /*#__PURE__*/ <HistoryScreen
          history={history}
          setHistory={setHistory}
        />
      )}
      <div
        style={{
          textAlign: "center",
          fontSize: 10,
          color: "#ccc",
          marginTop: 24,
        }}
      >
        {formatBuildStamp()}
      </div>
    </div>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(
  /*#__PURE__*/ <App />,
);
