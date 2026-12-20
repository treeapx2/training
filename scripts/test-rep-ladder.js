#!/usr/bin/env node
// Behavioral jsdom check for the rep ladder at a ceiling (see CLAUDE.md
// "Target picker" -> "Rep ladder at a ceiling"). Registered as validation bar
// check #27; also runnable alone via `npm run test:rep-ladder`.
//
// Ceiling detection already refused an `up` chip at the top of the rack, but
// "no increase offered" is not a progression -- DB Row logged 50x8,8,8,8 for
// four sessions running with nothing to aim at. At a ceiling the three chips
// become REP targets instead of weights.
//
// Covers:
//   - The four-stage table, and the tempo being retained when stage 4 cycles
//     back to the 4x8 shape.
//   - Which movements are enrolled, as an INVARIANT rather than a frozen
//     roster: every enrolled movement genuinely has no heavier step (or meets
//     both practical-ceiling conditions), and every movement left on weight
//     chips genuinely has load still available. Lateral Raise is named in the
//     work order's verification list, so it is checked explicitly -- but via
//     the reason it is excluded, not by freezing today's answer.
//   - buildRamp under a ladder: every set at the ceiling weight, no
//     established-weight set, and the stage's set count overriding the
//     movement's authored `sets`.
//   - The seed: pre-ladder history is read on REPS ONLY, so a movement
//     already doing 10s at the ceiling enters at 4x10 rather than being told
//     to do 4x8.
//   - Advancement: two clean sessions advance one stage, a non-clean session
//     resets the count.
//   - The DOM: an at-ceiling card's chips read as sets x reps, tapping one
//     fills the rows at the ceiling weight with the stage's rep target, and
//     finish() persists ladderStage (including stage 0, which is falsy) and
//     the ceiling kind.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");
const srcPath = path.join(repoRoot, "src", "app.jsx");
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

// BLOCK is a module-level const and not on window; parse the authored lists
// out of the source the way the other checks do. Note the movements array
// closes with "\n      ]" and no trailing comma -- matching on "\n      ],"
// silently runs past into the next session type's list.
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

// A session at `weight` with the given per-set reps, shaped the way a ladder
// session reaches the record (every set at the ceiling weight).
function ladderSession(name, date, weight, reps, stage) {
  return {
    id: date,
    type: "push",
    label: "Push",
    date,
    movements: [
      {
        name,
        order: 0,
        targetWeight: String(weight),
        chipChoice: "hold",
        ladderStage: stage,
        sets: reps.map((r, i) => ({
          set: i + 1,
          weight: String(weight),
          reps: String(r),
          rpe: "7",
        })),
      },
    ],
  };
}

function checkTheStageTable(window) {
  const expect = [
    [0, 4, 8, false],
    [1, 4, 10, false],
    [2, 5, 10, false],
    [3, 5, 10, true],
    // Stage 4 cycles back to the 4x8 shape but KEEPS the tempo -- the slower
    // eccentric is earned once, not a property of the slot.
    [4, 4, 8, true],
    [5, 4, 10, true],
  ];
  expect.forEach(([n, sets, reps, tempo]) => {
    const s = window.ladderStageShape(n);
    if (s.sets !== sets || s.reps !== reps || s.tempo !== tempo) {
      throw new Error(
        `stage ${n}: expected ${sets}x${reps}${tempo ? " tempo" : ""}, got ` +
          `${s.sets}x${s.reps}${s.tempo ? " tempo" : ""}`,
      );
    }
  });
  if (!window.ladderStageShape(3).label.includes("3s")) {
    throw new Error("expected the tempo stage's label to name the 3s eccentric");
  }
  console.log("PASS: the four-stage table, and stage 4 cycling back to 4x8 with the tempo kept");
}

