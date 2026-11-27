#!/usr/bin/env node
/**
 * CLI & CI Gate Entrypoint for Luxon vs Temporal Differential Testing.
 *
 * Usage:
 *   node lab/run-diff.mjs [options]
 *
 * Options:
 *   --mode=quick|full|exhaustive   Boundary dataset coverage mode (default: quick)
 *   --target=src|build             Import ../src/luxon.js or ../build/es6/luxon.mjs (default: src)
 *   --zone=Z1,Z2,...               Filter to specific IANA zone(s)
 *   --oracle=O1,O2,...             Filter to specific oracle(s): creation,setZone,plusMinus,startEndOf,diff
 *   --start-year=YYYY              Transition scan start year (default: 1880)
 *   --end-year=YYYY                Transition scan end year (default: 2038)
 *   --strict                       Ignore TRACKED_OPEN_BUGS exemptions; fail (exit 1) and print repros for all unfixed bugs
 *   --fail-on-bug=BUG-1,BUG-2      Fail (exit 1) if any specified tracked bug ID still triggers
 *   --show-known                   Also display documented-intentional divergences in text output
 *   --json                         Output full JSON report to stdout
 *   --out=<path>                   Write full JSON report to file
 *
 * Exit codes:
 *   0  - CI gate passed (0 unexpected divergences; under --strict also requires 0 tracked open bugs)
 *   1  - Gate failed (unexpected divergences, or tracked open bugs under --strict / --fail-on-bug)
 *   2  - CLI argument error
 */

import fs from "node:fs";
import path from "node:path";
import { ALL_IANA_ZONES } from "./tz-boundaries.mjs";
import { ALL_ORACLE_NAMES, runDifferentialSuite } from "./temporal-oracle.mjs";

const VALID_MODES = new Set(["quick", "full", "exhaustive"]);
const VALID_TARGETS = new Set(["src", "build"]);

