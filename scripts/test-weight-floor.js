#!/usr/bin/env node
// Behavioral jsdom check for the per-movement weight floor (see CLAUDE.md
// "Target picker" -> "Weight floor"). Registered as validation bar check #29;
// also runnable alone via `npm run test:weight-floor`.
//
// Three notes in the log retire a weight outright and the `down` chip could
// still offer one: "45s and 50s only from now on" (DB Bench, 9/13) and "need
// to hit at least 150 on the seated rows and lat pulldowns from now on"
// (10/10). The floor constrains what the app OFFERS, never what the owner can
// LOG.
//
// Covers:
//   - The three authored floors, and that no OTHER movement gained one --
//     5/3 "no 45s available for DB Row" and 8/16 "45s not available" for
//     Goblet Squat use similar language but are rack availability on one day,
//     which `substituted` already handles. Encoding those as floors would be
//     the bug this check exists to prevent.
//   - A `down` chip never offers a weight below the floor, in the DOM.
//   - At the floor the `down` chip is NOT RENDERED, rather than rendered as a
//     no-op -- the same rule applyCeilingDowngrade enforces at the top of the
//     rack, and the mistake the ladder's stage-0 chip made first time round.
//   - A `down` star is withheld when no `down` chip is on screen, so the star
//     can never point at a chip that is not there.
//   - Ramp generation is clamped: the established weight never falls below
//     the floor.
//   - A floor never clamps UPWARD. A baseline under the floor is a config
//     error, so it is reported rather than silently raised -- and asserted as
//     a TRIPWIRE against the committed log, so authoring a floor above what
//     the owner is actually lifting fails loudly.
//   - A floor does not prevent logging a lighter set by hand.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");
const srcPath = path.join(repoRoot, "src", "app.jsx");
const LOG = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));

// The floors the work order authored. Hardcoded ON PURPOSE: this is authored
// content handed in (see CLAUDE.md "Scope boundary"), so the test's job is to
// pin exactly what was authored, not to re-derive it from the source it is
// checking.
const AUTHORED_FLOORS = {
  "DB Bench Press": 45,
  "Seated Row": 150,
  "Lat Pulldown": 150,
};

async function mount(seedHistory) {
  const dom = new JSDOM(fs.readFileSync(indexPath, "utf8"), {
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

// BLOCK is a module-level const and not on window, so the authored movement
// definitions are parsed out of the source -- the same approach every other
// check that needs them takes.
function authoredMovements() {
  const src = fs.readFileSync(srcPath, "utf8");
  const steps = /const DUMBBELL_STEPS = \[([^\]]+)\]/.exec(src);
  if (!steps) throw new Error("could not read DUMBBELL_STEPS from the source");
  const DUMBBELL_STEPS = steps[1].split(",").map((n) => Number(n.trim()));
  // Parsed field-by-field rather than by one positional regex. An earlier
  // version keyed on `name` being followed immediately by `current`, so
  // inserting a field between them made a movement vanish from this list --
  // and a negative test then failed with "Goblet Squat is missing" instead of
  // the assertion it was meant to prove. A parser that silently drops a
  // movement is worse than no parser.
  const out = [];
  const re = /\{ name: "([^"]+)",([\s\S]*?)\},?\n/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const body = m[2];
    if (!/target:/.test(body)) continue;
    const mov = { name: m[1] };
    const num = (key) => {
      const hit = new RegExp(`\\b${key}: (\\d+(?:\\.\\d+)?)`).exec(body);
      return hit ? Number(hit[1]) : undefined;
    };
    const inc = num("increment");
    if (inc !== undefined) mov.increment = inc;
    if (/steps: DUMBBELL_STEPS/.test(body)) mov.steps = DUMBBELL_STEPS;
    const reps = num("reps");
    if (reps !== undefined) mov.reps = reps;
    const sets = num("sets");
    if (sets !== undefined) mov.sets = sets;
    const floor = num("floor");
    if (floor !== undefined) mov.floor = floor;
    if (/single: true/.test(body)) mov.single = true;
    out.push(mov);
  }
  return out;
}


