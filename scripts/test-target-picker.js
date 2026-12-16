#!/usr/bin/env node
// Behavioral jsdom check for the target picker (see CLAUDE.md "Target
// picker" — CHANGES.md Aug 10 2026, Phase 2). Not part of the `npm test`
// artifact tier; registered as a validation bar behavior check (like
// test-sync-last.js) so `npm test` alone still runs it.
//
// Covers, against fixture history:
//   - buildRamp produces the exact two-weight 5-set shape [E, E, T, T, T]
//     and clamps at the lowest available increment.
//   - deriveCurrentWeight: heaviest qualifying weight across the last three
//     eligible sessions; falls back to BLOCK.current with no history. (See
//     test-superset-progression.js for the windowing and superset-exclusion
//     rules themselves.)
//   - suggestChip's four rules (up / hold / down / <2 sessions -> hold).
//   - applyPositionalDowngrade: up -> hold only in the last two positions.
//   - applyCeilingDowngrade: up -> hold once the rack has no heavier pair.
//   - End-to-end: tapping a chip in a live session and finishing persists
//     targetWeight/chipChoice/suggested on the record.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");

async function mount(seed) {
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
  window.confirm = () => true;
  if (seed) window.localStorage.setItem("at_workout_stable", JSON.stringify({ history: seed }));
  await new Promise((r) => window.setTimeout(r, 100));
  return { window, errors };
}

// Fixture sessions for "Leg Press" (increment 15, target reps 10).
// Dates ascending so the most recent is listed last; suggestChip/derive*
// sort internally so the order here doesn't matter for correctness.
function legPressSession(date, weight, reps, rpe, totalSets) {
  const sets = [];
  for (let i = 0; i < totalSets; i++) {
    // Only the last set is the "working" set at `weight`/`reps`/`rpe` —
    // earlier ones are lighter warmup/build filler, consistent with how a
    // real ramp is logged.
    const isLast = i === totalSets - 1;
    sets.push({
      set: i + 1,
      weight: String(isLast ? weight : Math.max(weight - 15, 15)),
      reps: String(isLast ? reps : 10),
      rpe: isLast ? String(rpe) : "",
      note: "",
    });
  }
  return { id: date.length, type: "legs", label: "Legs", date, note: "", movements: [{ name: "Leg Press", sets, note: "", order: 0 }] };
}

async function checkRampShape() {
  const { window, errors } = await mount(null);
  if (errors.length) throw new Error("jsdom errors on mount: " + errors.join("; "));
  const mov = { name: "Leg Press", reps: 10, increment: 15, current: "185 lb" };
  // Two weights, never three (CHANGES-2026-09-13 Phase 1): 5 sets is
  // [E, E, T, T, T].
  const ramp = window.buildRamp(mov, 185, { setCount: 5 });
  const shape = ramp.map((s) => s.weight);
  if (JSON.stringify(shape) !== JSON.stringify(["170", "170", "185", "185", "185"])) {
    throw new Error("ramp shape wrong: " + JSON.stringify(shape));
  }
  if (JSON.stringify(ramp.map((s) => s.type)) !== JSON.stringify(["E", "E", "W", "W", "W"])) {
    throw new Error("ramp types wrong: " + JSON.stringify(ramp.map((s) => s.type)));
  }
  // Clamp: a target near the increment must not go negative/zero.
  const clamped = window.buildRamp(mov, 20, { setCount: 5 });
  if (clamped.some((s) => Number(s.weight) < 15)) {
    throw new Error("ramp did not clamp at the lowest increment: " + JSON.stringify(clamped.map((s) => s.weight)));
  }
  console.log("PASS: buildRamp two-weight 5-set shape and clamping (see test-ramp-shapes.js for the full table)");
  window.close();
}

