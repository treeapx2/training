#!/usr/bin/env node
// Behavioral jsdom check for the Session tab's weekly session count (see
// CLAUDE.md "Session screen chrome" -> "This week"). Registered as validation
// bar check #30; also runnable alone via `npm run test:weekly-count`.
//
// Four gym days a week is the target and three is the floor. Since Oct 1 the
// actual rate is 2.9/week, which misses the floor -- and a target nobody can
// see during the week is a target reviewed in hindsight.
//
// Covers:
//   - Monday-to-Sunday weeks, including Sunday belonging to the week that
//     STARTED on Monday rather than opening a new one.
//   - Counted off the same history everything else reads, with no new
//     localStorage key.
//   - Deduped by type+date, so a record that arrived twice through sync
//     cannot inflate the count.
//   - The floor reads DISTINCTLY from the target: three states, three
//     different labels, so a week at three is neither failure nor success.
//   - A week in progress below the floor is NOT styled as a failure -- no red
//     anywhere in the line. This is the whole point: "do not nag, score,
//     streak, or colour a shortfall red mid-week".
//   - The legs indicator reflects the CURRENT week only.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "index.html");

// jsdom runs against the real clock, so the fixtures are generated relative to
// whatever week the suite happens to run in rather than pinned to a date.
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function fmt(d) {
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
function mondayOf(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - (d.getDay() === 0 ? 6 : d.getDay() - 1));
  return d;
}
function dayInThisWeek(offset) {
  const m = mondayOf(new Date());
  return new Date(m.getFullYear(), m.getMonth(), m.getDate() + offset);
}
function sessionOn(date, type) {
  return { id: date.getTime(), type, label: type, date: fmt(date), note: "", movements: [] };
}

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
    JSON.stringify({ history: seedHistory || [] }),
  );
  const errors = [];
  window.onerror = (msg) => errors.push(String(msg));
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  }
  await new Promise((r) => window.setTimeout(r, 150));
  return { window, errors };
}

const sleep = (window, ms) => new Promise((r) => window.setTimeout(r, ms));

// The line lives above the "Start session" label; read it by finding the
// element that holds the "This week" caption. Scoped to #root, never body --
// the app's three inline <script> blocks put the whole source in body.text.
function weekLine(window) {
  const root = window.document.getElementById("root");
  const caption = Array.from(root.querySelectorAll("span")).find(
    (el) => el.textContent.trim() === "This week",
  );
  if (!caption) throw new Error("no 'This week' line on the Session tab");
  return caption.parentElement;
}

function checkTheWeekRunsMondayToSunday() {
  return mount().then(({ window }) => {
    // Every day of one calendar week must resolve to the same Monday --
    // Sunday included, which is the case getDay() gets wrong if written as
    // "subtract getDay() - 1".
    const probe = new Date(2026, 11, 14); // Monday
    const expected = window.weekStartMonday(probe).getTime();
    for (let i = 0; i < 7; i++) {
      const d = new Date(2026, 11, 14 + i);
      const got = window.weekStartMonday(d).getTime();
      if (got !== expected) {
        throw new Error(
          `${d.toDateString()} resolved to ${new Date(got).toDateString()}, not Mon Dec 14`,
        );
      }
    }
    // And the next Monday must start a NEW week.
    if (window.weekStartMonday(new Date(2026, 11, 21)).getTime() === expected) {
      throw new Error("Mon Dec 21 did not start a new week");
    }
    console.log("PASS: all seven days resolve to their own Monday, and the next Monday starts a new week");
    window.close();
  });
}

async function checkCountingAndDedup() {
  const { window } = await mount();
  const hist = [
    sessionOn(dayInThisWeek(0), "push"),
    sessionOn(dayInThisWeek(1), "pull"),
    // Same type AND date twice: the dedup key (see CLAUDE.md "Dedup rule").
    sessionOn(dayInThisWeek(1), "pull"),
    // Last week, and next week -- both out of range.
    sessionOn(dayInThisWeek(-3), "legs"),
    sessionOn(dayInThisWeek(8), "push"),
  ];
  const r = window.weekProgress(hist);
  if (r.count !== 2) throw new Error(`expected 2 sessions this week, got ${r.count}`);
  if (r.legs) throw new Error("last week's legs session is being counted in this week");
  // Two different types on one day ARE two sessions -- only type+date dedups.
  const two = window.weekProgress([
    sessionOn(dayInThisWeek(0), "push"),
    sessionOn(dayInThisWeek(0), "legs"),
  ]);
  if (two.count !== 2) throw new Error(`two types on one day should count 2, got ${two.count}`);
  if (!two.legs) throw new Error("a legs session this week was not detected");
  console.log("PASS: counts this week only, dedups on type+date, and keeps two types on one day distinct");
  window.close();
}