// The chips are the buttons in the row immediately ABOVE the down/hold/up
// label row. Matching every numeric button on the card is not enough -- a
// card also carries numeric rest and set controls, which a naive digit match
// happily collects (this probe first came back "12, 25, 150, 165, 180").
function chipRow(window, card) {
  const labelRow = Array.from(card.querySelectorAll("div")).find((d) => {
    const kids = Array.from(d.children);
    if (kids.length < 2 || kids.length > 3) return false;
    return kids.every((k) => ["down", "hold", "up"].includes(k.textContent.trim()));
  });
  if (!labelRow) throw new Error("no chip label row on the card");
  const labels = Array.from(labelRow.children).map((k) => k.textContent.trim());
  const buttonRow = labelRow.previousElementSibling;
  if (!buttonRow) throw new Error("no chip button row above the labels");
  const buttons = Array.from(buttonRow.querySelectorAll("button"));
  if (buttons.length !== labels.length) {
    throw new Error(buttons.length + " chips against " + labels.length + " labels");
  }
  const values = buttons.map((b) => Number(b.textContent.trim().split(" ")[0]));
  return { labels, buttons, values };
}

// --------------------------------------------------------------------------
function checkExactlyTheAuthoredFloors() {
  const movs = authoredMovements();
  if (movs.length < 25) throw new Error(`only parsed ${movs.length} movements from the source`);
  const found = {};
  movs.forEach((m) => {
    if (m.floor) found[m.name] = m.floor;
  });
  Object.entries(AUTHORED_FLOORS).forEach(([name, want]) => {
    if (found[name] !== want) {
      throw new Error(`${name} should carry floor ${want}, got ${found[name]}`);
    }
  });
  Object.keys(found).forEach((name) => {
    if (!(name in AUTHORED_FLOORS)) {
      throw new Error(
        `${name} gained a floor that was never authored. Rack availability on one ` +
          "day is NOT a floor — that is what substituted is for.",
      );
    }
  });
  // Named explicitly, because their notes read like floors and are not.
  ["Goblet Squat", "DB Row"].forEach((name) => {
    const m = movs.find((x) => x.name === name);
    if (!m) throw new Error(`${name} is missing from the authored lists`);
    if (m.floor) throw new Error(`${name} must have no floor — its note was availability`);
  });
  console.log(
    `PASS: exactly the ${Object.keys(AUTHORED_FLOORS).length} authored floors, and availability notes are not among them`,
  );
}

