#!/usr/bin/env node
// Behavioral jsdom check for the one-tap light day (see CLAUDE.md "Target
// picker" -> "Light day"). Registered as validation bar check #24; also
// runnable alone via `npm run test:light-day`.
//
// A lighter session was always expressible by tapping `down` six or seven
// times, so in practice it got logged as a normal session with weights
// hand-edited downward -- which reads back as regression. One tap sets every
// target a step below its own baseline AND marks the session so it stays out
// of the baseline window.
//
// Covers:
//   - The affordance is offered on a fresh session and withdrawn once a set
//     is logged (a light day is decided walking in).
//   - One tap sets every movement's target one step below its own derived
//     baseline, each from its own rack/increment -- not a flat subtraction.
//   - A skipped movement is left alone.
//   - undo clears the targets and the flags, and is itself withdrawn once a
//     set is logged.
//   - finish() persists deload: true alongside chipChoice "down".
//   - THE POINT: a deload session does not lower the baseline. Asserted as an
//     invariant against the committed log -- deriveCurrentWeight is identical
//     with and without a synthetic deload session appended at a lower weight,
//     and would drop without the exclusion.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");
const srcPath = path.join(repoRoot, "src", "app.jsx");

// The committed log. jsdom can't reach raw.githubusercontent.com, so the app
// mounts with whatever localStorage holds -- seeded here the same way the
// other behavioral checks do (synchronously after construction, which is
// still before React's mount effect reads it).
const LOG = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));

