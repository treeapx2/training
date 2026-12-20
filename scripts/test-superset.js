#!/usr/bin/env node
// Behavioral jsdom check for supersets (see CLAUDE.md "Supersets" —
// CHANGES.md Aug 10 2026, Phase 3, revised Aug 19 2026 Phase 3c and again
// Sep 8 2026 Phase 3). Registered
// as validation bar check #8 so `npm test` alone still runs it; also
// runnable alone via `npm run test:superset`.
//
// Covers:
//   - EXACTLY ONE pre-seeded pair per session type, in the final two slots
//     (Shoulder Press+Lateral Raise, Cable Curl+Hammer Curl, Goblet
//     Squat+Calf Raise) renders as a combined SUPERSET card by default.
//   - Each movement in a pair keeps its own target chips (including a
//     steps-based movement, Lateral Raise) and its own ramp.
//   - Finishing persists a shared supersetId on both movements, plus each
//     movement's own targetWeight/chipChoice/order.
//   - Unlinking removes the pairing (both visually and in a subsequent
//     finish()) and does not discard already-logged sets.
//   - A non-pre-seeded pair can be linked manually.
//
// Shared-weight (3a) and add-round (3b) behavior for free-weight pairs is
// covered separately in test-superset-phase3.js — this file is scoped to
// the pre-existing superset-card mechanics that Phase 3c's pair reshuffle
// touches.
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
  window.confirm = () => true;
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  }
  await new Promise((r) => window.setTimeout(r, 100));
  return { window, errors };
}

const sleep = (window, ms) => new Promise((r) => window.setTimeout(r, ms));
const click = (window, el) =>
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
const byText = (window, tag, text) =>
  Array.from(window.document.querySelectorAll(tag)).find((b) => b.textContent.trim() === text);
// Header divs render their own clickable container's text PLUS every
// descendant's (e.g. "unlink"), and ancestor wrapper divs repeat that same
// aggregated text — so match on both text and the actual cursor:pointer
// handler element, not just the first textContent match in document order.
const clickableWithText = (window, text) =>
  Array.from(window.document.querySelectorAll("div")).find(
    (d) => d.textContent.trim() === text && (d.getAttribute("style") || "").includes("cursor: pointer"),
  );
const expandMovement = async (window, name) => {
  const header = Array.from(window.document.querySelectorAll("div")).find((d) => d.textContent.trim() === name);
  let node = header;
  while (node && !(node.getAttribute("style") || "").includes("cursor: pointer")) node = node.parentElement;
  click(window, node);
  await sleep(window, 40);
};
// No explicit log button (see CHANGES.md Aug 19 2026, Phase 4) -- a set
// auto-logs when its RPE field is filled in and loses focus. React's
// onBlur listens on the native "focusout" event (not "blur", which
// doesn't bubble), so that's what a synthetic dispatchEvent needs to fire.
const logViaRpe = async (window, rpeInput, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(rpeInput, value);
  rpeInput.dispatchEvent(new window.Event("input", { bubbles: true }));
  await sleep(window, 20);
  rpeInput.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 20);
};

// Reads one session type's declared movement list straight out of the source.
// BLOCK is a const, so it is not reachable on `window`.
function srcMovements(type) {
  const src = fs.readFileSync(path.join(repoRoot, "src/app.jsx"), "utf8");
  const m = src.match(new RegExp(`\\b${type}: \\{[\\s\\S]*?movements: \\[([\\s\\S]*?)\\n      \\]`));
  if (!m) throw new Error(`could not read the ${type} movement list from source`);
  return m[1];
}

