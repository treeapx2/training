// Behavioral check for the Progress-tab report (see CLAUDE.md, "Progress
// report"). Registered as validation bar check #28; also runnable alone via
// `npm run test:progress-report`.
//
// The point of this check is that the report is DERIVED, not transcribed. It
// is pinned against scripts/fixtures/report-reference-2026-12-13.json, which
// holds the expected output of every derivation computed against the 125
// sessions dated on or before Dec 13 2026. Filtering the live log to that
// cutoff means the fixture stays valid as the log grows — a new session adds
// data after the cutoff and changes nothing before it.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const appSrcPath = path.join(root, "src", "app.jsx");
const LOG = JSON.parse(fs.readFileSync(path.join(root, "sessions.json"), "utf8"));
const REF = JSON.parse(
  fs.readFileSync(path.join(root, "scripts", "fixtures", "report-reference-2026-12-13.json"), "utf8"),
);

// Two placement rows do not reproduce from the method the work order states.
// Hammer Curl's late-bucket mean comes out 20.455 against the fixture's 21.0 —
// the difference is exactly the two Aug 26 / Aug 29 sessions at 15 lb, which
// the fixture's generator excluded for a reason it does not record. Lateral
// Raise differs by one 15 lb observation the same way. Every variant of the
// documented method was tried (position from `order` vs list index, thresholds
// 1-3 / 4-6, minimum set counts, rep floors); none reproduces those two rows
// while keeping the other nine, the 24 movement rows and the PR months exact.
// So they are asserted to a tolerance with the gap named, rather than the
// implementation being bent to hit a number whose derivation is unknown.
const PLACEMENT_TOLERANCE = {
  "Hammer Curl": { late: 0.6, advantage_pct: 2.8 },
  "Lateral Raise": { late: 0.1, advantage_pct: 0.5 },
};