function checkWhoIsEnrolled(window, history) {
  const defaults = []
    .concat(srcMovements("legs"), srcMovements("push"), srcMovements("pull"));
  let enrolled = 0;
  let onWeight = 0;
  defaults.forEach((name) => {
    const mov = window.movementDefFor(name);
    if (!mov) throw new Error(`no library definition for ${name}`);
    const hold = window.deriveCurrentWeight(history, mov);
    const ladder = window.ladderFor(history, mov);
    if (!ladder) {
      if (hold > 0 && window.stepWeight(mov, hold, 1) <= hold) {
        throw new Error(
          `${name} has no heavier step than ${hold} but was left on weight chips`,
        );
      }
      onWeight++;
      return;
    }
    enrolled++;
    if (ladder.weight !== hold) {
      throw new Error(`${name}: ladder weight ${ladder.weight} != derived ${hold}`);
    }
    if (ladder.ceiling === "rack") {
      if (window.stepWeight(mov, hold, 1) > hold) {
        throw new Error(
          `${name} is enrolled as a RACK ceiling but ${window.stepWeight(mov, hold, 1)} is heavier than ${hold}`,
        );
      }
    } else if (ladder.ceiling === "practical") {
      // Both work-order conditions must hold, or a single bad day at the next
      // weight up would retire a movement's load progression.
      const nextUp = window.stepWeight(mov, hold, 1);
      // Free weights only, and only the recent window (Dec 20 2026 weekly
      // review) -- see checkPracticalCeilingIsRecentAndFreeWeight.
      if (!Array.isArray(mov.steps)) {
        throw new Error(`${name} is a machine/cable movement enrolled as a PRACTICAL ceiling`);
      }
      const sums = window
        .movementSessionSummaries(history, name, mov.reps)
        .slice(0, window.eval("PRACTICAL_CEILING_WINDOW"));
      const failedNext = sums.filter(
        (s) => s.probeWeight === nextUp || (s.topWeight === nextUp && !s.hitFloor),
      ).length;
      const heldTarget = sums.filter((s) => s.topWeight === hold && s.hitTarget).length;
      if (failedNext < 2 || heldTarget < 2) {
        throw new Error(
          `${name} is enrolled as a PRACTICAL ceiling on ${failedNext} failed reaches ` +
            `and ${heldTarget} sessions at target -- both must be >= 2`,
        );
      }
    } else {
      throw new Error(`${name}: unknown ceiling kind ${ladder.ceiling}`);
    }
  });
  if (enrolled < 1) {
    throw new Error("no movement is at a ceiling against the committed log, so nothing is tested");
  }
  if (onWeight < 1) {
    throw new Error("every movement is enrolled, so the detection is not filtering");
  }
  console.log(
    `PASS: ${enrolled} of ${defaults.length} defaults are at a ceiling, each for a reason the log supports`,
  );
}

// No chip may be a no-op. Stage 0 has nothing shorter than 4x8 below it, so
// without a special case `down` renders the same label as `hold` and does
// nothing -- which is exactly the dud star applyCeilingDowngrade exists to
// prevent, and DB Row sits on stage 0 today. Asserted as the general
// invariant (all three labels distinct) rather than on one movement's stage.
function checkNoChipIsANoOp(window, history) {
  const defaults = [].concat(srcMovements("legs"), srcMovements("push"), srcMovements("pull"));
  let bottomRungs = 0;
  defaults.forEach((name) => {
    const mov = window.movementDefFor(name);
    const ladder = window.ladderFor(history, mov);
    if (!ladder) return;
    const labels = [
      ladder.canStepDown ? ladder.stageFor("down").label : `${ladder.weightBelow} lb`,
      ladder.stageFor("hold").label,
      ladder.stageFor("up").label,
    ];
    if (new Set(labels).size !== 3) {
      throw new Error(`${name}: chips read ${labels.join(" / ")} -- one of them does nothing`);
    }
    if (!ladder.canStepDown) {
      bottomRungs++;
      if (!(ladder.weightBelow < ladder.weight)) {
        throw new Error(
          `${name}: the bottom rung must offer a lighter weight, got ${ladder.weightBelow} against ${ladder.weight}`,
        );
      }
      if (ladder.stage !== 0) {
        throw new Error(`${name}: canStepDown is false at stage ${ladder.stage}`);
      }
    }
  });
  console.log(
    `PASS: every enrolled movement's three chips are distinct (${bottomRungs} on the bottom rung, offering a lighter weight)`,
  );
}