async function checkPreSeededPairsRenderForEveryType() {
  const { window, errors } = await mount();
  // One pair per type. The superset is the session's third muscle group
  // (CHANGES.md Sep 8 2026, Phase 3); it is placed LAST on Push and Legs,
  // but Pull's biceps pair moved to #3-4 on Dec 6 2026 so the back work is
  // not run under bicep fatigue. Position is therefore read from the
  // authored list, not assumed.
  const expected = {
    Push: [["Lateral Raise", "Shoulder Press"]],
    // Pull carries two since Dec 6 2026 — DB Row + Reverse Fly was being
    // hand-linked in 5 of the last 8 pull sessions, so it is pre-seeded now.
    Pull: [["Cable Curl", "Hammer Curl"], ["DB Row", "Reverse Fly"]],
    Legs: [["Goblet Squat", "Calf Raise"]],
  };
  const TYPE_KEY = { Push: "push", Pull: "pull", Legs: "legs" };
  for (const [typeLabel, pairs] of Object.entries(expected)) {
    const type = TYPE_KEY[typeLabel];
    click(window, byText(window, "button", typeLabel));
    await sleep(window, 40);
    pairs.forEach(([a, b]) => {
      if (!clickableWithText(window, `SUPERSET · ${a} + ${b}unlink`)) {
        throw new Error(`expected pre-seeded superset header not found for ${typeLabel}: "${a} + ${b}"`);
      }
    });
    // Exactly the declared pairs render — no more, no fewer.
    const supersetHeaders = Array.from(window.document.querySelectorAll("div")).filter((d) =>
      d.textContent.trim().startsWith("SUPERSET ·"),
    );
    const distinct = new Set(supersetHeaders.map((d) => d.textContent.trim().split("unlink")[0]));
    if (distinct.size !== pairs.length) {
      throw new Error(`expected ${pairs.length} pre-seeded pair(s) on ${typeLabel}, got ${distinct.size}: ${JSON.stringify([...distinct])}`);
    }
    // ...and it must sit exactly where the authored list puts it. This used
    // to assert "the final slots", which was true of all three types until
    // Dec 6 2026, when Pull's biceps pair moved to #3-4 so the back work is
    // not run under bicep fatigue. The durable invariant is not that a pair
    // is last, it is that `seedSupersets` places it at its DECLARED position
    // with the two members adjacent — so derive the expectation from the
    // source rather than pinning a slot.
    const declared = [...srcMovements(type).matchAll(/name: "([^"]+)"/g)].map((m) => m[1]);
    const ranges = Array.from(window.document.querySelectorAll("span"))
      .map((x) => x.textContent.trim())
      .filter((t) => /^#\d+\u2013\d+$/.test(t));
    pairs.forEach(([a]) => {
      const firstOfPair = declared.findIndex((n) => n === a);
      if (firstOfPair === -1) throw new Error(`${a} is not in the declared ${typeLabel} list`);
      const expectedRange = `#${firstOfPair + 1}\u2013${firstOfPair + 2}`;
      if (!ranges.includes(expectedRange)) {
        throw new Error(
          `expected the ${typeLabel} ${a} pair at ${expectedRange}, rendered ranges: ${JSON.stringify(ranges)}`,
        );
      }
    });
    // One range per pair — the two members are adjacent, which is what makes
    // the combined card render at all; a single movement never claims a range.
    if (ranges.length !== pairs.length) {
      throw new Error(`expected ${pairs.length} position range(s) on ${typeLabel}, got ${JSON.stringify(ranges)}`);
    }
    // Cancel back out to the type-selection screen for the next type.
    const cancelBtn = byText(window, "button", "cancel");
    if (cancelBtn) {
      click(window, cancelBtn);
      await sleep(window, 40);
    }
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: every pre-seeded pair renders as a combined card at its declared position, and no others");
  window.close();
}

async function checkChipsAndFinishPersistSupersetId() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Push"));
  await sleep(window, 40);

  const header = clickableWithText(window, "SUPERSET · Lateral Raise + Shoulder Pressunlink");
  if (!header) throw new Error("Shoulder Press + Lateral Raise superset header not found");
  const card = header.parentElement;
  click(window, header);
  await sleep(window, 40);

  const starred = Array.from(card.querySelectorAll("button")).filter((b) => b.textContent.includes("★"));
  if (starred.length !== 2) throw new Error(`expected 2 suggested chips (one per movement), found ${starred.length}`);
  starred.forEach((b) => click(window, b));
  await sleep(window, 40);

  const rootText = card.textContent;
  if (!rootText.includes("Set 1")) throw new Error("interleaved set rows did not appear after both chips tapped");

  // Log one set for each movement by entering an RPE on Set 1's rows —
  // inputs alternate [A.weight, A.reps, A.rpe, B.weight, B.reps, B.rpe]
  // per round, so indices 2 and 5 are the two movements' rpe fields.
  const rpeInputs = card.querySelectorAll('input[type="number"]');
  await logViaRpe(window, rpeInputs[2], "7");
  await logViaRpe(window, rpeInputs[5], "7");

  click(window, byText(window, "button", "finish session"));
  await sleep(window, 80);
  if (errors.length) throw new Error("jsdom errors during finish: " + errors.join("; "));

  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const entry = stored.history[0];
  const shoulderPress = entry.movements.find((m) => m.name === "Shoulder Press");
  const lateralRaise = entry.movements.find((m) => m.name === "Lateral Raise");
  console.log("Persisted pair:", JSON.stringify({ shoulderPress, lateralRaise }));
  if (!shoulderPress || !lateralRaise) throw new Error("both paired movements should be in the finished record");
  if (!shoulderPress.supersetId || shoulderPress.supersetId !== lateralRaise.supersetId) {
    throw new Error(`expected matching supersetId on both movements, got ${shoulderPress.supersetId} / ${lateralRaise.supersetId}`);
  }
  if (shoulderPress.sets.length !== 1 || lateralRaise.sets.length !== 1) {
    throw new Error("expected exactly 1 logged set per movement");
  }
  if (!shoulderPress.targetWeight || !lateralRaise.targetWeight) {
    throw new Error("expected each movement to have its own targetWeight persisted");
  }
  console.log("PASS: chips work per-movement (incl. steps-based Lateral Raise) and finish persists a shared supersetId");
  window.close();
}

async function checkUnlinkPreservesLoggedDataAndBreaksThePair() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Push"));
  await sleep(window, 40);
  const header = clickableWithText(window, "SUPERSET · Lateral Raise + Shoulder Pressunlink");
  const card = header.parentElement;
  click(window, header);
  await sleep(window, 40);

  const starred = Array.from(card.querySelectorAll("button")).filter((b) => b.textContent.includes("★"));
  starred.forEach((b) => click(window, b));
  await sleep(window, 40);

  // Index 2 is the FIRST member's rpe -- Lateral Raise since Dec 20 2026,
  // when raises moved to lead the shoulder pair.
  const rpeInputs = card.querySelectorAll('input[type="number"]');
  await logViaRpe(window, rpeInputs[2], "7");

  const unlinkBtns = Array.from(window.document.querySelectorAll("button")).filter((b) => b.textContent.trim() === "unlink");
  if (!unlinkBtns.length) throw new Error("no unlink button found");
  click(window, unlinkBtns[0]);
  await sleep(window, 40);

  if (clickableWithText(window, "SUPERSET · Lateral Raise + Shoulder Pressunlink")) {
    throw new Error("superset card should be gone after unlinking");
  }

  await expandMovement(window, "Lateral Raise");
  const rootText = window.document.getElementById("root").textContent;
  if (!rootText.includes("sets logged")) {
    throw new Error("expected Lateral Raise's logged set to survive unlinking");
  }

  click(window, byText(window, "button", "finish session"));
  await sleep(window, 80);
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));

  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const entry = stored.history[0];
  const firstMember = entry.movements.find((m) => m.name === "Lateral Raise");
  if (!firstMember) throw new Error("Lateral Raise should still be in the finished record after unlinking");
  if (firstMember.supersetId) throw new Error(`expected no supersetId after unlinking, got ${firstMember.supersetId}`);
  if (firstMember.sets.length !== 1) throw new Error("expected the pre-unlink logged set to survive");
  console.log("PASS: unlinking breaks the pair, keeps logged data, and finish() records no supersetId");
  window.close();
}

