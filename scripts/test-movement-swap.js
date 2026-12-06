#!/usr/bin/env node
// Behavioral jsdom check for one-tap movement substitution (see CLAUDE.md
// "Skip" -> "Swap before skip"). Registered as validation bar check #25; also
// runnable alone via `npm run test:movement-swap`.
//
// The cardio finisher has offered a machine switch ahead of its skip reasons
// since Sep 8 2026. A strength movement had only "skip", so the log shows the
// swap improvised by hand: Oct 5 2026 defined "Dumbbell Curl" as a brand-new
// custom movement mid-session because the thin silver bar for cable curls was
// in use -- which then had to be promoted into the library by hand when the
// movement-library tripwire went red.
//
// Covers:
//   - Alternates are offered ABOVE the skip reasons, same shape as cardio.
//   - They come from the movement's own muscle group, exclude anything
//     already in today's session, and are real library definitions (so the
//     swapped-in movement gets working chips, not dead ones).
//   - One tap replaces the movement in place, keeping its queue slot.
//   - finish() records the swap under the NEW movement's name with
//     `swappedFor` naming what was unavailable, and buildHandoff surfaces it.
//   - A movement with sets already logged is not offered a swap.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");
const LOG = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
const SRC = fs.readFileSync(path.join(repoRoot, "src", "app.jsx"), "utf8");