// Taking the bottom rung's weight leaves the ladder for the session: the stage
// means "this many sets of this many reps AT the ceiling", so a lighter weight
// rebuilds the movement's normal ramp instead.
function checkSteppingOffTheBottomLeavesTheLadder(window, history) {
  const mov = window.movementDefFor("DB Row");
  const ladder = window.ladderFor(history, mov);
  if (!ladder) throw new Error("expected DB Row to be at the rack ceiling");
  const normal = window.buildRamp(mov, ladder.weightBelow, {
    setCount: window.setCountFor(mov),
    isSuperset: true,
    ladder: null,
  });
  if (normal.some((x) => Number(x.reps) !== mov.reps)) {
    throw new Error("off the ladder, the ramp must use the movement's own rep target");
  }
  if (normal.some((x) => Number(x.weight) !== ladder.weightBelow)) {
    throw new Error("off the ladder, the ramp must sit at the lighter weight");
  }
  console.log(
    `PASS: stepping off the bottom rung rebuilds a normal ${mov.reps}-rep ramp at ${ladder.weightBelow}`,
  );
}

function checkLateralRaiseKeepsWeightChips(window, history) {
  const mov = window.movementDefFor("Lateral Raise");
  const hold = window.deriveCurrentWeight(history, mov);
  if (window.ladderFor(history, mov)) {
    throw new Error(
      `Lateral Raise is enrolled in the ladder at ${hold}; the work order keeps it on weight ` +
        "chips while the rack still has steps left",
    );
  }
  // Checked via the REASON, not by freezing 15: enrolling it is only wrong
  // while load is still cheaply available.
  const nextUp = window.stepWeight(mov, hold, 1);
  if (!(nextUp > hold)) {
    throw new Error(`Lateral Raise has no heavier step than ${hold}, so this proves nothing`);
  }
  console.log(
    `PASS: Lateral Raise stays on weight chips at ${hold} -- ${nextUp} is still on the rack`,
  );
}

function checkTheRampUnderALadder(window, history) {
  const mov = window.movementDefFor("DB Bench Press");
  const ladder = window.ladderFor(history, mov);
  if (!ladder) throw new Error("expected DB Bench Press to be at the rack ceiling");
  const authored = window.setCountFor(mov);
  [0, 1, 2, 3].forEach((stage) => {
    const shape = window.ladderStageShape(stage);
    const ramp = window.buildRamp(mov, ladder.weight, {
      setCount: authored,
      ladder: { ...ladder, shape },
    });
    if (ramp.length !== shape.sets) {
      throw new Error(
        `stage ${stage}: expected ${shape.sets} sets, got ${ramp.length} (authored is ${authored})`,
      );
    }
    const weights = Array.from(new Set(ramp.map((s) => s.weight)));
    if (weights.length !== 1 || Number(weights[0]) !== ladder.weight) {
      throw new Error(
        `stage ${stage}: expected every set at ${ladder.weight}, got ${weights.join("/")}`,
      );
    }
    if (ramp.some((s) => s.type === "E")) {
      throw new Error(`stage ${stage}: a ladder has no established-weight set -- there is no step below the ceiling`);
    }
    if (ramp.some((s) => Number(s.reps) !== shape.reps)) {
      throw new Error(
        `stage ${stage}: expected every set at ${shape.reps} reps, got ${ramp.map((s) => s.reps).join("/")}`,
      );
    }
  });
  // The point of the override: the authored count and the ladder's differ for
  // this movement, so a ramp that merely happened to match would prove nothing.
  if (authored === window.ladderStageShape(0).sets) {
    throw new Error("DB Bench Press's authored set count equals stage 1's, so the override is untested");
  }
  console.log(
    `PASS: a ladder ramp is all-at-${ladder.weight}, no established set, and overrides the authored ${authored} sets`,
  );
}

