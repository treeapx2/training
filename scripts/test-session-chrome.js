#!/usr/bin/env node
// Behavioral jsdom check for the Session-tab chrome (see CLAUDE.md "Session
// screen chrome"). Registered as validation bar check #26; also runnable
// alone via `npm run test:session-chrome`.
//
// None of this is logic, but all of it is screen real estate on a phone held
// in one hand mid-set, and all of it was wrong at once on Dec 6 2026: the
// rest protocol wrapped to four lines above the clock, the two stat tiles
// read "0" and "0" for the whole first movement, the start buttons gave no
// hint which session was due, and four places said "1 sessions".
//
// Covers:
//   - The rest line collapses to its first clause and expands on tap, with
//     the authored string intact when open.
//   - The stat tiles read as progress against the session's own plan, with
//     denominators available before any chip is tapped, and the set
//     denominator matches the authored set counts.
//   - Each start button carries a staleness hint, derived from history, and
//     the button's own text is still just the session label.
//   - Nothing on the Session tab says "1 sessions" / "1 movements" / "1 sets".
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");
const SRC = fs.readFileSync(path.join(repoRoot, "src", "app.jsx"), "utf8");
const LOG = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));

async function mount(history) {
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
    JSON.stringify({ history: history || LOG }),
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

// The authored rest string and set counts, parsed from source: BLOCK is a
// module-level const and so is not on window.
function authoredLegs() {
  const head = SRC.indexOf("    legs: {");
  const restM = /rest:\s*"((?:[^"\\]|\\.)*)"/.exec(SRC.slice(head, head + 2000));
  const tail = SRC.indexOf("movements: [", head);
  const end = SRC.indexOf("\n      ]", tail);
  const body = SRC.slice(tail, end);
  const names = Array.from(body.matchAll(/\{\s*name:\s*"([^"]+)"/g)).map((m) => m[1]);
  const sets = Array.from(body.matchAll(/sets:\s*(\d+)/g)).map((m) => Number(m[1]));
  return {
    rest: JSON.parse(`"${restM[1]}"`),
    names,
    setTotal: sets.reduce((a, b) => a + b, 0),
  };
}

