#!/usr/bin/env node
// Validation bar from CLAUDE.md, run as `npm test`. Two tiers:
//   1-5: artifact validation — is index.html a well-formed, non-stale build
//        of src/app.jsx. Every check must pass; static checks alone are not
//        enough (a build can pass grep/node --check and still white-screen
//        at runtime), which is why step 4 (headless mount) is not skippable.
//   6+:  behavior tests — does the app actually do the right thing at
//        runtime. Each is its own standalone script (also runnable directly,
//        e.g. `npm run test:sync-last`) invoked here as a subprocess so
//        `npm test` stays the one command that runs everything. New
//        behavior test scripts MUST be registered here — see CLAUDE.md
//        "Validation bar" for why (this is the second time one has landed
//        outside the default command).
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");
const html = fs.readFileSync(indexPath, "utf8");

let failed = false;
function check(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed = true;
    console.error(`FAIL: ${name}`);
    console.error("  " + String(err.message || err).split("\n").join("\n  "));
  }
}

// 1. Extract the app's inline script (3rd of 3 inline <script> blocks) and
//    syntax-check it.
const scriptTagLines = [];
html.split("\n").forEach((line, i) => {
  if (/^\s*<script>/.test(line) || /^<\/script>/.test(line)) {
    scriptTagLines.push(i + 1);
  }
});
if (scriptTagLines.length !== 6) {
  throw new Error(
    `expected 3 inline <script> blocks (6 tag lines), found ${scriptTagLines.length / 2}`,
  );
}
const [, , , , appStart, appEnd] = scriptTagLines;
const lines = html.split("\n");
const appScriptBody = lines
  .slice(appStart - 1, appEnd - 1)
  .join("\n")
  .replace(/^\s*<script>/, "");
const extractedPath = path.join(repoRoot, "build_tmp", "app.extracted.js");
fs.mkdirSync(path.dirname(extractedPath), { recursive: true });
fs.writeFileSync(extractedPath, appScriptBody + "\n");

check("1. app script syntax (node --check)", () => {
  execFileSync(process.execPath, ["--check", extractedPath], { stdio: "pipe" });
});

// 2. zero line-start import statements
check("2. zero import statements", () => {
  const matches = html.match(/^\s*import /gm) || [];
  if (matches.length !== 0) {
    throw new Error(`found ${matches.length} import statement(s)`);
  }
});

// 3. zero automatic-runtime references
check("3. zero react/jsx-runtime references", () => {
  const matches = html.match(/react\/jsx-runtime/g) || [];
  if (matches.length !== 0) {
    throw new Error(`found ${matches.length} reference(s) to react/jsx-runtime`);
  }
});

// 4. headless mount smoke test
check("4. headless mount (smoke.js)", () => {
  execFileSync(process.execPath, [path.join(repoRoot, "smoke.js"), indexPath], {
    stdio: "pipe",
  });
});

// 5. staleness check — a prior cycle committed source changes across six
// phases but never re-ran `npm run build`, so the live index.html stayed
// unchanged while npm test passed anyway (it only validates whatever
// index.html currently contains). Rebuild to a temp path and diff against
// the committed file. BUILD_INFO's sha/builtAt are expected to differ on
// every rebuild (see CLAUDE.md "Version stamp") so those two fields are
// normalized out before comparing — this check is about src/app.jsx vs.
// index.html divergence, not build-stamp churn.
check("5. index.html matches a fresh build of src/app.jsx (staleness)", () => {
  const rebuiltPath = path.join(repoRoot, "build_tmp", "index.rebuilt.html");
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "build.js"), rebuiltPath],
    { stdio: "pipe" },
  );
  const rebuilt = fs.readFileSync(rebuiltPath, "utf8");

  const normalize = (s) =>
    s
      .replace(/sha: "[^"]*"/, 'sha: "__SHA__"')
      .replace(/builtAt: "[^"]*"/, 'builtAt: "__BUILT_AT__"');

  if (normalize(html) !== normalize(rebuilt)) {
    throw new Error(
      "committed index.html does not match a fresh build of src/app.jsx — run `npm run build` and commit the result",
    );
  }
});