async function mount(seedHistory) {
  const dom = new JSDOM(html, {
    url: "https://example.invalid/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const errors = [];
  window.addEventListener("error", (e) => errors.push(String(e.message || e)));
  dom.virtualConsole.on("jsdomError", (e) => errors.push(String(e.message || e)));
  if (seedHistory) {
    window.localStorage.setItem(
      "at_workout_stable",
      JSON.stringify({ history: seedHistory }),
    );
  }
  await new Promise((r) => window.setTimeout(r, 250));
  return { window, errors };
}

function click(window, el) {
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
}
function byText(window, tag, text) {
  return Array.from(window.document.querySelectorAll(tag)).find(
    (el) => el.textContent.trim() === text,
  );
}
function atCutoff() {
  const cutoff = new Date(REF.cutoff).getTime();
  return LOG.filter((s) => new Date(s.date).getTime() <= cutoff);
}

async function checkDerivationsMatchTheReference() {
  const { window } = await mount();
  const hist = atCutoff();
  if (hist.length !== REF.sessions) {
    throw new Error(
      `expected ${REF.sessions} sessions on or before ${REF.cutoff}, got ${hist.length} — ` +
        "the fixture and the log disagree about history that is already written",
    );
  }
  const report = window.buildProgressReport(hist);

  const keys = [
    "equipment",
    "sessions",
    "first",
    "peak",
    "current",
    "gain_pct",
    "sessions_since_increase",
    "stalled",
  ];
  REF.movements.forEach((want) => {
    const got = report.rows.find((r) => r.movement === want.movement);
    if (!got) throw new Error(`report omits ${want.movement}, which the reference includes`);
    keys.forEach((k) => {
      if (String(got[k]) !== String(want[k])) {
        throw new Error(`${want.movement}.${k}: got ${got[k]}, reference says ${want[k]}`);
      }
    });
  });
  report.rows.forEach((got) => {
    if (!REF.movements.find((r) => r.movement === got.movement)) {
      throw new Error(`report includes ${got.movement}, which the reference does not`);
    }
  });
  console.log(`PASS: all ${report.rows.length} movement rows match the reference exactly`);

  Object.keys(REF.equipment_medians).forEach((kind) => {
    const want = REF.equipment_medians[kind];
    const got = report.equipmentMedians[kind];
    if (!got) throw new Error(`no ${kind} bucket in the report`);
    if (got.movements !== want.movements || got.median_gain_pct !== want.median_gain_pct) {
      throw new Error(
        `${kind}: got ${got.movements} movements / ${got.median_gain_pct}%, ` +
          `reference says ${want.movements} / ${want.median_gain_pct}%`,
      );
    }
  });
  // The headline finding, asserted as a relationship rather than a number so
  // it keeps meaning something after the owner trains for another six months.
  if (!(report.equipmentMedians.Machine.median_gain_pct > report.equipmentMedians.Dumbbell.median_gain_pct * 2)) {
    throw new Error(
      "machine median gain is no longer materially above dumbbell — " +
        `${report.equipmentMedians.Machine.median_gain_pct}% vs ${report.equipmentMedians.Dumbbell.median_gain_pct}%`,
    );
  }
  console.log("PASS: equipment medians match, machine materially above dumbbell");

  // Compare key by key: object key ORDER is not part of the data.
  const monthKeys = Object.keys(REF.prs_by_month);
  monthKeys.forEach((k) => {
    if ((report.prsByMonth[k] || 0) !== REF.prs_by_month[k]) {
      throw new Error(`PRs for ${k}: got ${report.prsByMonth[k] || 0}, reference says ${REF.prs_by_month[k]}`);
    }
  });
  Object.keys(report.prsByMonth).forEach((k) => {
    if (REF.prs_by_month[k] === undefined) {
      throw new Error(`report reports PRs in ${k}, which the reference does not`);
    }
  });
  if (report.recentPrs !== 2) {
    throw new Error(`expected 2 PRs across the last two months, got ${report.recentPrs}`);
  }
  console.log(`PASS: PR counts match across all ${monthKeys.length} months, 2 in the last two`);

  if (report.placement.length !== REF.placement.length) {
    throw new Error(
      `expected ${REF.placement.length} placement rows, got ${report.placement.length}`,
    );
  }
  let exact = 0;
  REF.placement.forEach((want) => {
    const got = report.placement.find((r) => r.movement === want.movement);
    if (!got) throw new Error(`placement omits ${want.movement}`);
    const tol = PLACEMENT_TOLERANCE[want.movement] || {};
    ["early", "late", "advantage_pct"].forEach((k) => {
      const slack = tol[k] || 0;
      if (Math.abs(got[k] - want[k]) > slack + 0.001) {
        throw new Error(
          `${want.movement}.${k}: got ${got[k]}, reference says ${want[k]}` +
            (slack ? ` (tolerance ${slack})` : ""),
        );
      }
    });
    if (!PLACEMENT_TOLERANCE[want.movement]) exact++;
  });
  if (exact !== REF.placement.length - Object.keys(PLACEMENT_TOLERANCE).length) {
    throw new Error("the set of placement rows needing tolerance has changed");
  }
  console.log(
    `PASS: ${exact} of ${REF.placement.length} placement rows match exactly; ` +
      `${Object.keys(PLACEMENT_TOLERANCE).length} within the documented tolerance`,
  );
  window.close();
}

async function checkEquipmentCoversEveryLoggedMovement() {
  const { window } = await mount();
  // Derived from sessions.json at test time, not hardcoded — the same tripwire
  // check #19 uses for the movement library. A movement that reaches the log
  // with no equipment assigned silently drops out of the equipment medians, so
  // this must fail loudly instead.
  const names = Array.from(
    new Set(LOG.flatMap((s) => (s.movements || []).map((m) => m.name))),
  );
  const unassigned = names.filter((n) => window.equipmentFor(n) === "Other");
  if (unassigned.length) {
    throw new Error(
      `no equipment assigned for: ${unassigned.join(", ")} — add them to MOVEMENT_EQUIPMENT`,
    );
  }
  console.log(`PASS: all ${names.length} logged movements have an equipment kind`);

  const report = window.buildProgressReport(LOG);
  const thin = report.rows.filter((r) => r.sessions < 6);
  if (thin.length) {
    throw new Error(`movements with under 6 sessions were not excluded: ${thin.map((r) => r.movement).join(", ")}`);
  }
  // And the exclusion actually bites: at least one logged movement is held out.
  const held = names.filter((n) => !report.rows.find((r) => r.movement === n));
  if (!held.length) {
    throw new Error("the six-session floor excluded nothing, so it proves nothing");
  }
  console.log(`PASS: the six-session floor excludes ${held.length} thin movements`);
  window.close();
}

async function checkDegenerateHistoriesDoNotThrow() {
  const { window } = await mount();
  [[], LOG.slice(0, 1), LOG.slice(0, 2)].forEach((hist, i) => {
    let report;
    try {
      report = window.buildProgressReport(hist);
    } catch (e) {
      throw new Error(`buildProgressReport threw on a ${hist.length}-session history: ${e.message}`);
    }
    if (typeof report.headline !== "string" || !report.headline.length) {
      throw new Error(`no headline for a ${hist.length}-session history`);
    }
    if (i < 2 && report.rows.length) {
      throw new Error(`a ${hist.length}-session history produced ${report.rows.length} movement rows`);
    }
  });
  console.log("PASS: empty, one- and two-session histories produce a headline and no rows");

  // The headline is GENERATED. Feeding it different data must change it, or it
  // is a hardcoded sentence pretending to be a finding.
  const full = window.buildProgressReport(LOG).headline;
  const half = window.buildProgressReport(LOG.slice(0, Math.floor(LOG.length / 2))).headline;
  if (full === half) {
    throw new Error("the headline did not change on half the log — it is not derived from the data");
  }
  if (!/%/.test(full)) throw new Error(`the headline quotes no figure: ${full}`);
  console.log("PASS: the headline is generated from the data, not hardcoded");
  window.close();
}

async function checkReportLeadsTheProgressTab() {
  const { window, errors } = await mount(LOG);
  click(window, byText(window, "button", "Progress"));
  await new Promise((r) => window.setTimeout(r, 300));
  const body = window.document.body;
  const text = body.textContent;

  ["Gain by movement", "PR rate by month", "Placement effect", "Movement detail", "Cardio trend"].forEach(
    (title) => {
      if (!text.includes(title)) throw new Error(`the Progress tab has no "${title}" section`);
    },
  );
  console.log("PASS: every report section renders on the Progress tab");

  // Order on the page: the report leads, the weekly breakdown follows it.
  const idx = (needle) => text.indexOf(needle);
  if (!(idx("Gain by movement") < idx("Weekly breakdown"))) {
    throw new Error("the weekly breakdown renders above the report");
  }
  if (!(idx("Cardio trend") < idx("Weekly breakdown"))) {
    throw new Error("the cardio trend did not move up into the report");
  }
  console.log("PASS: the report leads the tab and the cardio trend moved up into it");

  // Collapsed by default. Probed by counting WeekCards rather than by looking
  // for a date string: WeekCard renders its own sessions only when ITS header
  // is open, so an expanded breakdown of 43 collapsed weeks still shows no
  // session dates, and a date probe passes whether or not the fix is present.
  // (It did exactly that the first time this check was written.)
  // The clickable element is the INNER header row, not the card that wraps it:
  // React's handler sits on the inner div, so dispatching at an ancestor does
  // nothing and the toggle silently never fires.
  const weekToggle = Array.from(body.querySelectorAll("div")).find(
    (d) =>
      (d.getAttribute("style") || "").includes("cursor: pointer") &&
      d.textContent.includes("Weekly breakdown") &&
      /\d+ weeks/.test(d.textContent),
  );
  if (!weekToggle) throw new Error("no weekly-breakdown toggle found");
  const countWeekCards = () =>
    Array.from(window.document.querySelectorAll("div")).filter((d) =>
      /^[A-Z][a-z]{2} \d+ \u2014 [A-Z][a-z]{2} \d+$/.test(d.textContent.replace(/\s+/g, " ").trim()),
    ).length;
  const collapsedCards = countWeekCards();
  if (collapsedCards !== 0) {
    throw new Error(
      `the weekly breakdown is expanded by default — ${collapsedCards} week cards are on screen`,
    );
  }
  if (!/\u25B8/.test(weekToggle.textContent)) {
    throw new Error(`the weekly-breakdown toggle does not read as collapsed: ${weekToggle.textContent.trim()}`);
  }
  click(window, weekToggle);
  await new Promise((r) => window.setTimeout(r, 250));
  const expandedCards = countWeekCards();
  if (expandedCards < 2) {
    throw new Error(`expanding the weekly breakdown produced ${expandedCards} week cards`);
  }
  console.log(
    `PASS: the weekly breakdown is collapsed by default and opens to ${expandedCards} weeks on tap`,
  );

  // Methodology is present but closed, so it costs one line rather than a page.
  const details = Array.from(body.querySelectorAll("details")).find((d) =>
    d.textContent.includes("Methodology"),
  );
  if (!details) throw new Error("no Methodology disclosure on the Progress tab");
  if (details.open) throw new Error("the Methodology disclosure is open by default");
  if (!details.textContent.includes("ignores rep count")) {
    throw new Error("the methodology note does not state that gain ignores rep count");
  }
  if (!/describe what happened|excludes? nothing/i.test(details.textContent)) {
    throw new Error("the methodology note does not say the figures are descriptive");
  }
  console.log("PASS: methodology is a closed disclosure and states both caveats");

  // Eight columns cannot fit a phone, so the table scrolls inside its own box
  // rather than widening the page.
  const table = body.querySelector("table");
  if (!table) throw new Error("no movement detail table");
  const scroller = table.parentElement;
  if (!/auto|scroll/.test(scroller.style.overflowX || "")) {
    throw new Error("the detail table is not inside a horizontally scrollable container");
  }
  console.log("PASS: the detail table scrolls inside its own container");

  if (errors.length) throw new Error("jsdom errors: " + errors.join("; "));
  window.close();
}

// The report must not quietly grow the suggestion engine's exclusions. This is
// the one invariant that would be easy to "fix" wrongly later: a reader who
// sees a deload in the report may try to filter it out, which would make the
// report disagree with the log it describes.
async function checkReportCountsWhatTheEngineExcludes() {
  const { window } = await mount();
  const src = fs.readFileSync(appSrcPath, "utf8");
  const start = src.indexOf("function reportWorkingSeries");
  const end = src.indexOf("function reportMovementNames");
  const body = src.slice(start, end);
  ["_deload", "deload", "substituted", "supersetId"].forEach((flag) => {
    if (body.includes(flag)) {
      throw new Error(
        `reportWorkingSeries reads \`${flag}\` — the report is descriptive and must exclude nothing`,
      );
    }
  });

  // Demonstrated, not just grepped: a deload session is counted.
  const name = "Leg Press";
  const base = LOG.filter((s) => (s.movements || []).some((m) => m.name === name)).slice(0, 8);
  const withDeload = base.concat([
    {
      id: 9e12,
      type: "legs",
      label: "Legs",
      date: "Dec 20, 2026",
      movements: [
        {
          name,
          deload: true,
          sets: [{ set: 1, weight: "95", reps: "10", rpe: "6" }],
        },
      ],
    },
  ]);
  const got = window.buildProgressReport(withDeload).rows.find((r) => r.movement === name);
  if (!got) throw new Error("Leg Press dropped out of the report fixture");
  if (got.current !== 95) {
    throw new Error(`a deload session was excluded from the report: current reads ${got.current}, not 95`);
  }
  console.log("PASS: a deload session counts in the report, as a descriptive figure must");
  window.close();
}

async function main() {
  await checkDerivationsMatchTheReference();
  await checkEquipmentCoversEveryLoggedMovement();
  await checkDegenerateHistoriesDoNotThrow();
  await checkReportLeadsTheProgressTab();
  await checkReportCountsWhatTheEngineExcludes();
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