async function checkDeriveCurrentWeightAndSetCount() {
  const history = [
    legPressSession("Aug 1, 2026", 185, 10, 7, 5),
    legPressSession("Aug 4, 2026", 185, 10, 6, 5),
    legPressSession("Aug 7, 2026", 200, 10, 7, 4),
  ];
  const { window, errors } = await mount(history);
  const mov = { name: "Leg Press", reps: 10, increment: 15, current: "185 lb" };
  const current = window.deriveCurrentWeight(history, mov);
  if (current !== 200) throw new Error(`expected deriveCurrentWeight 200 (best qualifying session in the window), got ${current}`);
  console.log("PASS: deriveCurrentWeight uses the best qualifying session in the last three (200)");

  // (deriveSetCount is gone — set counts are authored per movement now, see
  // test-ramp-shapes.js. Nothing derives them from history any more.)

  const noHistoryWeight = window.deriveCurrentWeight([], mov);
  if (noHistoryWeight !== 185) throw new Error(`expected fallback to BLOCK.current (185), got ${noHistoryWeight}`);
  console.log("PASS: deriveCurrentWeight falls back to BLOCK.current with no history");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkSuggestionRules() {
  const { window } = await mount(null);

  // Rule: fewer than two prior sessions -> hold.
  let h = [legPressSession("Aug 7, 2026", 185, 10, 7, 5)];
  if (window.suggestChip(h, "Leg Press", 10) !== "hold") {
    throw new Error("expected 'hold' with <2 prior sessions");
  }
  console.log("PASS: <2 prior sessions -> hold");

  // Rule: both sessions hit target reps at RPE <=7 -> up.
  h = [legPressSession("Aug 1, 2026", 185, 10, 6, 5), legPressSession("Aug 4, 2026", 185, 10, 7, 5)];
  if (window.suggestChip(h, "Leg Press", 10) !== "up") {
    throw new Error("expected 'up' when both sessions clean at RPE<=7");
  }
  console.log("PASS: both sessions hit target at RPE<=7 -> up");

  // Rule: last session hit target reps at RPE 8 -> hold.
  h = [legPressSession("Aug 1, 2026", 185, 10, 6, 5), legPressSession("Aug 4, 2026", 185, 10, 8, 5)];
  if (window.suggestChip(h, "Leg Press", 10) !== "hold") {
    throw new Error("expected 'hold' when last session hit target at RPE 8");
  }
  console.log("PASS: last session hit target at RPE 8 -> hold");

  // Rule: last session missed the rep range's floor (target - 2 = 8 for a
  // 10-rep target) at the SAME weight as before (not a fresh jump) -> down.
  // See test-suggestion-rep-range.js (CHANGES.md Aug 19 2026, Phase 7) for
  // the full rep-range-aware ruleset -- a miss of the exact target but not
  // the floor (e.g. 8 reps at a 10-rep target) is a pass now, not a miss.
  h = [legPressSession("Aug 1, 2026", 185, 10, 7, 5), legPressSession("Aug 4, 2026", 185, 6, 8, 5)];
  if (window.suggestChip(h, "Leg Press", 10) !== "down") {
    throw new Error("expected 'down' when last session missed the rep range's floor");
  }
  console.log("PASS: last session missed the rep range's floor -> down");

  // Rule: any (qualifying) working set at RPE>=9 -> down, even if reps hit.
  h = [legPressSession("Aug 1, 2026", 185, 10, 7, 5), legPressSession("Aug 4, 2026", 185, 10, 9, 5)];
  if (window.suggestChip(h, "Leg Press", 10) !== "down") {
    throw new Error("expected 'down' when last session's top set hit RPE 9");
  }
  console.log("PASS: last session RPE>=9 -> down");

  window.close();
}

async function checkPositionalDowngrade() {
  const { window } = await mount(null);
  // First two positions: keep "up" as computed.
  if (window.applyPositionalDowngrade("up", 0, 5) !== "up") throw new Error("position 0 of 5 should keep 'up'");
  if (window.applyPositionalDowngrade("up", 1, 5) !== "up") throw new Error("position 1 of 5 should keep 'up'");
  // Last two positions: downgrade "up" to "hold".
  if (window.applyPositionalDowngrade("up", 3, 5) !== "hold") throw new Error("position 3 of 5 should downgrade to 'hold'");
  if (window.applyPositionalDowngrade("up", 4, 5) !== "hold") throw new Error("position 4 of 5 (last) should downgrade to 'hold'");
  // Non-"up" suggestions are never touched by the positional rule.
  if (window.applyPositionalDowngrade("down", 4, 5) !== "down") throw new Error("'down' must not be altered by position");
  if (window.applyPositionalDowngrade("hold", 4, 5) !== "hold") throw new Error("'hold' must not be altered by position");
  console.log("PASS: positional downgrade only demotes 'up' to 'hold' in the last two positions");
  window.close();
}

async function checkFinishPersistsTargetPickerFields() {
  const { window, errors } = await mount(null);
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const byText = (tag, text) =>
    Array.from(window.document.querySelectorAll(tag)).find((b) => b.textContent.trim() === text);

  click(byText("button", "Legs"));
  await sleep(30);
  const header = Array.from(window.document.querySelectorAll("div")).find((d) => d.textContent.trim() === "Leg Press");
  let node = header;
  while (node && !(node.getAttribute("style") || "").includes("cursor: pointer")) node = node.parentElement;
  click(node);
  await sleep(30);

  // No history -> suggestChip returns "hold", hold chip = BLOCK.current (185).
  const holdBtn = byText("button", "185 ★");
  if (!holdBtn) {
    const allButtons = Array.from(window.document.querySelectorAll("button")).map((b) => b.textContent.trim());
    throw new Error("suggested hold chip '185 ★' not found; buttons: " + JSON.stringify(allButtons));
  }
  click(holdBtn);
  await sleep(30);

  // No explicit log button (see CHANGES.md Aug 19 2026, Phase 4) -- a set
  // auto-logs when its RPE field is filled in and loses focus. Scope to
  // Leg Press's own card -- other page-level number inputs (cardio
  // finisher) sit before it in document order. React's onBlur listens on
  // the native "focusout" event (not "blur", which doesn't bubble), so
  // that's what a synthetic dispatchEvent needs to fire.
  const card = node.parentElement;
  const rpeInput = card.querySelectorAll('input[type="number"]')[2];
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(rpeInput, "7");
  rpeInput.dispatchEvent(new window.Event("input", { bubbles: true }));
  await sleep(30);
  rpeInput.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(30);
  click(byText("button", "finish session"));
  await sleep(80);

  if (errors.length) throw new Error("jsdom errors during finish flow: " + errors.join("; "));

  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const entry = stored.history[0];
  const legPress = entry.movements.find((m) => m.name === "Leg Press");
  console.log("Persisted Leg Press movement:", JSON.stringify(legPress));
  if (legPress.targetWeight !== "185") throw new Error(`expected targetWeight '185', got ${legPress.targetWeight}`);
  if (legPress.chipChoice !== "hold") throw new Error(`expected chipChoice 'hold', got ${legPress.chipChoice}`);
  if (legPress.suggested !== "hold") throw new Error(`expected suggested 'hold', got ${legPress.suggested}`);
  console.log("PASS: finishing a session persists targetWeight/chipChoice/suggested");
  window.close();
}

// THE WEIGHT ACTUALLY LIFTED, when it differs from the chip tapped
// (CHANGES-2026-12-15, Phase 3). 7 of 51 "accepted" suggestions in the Nov 15
// - Dec 13 window were never lifted at their target -- Rope Pushdown on 11/27
// tapped 52.5 and then worked 47.5 -- so recorded acceptance was 75% against a
// real 65%. targetWeight recorded the decision and the sets recorded the
// session, but nothing recorded the gap.
//
// Recorded ONLY on divergence, so an ordinary record is unchanged -- asserted
// in both directions here, since a field that is always written would make the
// acceptance figure just as useless in the other direction.
async function checkTheWeightActuallyLiftedIsRecorded() {
  const { window, errors } = await mount(null);
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const byText = (tag, text) =>
    Array.from(window.document.querySelectorAll(tag)).find((b) => b.textContent.trim() === text);
  const setValue = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, v);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  };

  click(byText("button", "Legs"));
  await sleep(30);
  const header = Array.from(window.document.querySelectorAll("div")).find((d) => d.textContent.trim() === "Leg Press");
  let node = header;
  while (node && !(node.getAttribute("style") || "").includes("cursor: pointer")) node = node.parentElement;
  click(node);
  await sleep(30);
  click(byText("button", "185 \u2605"));
  await sleep(40);

  // Tap 185, then hand-edit every set down to 170 and log one -- the Rope
  // Pushdown 11/27 shape.
  const card = node.parentElement;
  const inputs = Array.from(card.querySelectorAll('input[type="number"]'));
  for (let i = 0; i < inputs.length; i += 3) setValue(inputs[i], "170");
  await sleep(30);
  const rpe = card.querySelectorAll('input[type="number"]')[2];
  setValue(rpe, "7");
  await sleep(20);
  rpe.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(40);
  click(byText("button", "finish session"));
  await sleep(100);

  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const legPress = stored.history[0].movements.find((m) => m.name === "Leg Press");
  if (legPress.targetWeight !== "185") {
    throw new Error(`expected the tapped chip to still record targetWeight 185, got ${legPress.targetWeight}`);
  }
  if (legPress.workedWeight !== "170") {
    throw new Error(
      `expected workedWeight '170' when 185 was tapped and 170 lifted, got ${JSON.stringify(legPress.workedWeight)}`,
    );
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: tapping 185 and working 170 records workedWeight 170 alongside targetWeight 185");
  window.close();
}