function checkTheSeedReadsRepsOnly(window) {
  const mov = { name: "Seed Test", reps: 10, steps: window.DUMBBELL_STEPS, sets: 5 };
  // Three sets at the ceiling, all at 10 reps -- the shape a non-superset
  // movement actually logs, since two of its five sets sit one step down.
  const tens = ["Dec 1, 2026", "Dec 3, 2026", "Dec 5, 2026"].map((d) =>
    ladderSession("Seed Test", d, 50, [10, 10, 10]),
  );
  const seedTen = window.ladderSeedStage(tens, mov, 50);
  if (seedTen !== 1) {
    throw new Error(
      `a movement already doing 50x10x3 should enter at stage 1 (4x10), got stage ${seedTen}`,
    );
  }
  const eights = ["Dec 1, 2026", "Dec 3, 2026", "Dec 5, 2026"].map((d) =>
    ladderSession("Seed Test", d, 50, [8, 8, 8, 8]),
  );
  if (window.ladderSeedStage(eights, mov, 50) !== 0) {
    throw new Error("a movement doing 50x8 should enter at stage 0 (4x8)");
  }
  // One strong opener is not a rep target: the seed reads the SECOND best set.
  const fluke = [ladderSession("Seed Test", "Dec 1, 2026", 50, [10, 8, 8])];
  if (window.ladderSeedStage(fluke, mov, 50) !== 0) {
    throw new Error("a single 10-rep opener over 8s should not seed the 10-rep stage");
  }
  console.log("PASS: the seed reads reps only, off the second-best set, and never over-calls a set count");
}

function checkAdvancement(window) {
  const mov = { name: "Ladder Test", reps: 10, steps: window.DUMBBELL_STEPS, sets: 4 };
  // Seeded at stage 0 (8s), then two clean 4x8 ladder sessions.
  const base = [
    ladderSession("Ladder Test", "Nov 1, 2026", 50, [8, 8, 8, 8]),
    ladderSession("Ladder Test", "Nov 3, 2026", 50, [8, 8, 8, 8], 0),
  ];
  if (window.ladderStageFor(base, mov, 50) !== 0) {
    throw new Error("one clean ladder session must not advance the stage");
  }
  const two = base.concat(ladderSession("Ladder Test", "Nov 5, 2026", 50, [8, 8, 8, 8], 0));
  if (window.ladderStageFor(two, mov, 50) !== 1) {
    throw new Error(
      `two clean sessions at 4x8 should advance to stage 1, got ${window.ladderStageFor(two, mov, 50)}`,
    );
  }
  // A short session resets the count rather than banking it.
  const broken = base.concat(
    ladderSession("Ladder Test", "Nov 5, 2026", 50, [8, 8, 6], 0),
    ladderSession("Ladder Test", "Nov 7, 2026", 50, [8, 8, 8, 8], 0),
  );
  if (window.ladderStageFor(broken, mov, 50) !== 0) {
    throw new Error("a non-clean session must reset the two-session count, not be skipped over");
  }
  // A deload or a rack substitution is not evidence either way.
  const deloaded = JSON.parse(JSON.stringify(two));
  deloaded[2].movements[0].deload = true;
  if (window.ladderStageFor(deloaded, mov, 50) !== 0) {
    throw new Error("a deload session must not advance a ladder stage");
  }
  console.log("PASS: two clean sessions advance one stage, a short session resets, a deload is ignored");
}