// ── Behavior test tier ──────────────────────────────────────────────────
// Each script below mounts index.html in jsdom and asserts actual runtime
// behavior (not just artifact shape). Kept as separate standalone files —
// each also has its own `npm run test:*` entry for fast iteration — but
// invoked here too so `npm test` alone is a complete run. See CLAUDE.md
// "Validation bar" before adding a new one.

// 6. last-sync timestamp tracking (see CLAUDE.md "Sync layer" -> "Last-sync
// display"): a mount-time pull with 0 new sessions must not advance
// at_sync_last.at; a successful push must.
check("6. sync-last timestamp behavior (test-sync-last.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-sync-last.js")],
    { stdio: "pipe" },
  );
});

// 7. target picker (see CLAUDE.md "Target picker"): opener ramp shape and
// clamping, deriveCurrentWeight/deriveSetCount history derivation, all
// four suggestChip rules, the positional up->hold downgrade, and that
// finishing a session persists targetWeight/chipChoice/suggested.
check("7. target picker behavior (test-target-picker.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-target-picker.js")],
    { stdio: "pipe" },
  );
});

// 8. supersets (see CLAUDE.md "Supersets"): all four pre-seeded pairs render
// as a combined card, each movement in a pair keeps its own chips/ramp,
// finish() persists a shared supersetId, unlinking breaks the pair without
// discarding logged data, and a non-pre-seeded pair can be linked manually.
check("8. superset behavior (test-superset.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-superset.js")],
    { stdio: "pipe" },
  );
});

// 9. skip (see CLAUDE.md "Skip"): skipping renders collapsed with the
// reason, "other" reveals free text, un-skip is reversible, finish() keeps
// a zero-set skipped movement and persists skipped/skipReason, and the
// coach summary/handoff both surface skips (handoff also aggregates
// all-time skip counts per movement).
check("9. skip behavior (test-skip.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-skip.js")],
    { stdio: "pipe" },
  );
});

// 10. cardio machine default (see CLAUDE.md "Cardio finisher fields"): the
// dropdown defaults to Stairmaster (full option list still available), an
// otherwise-untouched session still omits the cardio key entirely, and
// filling one field records the default machine alongside it.
check("10. cardio machine default behavior (test-cardio-default.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-cardio-default.js")],
    { stdio: "pipe" },
  );
});

// 11. shared dumbbell steps array (see CLAUDE.md "Target picker"): all 7
// dumbbell movements use the rack's real available weights (5s to 50 plus
// 12), machine/cable movements keep their plain increment, and chips step
// through adjacent array entries in the live app.
check("11. dumbbell steps behavior (test-dumbbell-steps.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-dumbbell-steps.js")],
    { stdio: "pipe" },
  );
});

// 12. ramp shape scales with QUEUE POSITION (see CLAUDE.md "Target picker"):
// the four tabulated patterns (opener / position 2+ / superset member /
// 2-set movement), the <=1 floor, and — in the live app — the opener's full
// ramp, a position-2+ movement's single build set, a reorder regenerating
// both the promoted and displaced movements' ramps, and a superset pair's
// four warmup-free rounds.
check("12. ramp shape behavior (test-ramp-shapes.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-ramp-shapes.js")],
    { stdio: "pipe" },
  );
});

// 13. superset Phase 3a/3b (see CLAUDE.md "Supersets"): a free-weight pair
// shares one weight (and unlink/link weights toggles it), a mixed pair
// never shares weight, and "+ add round" appends a set to both movements.
check("13. superset Phase 3a/3b behavior (test-superset-phase3.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-superset-phase3.js")],
    { stdio: "pipe" },
  );
});

// 14. explicit set logging (see CLAUDE.md "Explicit set logging"): no log
// button exists, weight/reps alone never logs, filling in RPE and losing
// focus auto-logs (locks inputs, shows x), x reverts to uncommitted, and
// finish() only persists logged sets.
check("14. explicit set logging behavior (test-explicit-logging.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-explicit-logging.js")],
    { stdio: "pipe" },
  );
});