// ...and the other direction: a session worked at the weight that was tapped
// must NOT carry the field, or every record would look like a divergence.
async function checkNoDivergenceRecordsNothing() {
  const { window, errors } = await mount(null);
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const byText = (tag, text) =>
    Array.from(window.document.querySelectorAll(tag)).find((b) => b.textContent.trim() === text);
  const setValue = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, v);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  };

  // A ramp's FIRST row sits at the established weight (Leg Press: 170, 170,
  // 185, 185, 185), so a session that reaches its target logs a set at row 3.
  // Reading the modal weight instead of the heaviest called exactly this --
  // an ordinary complete session -- a divergence.
  click(byText("button", "Legs"));
  await sleep(30);
  const header = Array.from(window.document.querySelectorAll("div")).find((d) => d.textContent.trim() === "Leg Press");
  let node = header;
  while (node && !(node.getAttribute("style") || "").includes("cursor: pointer")) node = node.parentElement;
  click(node);
  await sleep(30);
  click(byText("button", "185 \u2605"));
  await sleep(40);

  const card = node.parentElement;
  const inputs = Array.from(card.querySelectorAll('input[type="number"]'));
  if (Number(inputs[0].value) !== 170 || Number(inputs[6].value) !== 185) {
    throw new Error(
      `expected the ramp to open 170/.../185, got ${inputs[0].value} and ${inputs[6].value}`,
    );
  }
  // Log one established set AND one at the target, which is what a real
  // session in progress looks like.
  [2, 8].forEach((i) => {
    setValue(card.querySelectorAll('input[type="number"]')[i], "7");
    card.querySelectorAll('input[type="number"]')[i].dispatchEvent(
      new window.Event("focusout", { bubbles: true }),
    );
  });
  await sleep(60);
  click(byText("button", "finish session"));
  await sleep(100);

  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const legPress = stored.history[0].movements.find((m) => m.name === "Leg Press");
  if (legPress.workedWeight !== undefined) {
    throw new Error(
      `a session that reached the weight tapped must record no workedWeight, got ${JSON.stringify(legPress.workedWeight)}`,
    );
  }
  if (window.workedWeightFrom([{ weight: "170" }, { weight: "170" }, { weight: "185" }]) !== 185) {
    throw new Error("workedWeightFrom must return the heaviest logged weight, not the modal one");
  }
  if (window.workedWeightFrom([]) !== null) {
    throw new Error("no logged sets means no worked weight");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: a session that reaches the weight tapped records no workedWeight");
  window.close();
}