// --------------------------------------------------------------------------
async function checkFloorHoldsAgainstTheRealLog() {
  const { window, errors } = await mount();
  const movs = authoredMovements();
  movs
    .filter((m) => m.floor)
    .forEach((m) => {
      const hold = window.deriveCurrentWeight(LOG, m);
      // A floor above the real baseline is a configuration error. Reported
      // loudly rather than clamped upward: raising a baseline would make the
      // app assert a weight the owner is not lifting.
      if (!(hold >= m.floor)) {
        throw new Error(
          `CONFIG: ${m.name}'s floor ${m.floor} is above its derived baseline ${hold}. ` +
            `A floor must not raise a baseline — re-author the floor or the program.`,
        );
      }
      // stepTarget, not stepWeight: the floor governs targets. stepWeight is
      // pure rack mechanics and is deliberately unclamped, so the warm-up can
      // still sit beneath the floor.
      const down = window.stepTarget(m, hold, -1);
      if (down < m.floor) {
        throw new Error(`${m.name} offers ${down}, below its floor of ${m.floor}`);
      }
      // The floor must be load-bearing SOMEWHERE reachable, or it is dead
      // config. Asserted at the floor itself rather than at today's baseline:
      // DB Bench Press derives 50 and one step down is 45, which already IS
      // its floor, so that floor only binds on the next step. Seated Row's
      // and Lat Pulldown's bind immediately (135 -> 150).
      const bare = { ...m, floor: undefined };
      if (!(window.stepTarget(bare, m.floor, -1) < m.floor)) {
        throw new Error(
          `${m.name}'s floor of ${m.floor} is dead config — nothing steps below it even without the floor`,
        );
      }
      if (window.stepTarget(m, m.floor, -1) !== m.floor) {
        throw new Error(`${m.name} offers a target below its own floor from the floor itself`);
      }
      if (window.canStepDownFrom(m, m.floor)) {
        throw new Error(`${m.name} still reports a step down available at its floor`);
      }
    });
  // THE RAMP: working sets ("W") are governed by the floor; established sets
  // ("E") are the WARM-UP and are deliberately not. The floor came from "need
  // to hit at least 150 on the seated rows and lat pulldowns" -- where the
  // working sets land, not a ban on ever racking 135. Clamping E too produced
  // five cold sets at the working weight, which is worse than the pattern the
  // floor replaced.
  movs
    .filter((m) => m.floor)
    .forEach((m) => {
      const hold = window.deriveCurrentWeight(LOG, m);
      [hold, m.floor].forEach((target) => {
        const ramp = window.buildRamp(m, target, { setCount: m.sets || 5 });
        ramp
          .filter((row) => row.type === "W")
          .forEach((row) => {
            if (Number(row.weight) < m.floor) {
              throw new Error(
                `${m.name}'s ramp at target ${target} works ${row.weight}, below its floor`,
              );
            }
          });
      });
    });
  // And the warm-up really is still there at a 5-set movement, rather than
  // collapsing into the working weight.
  const warmUpCases = movs.filter((m) => m.floor && (m.sets || 5) >= 5);
  if (!warmUpCases.length) throw new Error("no 5-set floored movement to check the warm-up on");
  warmUpCases.forEach((m) => {
    const ramp = window.buildRamp(m, m.floor, { setCount: m.sets });
    const established = ramp.filter((row) => row.type === "E");
    if (established.length !== 2) {
      throw new Error(`${m.name} at its floor should keep 2 established sets, got ${established.length}`);
    }
    established.forEach((row) => {
      if (Number(row.weight) >= m.floor) {
        throw new Error(
          `${m.name}'s warm-up sits at ${row.weight}, at or above its floor of ${m.floor} — ` +
            "the floor is clamping the established weight again, which gives cold sets at the working weight",
        );
      }
    });
    const distinct = new Set(ramp.map((row) => row.weight));
    if (distinct.size !== 2) {
      throw new Error(`${m.name}'s ramp at its floor should hold two weights, got ${[...distinct]}`);
    }
  });
  console.log("PASS: working sets respect the floor, the warm-up sits below it, and the ramp keeps two weights");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// --------------------------------------------------------------------------
function checkNeverClampsUpward() {
  return mount().then(({ window }) => {
    const SR = { name: "Seated Row", increment: 15, reps: 10, sets: 5, floor: 150 };
    const DB = {
      name: "DB Bench Press",
      steps: [5, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50],
      reps: 10,
      sets: 5,
      floor: 45,
    };
    [
      [SR, 120],
      [DB, 30],
    ].forEach(([mov, value]) => {
      const stepped = window.stepTarget(mov, value, -1);
      if (stepped > value) {
        throw new Error(
          `${mov.name} stepping down from ${value} returned ${stepped} — a floor must never raise a weight`,
        );
      }
    });
    // Stepping UP is untouched by a floor.
    if (window.stepTarget(SR, 150, 1) !== 165) throw new Error("a floor changed an upward step");
    if (window.stepTarget(DB, 45, 1) !== 50) throw new Error("a floor changed an upward step");
    // stepWeight itself must stay pure mechanics — if the floor leaks back
    // into it, buildRamp's established weight gets clamped again.
    if (window.stepWeight(SR, 150, -1) !== 135) {
      throw new Error("stepWeight is clamping — the floor belongs in stepTarget only");
    }
    if (window.stepWeight(DB, 45, -1) !== 40) {
      throw new Error("stepWeight is clamping — the floor belongs in stepTarget only");
    }
    console.log("PASS: a floor never clamps upward and never touches an upward step");
    window.close();
  });
}

// --------------------------------------------------------------------------
async function checkNoDownStarWithoutADownChip() {
  const SR = { name: "Seated Row", increment: 15, reps: 10, sets: 5, floor: 150 };
  // Three sessions parked at the floor at RPE 9 — the RPE>=9 rule's `down`.
  const hist = [1, 2, 3].map((i) => ({
    type: "pull",
    date: `Dec ${i}, 2026`,
    movements: [
      {
        name: "Seated Row",
        targetWeight: 150,
        sets: [{ set: 1, weight: 150, reps: 5, rpe: 9 }],
      },
    ],
  }));
  const { window } = await mount(hist);
  if (window.suggestChip(hist, "Seated Row", 10) !== "down") {
    throw new Error("fixture no longer produces a raw `down` — it proves nothing");
  }
  if (window.movementSuggestion(hist, SR, 0, 6) !== "hold") {
    throw new Error("a `down` star survived at the floor, where no `down` chip renders");
  }
  const bare = { ...SR, floor: undefined };
  if (window.movementSuggestion(hist, bare, 0, 6) !== "down") {
    throw new Error("the same history without a floor must still suggest `down`");
  }
  console.log("PASS: `down` is withheld only because of the floor, and the negative control still fires");
  window.close();
}

// --------------------------------------------------------------------------
// The DOM half: what is actually on a card.
async function checkChipRowOnScreen() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Pull"));
  await sleep(window, 200);

  const card = cardFor(window, "Seated Row");
  if (!card) throw new Error("no Seated Row card on the Pull session");
  click(window, card.querySelector('div[style*="cursor: pointer"]'));
  await sleep(window, 120);

  const { labels, values } = chipRow(window, card);
  if (labels.join(",") !== "down,hold,up") {
    throw new Error(`expected all three chips at a baseline above the floor, got: ${labels}`);
  }
  if (values.some((v) => v < AUTHORED_FLOORS["Seated Row"])) {
    throw new Error(`a Seated Row chip offers below its floor: ${values.join(", ")}`);
  }
  if (values[0] !== AUTHORED_FLOORS["Seated Row"]) {
    throw new Error(
      `the down chip should land exactly on the floor (150), got ${values[0]} — it used to offer 135`,
    );
  }
  console.log(`PASS: Seated Row's chips are ${values.join(" / ")} — the down chip lands on the floor, not past it`);
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// --------------------------------------------------------------------------
// At the floor the chip is dropped, not rendered as a no-op. Driven through a
// history that parks Seated Row at 150 so the baseline IS the floor.
async function checkNoDownChipAtTheFloor() {
  const hist = [5, 8, 11].map((i) => ({
    type: "pull",
    date: `Dec ${i}, 2026`,
    movements: [
      {
        name: "Seated Row",
        targetWeight: 150,
        order: 1,
        sets: [1, 2, 3].map((n) => ({ set: n, weight: 150, reps: 10, rpe: 7 })),
      },
    ],
  }));
  const { window, errors } = await mount(hist);
  click(window, byText(window, "button", "Pull"));
  await sleep(window, 200);
  const card = cardFor(window, "Seated Row");
  click(window, card.querySelector('div[style*="cursor: pointer"]'));
  await sleep(window, 120);

  const { labels, values } = chipRow(window, card);
  if (labels.includes("down")) {
    throw new Error("a `down` chip renders at the floor — it should be dropped, not a no-op");
  }
  if (labels.join(",") !== "hold,up") {
    throw new Error(`expected hold,up at the floor, got: ${labels}`);
  }
  if (values.some((v) => v < AUTHORED_FLOORS["Seated Row"])) {
    throw new Error(`a chip still offers below the floor at the floor: ${values.join(", ")}`);
  }
  console.log(`PASS: at the floor the down chip is gone — two chips, ${values.join(" / ")}`);
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// --------------------------------------------------------------------------
// A floor constrains what the app OFFERS, never what the owner can LOG.
async function checkALighterSetCanStillBeLogged() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Pull"));
  await sleep(window, 200);
  const card = cardFor(window, "Seated Row");
  click(window, card.querySelector('div[style*="cursor: pointer"]'));
  await sleep(window, 120);
  const row = chipRow(window, card);
  click(window, row.buttons[row.labels.indexOf("hold")]);
  await sleep(window, 150);

  const inputs = card.querySelectorAll('input[type="number"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  // 95 is well below the 150 floor.
  [
    [inputs[0], "95"],
    [inputs[1], "12"],
    [inputs[2], "6"],
  ].forEach(([el, v]) => {
    setter.call(el, v);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  inputs[2].dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 150);

  if (inputs[0].value !== "95") {
    throw new Error(`a hand-entered 95 was rewritten to ${inputs[0].value} — a floor must not touch logging`);
  }
  if (!inputs[0].disabled) {
    throw new Error("the set did not log — the fixture is not exercising the logging path");
  }
  const text = window.document.getElementById("root").textContent;
  if (/below the floor|minimum weight|too light/i.test(text)) {
    throw new Error("logging a lighter set produced a warning — a floor must not warn or block");
  }
  console.log("PASS: a 95 lb set logs under a 150 lb floor, unaltered and unwarned");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function main() {
  checkExactlyTheAuthoredFloors();
  await checkFloorHoldsAgainstTheRealLog();
  await checkNeverClampsUpward();
  await checkNoDownStarWithoutADownChip();
  await checkChipRowOnScreen();
  await checkNoDownChipAtTheFloor();
  await checkALighterSetCanStillBeLogged();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