function parseArgs(argv) {
  const opts = {
    mode: "quick",
    target: "src",
    zones: ALL_IANA_ZONES,
    oracles: ALL_ORACLE_NAMES,
    startYear: 1880,
    endYear: 2038,
    strict: false,
    failOnBugs: new Set(),
    showKnown: false,
    json: false,
    out: null,
  };

  for (const arg of argv) {
    if (arg === "--show-known") {
      opts.showKnown = true;
    } else if (arg === "--strict") {
      opts.strict = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg.startsWith("--mode=")) {
      const mode = arg.slice("--mode=".length);
      if (!VALID_MODES.has(mode)) {
        console.error(
          `Invalid --mode value: "${mode}". Expected one of: ${[...VALID_MODES].join(", ")}`
        );
        process.exit(2);
      }
      opts.mode = mode;
    } else if (arg.startsWith("--target=")) {
      const target = arg.slice("--target=".length);
      if (!VALID_TARGETS.has(target)) {
        console.error(
          `Invalid --target value: "${target}". Expected one of: ${[...VALID_TARGETS].join(", ")}`
        );
        process.exit(2);
      }
      opts.target = target;
    } else if (arg.startsWith("--zone=")) {
      opts.zones = arg
        .slice("--zone=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--oracle=")) {
      opts.oracles = arg
        .slice("--oracle=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--fail-on-bug=")) {
      for (const id of arg.slice("--fail-on-bug=".length).split(",")) {
        const trimmed = id.trim();
        if (trimmed) opts.failOnBugs.add(trimmed);
      }
    } else if (arg.startsWith("--start-year=")) {
      opts.startYear = Number.parseInt(arg.slice("--start-year=".length), 10);
    } else if (arg.startsWith("--end-year=")) {
      opts.endYear = Number.parseInt(arg.slice("--end-year=".length), 10);
    } else if (arg.startsWith("--out=")) {
      opts.out = arg.slice("--out=".length);
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node lab/run-diff.mjs [--mode=quick|full|exhaustive] [--target=src|build] [--zone=Z1,Z2] [--oracle=creation,setZone,plusMinus,startEndOf,diff] [--strict] [--fail-on-bug=BUG-1] [--show-known] [--json] [--out=file.json]"
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }

  return opts;
}

function formatGroupBlock(g, index) {
  const lines = [];
  const tag = g.bugId ? `${g.status} / ${g.bugId}` : g.status;
  lines.push(`[${index + 1}] (${g.oracle}) ${g.category}  [${tag}]`);
  lines.push(`    Verdict  : ${g.preliminaryVerdict}`);
  lines.push(`    Summary  : ${g.summary}`);
  lines.push(
    `    Impact   : ${g.count} samples across ${g.affectedZoneCount} zone(s) (e.g. ${g.sampleZones
      .slice(0, 5)
      .join(", ")})`
  );
  if (g.minimalRepro) {
    const r = g.minimalRepro;
    lines.push(`    MinRepro : tz=${r.tz} | input=${r.input}`);
    lines.push(`      Luxon   : ${JSON.stringify(r.luxonResult)}`);
    lines.push(`      Temporal: ${JSON.stringify(r.temporalResult)}`);
    lines.push(`      Details : ${r.details}`);
  }
  return lines.join("\n");
}

function printTextReport(report, { strict, failOnBugs, showKnown }) {
  const { env, dataset, timings, summary } = report;

  console.log("========================================================================");
  console.log(" Luxon vs Temporal Differential Oracle Report");
  console.log("========================================================================");
  console.log(
    `Environment : Node ${env.node} | ICU ${env.icu} | Luxon ${env.luxonVersion} (${env.target})`
  );
  console.log(
    `Dataset     : mode=${dataset.mode} | ${dataset.zoneCount}/${env.totalSupportedZones} IANA zones | ${dataset.totalTransitionsSelected}/${dataset.totalTransitionsExtracted} transitions (${dataset.startYear}..${dataset.endYear})`
  );
  console.log(
    `Checks      : ${summary.totalChecks.toLocaleString()} total (${Object.entries(
      summary.checksByOracle
    )
      .map(([k, v]) => `${k}=${v.toLocaleString()}`)
      .join(", ")})`
  );
  console.log(
    `Timing      : total=${timings.totalMs}ms (dataset=${timings.datasetMs}ms, ${report.oraclesRun
      .map((o) => `${o}=${timings[o]}ms`)
      .join(", ")})`
  );
  console.log(
    `Result      : unexpected=${
      summary.unexpectedGroupCount
    } (${summary.unexpectedTotalCount.toLocaleString()} samples) | tracked-open-bugs=${
      summary.trackedBugIdCount
    } IDs / ${
      summary.trackedBugGroupCount
    } categories (${summary.trackedBugTotalCount.toLocaleString()} samples) | documented=${
      summary.knownGroupCount
    } (${summary.knownTotalCount.toLocaleString()} samples)`
  );
  console.log("------------------------------------------------------------------------");

  const triggeredFailBugs = summary.trackedBugGroups.some((g) => failOnBugs.has(g.bugId));
  const strictFailed = strict && summary.trackedBugGroupCount > 0;

  if (summary.unexpectedGroups.length === 0 && !strictFailed && !triggeredFailBugs) {
    console.log("GATE CHECK  : PASS (0 unexpected divergences)");
  } else if (summary.unexpectedGroups.length === 0 && strictFailed) {
    console.log(
      `GATE CHECK  : FAIL (--strict: 0 unexpected, ${summary.trackedBugIdCount} tracked open bug IDs / ${summary.trackedBugGroupCount} categories)`
    );
  } else if (summary.unexpectedGroups.length === 0 && triggeredFailBugs) {
    console.log(`GATE CHECK  : FAIL (--fail-on-bug=${[...failOnBugs].join(",")} still active)`);
  } else {
    console.log(`UNEXPECTED DIVERGENCES (${summary.unexpectedGroups.length} categories):`);
    console.log("");
    summary.unexpectedGroups.forEach((g, i) => {
      console.log(formatGroupBlock(g, i));
      console.log("");
    });
  }

  if (summary.trackedBugSummary.length > 0) {
    console.log("------------------------------------------------------------------------");
    console.log(
      `TRACKED OPEN BUGS (${summary.trackedBugIdCount} open bug IDs, ${
        summary.trackedBugGroupCount
      } categories, ${summary.trackedBugTotalCount.toLocaleString()} samples):`
    );
    for (const b of summary.trackedBugSummary) {
      const marker = strict || failOnBugs.has(b.bugId) ? "[FAIL]" : "[TRACKED]";
      console.log(
        `  ${marker} ${b.bugId} (${b.plannedCommit}): ${b.categoryCount} categories, ${
          b.affectedZoneCount
        } zone(s), ${b.totalSamples.toLocaleString()} samples`
      );
    }

    if (strict || failOnBugs.size > 0) {
      const detailed = summary.trackedBugGroups.filter((g) => strict || failOnBugs.has(g.bugId));
      if (detailed.length > 0) {
        console.log("");
        console.log(
          `OPEN BUG DETAILS (${
            strict ? "--strict" : `--fail-on-bug=${[...failOnBugs].join(",")}`
          }, ${detailed.length} categories):`
        );
        console.log("");
        detailed.forEach((g, i) => {
          console.log(formatGroupBlock(g, i));
          console.log("");
        });
      }
    }
  }

  if (showKnown && summary.knownGroups.length > 0) {
    console.log("------------------------------------------------------------------------");
    console.log(`DOCUMENTED-INTENTIONAL DIVERGENCES (${summary.knownGroups.length} categories):`);
    console.log("");
    summary.knownGroups.forEach((g, i) => {
      console.log(formatGroupBlock(g, i));
      console.log("");
    });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = await runDifferentialSuite({
    target: opts.target,
    mode: opts.mode,
    zones: opts.zones,
    oracles: opts.oracles,
    startYear: opts.startYear,
    endYear: opts.endYear,
  });

  if (opts.out) {
    const absOut = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, JSON.stringify(report, null, 2), "utf8");
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printTextReport(report, {
      strict: opts.strict,
      failOnBugs: opts.failOnBugs,
      showKnown: opts.showKnown,
    });
  }

  const triggeredFailBugs = report.summary.trackedBugGroups.some((g) =>
    opts.failOnBugs.has(g.bugId)
  );
  const failed = opts.strict
    ? report.summary.unexpectedGroupCount > 0 || report.summary.trackedBugGroupCount > 0
    : report.summary.unexpectedGroupCount > 0 || triggeredFailBugs;
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal error in run-diff:", err);
  process.exit(2);
});