// "should be no up rec when we hit max available weight" (DB Row, Oct 5 2026).
// stepWeight clamps at the end of a steps array, so at the rack ceiling the
// `up` chip shows the same number as `hold` and the star points at a no-op.
async function checkCeilingDowngrade() {
  const { window, errors } = await mount(null);
  if (errors.length) throw new Error("jsdom errors on mount: " + errors.join("; "));
  const rack = [5, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50];
  const db = { name: "DB Row", steps: rack, reps: 10 };

  // Below the ceiling nothing changes.
  if (window.applyCeilingDowngrade("up", db, 45) !== "up") {
    throw new Error("45 lb is a step below the ceiling and must keep 'up'");
  }
  // At it, there is no next weight to suggest.
  if (window.applyCeilingDowngrade("up", db, 50) !== "hold") {
    throw new Error("50 lb is the rack's ceiling and 'up' must become 'hold'");
  }
  // Above it (a legacy log heavier than today's rack, e.g. Shoulder Press (DB)
  // at 70) still clamps, so still no 'up'.
  if (window.applyCeilingDowngrade("up", db, 70) !== "hold") {
    throw new Error("a weight above the rack's ceiling must not suggest 'up'");
  }
  // Only `up` is affected.
  if (window.applyCeilingDowngrade("down", db, 50) !== "down") {
    throw new Error("'down' must still be reachable at the ceiling");
  }
  if (window.applyCeilingDowngrade("hold", db, 50) !== "hold") {
    throw new Error("'hold' must not be altered");
  }
  // A plate-loaded movement has no ceiling, so it is never downgraded.
  const machine = { name: "Leg Press", increment: 15, reps: 10 };
  if (window.applyCeilingDowngrade("up", machine, 185) !== "up") {
    throw new Error("an increment movement has no ceiling and must keep 'up'");
  }
  console.log("PASS: 'up' is withheld at the rack ceiling and nowhere else");

  // In the live app: Goblet Squat sits at the 50 lb ceiling against the
  // committed log, so its star must not be on a chip identical to hold.
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const goblet = { name: "Goblet Squat", steps: rack, single: true, reps: 10, current: "50 lb" };
  const hold = window.deriveCurrentWeight(hist, goblet);
  if (window.stepWeight(goblet, hold, 1) !== hold) {
    throw new Error(`fixture broken: Goblet Squat should be at the ceiling, derived ${hold}`);
  }
  const raw = window.suggestChip(hist, "Goblet Squat", 10);
  const final = window.applyCeilingDowngrade(raw, goblet, hold);
  if (final === "up") {
    throw new Error("Goblet Squat is at the ceiling and must not be suggested up");
  }
  console.log(`PASS: Goblet Squat at the 50 lb ceiling suggests ${final}, not up (was ${raw})`);
  window.close();
}