// 15. unavailable weight fallback (see CLAUDE.md "Target picker"): tapping
// "unavailable" shifts the whole ramp to the nearest step down, is
// re-tappable, finish() persists substituted: true only on the affected
// movement, and it works per-movement inside a superset pair.
check("15. unavailable weight fallback behavior (test-unavailable-weight.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-unavailable-weight.js")],
    { stdio: "pipe" },
  );
});

// 16. cardio progress tracking (see CLAUDE.md "Cardio finisher fields"): a
// Progress-tab trend grouped by machine with duration/level/RPE visible,
// absent with no cardio data, and buildHandoff's CARDIO TRENDS section
// mirrors both.
check("16. cardio trend behavior (test-cardio-trend.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-cardio-trend.js")],
    { stdio: "pipe" },
  );
});

// 17. rep-range-aware suggestion logic (see CLAUDE.md "Target picker"): the
// named Chest Press Aug 11 fixture yields hold not down, the fresh-jump
// consolidation carve-out and its jump-specific boundary, the first-two-
// positions guard on the positional downgrade, and substituted movements
// ignored when deriving the current working weight.
check("17. rep-range suggestion behavior (test-suggestion-rep-range.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-suggestion-rep-range.js")],
    { stdio: "pipe" },
  );
});

// 18. superset-aware progression (see CLAUDE.md "Target picker"): superset
// sessions excluded from working-weight derivation (the Hammer Curl fixture
// derives 25, not the 15 lb weight-matched superset round), the best
// qualifying session in a three-session window rather than the most recent
// one, substituted sessions confirmed excluded, a superset-only movement
// still progressing, and the RPE-8 plateau rule (the Seated Row fixture
// suggests up) without misfiring on a fresh jump or outranking RPE 9.
check("18. superset-aware progression behavior (test-superset-progression.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-superset-progression.js")],
    { stdio: "pipe" },
  );
});

// 19. movement library and optional adds (see CLAUDE.md "Movement library"):
// the library covers all 27 movements ever logged (derived from sessions.json
// at test time, not hardcoded) and every entry is usable, overlapping
// historical names stay distinct, an optional movement can be added to a live
// session and gets working chips, a newly defined movement persists, and
// dumbbell weight fields are labelled per hand while machine fields aren't.
check("19. movement library behavior (test-movement-library.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-movement-library.js")],
    { stdio: "pipe" },
  );
});

// 20. session timer (see CLAUDE.md "Session timer"): the wall-clock
// arithmetic (pause banks, resume continues, lifting/cardio accrue
// separately), the timer starting automatically alongside the rest target,
// a reload mid-session coming back with its paused state and elapsed time
// intact, a timer left running counting the time the app was away, and
// finish() persisting durationMin/liftingMin/cardioMin into history and the
// coach handoff while pre-timer records render nothing.
check("20. session timer behavior (test-session-timer.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-session-timer.js")],
    { stdio: "pipe" },
  );
});

// 21. chart windowing (see CLAUDE.md "Chart windowing"): windowSlice's
// newest-12 default, half-window pan with overlap, clamping at both ends and
// the 12/25/all presets; a per-movement window counting sessions CONTAINING
// that movement rather than calendar sessions; the live Block-tab chart
// re-windowing on preset and pan; no controls when everything already fits;
// and the cardio trend view windowed the same way.
check("21. chart windowing behavior (test-chart-windowing.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-chart-windowing.js")],
    { stdio: "pipe" },
  );
});

// 22. cardio skip and substitution (see CLAUDE.md "Cardio finisher fields"):
// a skipped finisher counts as data while an untouched one still doesn't, the
// skip is excluded from the trend but kept on the record and in the handoff,
// skipping offers one-tap machine substitution first, the skip is reversible,
// and finish() persists it without breaking the omitted-when-empty contract.
check("22. cardio skip behavior (test-cardio-skip.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-cardio-skip.js")],
    { stdio: "pipe" },
  );
});