async function mount(seedHistory) {
  const html = fs.readFileSync(indexPath, "utf8");
  const dom = new JSDOM(html, {
    url: "https://example.invalid/",
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.localStorage.setItem(
    "at_workout_stable",
    JSON.stringify({ history: seedHistory || LOG }),
  );
  const errors = [];
  window.onerror = (msg) => errors.push(String(msg));
  window.confirm = () => true;
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  }
  await new Promise((r) => window.setTimeout(r, 120));
  return { window, errors };
}

const sleep = (window, ms) => new Promise((r) => window.setTimeout(r, ms));
const click = (window, el) =>
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
const byText = (window, tag, text) =>
  Array.from(window.document.querySelectorAll(tag)).find((b) => b.textContent.trim() === text);
const LIGHT_DAY = "light day — one step down on everything";

// BLOCK is a module-level const, so it is not on window -- parse the authored
// legs list out of the source the same way the other checks do.
function srcMovements(type) {
  const src = fs.readFileSync(srcPath, "utf8");
  const head = src.indexOf(`    ${type}: {`);
  if (head < 0) throw new Error(`could not find the authored ${type} list in src/app.jsx`);
  const tail = src.indexOf("movements: [", head);
  const end = src.indexOf("\n      ]", tail);
  return Array.from(src.slice(tail, end).matchAll(/\{\s*name:\s*"([^"]+)"/g)).map((m) => m[1]);
}

function cardFor(window, name) {
  const nameDiv = Array.from(window.document.querySelectorAll("div")).find(
    (d) => d.textContent.trim() === name,
  );
  if (!nameDiv) return null;
  let header = nameDiv;
  while (header && !(header.getAttribute("style") || "").includes("cursor: pointer")) {
    header = header.parentElement;
  }
  return header ? header.parentElement : null;
}

// Logs the first set of an already-open card by filling its RPE and blurring:
// React's onBlur listens for focusout, not blur, so a synthetic "blur" does
// nothing here (see CLAUDE.md "Explicit set logging"). The three number
// inputs per set row are weight / reps / rpe in order.
async function logFirstSet(window, card, rpeValue) {
  const inputs = card.querySelectorAll('input[type="number"]');
  const rpe = inputs[2];
  if (!rpe) throw new Error("expected weight/reps/rpe inputs on the open card");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(rpe, rpeValue);
  rpe.dispatchEvent(new window.Event("input", { bubbles: true }));
  rpe.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 90);
}

async function checkOneTapStepsEveryMovementDown() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Legs"));
  await sleep(window, 60);

  const btn = byText(window, "button", LIGHT_DAY);
  if (!btn) throw new Error("expected the light-day button on a fresh session");

  // Expected target per movement: one step below that movement's own derived
  // baseline, computed through the app's own stepWeight so a dumbbell rack
  // and a 15 lb machine stack each move by their own amount.
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const history = stored.history || [];
  if (history.length < 20) throw new Error("expected the committed log to be loaded");
  const legs = srcMovements("legs");
  const expected = {};
  legs.forEach((name) => {
    const mov = window.movementDefFor(name);
    if (!mov) throw new Error(`no library definition for ${name}`);
    const hold = window.deriveCurrentWeight(history, mov);
    if (hold > 0) expected[name] = window.stepWeight(mov, hold, -1);
  });
  if (Object.keys(expected).length < 4) {
    throw new Error("expected most legs movements to have a derived baseline");
  }

  click(window, btn);
  await sleep(window, 100);
  if (byText(window, "button", LIGHT_DAY)) {
    throw new Error("the light-day button should be replaced by the active banner");
  }
  if (!window.document.getElementById("root").textContent.includes("Light day.")) {
    throw new Error("expected the active light-day banner");
  }

  // The draft is the authoritative read -- it carries targetWeight and
  // deload per movement, paired movements included (a movement inside a
  // superset card has no header of its own to query). Reading it here also
  // covers the persistence path, so a resumed light day comes back marked.
  const draft = JSON.parse(window.localStorage.getItem("at_session_draft") || "{}");
  if (!draft.movements || !draft.movements.length) {
    throw new Error("expected a session draft after tapping light day");
  }
  const steps = new Set();
  Object.keys(expected).forEach((name) => {
    const dm = draft.movements.find((m) => m.name === name);
    if (!dm) throw new Error(`${name} missing from the draft`);
    if (Number(dm.targetWeight) !== expected[name]) {
      throw new Error(
        `expected ${name} targeted at ${expected[name]} (one step under its own ` +
          `baseline), got ${dm.targetWeight}`,
      );
    }
    if (dm.deload !== true) throw new Error(`${name} should be marked deload in the draft`);
    if (dm.chipChoice !== "down") {
      throw new Error(`${name} should record chipChoice 'down', got ${dm.chipChoice}`);
    }
    const hold = window.deriveCurrentWeight(history, window.movementDefFor(name));
    steps.add(hold - expected[name]);
  });
  if (steps.size < 2) {
    throw new Error(
      "expected the step size to differ across movements (a dumbbell rack step vs a " +
        "machine increment); one step size everywhere means a flat subtraction slipped in",
    );
  }

  // And a standalone card's face shows the stepped target, not BLOCK.current
  // (see "One progression engine, not two").
  const faceName = Object.keys(expected).find((n) => cardFor(window, n));
  const card = cardFor(window, faceName);
  if (!card.textContent.includes(String(expected[faceName]))) {
    throw new Error(
      `expected ${faceName}'s card face to show ${expected[faceName]}, got: ` +
        card.textContent.trim().slice(0, 140),
    );
  }

  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(
    `PASS: one tap steps all ${Object.keys(expected).length} legs movements down, each by its own increment (${[...steps].sort((a, b) => a - b).join("/")} lb)`,
  );
  window.close();
}