// ONE progression engine, not two (Dec 6 2026 review).
//
// The app used to carry a second, much older progression heuristic inside
// `getMovementPR` — an all-time count of sessions hitting >=10 reps at the
// max weight at RPE <=8, threshold 2, no window and no recency — and rendered
// its verdict ("ready to test next weight (N sessions)") in two places: the
// Block tab AND the in-session movement card, directly above the chips it
// contradicted. Measured against the committed log it disagreed with
// `suggestChip` on 10 of the 17 trained movements: it told DB Row to test
// past the rack's 50 lb ceiling, called Lateral Raise ready after 17 sessions
// parked at 15, and sat beside Leg Press's own "do NOT add weight" prose.
//
// What is pinned here is the INVARIANT, not any movement's current call: no
// rendered progression line may advertise a weight increase that `suggestChip`
// does not actually suggest. The owner training will change which movements
// are which; it must never reintroduce a second opinion.
async function checkOneProgressionEngine() {
  const { window, errors } = await mount(null);
  if (errors.length) throw new Error("jsdom errors on mount: " + errors.join("; "));
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));

  // The rival engine's verdict fields are gone from the factual PR read.
  const pr = window.getMovementPR(hist, "DB Row");
  if (!pr || !(pr.weight > 0)) throw new Error("getMovementPR should still report the best lift");
  if ("status" in pr || "statusColor" in pr || "consistentSessions" in pr) {
    throw new Error("getMovementPR must not return a progression verdict — that is suggestChip's job");
  }

  // Walk every default movement and compare the rendered outlook with the
  // chip engine's own downgraded call. BLOCK is a module-level const, so it
  // is not on window — parse the authored defaults out of the source, the
  // same way the other authored-data checks do.
  const src = fs.readFileSync(path.join(repoRoot, "src/app.jsx"), "utf8");
  const rack = [5, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50];
  const byType = ["legs", "push", "pull"].map((type) => {
    const block = src.match(new RegExp(`\\b${type}: \\{[\\s\\S]*?movements: \\[([\\s\\S]*?)\\n      \\]`));
    return [...block[1].matchAll(/\{([^}]*)\}/g)].map((m) => {
      const body = m[1];
      const mov = { name: /name: "([^"]+)"/.exec(body)[1] };
      const reps = /\breps: (\d+)/.exec(body);
      mov.reps = reps ? Number(reps[1]) : 10;
      const inc = /\bincrement: (\d+)/.exec(body);
      if (inc) mov.increment = Number(inc[1]);
      if (/steps: DUMBBELL_STEPS/.test(body)) mov.steps = rack;
      if (/single: true/.test(body)) mov.single = true;
      const cur = /\bcurrent: "([^"]*)"/.exec(body);
      mov.current = cur ? cur[1] : "";
      return mov;
    });
  });
  let checked = 0;
  let sawUp = 0;
  byType.forEach((movs) => {
    movs.forEach((mov, i) => {
      const outlook = window.movementOutlook(hist, mov, { position: i, total: movs.length });
      if (!outlook) return;
      checked++;
      let call = window.suggestChip(hist, mov.name, mov.reps);
      call = window.applyPositionalDowngrade(call, i, movs.length);
      call = window.applyCeilingDowngrade(call, mov, window.deriveCurrentWeight(hist, mov));
      if (outlook.call !== call) {
        throw new Error(`${mov.name}: outlook says ${outlook.call}, suggestChip says ${call}`);
      }
      if (call !== "up" && /ready to test/.test(outlook.label)) {
        throw new Error(`${mov.name}: suggests ${call} but the line reads "${outlook.label}"`);
      }
      if (call === "up") {
        sawUp++;
        // An advertised increase must be a real step, never a no-op at the
        // ceiling — the exact case DB Row was getting wrong.
        if (!(window.stepWeight(mov, outlook.hold, 1) > outlook.hold)) {
          throw new Error(`${mov.name} advertises an increase with nothing heavier on the rack`);
        }
      }
      // The weight quoted is the derived baseline, never BLOCK.current.
      if (outlook.hold !== window.deriveCurrentWeight(hist, mov)) {
        throw new Error(`${mov.name}: outlook quotes a weight the engine did not derive`);
      }
    });
  });
  if (checked < 15) throw new Error(`expected to check the 17 defaults, only reached ${checked}`);
  if (sawUp === 0) throw new Error("no movement is advertised as ready — the read has gone silent");
  if (sawUp === checked) throw new Error("every movement is advertised as ready — the guards are not applied");

  // Tripwire against reintroduction. `consistentSessions` was the retired
  // engine's own counter and appears nowhere else — grepping the shipped
  // build for it catches a second opinion coming back, without matching the
  // comment in `getMovementPR` that documents why it left.
  const shipped = fs.readFileSync(indexPath, "utf8");
  if (/consistentSessions/.test(shipped)) {
    throw new Error("the retired all-time progression heuristic is back in the build");
  }
  console.log(`PASS: one progression engine — ${checked} defaults agree with suggestChip, ${sawUp} advertised ready`);
  window.close();
}