// 23. the 45-minute cardio reminder (see CLAUDE.md "Session timer" → "Cardio
// reminder"): fires at 45 minutes of lifting and not before, never switches
// automatically, is non-blocking, dismisses quietly and returns exactly once
// well later before going silent for good, persists the dismissal to the
// draft, and is derived from elapsed time so backgrounding past the mark
// finds it due rather than missed.
check("23. cardio reminder behavior (test-cardio-reminder.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-cardio-reminder.js")],
    { stdio: "pipe" },
  );
});

// Check #24 — one-tap light day. A lighter session was always expressible by
// tapping `down` six or seven times, so in practice it got logged as a normal
// session with weights hand-edited downward, which reads back as regression.
// Asserts the offer is withdrawn once a set is logged, that one tap steps each
// movement down by its OWN rack step or machine increment (not a flat
// subtraction), that a skipped movement is left alone, that undo restores the
// unchosen chip rows, that the record keeps `deload` distinct from
// `substituted`, and — the point of the feature — that a deload session moves
// neither the baseline nor the suggestion, with a negative control proving the
// exclusion is what does that.
check("24. light day behavior (test-light-day.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-light-day.js")],
    { stdio: "pipe" },
  );
});

// Check #25 — one-tap movement substitution. The cardio finisher has offered
// a machine switch ahead of its skip reasons since Sep 8 2026; a strength
// movement had only "skip", so the log shows the swap improvised by hand (Oct
// 5 2026 defined "Dumbbell Curl" mid-session because the silver bar for cable
// curls was in use, which then had to be promoted into the library). Asserts
// the alternates are same-group, usable, exclude today's movements, are
// ordered most-recently-logged first (an invariant, not a frozen list), reach
// a movement inside a pre-seeded pair without breaking the pairing, record
// `swappedFor` and surface it in the handoff, and are withheld once sets are
// logged.
check("25. movement swap behavior (test-movement-swap.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-movement-swap.js")],
    { stdio: "pipe" },
  );
});

// Check #26 — Session-tab chrome. Not logic, but all screen real estate on a
// phone held in one hand mid-set, and all of it was wrong at once on Dec 6
// 2026: the rest protocol wrapped to four lines above the clock, the two stat
// tiles read "0" and "0" for the whole first movement, the start buttons gave
// no hint which session was due, and four places said "1 sessions".
check("26. session screen chrome (test-session-chrome.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-session-chrome.js")],
    { stdio: "pipe" },
  );
});

// Check #27 — Rep ladder at a ceiling. Ceiling detection already refused an
// `up` chip at the top of the rack, but "no increase offered" is not a
// progression: DB Row logged 50x8,8,8,8 four sessions running with nothing to
// aim at. At a ceiling the chips become rep targets. The enrolled roster is
// asserted as an invariant rather than a frozen list, since the owner training
// is what changes it.
check("27. rep ladder at a ceiling (test-rep-ladder.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-rep-ladder.js")],
    { stdio: "pipe" },
  );
});

// Check #28 — the Progress-tab report. The Progress tab was 16,200px of log
// with no synthesis: it recorded what happened and said nothing about what it
// meant. The report is DERIVED from the session array the app already holds,
// so it recomputes on every sync rather than freezing a dashboard. Pinned
// against scripts/fixtures/report-reference-2026-12-13.json, with the live log
// filtered to that cutoff so new sessions cannot invalidate the fixture.
check("28. progress report (test-progress-report.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-progress-report.js")],
    { stdio: "pipe" },
  );
});

// 29. The per-movement weight floor: three notes in the log retire a weight
// outright, and the `down` chip could still offer one. Also pins that NO other
// movement gained a floor -- two notes use similar language but are rack
// availability on one day, which `substituted` already handles.
check("29. weight floor (test-weight-floor.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-weight-floor.js")],
    { stdio: "pipe" },
  );
});

// 30. The Session tab's weekly session count: four is the target, three the
// floor, Monday to Sunday, derived from history with no new storage. The
// substance of the check is that it stays a STATUS LINE and never styles a
// week in progress as a failure.
check("30. weekly session count (test-weekly-count.js)", () => {
  execFileSync(
    process.execPath,
    [path.join(repoRoot, "scripts", "test-weekly-count.js")],
    { stdio: "pipe" },
  );
});

process.exit(failed ? 1 : 0);