async function checkTheCardAndTheRecord() {
  const { window, errors } = await mount();
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const history = stored.history || [];
  if (history.length < 20) throw new Error("expected the committed log to be loaded");

  const mov = window.movementDefFor("DB Bench Press");
  const ladder = window.ladderFor(history, mov);
  if (!ladder) throw new Error("expected DB Bench Press to be at the rack ceiling");

  click(window, byText(window, "button", "Push"));
  await sleep(window, 80);
  const card = cardFor(window, "DB Bench Press");
  if (!card) throw new Error("no card rendered for DB Bench Press");
  click(window, card.querySelector('[style*="cursor: pointer"]'));
  await sleep(window, 80);

  // The chips read as sets x reps, not as weights.
  const labels = ["down", "hold", "up"].map((c) => ladder.stageFor(c).label);
  labels.forEach((label) => {
    if (!card.textContent.includes(label)) {
      throw new Error(`expected a chip reading "${label}" on the card, got: ${card.textContent.slice(0, 300)}`);
    }
  });
  if (card.textContent.includes(`${ladder.weight} ${"×"}`)) {
    throw new Error("the chips are still rendering weights at a ceiling");
  }
  if (!card.textContent.includes("rack ceiling")) {
    throw new Error("expected the card to say which kind of ceiling it is at");
  }

  // Tapping the hold chip fills the rows at the ceiling weight with the
  // stage's rep target.
  const hold = Array.from(card.querySelectorAll("button")).find(
    (b) => b.textContent.trim().replace(" ★", "") === ladder.shape.label,
  );
  if (!hold) throw new Error(`no chip button reading ${ladder.shape.label}`);
  click(window, hold);
  await sleep(window, 90);
  const inputs = Array.from(card.querySelectorAll('input[type="number"]'));
  if (inputs.length !== ladder.shape.sets * 3) {
    throw new Error(
      `expected ${ladder.shape.sets} set rows after tapping the stage, got ${inputs.length / 3}`,
    );
  }
  for (let i = 0; i < inputs.length; i += 3) {
    if (Number(inputs[i].value) !== ladder.weight) {
      throw new Error(`set ${i / 3 + 1}: expected weight ${ladder.weight}, got ${inputs[i].value}`);
    }
    if (Number(inputs[i + 1].value) !== ladder.shape.reps) {
      throw new Error(
        `set ${i / 3 + 1}: expected ${ladder.shape.reps} reps, got ${inputs[i + 1].value}`,
      );
    }
  }

  // Log one set and finish, then read the record.
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(inputs[2], "7");
  inputs[2].dispatchEvent(new window.Event("input", { bubbles: true }));
  inputs[2].dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 90);
  const finish = byText(window, "button", "finish session");
  if (!finish) throw new Error("no finish button");
  click(window, finish);
  await sleep(window, 200);

  const after = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const rec = (after.history || []).find((s) => (s.movements || []).some((m) => m.name === "DB Bench Press" && m.ladderStage != null));
  if (!rec) throw new Error("finish() did not persist ladderStage onto the record");
  const m = rec.movements.find((x) => x.name === "DB Bench Press");
  if (m.ladderStage !== ladder.shape.stage) {
    throw new Error(`expected ladderStage ${ladder.shape.stage} on the record, got ${m.ladderStage}`);
  }
  if (m.ceiling !== "rack") {
    throw new Error(`expected ceiling "rack" on the record, got ${JSON.stringify(m.ceiling)}`);
  }
  if (Number(m.sets[0].weight) !== ladder.weight) {
    throw new Error("the logged set is not at the ceiling weight");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(
    `PASS: the card shows rep-target chips, fills ${ladder.shape.label} at ${ladder.weight}, and records stage + ceiling`,
  );
  window.close();
}

// The "x/y total sets" tile has to agree with the rows on screen. DB Bench
// Press is authored at 5 sets and its ladder stage prescribes 4, so reading
// setCountFor alone made the denominator overstate the session by one.
async function checkTheSetTileAgreesWithTheLadder() {
  const { window, errors } = await mount();
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const history = stored.history || [];
  click(window, byText(window, "button", "Push"));
  await sleep(window, 80);

  const push = srcMovements("push");
  let expected = 0;
  let overridden = 0;
  push.forEach((name) => {
    const mov = window.movementDefFor(name);
    const ladder = window.ladderFor(history, mov);
    const authored = window.setCountFor(mov);
    const planned = window.plannedSetCountFor(history, mov);
    if (ladder && planned !== authored) overridden++;
    expected += planned;
  });
  if (!overridden) {
    throw new Error(
      "no push movement's ladder overrides its authored set count, so this proves nothing",
    );
  }
  const tile = Array.from(window.document.querySelectorAll("div")).find((d) =>
    /^0\/\d+$/.test(d.textContent.trim()),
  );
  const shown = Array.from(window.document.querySelectorAll("div"))
    .map((d) => d.textContent.trim())
    .filter((t) => /^0\/\d+$/.test(t));
  if (!shown.includes(`0/${expected}`)) {
    throw new Error(
      `expected the set tile to read 0/${expected} (ladder-aware), saw ${shown.join(", ") || "nothing"}`,
    );
  }
  if (!tile) throw new Error("no progress tile rendered");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(`PASS: the set tile reads 0/${expected}, with ${overridden} movement's authored count overridden`);
  window.close();
}