// Block's coach prose is collapsed (CHANGES-2026-12-16, Phase 2). Every
// movement's full `target` string used to render expanded on the tab — Leg
// Curl alone runs fourteen lines, and the owner said on 8/9 that he does not
// read them, which is what the chip picker was built to fix. The decision
// line was already rendered correctly at the foot of each row; that IS the
// row now, and the existing disclosure opens the prose.
async function checkBlockProseIsCollapsed() {
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const { window, errors } = await mount(hist);
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

  click(Array.from(window.document.querySelectorAll("button")).find((b) => b.textContent.trim() === "Block"));
  await sleep(200);

  // A distinctive phrase from one authored target, long enough that it cannot
  // appear by accident. Read from the source rather than hardcoded, so
  // re-authoring the prose does not silently void the check.
  const src = fs.readFileSync(path.join(repoRoot, "src/app.jsx"), "utf8");
  const legCurl = /\{ name: "Leg Curl",[^}]*?target: "([^"]+)"/.exec(src);
  if (!legCurl) throw new Error("could not read Leg Curl's authored target out of the source");
  const probe = legCurl[1].slice(0, 40);
  if (probe.length < 20) throw new Error("Leg Curl's target is too short to probe with");

  // Scoped to #root, not body: the app's three <script> blocks live in the
  // body, so body.textContent contains the ENTIRE source — every authored
  // target string included — and any probe for rendered prose matches there
  // whether or not it is on screen.
  const text = () => window.document.getElementById("root").textContent;
  if (text().includes(probe)) {
    throw new Error("Block renders the coach prose on the collapsed row");
  }

  // What the row MUST still carry: name, derived weight, best, and the
  // decision. Those four are the row; the prose is not.
  const rows = Array.from(window.document.querySelectorAll("div")).filter(
    (d) =>
      (d.getAttribute("style") || "").includes("cursor: pointer") &&
      d.textContent.includes("Leg Curl"),
  );
  const row = rows[rows.length - 1];
  if (!row) throw new Error("no Leg Curl row on the Block tab");
  const rowText = row.textContent.replace(/\s+/g, " ");
  if (!/best: /.test(rowText)) throw new Error(`the collapsed row lost its best lift: ${rowText}`);
  if (!/(hold|ready to test|back off|\u00d7)/.test(rowText)) {
    throw new Error(`the collapsed row lost its decision line: ${rowText}`);
  }
  if (!/\d+ lb/.test(rowText)) throw new Error(`the collapsed row lost its weight: ${rowText}`);
  console.log("PASS: a Block row is name, weight, best and the decision — not the prose");

  click(row);
  await sleep(250);
  if (!text().includes(probe)) {
    throw new Error("expanding a Block movement does not reveal its coach prose");
  }
  console.log("PASS: the existing disclosure opens the full target prose");

  // Collapsed is the DEFAULT, and only one movement opens at a time, so the
  // tab cannot drift back to rendering every string at once.
  let open = 0;
  const allProse = [];
  ["legs", "push", "pull"].forEach((type) => {
    const block = new RegExp(`\\b${type}: \\{[\\s\\S]*?movements: \\[([\\s\\S]*?)\\n      \\]`).exec(src);
    [...block[1].matchAll(/target: "([^"]+)"/g)].forEach((m) => allProse.push(m[1].slice(0, 40)));
  });
  if (allProse.length < 15) throw new Error(`only found ${allProse.length} authored targets to check`);
  allProse.forEach((pr) => {
    if (text().includes(pr)) open++;
  });
  if (open !== 1) {
    throw new Error(`${open} movements' prose is on screen with one expanded — expected exactly 1`);
  }
  console.log(`PASS: 1 of ${allProse.length} authored targets is on screen when one movement is open`);
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// The Active flags card is collapsed the same way (Dec 16 2026). Once the
// movement prose came off the rows it was the largest single block on the
// tab at 1,200px against 345px for a whole session type. Flags are
// CONSTRAINTS rather than reasoning, so every one stays on screen by name and
// only its body folds away — hiding the card behind a toggle would have been
// worse than leaving it long.
async function checkFlagsAreCollapsed() {
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const { window, errors } = await mount(hist);
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  click(Array.from(window.document.querySelectorAll("button")).find((b) => b.textContent.trim() === "Block"));
  await sleep(200);

  // Scoped to #root — see checkBlockProseIsCollapsed for why body is useless.
  const text = () => window.document.getElementById("root").textContent;
  const src = fs.readFileSync(path.join(repoRoot, "src/app.jsx"), "utf8");
  const flagBlock = /flags: \[([\s\S]*?)\n  \],/.exec(src);
  if (!flagBlock) throw new Error("could not read BLOCK.flags out of the source");
  const flags = [...flagBlock[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) =>
    m[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))),
  );
  if (flags.length < 10) throw new Error(`only parsed ${flags.length} flags from the source`);

  // Every flag is on screen by name, and none of them in full.
  let shown = 0;
  flags.forEach((f) => {
    const head = window.flagHeadline(f);
    if (!head) throw new Error(`flagHeadline returned nothing for: ${f.slice(0, 40)}`);
    if (text().includes(head)) shown++;
    if (f.length > head.length + 2 && text().includes(f)) {
      throw new Error(`a flag renders in full while collapsed: ${f.slice(0, 50)}`);
    }
  });
  if (shown !== flags.length) {
    throw new Error(`${shown} of ${flags.length} flags are on screen collapsed — all of them should be`);
  }
  console.log(`PASS: all ${flags.length} flags are named on screen, none rendered in full`);

  // A headline carries CONTENT, not just a label. Truncating at the ":" was
  // tried first and rejected — it rendered "Thumb" and "LEG PRESS".
  const longest = flags.reduce((a, b) => (a.length > b.length ? a : b));
  const head = window.flagHeadline(longest);
  if (head.length > 48) throw new Error(`a collapsed flag runs ${head.length} chars: ${head}`);
  const words = head.replace(/\u2026$/, "").trim().split(/\s+/).length;
  if (words < 4) throw new Error(`a collapsed flag says too little to be useful: "${head}"`);
  const shortFlag = "Chest first.";
  if (window.flagHeadline(shortFlag) !== shortFlag) {
    throw new Error("a flag short enough to fit was still truncated");
  }
  console.log(`PASS: a collapsed flag carries ${words} words, and short flags are left alone`);

  const toggle = Array.from(window.document.querySelectorAll("div")).find(
    (d) => /read all flags/.test(d.textContent) && d.children.length === 0,
  );
  if (!toggle) throw new Error("no read-all-flags control on the Block tab");
  click(toggle);
  await sleep(250);
  const missing = flags.filter((f) => !text().includes(f));
  if (missing.length) {
    throw new Error(`${missing.length} flags still truncated after expanding: ${missing[0].slice(0, 40)}`);
  }
  console.log(`PASS: expanding renders all ${flags.length} flags in full`);
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// A collapsed movement card used to print BLOCK.current on its face: a
// hand-authored string that goes stale between coach updates. On Dec 6 2026
// Seated Row's card read "135 lb" while its own chips offered 150 / 165 / 180.
async function checkCardFaceShowsTheDerivedWeight() {
  const hist = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const { window, errors } = await mount(hist);
  const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

  const start = Array.from(window.document.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === "Pull",
  );
  click(start);
  await sleep(120);

  const src2 = fs.readFileSync(path.join(repoRoot, "src/app.jsx"), "utf8");
  const row = /\{ name: "Seated Row",([^}]*)\}/.exec(src2)[1];
  const mov = {
    name: "Seated Row",
    reps: Number(/\breps: (\d+)/.exec(row)[1]),
    increment: Number(/\bincrement: (\d+)/.exec(row)[1]),
    current: /\bcurrent: "([^"]*)"/.exec(row)[1],
  };
  const derived = window.deriveCurrentWeight(hist, mov);
  const authored = String(mov.current);
  if (!(derived > 0)) throw new Error("no derived weight for Seated Row in the committed log");

  const leaves = Array.from(window.document.querySelectorAll("#root *"))
    .filter((el) => el.children.length === 0)
    .map((el) => (el.textContent || "").trim());
  const face = `${derived} ${window.weightLabelFor(mov)}`;
  if (!leaves.includes(face)) {
    throw new Error(`expected the card face to read "${face}", rendered leaves: ${JSON.stringify(leaves.filter((t) => /lb/.test(t)))}`);
  }
  // Only meaningful while the two actually differ — if a future coach update
  // syncs `current` to the derived number this check still passes, correctly.
  if (leaves.includes(authored) && authored !== face) {
    throw new Error(`the stale authored string "${authored}" is still on a card face`);
  }
  if (errors.length) throw new Error("runtime errors: " + errors.join(" | "));
  console.log(`PASS: the card face shows the derived ${face}, not the authored "${authored}"`);
  window.close();
}

async function main() {
  await checkTheWeightActuallyLiftedIsRecorded();
  await checkNoDivergenceRecordsNothing();
  await checkRampShape();
  await checkDeriveCurrentWeightAndSetCount();
  await checkSuggestionRules();
  await checkPositionalDowngrade();
  await checkCeilingDowngrade();
  await checkFinishPersistsTargetPickerFields();
  await checkOneProgressionEngine();
  await checkBlockProseIsCollapsed();
  await checkFlagsAreCollapsed();
  await checkCardFaceShowsTheDerivedWeight();
  console.log("ALL PASS");
}

main().catch((err) => {
  console.error("FAIL:", err.stack || err.message);
  process.exit(1);
});