async function checkUndoAndTheLoggedSetGate() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Legs"));
  await sleep(window, 60);
  click(window, byText(window, "button", LIGHT_DAY));
  await sleep(window, 80);

  const undo = byText(window, "button", "undo");
  if (!undo) throw new Error("expected an undo affordance on the light-day banner");
  click(window, undo);
  await sleep(window, 80);
  if (!byText(window, "button", LIGHT_DAY)) {
    throw new Error("undo should restore the light-day button");
  }
  // Undo clears the targets rather than stepping them back up, so every
  // movement is back to an unchosen chip row with the engine's own star on
  // it -- not to a chosen `hold`.
  const afterUndo = JSON.parse(window.localStorage.getItem("at_session_draft") || "{}");
  (afterUndo.movements || []).forEach((m) => {
    if (m.deload) throw new Error(`${m.name} still marked deload after undo`);
    if (m.targetWeight != null) {
      throw new Error(`${m.name} still targeted at ${m.targetWeight} after undo`);
    }
    if (m.chipChoice) throw new Error(`${m.name} still holds chipChoice ${m.chipChoice}`);
  });
  const card = cardFor(window, "Leg Press");
  click(window, card.firstElementChild);
  await sleep(window, 60);
  const chipRow = Array.from(card.querySelectorAll("button")).map((b) => b.textContent.trim());
  if (!chipRow.some((t) => t.includes("\u2605"))) {
    throw new Error(
      "expected Leg Press's unchosen chip row (with the suggestion star) back after undo, got: " +
        chipRow.join("|"),
    );
  }

  // Now log a set and confirm the whole affordance is withdrawn.
  click(window, byText(window, "button", LIGHT_DAY));
  await sleep(window, 80);
  const legPress = cardFor(window, "Leg Press");
  click(window, legPress.firstElementChild);
  await sleep(window, 60);
  await logFirstSet(window, legPress, "7");
  if (byText(window, "button", "undo")) {
    throw new Error("undo should be withdrawn once a set is logged");
  }
  if (!window.document.getElementById("root").textContent.includes("Light day.")) {
    throw new Error("the light-day banner should stay visible after a set is logged");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: undo reverts to unchosen chips, and both it and the offer are withdrawn once a set is logged");
  window.close();
}

async function checkSkippedMovementIsLeftAlone() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Legs"));
  await sleep(window, 60);
  const card = cardFor(window, "Leg Curl");
  const skipBtn = Array.from(card.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === "skip",
  );
  if (!skipBtn) throw new Error("expected a skip button on Leg Curl's card");
  click(window, skipBtn);
  await sleep(window, 40);
  click(window, Array.from(card.querySelectorAll("button")).find((b) => b.textContent.trim() === "time"));
  await sleep(window, 60);

  click(window, byText(window, "button", LIGHT_DAY));
  await sleep(window, 80);
  click(window, byText(window, "button", "finish session"));
  await sleep(window, 150);

  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const entry = stored.history[0];
  const curl = entry.movements.find((m) => m.name === "Leg Curl");
  if (!curl || !curl.skipped) throw new Error("expected the skipped Leg Curl in the record");
  if (curl.deload) throw new Error("a skipped movement should not be marked deload");
  if (curl.targetWeight) throw new Error("a skipped movement should not be given a light-day target");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: a skipped movement is left out of the light day entirely");
  window.close();
}