async function checkManualLinkOfNonSeededPair() {
  const { window, errors } = await mount();
  // Legs' only pre-seeded pair is Goblet Squat + Calf Raise in the final
  // slots, so the opener and the movement after it are still unpaired and
  // adjacent — manual linking is exercised on them. That is Leg Press + RDL
  // since Dec 6 2026, when RDL was inserted at #2 to split the two quad
  // movements.
  click(window, byText(window, "button", "Legs"));
  await sleep(window, 40);

  const linkBtn = byText(window, "button", "⛓ link with RDL");
  if (!linkBtn) throw new Error("expected a manual link affordance between Leg Press and RDL");
  click(window, linkBtn);
  await sleep(window, 40);

  if (!clickableWithText(window, "SUPERSET · Leg Press + RDLunlink")) {
    throw new Error("manually linked pair did not render as a combined card");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: a non-pre-seeded pair can be linked manually");
  window.close();
}

// A pair is a block in the queue and has to move as one. Before Dec 6 2026
// the `pair` render branch carried no header at all — no group chip, no
// position, and crucially no reorder arrows — so a superset was the one thing
// in a session that could not be moved. The owner pulls the biceps superset
// ahead of DB Row + Reverse Fly in 6 of the last 10 pull sessions, which
// meant unlink / move / move / relink every time (and a ramp regeneration on
// each link change).
async function checkPairMovesAsOneBlock() {
  const { window, errors } = await mount();
  // Run on Push, whose pair is still last — so "cannot move past the end" is
  // a live assertion. (Pull's pair sits at #3-4 since Dec 6 2026.)
  click(window, byText(window, "button", "Push"));
  await sleep(window, 80);

  const names = () =>
    Array.from(window.document.querySelectorAll("#root *"))
      .filter((el) => el.children.length === 0)
      .map((el) => (el.textContent || "").trim());

  // The pre-seeded Push pair sits last and advertises its span.
  const header = names().find((t) => /^#\d+–\d+$/.test(t));
  if (!header) {
    throw new Error("a superset pair must show its queue position as a range, e.g. #5–6");
  }
  if (header !== "#5–6") {
    throw new Error(`expected the Push pair to open at #5–6, got ${header}`);
  }

  const pairBar = Array.from(window.document.querySelectorAll("div")).find((d) =>
    /^SUPERSET · /.test((d.textContent || "").trim()),
  );
  if (!pairBar) throw new Error("no SUPERSET card rendered");
  const pairLabel = (pairBar.textContent || "").trim().replace(/unlink.*$/, "").trim();

  // The arrows live in the pair's own header row, the one carrying "#5–6".
  const headerRow = Array.from(window.document.querySelectorAll("div")).filter(
    (d) => (d.textContent || "").includes("#5–6") && (d.textContent || "").includes("▲"),
  ).pop();
  if (!headerRow) throw new Error("the pair header has no reorder controls");
  const up = Array.from(headerRow.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === "▲",
  );
  const down = Array.from(headerRow.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === "▼",
  );
  if (!up || !down) throw new Error("the pair header must offer both ▲ and ▼");
  if (!down.disabled) throw new Error("a pair in the final slots cannot move down");

  // Moving up lifts the movement above OVER the pair — the two stay adjacent,
  // so the combined card survives the move.
  click(window, up);
  await sleep(window, 80);
  const movedHeader = names().find((t) => /^#\d+–\d+$/.test(t));
  if (movedHeader !== "#4–5") {
    throw new Error(`pair should have moved to #4–5, got ${movedHeader}`);
  }
  const stillPaired = Array.from(window.document.querySelectorAll("div")).find((d) =>
    /^SUPERSET · /.test((d.textContent || "").trim()),
  );
  if (!stillPaired) throw new Error("the pair stopped rendering as a combined card after moving");
  if ((stillPaired.textContent || "").trim().replace(/unlink.*$/, "").trim() !== pairLabel) {
    throw new Error("moving the pair changed which movements are in it");
  }

  // ...and back down again, so the control is reversible, not one-way.
  const headerRow2 = Array.from(window.document.querySelectorAll("div")).filter(
    (d) => (d.textContent || "").includes("#4–5") && (d.textContent || "").includes("▲"),
  ).pop();
  const down2 = Array.from(headerRow2.querySelectorAll("button")).find(
    (b) => b.textContent.trim() === "▼",
  );
  if (down2.disabled) throw new Error("a pair that is no longer last must be able to move down");
  click(window, down2);
  await sleep(window, 80);
  if (names().find((t) => /^#\d+–\d+$/.test(t)) !== "#5–6") {
    throw new Error("moving the pair back down did not restore its position");
  }

  if (errors.length) throw new Error("runtime errors: " + errors.join(" | "));
  console.log("PASS: a superset pair carries a group chip, a position range, and moves as one block");
  window.close();
}

// The two members of a pair can swap places (Dec 20 2026 weekly review). The
// owner has always run raises before the shoulder press, but the arrows move
// a pair only as a whole and SUPERSET_PAIRS fixed the press first, so every
// push record logged that pair backwards. Lateral Raise now leads by default
// (asserted in checkPreSeededPairsRenderForEveryType); this checks the swap
// itself: it flips the card in place, is reversible, reaches the record as
// `order`, and is withdrawn once a set is logged.
async function checkPairSwapsInPlace() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Push"));
  await sleep(window, 80);
  const label = (a, b) => `SUPERSET · ${a} + ${b}unlink`;
  const swapBtn = () => window.document.querySelector("button[data-pair-swap]");
  const range = () =>
    Array.from(window.document.querySelectorAll("#root *"))
      .filter((el) => el.children.length === 0)
      .map((el) => (el.textContent || "").trim())
      .find((t) => /^#\d+–\d+$/.test(t));

  if (!clickableWithText(window, label("Lateral Raise", "Shoulder Press"))) {
    throw new Error("the shoulder pair should open with Lateral Raise first");
  }
  if (!swapBtn()) throw new Error("an untouched pair must offer a swap control");
  click(window, swapBtn());
  await sleep(window, 60);
  if (!clickableWithText(window, label("Shoulder Press", "Lateral Raise"))) {
    throw new Error("swap did not put Shoulder Press first");
  }
  if (range() !== "#5–6") throw new Error(`swap must not move the pair, got ${range()}`);
  click(window, swapBtn());
  await sleep(window, 60);
  if (!clickableWithText(window, label("Lateral Raise", "Shoulder Press"))) {
    throw new Error("swapping twice should restore the original order");
  }

  // Swap once, then log a set on each and finish: the record carries the
  // order the pair was actually run in.
  click(window, swapBtn());
  await sleep(window, 60);
  const header = clickableWithText(window, label("Shoulder Press", "Lateral Raise"));
  const card = header.parentElement;
  click(window, header);
  await sleep(window, 40);
  Array.from(card.querySelectorAll("button"))
    .filter((b) => b.textContent.includes("★"))
    .forEach((b) => click(window, b));
  await sleep(window, 40);
  const rpe = card.querySelectorAll('input[type="number"]');
  await logViaRpe(window, rpe[2], "7");
  await sleep(window, 40);
  if (swapBtn()) throw new Error("the swap must be withdrawn once a set is logged");
  await logViaRpe(window, rpe[5], "7");

  click(window, byText(window, "button", "finish session"));
  await sleep(window, 80);
  if (errors.length) throw new Error("runtime errors: " + errors.join(" | "));
  const entry = JSON.parse(window.localStorage.getItem("at_workout_stable")).history[0];
  const sp = entry.movements.find((m) => m.name === "Shoulder Press");
  const lr = entry.movements.find((m) => m.name === "Lateral Raise");
  if (!sp || !lr) throw new Error("both swapped members should reach the record");
  if (!(sp.order < lr.order)) {
    throw new Error(`record should show Shoulder Press first after the swap, got orders ${sp.order} / ${lr.order}`);
  }
  if (sp.supersetId == null || sp.supersetId !== lr.supersetId) {
    throw new Error("the swap must not break the pairing");
  }
  console.log("PASS: a pair's members swap in place, reversibly, reach the record as `order`, and the swap is withdrawn once a set is logged");
  window.close();
}

async function main() {
  await checkPreSeededPairsRenderForEveryType();
  await checkChipsAndFinishPersistSupersetId();
  await checkUnlinkPreservesLoggedDataAndBreaksThePair();
  await checkManualLinkOfNonSeededPair();
  await checkPairMovesAsOneBlock();
  await checkPairSwapsInPlace();
  console.log("ALL PASS");
}

main().catch((err) => {
  console.error("FAIL:", err.stack || err.message);
  process.exit(1);
});