async function checkRestCollapsesAndExpands() {
  const { window, errors } = await mount();
  const { rest } = authoredLegs();
  if (!rest.includes(" · ")) {
    throw new Error("the legs rest string has no ' · ' clauses; this check assumes it does");
  }
  const firstClause = rest.split(" · ")[0];

  click(window, byText(window, "button", "Legs"));
  await sleep(window, 60);
  const restBtn = Array.from(window.document.querySelectorAll("button")).find((b) =>
    b.textContent.trim().startsWith("rest "),
  );
  if (!restBtn) throw new Error("expected a tappable rest line");
  if (restBtn.textContent.includes(rest)) {
    throw new Error("the rest line should start collapsed, not print the whole protocol");
  }
  if (!restBtn.textContent.includes(firstClause)) {
    throw new Error(`expected the collapsed rest line to show its first clause '${firstClause}'`);
  }
  if (!restBtn.textContent.includes("more")) {
    throw new Error("expected an affordance indicating there is more to read");
  }
  click(window, restBtn);
  await sleep(window, 60);
  const expanded = Array.from(window.document.querySelectorAll("button")).find((b) =>
    b.textContent.trim().startsWith("rest "),
  );
  if (!expanded.textContent.includes(rest)) {
    throw new Error("expanding must show the authored rest string in full, unmodified");
  }
  click(window, expanded);
  await sleep(window, 60);
  const recollapsed = Array.from(window.document.querySelectorAll("button")).find((b) =>
    b.textContent.trim().startsWith("rest "),
  );
  if (recollapsed.textContent.includes(rest)) {
    throw new Error("the rest line should collapse again on a second tap");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: the rest protocol collapses to one clause and expands to the authored string in full");
  window.close();
}

async function checkStatTilesReadAsProgress() {
  const { window, errors } = await mount();
  const { names, setTotal } = authoredLegs();
  click(window, byText(window, "button", "Legs"));
  await sleep(window, 80);

  const root = window.document.getElementById("root").textContent;
  if (!root.includes(`0/${names.length}`)) {
    throw new Error(
      `expected the movements tile to read 0/${names.length} before anything is logged, got: ` +
        root.slice(0, 200),
    );
  }
  if (!root.includes(`0/${setTotal}`)) {
    throw new Error(
      `expected the sets tile to read 0/${setTotal} (the authored set counts), got: ` +
        root.slice(0, 200),
    );
  }
  // And it actually advances. Open the opener, take its suggested chip, log
  // one set. React's onBlur listens for focusout, not blur.
  const nameDiv = Array.from(window.document.querySelectorAll("div")).find(
    (d) => d.textContent.trim() === names[0],
  );
  let header = nameDiv;
  while (header && !(header.getAttribute("style") || "").includes("cursor: pointer")) {
    header = header.parentElement;
  }
  const card = header.parentElement;
  click(window, header);
  await sleep(window, 60);
  const starred = Array.from(card.querySelectorAll("button")).find((b) =>
    b.textContent.includes("★"),
  );
  if (starred) {
    click(window, starred);
    await sleep(window, 80);
  }
  const rpe = card.querySelectorAll('input[type="number"]')[2];
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(rpe, "7");
  rpe.dispatchEvent(new window.Event("input", { bubbles: true }));
  rpe.dispatchEvent(new window.Event("focusout", { bubbles: true }));
  await sleep(window, 100);
  const after = window.document.getElementById("root").textContent;
  if (!after.includes(`1/${names.length}`) || !after.includes(`1/${setTotal}`)) {
    throw new Error("expected both tiles to advance to 1/n after logging one set");
  }
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log(`PASS: the stat tiles read as progress (0/${names.length} and 0/${setTotal}) and advance`);
  window.close();
}

async function checkStalenessHintsOnTheStartButtons() {
  const { window, errors } = await mount();
  const root = window.document.getElementById("root").textContent;

  ["Legs", "Push", "Pull"].forEach((label) => {
    const btn = byText(window, "button", label);
    if (!btn) {
      throw new Error(
        `expected a start button whose own text is exactly '${label}' -- the hint ` +
          "belongs beside it, not inside its accessible name",
      );
    }
  });

  // Each type's hint matches what the log says, computed independently here.
  const types = { Legs: "legs", Push: "push", Pull: "pull" };
  const now = new Date();
  Object.entries(types).forEach(([label, type]) => {
    const last = [...LOG]
      .filter((h) => h.type === type)
      .sort((a, b) => new Date(b.date) - new Date(a.date))[0];
    if (!last) return;
    const then = new Date(last.date);
    const a = new Date(then.getFullYear(), then.getMonth(), then.getDate());
    const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((b - a) / 86400000);
    const want = days === 0 ? "today" : days === 1 ? "yesterday" : `${days}d ago`;
    if (!root.includes(want)) {
      throw new Error(`expected a '${want}' staleness hint for ${label} (last ran ${last.date})`);
    }
  });
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: each start button carries a staleness hint derived from the log, beside the button not inside it");
  window.close();
}

async function checkPluralisation() {
  // One session, one movement, one set -- every counter at its awkward value
  // at once.
  const one = [
    {
      id: 1,
      type: "legs",
      label: "Legs",
      date: "Dec 5, 2026",
      movements: [{ name: "Leg Press", order: 0, sets: [{ set: 1, weight: "185", reps: "10", rpe: "7" }] }],
    },
  ];
  const { window, errors } = await mount(one);
  const root = window.document.getElementById("root").textContent;
  ["1 sessions", "1 movements", "1 sets"].forEach((bad) => {
    if (root.includes(bad)) throw new Error(`the Session tab says '${bad}'`);
  });
  if (!root.includes("1 movement · 1 set")) {
    throw new Error("expected '1 movement · 1 set' on the last-session card, got: " + root.slice(0, 300));
  }
  // Weekly breakdown, on the Progress tab.
  click(window, byText(window, "button", "Progress"));
  await sleep(window, 80);
  const prog = window.document.getElementById("root").textContent;
  ["1 sessions", "1 sets"].forEach((bad) => {
    if (prog.includes(bad)) throw new Error(`the Progress tab says '${bad}'`);
  });
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  console.log("PASS: singular counts read '1 movement · 1 set', on the Session and Progress tabs");
  window.close();
}

async function main() {
  await checkRestCollapsesAndExpands();
  await checkStatTilesReadAsProgress();
  await checkStalenessHintsOnTheStartButtons();
  await checkPluralisation();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