async function checkFinishPersistsDeload() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Legs"));
  await sleep(window, 60);
  click(window, byText(window, "button", LIGHT_DAY));
  await sleep(window, 80);

  // Log one real set so the record keeps the movement.
  const card = cardFor(window, "Leg Press");
  click(window, card.firstElementChild);
  await sleep(window, 60);
  await logFirstSet(window, card, "6");

  click(window, byText(window, "button", "finish session"));
  await sleep(window, 150);
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const entry = stored.history[0];
  const lp = entry.movements.find((m) => m.name === "Leg Press");
  if (!lp) throw new Error("expected Leg Press in the finished record");
  if (lp.deload !== true) throw new Error("expected deload: true on the record, got " + JSON.stringify(lp.deload));
  if (lp.chipChoice !== "down") {
    throw new Error("expected chipChoice 'down' on a light day, got " + lp.chipChoice);
  }
  if (lp.substituted) {
    throw new Error("a deliberate light day must not be recorded as `substituted` -- the record keeps the two apart");
  }
  console.log("PASS: finish() persists deload: true alongside chipChoice 'down', distinct from substituted");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkADeloadDoesNotLowerTheBaseline() {
  const { window, errors } = await mount();
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const history = stored.history || [];
  if (history.length < 20) throw new Error("expected the committed log to be loaded");

  // The synthetic sessions below must be strictly NEWER than everything in the
  // log, or they do not fill the three-session window and the fixture stops
  // testing anything. They were hardcoded to Dec 11-13 2026, which held until
  // a real Dec 13 2026 legs session synced in and tied with them -- the same
  // class of staleness as a frozen assertion. Dated off the log instead, so a
  // future sync cannot quietly hollow this check out.
  const newestTs = history.reduce((a, s) => Math.max(a, new Date(s.date).getTime() || 0), 0);
  const dayAfter = (n) => {
    const d = new Date(newestTs + n * 86400000);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  const legs = srcMovements("legs");
  let checked = 0;
  let demonstrated = 0;
  legs.forEach((name) => {
    const mov = window.movementDefFor(name);
    const before = window.deriveCurrentWeight(history, mov);
    if (!(before > 0)) return;
    const low = window.stepWeight(mov, window.stepWeight(mov, before, -1), -1);
    if (!(low > 0) || low >= before) return;
    // A light day logged three times over, which without the exclusion would
    // fill the whole three-session window and move the baseline down.
    const deloads = [1, 2, 3].map((n) => ({
      id: 900000 + n,
      type: "legs",
      label: "Legs",
      date: dayAfter(n),
      movements: [
        {
          name,
          order: 0,
          targetWeight: String(low),
          chipChoice: "down",
          deload: true,
          sets: [1, 2, 3, 4].map((i) => ({ set: i, weight: String(low), reps: "10", rpe: "5" })),
        },
      ],
    }));
    const withDeload = history.concat(deloads);
    const after = window.deriveCurrentWeight(history.concat(deloads), mov);
    if (after !== before) {
      throw new Error(
        `${name}: a deliberate light day moved the baseline ${before} -> ${after}; ` +
          "deload sessions must stay out of the window",
      );
    }
    // A light day must not be read as a failure either.
    const call = window.suggestChip(withDeload, name, mov.reps);
    const baseCall = window.suggestChip(history, name, mov.reps);
    if (call !== baseCall) {
      throw new Error(
        `${name}: a light day changed the suggestion ${baseCall} -> ${call}`,
      );
    }
    // Negative control: the identical sessions WITHOUT the flag must move the
    // baseline, otherwise this movement's fixture proves nothing about the
    // exclusion. Not every movement can demonstrate it -- Goblet Squat lives
    // in a superset, and deriveCurrentWeight maxes a solo window against a
    // superset one, so its older paired sessions hold the number up on their
    // own. Those movements still have to satisfy the assertion above; they
    // just don't count toward the demonstrated total.
    const unflagged = withDeload.map((sess) =>
      sess.id >= 900000
        ? { ...sess, movements: sess.movements.map((m) => ({ ...m, deload: undefined })) }
        : sess,
    );
    if (window.deriveCurrentWeight(unflagged, mov) !== before) demonstrated++;
    checked++;
  });
  if (checked < 5) {
    throw new Error(`expected to exercise at least 5 legs movements, reached ${checked}`);
  }
  if (demonstrated < 3) {
    throw new Error(
      `only ${demonstrated} movements had a negative control that actually moved the ` +
        "baseline; the exclusion is not being tested",
    );
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(
    `PASS: a deload session changes neither the baseline nor the suggestion ` +
      `(${checked} movements, ${demonstrated} with a control that proves the exclusion)`,
  );
  window.close();
}

async function main() {
  await checkOneTapStepsEveryMovementDown();
  await checkUndoAndTheLoggedSetGate();
  await checkSkippedMovementIsLeftAlone();
  await checkFinishPersistsDeload();
  await checkADeloadDoesNotLowerTheBaseline();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