// Stage 0 is falsy, so a record written with the usual `|| undefined` would
// silently drop it. Pinned separately because it is the one value of
// ladderStage that a truthiness bug makes disappear.
async function checkStageZeroSurvivesTheRecord() {
  const { window } = await mount();
  const src = fs.readFileSync(srcPath, "utf8");
  if (!/ladderStage: m\._ladderStage != null \? m\._ladderStage : undefined/.test(src)) {
    throw new Error(
      "finish() must test _ladderStage for null, not truthiness -- stage 0 is a real stage",
    );
  }
  if (!/ladderStage: m\._ladderStage != null \? m\._ladderStage : null/.test(src)) {
    throw new Error("saveDraft() must carry stage 0 through a resume for the same reason");
  }
  console.log("PASS: stage 0 survives both the draft and the record");
  window.close();
}

// The practical ceiling reads only recent evidence, and only on free weights
// (Dec 20 2026 weekly review). It used to count across the whole log, which
// enrolled Shoulder Press -- a 15 lb-increment machine -- on a 4x8 ladder on
// Dec 16 off five failed 90 lb sessions from May and June. The owner's rule
// is "machines are the vehicle for load; free weights at a ceiling are the
// vehicle for reps".
function checkPracticalCeilingIsRecentAndFreeWeight(window, history) {
  const sp = window.movementDefFor("Shoulder Press");
  if (window.ladderFor(history, sp)) {
    throw new Error("Shoulder Press (a machine) must not be on a rep ladder");
  }
  const W = window.eval("PRACTICAL_CEILING_WINDOW");
  let day = 1;
  const sess = (name, weight, reps) => ({
    id: day,
    type: "push",
    label: "Push",
    date: `Mar ${day++}, 2026`,
    movements: [{
      name,
      order: 0,
      sets: [1, 2, 3].map((n) => ({ set: n, weight: String(weight), reps: String(reps), rpe: "7" })),
    }],
  });
  // Oldest first in the array; the engine sorts by date.
  const reachPattern = (name, hold, next) => {
    day = 1;
    return [sess(name, next, 6), sess(name, hold, 10), sess(name, next, 6), sess(name, hold, 10)];
  };

  // Positive control: two failed reaches and two held sessions, all recent,
  // on a dumbbell movement -> practical. Without this, the two negative cases
  // below could pass because the fixture never qualifies at all.
  const lr = window.movementDefFor("Lateral Raise");
  const recent = reachPattern("Lateral Raise", 15, 20);
  if (window.ceilingKindFor(recent, lr) !== "practical") {
    throw new Error("a recent 20x6 / 15x10 / 20x6 / 15x10 pattern on Lateral Raise should be a practical ceiling");
  }

  // The same reaches pushed out of the window by newer sessions -> not.
  const aged = reachPattern("Lateral Raise", 15, 20);
  for (let i = 0; i < W; i++) aged.push(sess("Lateral Raise", 15, 10));
  if (window.ceilingKindFor(aged, lr) !== null) {
    throw new Error(`failed reaches older than the last ${W} sessions must not retire load progression`);
  }

  // The identical recent pattern on a machine -> never practical.
  const machine = reachPattern("Shoulder Press", 75, 90);
  if (window.ceilingKindFor(machine, sp) !== null) {
    throw new Error("a machine must never be classed as a practical ceiling");
  }
  console.log(
    `PASS: a practical ceiling needs recent evidence (last ${W} sessions) on a free weight -- Shoulder Press is off the ladder`,
  );
}

async function main() {
  const { window } = await mount();
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const history = stored.history || [];
  if (history.length < 20) throw new Error("expected the committed log to be loaded");
  checkTheStageTable(window);
  checkWhoIsEnrolled(window, history);
  checkPracticalCeilingIsRecentAndFreeWeight(window, history);
  checkLateralRaiseKeepsWeightChips(window, history);
  checkNoChipIsANoOp(window, history);
  checkSteppingOffTheBottomLeavesTheLadder(window, history);
  checkTheRampUnderALadder(window, history);
  checkTheSeedReadsRepsOnly(window);
  checkAdvancement(window);
  window.close();
  await checkTheCardAndTheRecord();
  await checkTheSetTileAgreesWithTheLadder();
  await checkStageZeroSurvivesTheRecord();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