async function checkTheFloorReadsDistinctlyFromTheTarget() {
  const { window } = await mount();
  const build = (n) =>
    Array.from({ length: n }, (_, i) => sessionOn(dayInThisWeek(i), i === 0 ? "push" : "pull"));
  const states = [0, 1, 2, 3, 4, 5].map((n) => {
    const r = window.weekProgress(build(n));
    return { n, metFloor: r.metFloor, metTarget: r.metTarget };
  });
  states.forEach(({ n, metFloor, metTarget }) => {
    if (n < 3 && (metFloor || metTarget)) throw new Error(`${n} sessions must meet neither`);
    if (n === 3 && (!metFloor || metTarget)) throw new Error("3 sessions must meet the floor only");
    if (n >= 4 && !(metFloor && metTarget)) throw new Error(`${n} sessions must meet both`);
  });
  // Three genuinely different labels on screen, so "floor met" cannot be
  // mistaken for the target.
  const labels = new Set();
  for (const n of [2, 3, 4]) {
    const { window: w2 } = await mount(build(n));
    await sleep(w2, 80);
    const text = weekLine(w2).textContent.replace(/\s+/g, " ").trim();
    labels.add(text);
    if (n === 2 && !/floor 3/.test(text)) throw new Error(`below the floor should name it: "${text}"`);
    if (n === 3 && !/floor met/.test(text)) throw new Error(`at the floor should say so: "${text}"`);
    if (n === 4 && !/target met/.test(text)) throw new Error(`at the target should say so: "${text}"`);
    if (!text.includes(`${n} of 4`)) throw new Error(`expected "${n} of 4" in "${text}"`);
    w2.close();
  }
  if (labels.size !== 3) throw new Error("the three states do not render distinctly");
  console.log(`PASS: below floor / floor met / target met all render distinctly`);
  window.close();
}

// The point of the feature: a status line, not a score.
async function checkAShortfallIsNotStyledAsFailure() {
  const { window, errors } = await mount([sessionOn(dayInThisWeek(0), "push")]);
  const line = weekLine(window);
  const styles = [line, ...line.querySelectorAll("*")]
    .map((el) => (el.getAttribute("style") || "").toLowerCase())
    .join(" ");
  // #DC2626 is the app's failure red (see rpeColor).
  if (/#dc2626|\bred\b|rgb\(220, 38, 38\)/.test(styles)) {
    throw new Error("a week in progress below the floor is coloured as a failure");
  }
  const text = line.textContent.toLowerCase();
  if (/missed|behind|fail|short|streak|!/.test(text)) {
    throw new Error(`the line reads as a judgement: "${line.textContent.trim()}"`);
  }
  // And there is no nagging banner anywhere on the tab.
  const root = window.document.getElementById("root").textContent.toLowerCase();
  if (/you (have )?missed|get back on track|don't break/.test(root)) {
    throw new Error("a nagging message appeared on the Session tab");
  }
  console.log("PASS: a week in progress below the floor states the number and judges nothing");
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function checkNoNewStorage() {
  const before = ["at_workout_stable"];
  const { window } = await mount([sessionOn(dayInThisWeek(0), "push")]);
  await sleep(window, 100);
  const keys = Object.keys(window.localStorage).filter((k) => !before.includes(k));
  const allowed = ["at_sync_cfg_v1", "at_sync_last", "at_session_draft", "at_custom_movements_v1"];
  const unexpected = keys.filter((k) => !allowed.includes(k));
  if (unexpected.length) {
    throw new Error(`the weekly count introduced storage: ${unexpected.join(", ")}`);
  }
  if (/at_week|at_streak/.test(Object.keys(window.localStorage).join(","))) {
    throw new Error("a week/streak key was written — the count must derive from history");
  }
  console.log("PASS: no new localStorage key — the count derives from history");
  window.close();
}

async function checkLegsIndicatorIsCurrentWeekOnly() {
  const lastWeekLegs = await mount([
    sessionOn(dayInThisWeek(-4), "legs"),
    sessionOn(dayInThisWeek(0), "push"),
  ]);
  await sleep(lastWeekLegs.window, 80);
  let text = weekLine(lastWeekLegs.window).textContent.replace(/\s+/g, " ");
  if (!/legs not yet/.test(text)) {
    throw new Error(`last week's legs must not satisfy this week: "${text}"`);
  }
  lastWeekLegs.window.close();

  const thisWeekLegs = await mount([sessionOn(dayInThisWeek(1), "legs")]);
  await sleep(thisWeekLegs.window, 80);
  text = weekLine(thisWeekLegs.window).textContent.replace(/\s+/g, " ");
  if (!/legs ✓/.test(text)) {
    throw new Error(`a legs session this week should show as done: "${text}"`);
  }
  thisWeekLegs.window.close();
  console.log("PASS: the legs indicator reflects the current week only");
}

async function checkItRendersWithTheRealLog() {
  const log = JSON.parse(fs.readFileSync(path.join(repoRoot, "sessions.json"), "utf8"));
  const { window, errors } = await mount(log);
  const text = weekLine(window).textContent.replace(/\s+/g, " ").trim();
  // textContent concatenates the spans with no separator, so the probe must
  // not assume whitespace between them.
  if (!/This week\s*\d+ of 4/.test(text)) {
    throw new Error(`the line did not render against the committed log: "${text}"`);
  }
  console.log(`PASS: renders against the committed log — "${text}"`);
  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

async function main() {
  await checkTheWeekRunsMondayToSunday();
  await checkCountingAndDedup();
  await checkTheFloorReadsDistinctlyFromTheTarget();
  await checkAShortfallIsNotStyledAsFailure();
  await checkNoNewStorage();
  await checkLegsIndicatorIsCurrentWeekOnly();
  await checkItRendersWithTheRealLog();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