// BLOCK is a module-level const, so it is not on window -- parse the authored
// list out of the source, the way the other checks do.
function srcMovements(type) {
  const head = SRC.indexOf(`    ${type}: {`);
  if (head < 0) throw new Error(`could not find the authored ${type} list in src/app.jsx`);
  const tail = SRC.indexOf("movements: [", head);
  const end = SRC.indexOf("\n      ]", tail);
  return Array.from(SRC.slice(tail, end).matchAll(/\{\s*name:\s*"([^"]+)"/g)).map((m) => m[1]);
}
const SWAP_PROMPT = "Equipment taken? Swap instead of skipping:";

async function mount() {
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
    JSON.stringify({ history: LOG }),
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

// A movement's card, found from its name. Scoping matters: a movement's
// header (skip button included) renders whether or not the card is open, so
// an unscoped "first skip button on the page" query silently hits a different
// movement -- the authoring trap test-skip.js documents.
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
const within = (card, tag, text) =>
  Array.from(card.querySelectorAll(tag)).find((b) => b.textContent.trim() === text);

async function openSkipPicker(window, movName) {
  const card = cardFor(window, movName);
  if (!card) throw new Error(`no card rendered for ${movName}`);
  click(window, card.firstElementChild); // open it: swaps show on an open card
  await sleep(window, 60);
  const skipBtn = within(card, "button", "skip");
  if (!skipBtn) throw new Error(`no skip button within ${movName}'s card`);
  click(window, skipBtn);
  await sleep(window, 60);
  return card;
}

async function checkAlternatesAreOfferedBeforeTheReasons() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Push"));
  await sleep(window, 60);
  const card = await openSkipPicker(window, "Rope Pushdown");

  const text = card.textContent;
  if (!text.includes(SWAP_PROMPT)) {
    throw new Error("expected the swap prompt on an open movement's skip picker");
  }
  // Ordering: the prompt must precede the reason chips, the way the cardio
  // finisher's machine switch does -- the point is that it is in front of the
  // owner at the moment they are deciding to give up.
  if (text.indexOf(SWAP_PROMPT) > text.indexOf("machine in use")) {
    throw new Error("the swap alternates must be offered ABOVE the skip reasons");
  }

  const reasons = ["machine in use", "time", "pain", "other"];
  const alts = Array.from(card.querySelectorAll("button"))
    .map((b) => b.textContent.trim())
    .filter((t) => t && !reasons.includes(t) && t !== "skip" && t !== "why?" && t !== "un-skip");
  if (!alts.length) throw new Error("expected at least one alternate movement offered");

  // Every alternate is a real library definition in the same group, and none
  // is already in today's session.
  const group = window.groupLabelFor("Rope Pushdown");
  const sessionNames = srcMovements("push");
  alts.forEach((name) => {
    const def = window.movementDefFor(name);
    if (!def) return; // chips/labels, not alternates
    if (window.groupLabelFor(name) !== group) {
      throw new Error(`${name} was offered as an alternate but is not in ${group}`);
    }
    if (!def.steps && !def.increment) {
      throw new Error(`${name} has no steps/increment, so it would swap in with dead chips`);
    }
    if (sessionNames.includes(name)) {
      throw new Error(`${name} is already in today's session and must not be offered`);
    }
  });

  // Ordering invariant, not a frozen list: candidates run most-recently-
  // logged first. Pinning WHICH movement leads would go stale the moment the
  // owner trains -- the same lesson check #18 learned twice.
  const lastSeen = {};
  LOG.forEach((h) => {
    const t = new Date(h.date).getTime();
    if (!(t > 0)) return;
    (h.movements || []).forEach((m) => {
      if (!lastSeen[m.name] || t > lastSeen[m.name]) lastSeen[m.name] = t;
    });
  });
  const offered = alts.filter((t) => window.movementDefFor(t));
  for (let i = 1; i < offered.length; i++) {
    if ((lastSeen[offered[i]] || 0) > (lastSeen[offered[i - 1]] || 0)) {
      throw new Error(
        `alternates must be ordered most-recently-logged first; ${offered[i]} ` +
          `was logged after ${offered[i - 1]} but is listed below it`,
      );
    }
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(
    `PASS: same-group alternates are offered above the skip reasons, usable and ordered by recency (${offered.join(", ")})`,
  );
  window.close();
}

async function checkOneTapSwapsInPlaceAndRecordsIt() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Pull"));
  await sleep(window, 60);

  // Cable Curl is the real case -- the thin silver bar is sometimes in use
  // (Oct 5 and Nov 30 2026) -- AND it is half of a pre-seeded pair, so this
  // also pins that the swap reaches a paired movement. Skip does not, by
  // design; a swap keeps the pairing and only changes the equipment.
  const pairCard = cardFor(window, "SUPERSET · Cable Curl + Hammer Curl");
  if (!pairCard) throw new Error("expected the Cable Curl + Hammer Curl pair card");
  click(window, pairCard.firstElementChild);
  await sleep(window, 80);

  const swapLinks = Array.from(pairCard.querySelectorAll("button")).filter(
    (b) => b.textContent.trim() === "swap",
  );
  if (swapLinks.length !== 2) {
    throw new Error(`expected a swap affordance per pair member, found ${swapLinks.length}`);
  }
  click(window, swapLinks[0]); // Cable Curl's
  await sleep(window, 60);

  const known = ["swap", "link weights", "unlink", "unavailable", "+ add round"];
  const altBtn = Array.from(pairCard.querySelectorAll("button")).find((b) => {
    const t = b.textContent.trim();
    return t && !known.includes(t) && !!window.movementDefFor(t);
  });
  if (!altBtn) throw new Error("expected an alternate offered for Cable Curl");
  const altName = altBtn.textContent.trim();
  if (altName === "Hammer Curl") {
    throw new Error("the pair's other member must not be offered as its alternate");
  }

  click(window, altBtn);
  await sleep(window, 120);

  const root = window.document.getElementById("root").textContent;
  if (root.includes("Cable Curl")) {
    throw new Error("Cable Curl should be gone from the session after the swap");
  }
  // The pairing survives: the replacement inherits the slot and supersetId.
  if (!root.includes(`SUPERSET · ${altName} + Hammer Curl`)) {
    throw new Error(`expected the pair to become ${altName} + Hammer Curl, keeping its slot`);
  }

  // The swapped-in movement is usable: open the pair and log a set on it.
  const newPair = cardFor(window, `SUPERSET · ${altName} + Hammer Curl`);
  click(window, newPair.firstElementChild);
  await sleep(window, 80);
  const starred = Array.from(newPair.querySelectorAll("button")).filter((b) =>
    b.textContent.includes("\u2605"),
  );
  if (!starred.length) {
    throw new Error(`expected a live chip row on the swapped-in ${altName}, not dead chips`);
  }
  starred.forEach((b) => click(window, b));
  await sleep(window, 120);
  const rpe = newPair.querySelectorAll('input[type="number"]')[2];
  if (!rpe) throw new Error("expected set-row inputs after choosing targets");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(rpe, "7");
  rpe.dispatchEvent(new window.Event("input", { bubbles: true }));
  rpe.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 100);

  click(window, byText(window, "button", "finish session"));
  await sleep(window, 180);
  const stored = JSON.parse(window.localStorage.getItem("at_workout_stable") || "{}");
  const entry = stored.history[0];
  const rec = entry.movements.find((m) => m.name === altName);
  if (!rec) throw new Error(`expected ${altName} in the finished record`);
  if (rec.swappedFor !== "Cable Curl") {
    throw new Error(`expected swappedFor 'Cable Curl', got ${JSON.stringify(rec.swappedFor)}`);
  }
  if (!rec.supersetId) throw new Error("the swapped-in movement should keep the pair's supersetId");
  if (entry.movements.some((m) => m.name === "Cable Curl")) {
    throw new Error("the replaced movement must not also appear in the record");
  }
  const handoff = window.buildHandoff(stored.history);
  if (!handoff.includes("SWAPS (all-time, equipment unavailable):")) {
    throw new Error("expected a SWAPS section in the coach handoff");
  }
  if (!handoff.includes(`Cable Curl \u2192 ${altName}: 1\u00d7`)) {
    throw new Error("expected the swap pair and its count in the handoff");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(
    `PASS: one tap swaps Cable Curl -> ${altName} inside its pair, keeping the slot and supersetId, and the record and handoff name what was replaced`,
  );
  window.close();
}

async function checkNoSwapOnceSetsAreLogged() {
  const { window, errors } = await mount();
  click(window, byText(window, "button", "Push"));
  await sleep(window, 60);
  const card = cardFor(window, "Rope Pushdown");
  click(window, card.firstElementChild);
  await sleep(window, 60);
  const starred = Array.from(card.querySelectorAll("button")).find((b) =>
    b.textContent.includes("★"),
  );
  if (starred) {
    click(window, starred);
    await sleep(window, 80);
  }
  const rpe = card.querySelectorAll('input[type="number"]')[2];
  if (!rpe) throw new Error("expected set-row inputs after choosing a target");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(rpe, "7");
  rpe.dispatchEvent(new window.Event("input", { bubbles: true }));
  rpe.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 90);

  click(window, within(card, "button", "skip"));
  await sleep(window, 60);
  if (card.textContent.includes(SWAP_PROMPT)) {
    throw new Error("a movement with logged sets must not be offered a swap -- the swap discards its sets");
  }
  if (!card.textContent.includes("machine in use")) {
    throw new Error("the skip reasons should still be offered");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: no swap offered once a set is logged; the skip reasons still are");
  window.close();
}

async function main() {
  await checkAlternatesAreOfferedBeforeTheReasons();
  await checkOneTapSwapsInPlaceAndRecordsIt();
  await checkNoSwapOnceSetsAreLogged();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
