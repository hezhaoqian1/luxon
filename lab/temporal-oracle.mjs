/**
 * Luxon vs Temporal Differential Oracle Orchestrator
 *
 * Runs all five differential & invariant oracles:
 *  - creation    (fromMillis, fromObject, fromISO, getPossibleOffsets)
 *  - setZone     (keepLocalTime: false & true)
 *  - plusMinus   (plus / minus across calendar, exact time, and mixed units)
 *  - startEndOf  (startOf / endOf across day, week, month, year, hour, minute, second)
 *  - diff        (single & multi-unit diff + round-trip & monotonicity invariants)
 */

import { ALL_IANA_ZONES, buildBoundaryDataset } from "./tz-boundaries.mjs";
import { DivergenceCollector } from "./oracles/common.mjs";
import { runCreationOracle } from "./oracles/creation.mjs";
import { runSetZoneOracle } from "./oracles/set-zone.mjs";
import { runPlusMinusOracle } from "./oracles/plus-minus.mjs";
import { runStartEndOfOracle } from "./oracles/start-end-of.mjs";
import { runDiffOracle } from "./oracles/diff.mjs";

export const ORACLES = Object.freeze({
  creation: runCreationOracle,
  setZone: runSetZoneOracle,
  plusMinus: runPlusMinusOracle,
  startEndOf: runStartEndOfOracle,
  diff: runDiffOracle,
});

export const ALL_ORACLE_NAMES = Object.freeze(Object.keys(ORACLES));

export async function loadLuxon(target = "src") {
  if (target === "build") {
    return import("../build/es6/luxon.mjs");
  }
  return import("../src/luxon.js");
}

/**
 * Run the Temporal differential suite against Luxon.
 */
export async function runDifferentialSuite({
  target = "src",
  mode = "quick",
  zones = ALL_IANA_ZONES,
  oracles = ALL_ORACLE_NAMES,
  startYear = 1880,
  endYear = 2038,
  maxExamples = 3,
} = {}) {
  const tStart = performance.now();
  const luxon = await loadLuxon(target);

  // Reset all Luxon caches for deterministic runs
  luxon.Settings?.resetCaches?.();

  const tDataStart = performance.now();
  const dataset = buildBoundaryDataset({ zones, mode, startYear, endYear });
  const datasetMs = Math.round(performance.now() - tDataStart);

  const collector = new DivergenceCollector({ maxExamples });
  const timings = { datasetMs };

  for (const name of oracles) {
    const fn = ORACLES[name];
    if (!fn) {
      throw new Error(`Unknown oracle: "${name}". Valid: ${ALL_ORACLE_NAMES.join(", ")}`);
    }
    const t0 = performance.now();
    fn(luxon, dataset, collector);
    timings[name] = Math.round(performance.now() - t0);
  }

  const totalMs = Math.round(performance.now() - tStart);
  const summary = collector.getSummary();

  return {
    env: {
      node: process.version,
      icu: process.versions.icu,
      luxonVersion: luxon.VERSION,
      target,
      totalSupportedZones: ALL_IANA_ZONES.length,
    },
    dataset: dataset.meta,
    oraclesRun: oracles,
    timings: { ...timings, totalMs },
    summary,
  };
}
