/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, FixedOffsetZone, IANAZone, Interval, Settings, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, IANAZone, Interval, Settings, SystemZone } = await import(${JSON.stringify(
    LUXON_ENTRY_URL
  )});
${body}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("SystemZone live offset invariants after dynamic process.env.TZ switches", () => {
  test("Interval#count and Interval#hasSame avoid phantom DST transitions across TZ switches (with and without Settings.resetCaches)", () => {
    runTzSubprocess(`
for (const resetCaches of [false, true]) {
  // 1. Core reproducer: America/New_York -> Asia/Tokyo
  process.env.TZ = "America/New_York";
  if (resetCaches) Settings.resetCaches();
  const s1 = DateTime.fromISO("2024-07-15T20:00:00-04:00", { zone: "local", locale: "en-US" });
  const iv10m = Interval.after(s1, { minutes: 10 });
  const iv1ms = Interval.after(s1, { milliseconds: 1 });
  assert.strictEqual(iv10m.count("hours"), 1);
  assert.strictEqual(iv10m.count("days"), 1);
  assert.strictEqual(iv10m.hasSame("hour"), true);
  assert.strictEqual(iv10m.hasSame("day"), true);

  process.env.TZ = "Asia/Tokyo";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(iv10m.count("hours"), 1);
  assert.strictEqual(iv10m.count("minutes"), 10);
  assert.strictEqual(iv10m.count("seconds"), 600);
  assert.strictEqual(iv10m.count("days"), 1);
  assert.strictEqual(iv10m.count("weeks"), 1);
  assert.strictEqual(iv10m.count("months"), 1);
  assert.strictEqual(iv10m.count("quarters"), 1);
  assert.strictEqual(iv10m.count("years"), 1);
  assert.strictEqual(iv10m.hasSame("hour"), true);
  assert.strictEqual(iv10m.hasSame("day"), true);
  assert.strictEqual(iv10m.hasSame("week"), true);
  assert.strictEqual(iv10m.hasSame("month"), true);
  assert.strictEqual(iv10m.hasSame("year"), true);

  // 1ms interval (firstTs === lastTs) must never double-count
  assert.strictEqual(iv1ms.count("hours"), 1);
  assert.strictEqual(iv1ms.count("minutes"), 1);
  assert.strictEqual(iv1ms.count("days"), 1);
  assert.strictEqual(iv1ms.hasSame("hour"), true);
  assert.strictEqual(iv1ms.hasSame("day"), true);

  // 2. Agreement with live IANAZone across Tokyo, Kathmandu (+05:45), Sydney, Lord Howe (+10:30/+11:00)
  for (const targetTz of [
    "Asia/Tokyo",
    "Asia/Kathmandu",
    "Australia/Sydney",
    "Australia/Lord_Howe",
  ]) {
    process.env.TZ = "America/New_York";
    if (resetCaches) Settings.resetCaches();
    // 2024-07-15T14:55:00Z .. 2024-07-15T15:10:00Z (crosses midnight in Tokyo, hour in Kathmandu/Lord Howe? check vs IANA)
    const startSys = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 55, 0), {
      zone: "local",
      locale: "en-US",
    });
    const ivSys = Interval.after(startSys, { minutes: 15 });

    process.env.TZ = targetTz;
    if (resetCaches) Settings.resetCaches();
    const startIana = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 55, 0), {
      zone: targetTz,
      locale: "en-US",
    });
    const ivIana = Interval.after(startIana, { minutes: 15 });

    for (const u of ["seconds", "minutes", "hours", "days", "weeks", "months", "years"]) {
      assert.strictEqual(ivSys.count(u), ivIana.count(u), targetTz + " count " + u);
      assert.strictEqual(ivSys.hasSame(u), ivIana.hasSame(u), targetTz + " hasSame " + u);
    }
  }

  // 3. DST fall-back folds (Australia/Sydney 1h fold & Australia/Lord_Howe 30m fold) and spring-forward
  const transitionIntervals = [
    // Australia/Sydney fall-back fold: 2024-04-06T15:30Z -> +60m (02:30+11 -> 02:30+10)
    ["America/New_York", "Australia/Sydney", Date.UTC(2024, 3, 6, 15, 30, 0), { minutes: 60 }],
    // Australia/Lord_Howe 30-min fall-back fold: 2024-04-06T14:45Z -> +30m (01:45+11 -> 01:45+10:30)
    ["America/New_York", "Australia/Lord_Howe", Date.UTC(2024, 3, 6, 14, 45, 0), { minutes: 30 }],
    // America/New_York spring-forward: 2024-03-10T06:50Z -> +20m (01:50-05 -> 03:10-04)
    ["Asia/Tokyo", "America/New_York", Date.UTC(2024, 2, 10, 6, 50, 0), { minutes: 20 }],
    // Australia/Sydney spring-forward: 2024-10-05T15:50Z -> +20m (01:50+10 -> 03:10+11)
    ["America/New_York", "Australia/Sydney", Date.UTC(2024, 9, 5, 15, 50, 0), { minutes: 20 }],
    // Australia/Lord_Howe 30-min spring-forward: 2024-10-05T15:20Z -> +20m (01:50+10:30 -> 02:40+11)
    ["America/New_York", "Australia/Lord_Howe", Date.UTC(2024, 9, 5, 15, 20, 0), { minutes: 20 }],
  ];
  for (const [srcTz, dstTz, startMs, dur] of transitionIntervals) {
    process.env.TZ = srcTz;
    if (resetCaches) Settings.resetCaches();
    const s = DateTime.fromMillis(startMs, { zone: "local", locale: "en-US" });
    const iv = Interval.after(s, dur);

    process.env.TZ = dstTz;
    if (resetCaches) Settings.resetCaches();
    const sIana = DateTime.fromMillis(startMs, { zone: dstTz, locale: "en-US" });
    const ivIana = Interval.after(sIana, dur);

    for (const u of ["seconds", "minutes", "hours", "days"]) {
      assert.strictEqual(iv.count(u), ivIana.count(u), srcTz + "->" + dstTz + " count " + u);
      assert.strictEqual(iv.hasSame(u), ivIana.hasSame(u), srcTz + "->" + dstTz + " hasSame " + u);
    }
  }
}
`);
  });

  test("DateTime#toRelativeCalendar sub-day units use live SystemZone offsets and stay strictly antisymmetric across TZ switches", () => {
    runTzSubprocess(`
for (const resetCaches of [false, true]) {
  // 1. Core reproducer: America/New_York -> Asia/Tokyo
  process.env.TZ = "America/New_York";
  if (resetCaches) Settings.resetCaches();
  const s2 = DateTime.fromISO("2024-07-15T10:50:00-04:00", { zone: "local", locale: "en-US" });
  const e2 = s2.plus({ minutes: 20 });
  const e2Sec = s2.plus({ seconds: 45 });
  assert.strictEqual(e2.toRelativeCalendar({ base: s2, unit: "hours" }), "in 1 hour");
  assert.strictEqual(s2.toRelativeCalendar({ base: e2, unit: "hours" }), "1 hour ago");

  process.env.TZ = "Asia/Tokyo";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(e2.toRelativeCalendar({ base: s2, unit: "hours" }), "in 1 hour");
  assert.strictEqual(s2.toRelativeCalendar({ base: e2, unit: "hours" }), "1 hour ago");
  assert.strictEqual(e2.toRelativeCalendar({ base: s2, unit: "minutes" }), "in 20 minutes");
  assert.strictEqual(s2.toRelativeCalendar({ base: e2, unit: "minutes" }), "20 minutes ago");
  assert.strictEqual(e2Sec.toRelativeCalendar({ base: s2, unit: "seconds" }), "in 45 seconds");
  assert.strictEqual(s2.toRelativeCalendar({ base: e2Sec, unit: "seconds" }), "45 seconds ago");

  // 2. Fractional zones: Asia/Kathmandu (+05:45) and Australia/Lord_Howe (+10:30/+11:00)
  // s2 = 14:50Z, e2 = 15:10Z -> in Kathmandu: 20:35..20:55 (same hour -> "in 0 hours" in both directions, matching IANAZone!)
  process.env.TZ = "Asia/Kathmandu";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(e2.toRelativeCalendar({ base: s2, unit: "hours" }), "in 0 hours");
  assert.strictEqual(s2.toRelativeCalendar({ base: e2, unit: "hours" }), "in 0 hours");
  assert.strictEqual(e2.toRelativeCalendar({ base: s2, unit: "minutes" }), "in 20 minutes");
  assert.strictEqual(s2.toRelativeCalendar({ base: e2, unit: "minutes" }), "20 minutes ago");

  // Hour-crossing in Kathmandu: 14:50Z (20:35) -> 15:25Z (21:10)
  process.env.TZ = "America/New_York";
  if (resetCaches) Settings.resetCaches();
  const sKtm = DateTime.fromISO("2024-07-15T10:50:00-04:00", { zone: "local", locale: "en-US" });
  const eKtm = sKtm.plus({ minutes: 35 });
  process.env.TZ = "Asia/Kathmandu";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(eKtm.toRelativeCalendar({ base: sKtm, unit: "hours" }), "in 1 hour");
  assert.strictEqual(sKtm.toRelativeCalendar({ base: eKtm, unit: "hours" }), "1 hour ago");

  // Australia/Lord_Howe (+10:30 in July):
  // 14:50Z (01:20) -> 15:25Z (01:55): same hour -> "in 0 hours" in both directions
  process.env.TZ = "Australia/Lord_Howe";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(eKtm.toRelativeCalendar({ base: sKtm, unit: "hours" }), "in 0 hours");
  assert.strictEqual(sKtm.toRelativeCalendar({ base: eKtm, unit: "hours" }), "in 0 hours");

  // 14:20Z (00:50) -> 15:05Z (01:35): crosses hour 00 -> 01 in Lord Howe -> "in 1 hour" / "1 hour ago"
  process.env.TZ = "America/New_York";
  if (resetCaches) Settings.resetCaches();
  const sLh = DateTime.fromISO("2024-07-15T10:20:00-04:00", { zone: "local", locale: "en-US" });
  const eLh = sLh.plus({ minutes: 45 });
  process.env.TZ = "Australia/Lord_Howe";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(eLh.toRelativeCalendar({ base: sLh, unit: "hours" }), "in 1 hour");
  assert.strictEqual(sLh.toRelativeCalendar({ base: eLh, unit: "hours" }), "1 hour ago");

  // 3. DST fall-back folds and spring-forward transitions remain strictly antisymmetric & match IANA
  const dstPairs = [
    // Sydney fall-back fold: 2024-04-06T15:30Z -> 16:30Z (02:30+11 -> 02:30+10)
    ["America/New_York", "Australia/Sydney", Date.UTC(2024, 3, 6, 15, 30, 0), 60, "in 1 hour", "1 hour ago"],
    // Lord Howe 30m fall-back fold: 2024-04-06T14:45Z -> 15:15Z (01:45+11 -> 01:45+10:30)
    ["America/New_York", "Australia/Lord_Howe", Date.UTC(2024, 3, 6, 14, 45, 0), 30, "in 1 hour", "1 hour ago"],
    // New York fall-back fold: 2024-11-03T05:30Z -> 06:30Z (01:30-04 -> 01:30-05)
    ["Asia/Tokyo", "America/New_York", Date.UTC(2024, 10, 3, 5, 30, 0), 60, "in 1 hour", "1 hour ago"],
    // New York spring-forward: 2024-03-10T06:50Z -> 07:10Z (01:50-05 -> 03:10-04)
    ["Asia/Tokyo", "America/New_York", Date.UTC(2024, 2, 10, 6, 50, 0), 20, "in 1 hour", "1 hour ago"],
    // Sydney spring-forward: 2024-10-05T15:50Z -> 16:10Z (01:50+10 -> 03:10+11)
    ["America/New_York", "Australia/Sydney", Date.UTC(2024, 9, 5, 15, 50, 0), 20, "in 1 hour", "1 hour ago"],
  ];
  for (const [srcTz, dstTz, startMs, deltaMin, expFwd, expBwd] of dstPairs) {
    process.env.TZ = srcTz;
    if (resetCaches) Settings.resetCaches();
    const s = DateTime.fromMillis(startMs, { zone: "local", locale: "en-US" });
    const e = s.plus({ minutes: deltaMin });

    process.env.TZ = dstTz;
    if (resetCaches) Settings.resetCaches();
    const sIana = DateTime.fromMillis(startMs, { zone: dstTz, locale: "en-US" });
    const eIana = sIana.plus({ minutes: deltaMin });

    assert.strictEqual(e.toRelativeCalendar({ base: s, unit: "hours" }), expFwd);
    assert.strictEqual(s.toRelativeCalendar({ base: e, unit: "hours" }), expBwd);
    assert.strictEqual(
      e.toRelativeCalendar({ base: s, unit: "hours" }),
      eIana.toRelativeCalendar({ base: sIana, unit: "hours" })
    );
    assert.strictEqual(
      s.toRelativeCalendar({ base: e, unit: "hours" }),
      sIana.toRelativeCalendar({ base: eIana, unit: "hours" })
    );
  }

  // 4. Same-source-hour/minute stale endpoints that cross a live hour/minute boundary or DST transition/fold
  const sameStaleUnitCrossings = [
    // 1. America/New_York -> Australia/Lord_Howe 30-min spring-forward:
    // NY 11:20..11:40 (same hour), Lord Howe 01:50+10:30..02:40+11:00
    [
      "America/New_York",
      "Australia/Lord_Howe",
      Date.UTC(2024, 9, 5, 15, 20, 0),
      Date.UTC(2024, 9, 5, 15, 40, 0),
      "hours",
      "in 1 hour",
      "1 hour ago",
    ],
    // 2. America/St_Johns -> Australia/Lord_Howe 30-min fall-back fold:
    // St Johns 12:15..12:45 (same hour), Lord Howe 01:45+11:00..01:45+10:30
    [
      "America/St_Johns",
      "Australia/Lord_Howe",
      Date.UTC(2024, 3, 6, 14, 45, 0),
      Date.UTC(2024, 3, 6, 15, 15, 0),
      "hours",
      "in 1 hour",
      "1 hour ago",
    ],
    // 3. Asia/Kolkata -> America/New_York 1h spring-forward:
    // Kolkata 12:20..12:40 (same hour), NY 01:50-05:00..03:10-04:00
    [
      "Asia/Kolkata",
      "America/New_York",
      Date.UTC(2024, 2, 10, 6, 50, 0),
      Date.UTC(2024, 2, 10, 7, 10, 0),
      "hours",
      "in 1 hour",
      "1 hour ago",
    ],
    // 4. America/New_York -> Asia/Kathmandu (+05:45):
    // NY 10:10..10:20 (same hour), Kathmandu 19:55..20:05
    [
      "America/New_York",
      "Asia/Kathmandu",
      Date.UTC(2024, 6, 15, 14, 10, 0),
      Date.UTC(2024, 6, 15, 14, 20, 0),
      "hours",
      "in 1 hour",
      "1 hour ago",
    ],
    // 5. UTC -> Pacific/Chatham (+12:45):
    // UTC 14:10..14:20 (same hour), Chatham 02:55..03:05
    [
      "UTC",
      "Pacific/Chatham",
      Date.UTC(2024, 6, 15, 14, 10, 0),
      Date.UTC(2024, 6, 15, 14, 20, 0),
      "hours",
      "in 1 hour",
      "1 hour ago",
    ],
    // 6. UTC -> Europe/Paris pre-1973 sub-minute LMT (+00:09:21):
    // UTC 23:00:30..23:00:45 (same minute), Paris 23:09:51..23:10:06
    [
      "UTC",
      "Europe/Paris",
      Date.UTC(1911, 2, 10, 23, 0, 30),
      Date.UTC(1911, 2, 10, 23, 0, 45),
      "minutes",
      "in 1 minute",
      "1 minute ago",
    ],
  ];
  for (const [srcTz, dstTz, t1, t2, unit, expFwd, expBwd] of sameStaleUnitCrossings) {
    process.env.TZ = srcTz;
    if (resetCaches) Settings.resetCaches();
    const s = DateTime.fromMillis(t1, { zone: "local", locale: "en-US" });
    const e = DateTime.fromMillis(t2, { zone: "local", locale: "en-US" });
    assert.strictEqual(e.hasSame(s, unit), true, srcTz + "->" + dstTz + " stale precondition");

    process.env.TZ = dstTz;
    if (resetCaches) Settings.resetCaches();
    const sLive = DateTime.fromMillis(t1, { zone: "local", locale: "en-US" });
    const eLive = DateTime.fromMillis(t2, { zone: "local", locale: "en-US" });
    const sIana = DateTime.fromMillis(t1, { zone: dstTz, locale: "en-US" });
    const eIana = DateTime.fromMillis(t2, { zone: dstTz, locale: "en-US" });
    const label = srcTz + "->" + dstTz + " (" + unit + ", resetCaches=" + resetCaches + ")";

    // equals() consistency: stale and live SystemZone DateTimes at the same instant are equal
    assert.strictEqual(s.equals(sLive), true, label + " s.equals(sLive)");
    assert.strictEqual(e.equals(eLive), true, label + " e.equals(eLive)");

    assert.strictEqual(e.toRelativeCalendar({ base: s, unit }), expFwd, label + " fwd");
    assert.strictEqual(s.toRelativeCalendar({ base: e, unit }), expBwd, label + " bwd");
    assert.strictEqual(
      e.toRelativeCalendar({ base: s, unit }),
      eLive.toRelativeCalendar({ base: sLive, unit }),
      label + " fwd matches live"
    );
    assert.strictEqual(
      s.toRelativeCalendar({ base: e, unit }),
      sLive.toRelativeCalendar({ base: eLive, unit }),
      label + " bwd matches live"
    );
    assert.strictEqual(
      e.toRelativeCalendar({ base: sLive, unit }),
      expFwd,
      label + " stale vs live base"
    );
    assert.strictEqual(
      eLive.toRelativeCalendar({ base: s, unit }),
      expFwd,
      label + " live vs stale base"
    );
    assert.strictEqual(
      s.toRelativeCalendar({ base: eLive, unit }),
      expBwd,
      label + " bwd stale vs live base"
    );
    assert.strictEqual(
      sLive.toRelativeCalendar({ base: e, unit }),
      expBwd,
      label + " bwd live vs stale base"
    );
    assert.strictEqual(
      e.toRelativeCalendar({ base: eLive, unit }),
      "in 0 " + unit,
      label + " e vs eLive"
    );
    assert.strictEqual(
      eLive.toRelativeCalendar({ base: e, unit }),
      "in 0 " + unit,
      label + " eLive vs e"
    );
    assert.strictEqual(
      e.toRelativeCalendar({ base: s, unit }),
      eIana.toRelativeCalendar({ base: sIana, unit }),
      label + " fwd matches IANA"
    );
    assert.strictEqual(
      s.toRelativeCalendar({ base: e, unit }),
      sIana.toRelativeCalendar({ base: eIana, unit }),
      label + " bwd matches IANA"
    );
  }

  // 5. Equal-timestamp cross-TZ SystemZone endpoints (start in NY, end in Tokyo, queried in London)
  const eqTs = Date.UTC(2024, 6, 15, 14, 50, 0);
  process.env.TZ = "America/New_York";
  const eqNy = DateTime.fromMillis(eqTs, { zone: "local", locale: "en-US" });
  process.env.TZ = "Asia/Tokyo";
  const eqTokyo = DateTime.fromMillis(eqTs, { zone: "local", locale: "en-US" });
  process.env.TZ = "Europe/London";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(eqTokyo.toRelativeCalendar({ base: eqNy, unit: "hours" }), "in 0 hours");
  assert.strictEqual(eqNy.toRelativeCalendar({ base: eqTokyo, unit: "hours" }), "in 0 hours");
}
`);
  });

  test("DateTime#isInDST uses live SystemZone offset across TZ switches (with and without Settings.resetCaches)", () => {
    runTzSubprocess(`
for (const resetCaches of [false, true]) {
  // 1. Core reproducer: America/New_York winter -> Pacific/Honolulu (never observes DST)
  process.env.TZ = "America/New_York";
  if (resetCaches) Settings.resetCaches();
  const janNy = DateTime.fromISO("2024-01-15T12:00:00-05:00", { zone: "local" });
  const julNy = DateTime.fromISO("2024-07-15T12:00:00-04:00", { zone: "local" });
  assert.strictEqual(janNy.isInDST, false);
  assert.strictEqual(julNy.isInDST, true);

  process.env.TZ = "Pacific/Honolulu";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(janNy.isInDST, false);
  assert.strictEqual(julNy.isInDST, false);

  // 2. Non-DST Asian zones: Asia/Tokyo and fractional Asia/Kathmandu
  for (const nonDstTz of ["Asia/Tokyo", "Asia/Kathmandu", "UTC"]) {
    process.env.TZ = nonDstTz;
    if (resetCaches) Settings.resetCaches();
    assert.strictEqual(janNy.isInDST, false, nonDstTz + " jan");
    assert.strictEqual(julNy.isInDST, false, nonDstTz + " jul");
  }

  // 3. Southern Hemisphere DST: Australia/Sydney and 30-min Australia/Lord_Howe
  for (const southTz of ["Australia/Sydney", "Australia/Lord_Howe"]) {
    process.env.TZ = southTz;
    if (resetCaches) Settings.resetCaches();
    assert.strictEqual(janNy.isInDST, true, southTz + " jan");
    assert.strictEqual(julNy.isInDST, false, southTz + " jul");
  }

  // 4. Reverse switch: Asia/Tokyo -> America/New_York
  process.env.TZ = "Asia/Tokyo";
  if (resetCaches) Settings.resetCaches();
  const janTokyo = DateTime.fromMillis(Date.UTC(2024, 0, 15, 12, 0, 0), { zone: "local" });
  const julTokyo = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: "local" });
  assert.strictEqual(janTokyo.isInDST, false);
  assert.strictEqual(julTokyo.isInDST, false);

  process.env.TZ = "America/New_York";
  if (resetCaches) Settings.resetCaches();
  assert.strictEqual(janTokyo.isInDST, false);
  assert.strictEqual(julTokyo.isInDST, true);

  // 5. Exact DST transition boundary instants match IANAZone
  const boundaries = [
    ["Asia/Tokyo", "America/New_York", Date.UTC(2024, 2, 10, 7, 0, 0)],
    ["Asia/Tokyo", "America/New_York", Date.UTC(2024, 10, 3, 6, 0, 0)],
    ["America/New_York", "Australia/Sydney", Date.UTC(2024, 3, 6, 16, 0, 0)],
    ["America/New_York", "Australia/Sydney", Date.UTC(2024, 9, 5, 16, 0, 0)],
    ["America/New_York", "Australia/Lord_Howe", Date.UTC(2024, 3, 6, 15, 0, 0)],
    ["America/New_York", "Australia/Lord_Howe", Date.UTC(2024, 9, 5, 15, 30, 0)],
  ];
  for (const [srcTz, dstTz, transMs] of boundaries) {
    process.env.TZ = srcTz;
    if (resetCaches) Settings.resetCaches();
    const beforeSys = DateTime.fromMillis(transMs - 1, { zone: "local" });
    const atSys = DateTime.fromMillis(transMs, { zone: "local" });

    process.env.TZ = dstTz;
    if (resetCaches) Settings.resetCaches();
    const beforeIana = DateTime.fromMillis(transMs - 1, { zone: dstTz });
    const atIana = DateTime.fromMillis(transMs, { zone: dstTz });
    assert.strictEqual(beforeSys.isInDST, beforeIana.isInDST);
    assert.strictEqual(atSys.isInDST, atIana.isInDST);
  }
}
`);
  });

  test("handles custom type='system' zone returning NaN or mutated offsets safely across all 3 code paths", () => {
    const savedThrow = Settings.throwOnInvalid;
    try {
      let currentOffset = -240;
      let offsetCalls = 0;

      class MutableSystemZone extends Zone {
        get type() {
          return "system";
        }
        get name() {
          return "Custom/MutableSystem";
        }
        get isUniversal() {
          return false;
        }
        get isValid() {
          return true;
        }
        offset() {
          offsetCalls += 1;
          return currentOffset;
        }
        offsetName() {
          return "MSZ";
        }
        formatOffset() {
          return "+00:00";
        }
        equals(other) {
          return other === this;
        }
      }

      const zone = new MutableSystemZone();
      const s = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 0), { zone, locale: "en-US" });
      const e = DateTime.fromMillis(Date.UTC(2024, 6, 15, 15, 10, 0), { zone, locale: "en-US" });
      const sSameHour = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 10, 0), {
        zone,
        locale: "en-US",
      });
      const eSameHour = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 20, 0), {
        zone,
        locale: "en-US",
      });
      const eSec = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 45), {
        zone,
        locale: "en-US",
      });
      const iv = Interval.fromDateTimes(s, e);
      const iv1ms = Interval.fromDateTimes(
        s,
        DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 0, 1), { zone, locale: "en-US" })
      );

      // Mutate offset dynamically from -240 to +540 (Tokyo): no phantom transitions
      currentOffset = 540;
      expect(iv.count("hours")).toBe(2);
      expect(iv.count("days")).toBe(2);
      expect(iv1ms.count("hours")).toBe(1);
      expect(iv1ms.count("days")).toBe(1);
      expect(iv1ms.hasSame("hour")).toBe(true);
      expect(iv1ms.hasSame("day")).toBe(true);
      expect(e.toRelativeCalendar({ base: s, unit: "hours" })).toBe("in 1 hour");
      expect(s.toRelativeCalendar({ base: e, unit: "hours" })).toBe("1 hour ago");
      expect(s.isInDST).toBe(false);

      // Mutate offset to +345 (Kathmandu): same-stale-hour endpoints now cross an hour boundary
      currentOffset = 345;
      expect(eSameHour.hasSame(sSameHour, "hours")).toBe(true);
      expect(eSameHour.toRelativeCalendar({ base: sSameHour, unit: "hours" })).toBe("in 1 hour");
      expect(sSameHour.toRelativeCalendar({ base: eSameHour, unit: "hours" })).toBe("1 hour ago");

      // Now return NaN from live offset(): must NOT silently mix stale dt.o with live NaN
      currentOffset = NaN;
      for (const u of [
        "seconds",
        "minutes",
        "hours",
        "days",
        "weeks",
        "months",
        "quarters",
        "years",
      ]) {
        expect(Number.isNaN(iv.count(u))).toBe(true);
        expect(Number.isNaN(iv1ms.count(u))).toBe(true);
        expect(iv.hasSame(u)).toBe(false);
        expect(iv1ms.hasSame(u)).toBe(false);
      }
      // Milliseconds does not depend on zone offset
      expect(iv1ms.count("milliseconds")).toBe(1);

      // DateTime#isInDST returns false with 1 offset() call
      offsetCalls = 0;
      expect(s.isInDST).toBe(false);
      expect(offsetCalls).toBe(1);

      // DateTime#toRelativeCalendar falls through cleanly without throwing even with throwOnInvalid = true
      for (const throwFlag of [false, true]) {
        Settings.throwOnInvalid = throwFlag;
        expect(e.toRelativeCalendar({ base: s, unit: "hours" })).toBe("in 1 hour");
        expect(s.toRelativeCalendar({ base: e, unit: "hours" })).toBe("1 hour ago");
        expect(eSameHour.toRelativeCalendar({ base: sSameHour, unit: "hours" })).toBe("in 0 hours");
        expect(sSameHour.toRelativeCalendar({ base: eSameHour, unit: "hours" })).toBe("in 0 hours");
        expect(e.toRelativeCalendar({ base: s, unit: "minutes" })).toBe("in 20 minutes");
        expect(s.toRelativeCalendar({ base: e, unit: "minutes" })).toBe("20 minutes ago");
        expect(eSec.toRelativeCalendar({ base: s, unit: "seconds" })).toBe("in 45 seconds");
        expect(s.toRelativeCalendar({ base: eSec, unit: "seconds" })).toBe("45 seconds ago");
      }
    } finally {
      Settings.throwOnInvalid = savedThrow;
    }
  });

  test("makes 0 extra zone.offset() calls on IANAZone and FixedOffsetZone", () => {
    const iana = IANAZone.create("America/New_York");
    const fixed = FixedOffsetZone.instance(330);

    const ianaS = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 0), {
      zone: iana,
      locale: "en-US",
    });
    const ianaE = DateTime.fromMillis(Date.UTC(2024, 6, 15, 15, 10, 0), {
      zone: iana,
      locale: "en-US",
    });
    const ianaIv = Interval.fromDateTimes(ianaS, ianaE);

    const fixedS = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 0), {
      zone: fixed,
      locale: "en-US",
    });
    const fixedE = DateTime.fromMillis(Date.UTC(2024, 6, 15, 15, 10, 0), {
      zone: fixed,
      locale: "en-US",
    });
    const fixedIv = Interval.fromDateTimes(fixedS, fixedE);

    const ianaESec = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 45), {
      zone: iana,
      locale: "en-US",
    });
    const fixedESec = DateTime.fromMillis(Date.UTC(2024, 6, 15, 14, 50, 45), {
      zone: fixed,
      locale: "en-US",
    });

    // Warm IANA DST segment cache before spying
    expect(ianaS.isInDST).toBe(true);

    const ianaSpy = jest.spyOn(iana, "offset");
    const fixedSpy = jest.spyOn(fixed, "offset");
    try {
      // IANAZone fast paths must not call offset() for cached firstO / earlierO / isInDST
      expect(ianaIv.count("minutes")).toBe(20);
      expect(ianaIv.count("seconds")).toBe(1200);
      expect(ianaE.toRelativeCalendar({ base: ianaS, unit: "minutes" })).toBe("in 20 minutes");
      expect(ianaESec.toRelativeCalendar({ base: ianaS, unit: "seconds" })).toBe("in 45 seconds");
      expect(ianaS.isInDST).toBe(true);
      expect(ianaSpy).toHaveBeenCalledTimes(0);

      // FixedOffsetZone must make 0 offset() calls across all 3 code paths
      expect(fixedIv.count("hours")).toBe(1);
      expect(fixedIv.count("minutes")).toBe(20);
      expect(fixedIv.count("seconds")).toBe(1200);
      expect(fixedIv.count("days")).toBe(1);
      expect(fixedIv.hasSame("hour")).toBe(true);
      expect(fixedIv.hasSame("day")).toBe(true);
      expect(fixedE.toRelativeCalendar({ base: fixedS, unit: "hours" })).toBe("in 0 hours");
      expect(fixedE.toRelativeCalendar({ base: fixedS, unit: "minutes" })).toBe("in 20 minutes");
      expect(fixedESec.toRelativeCalendar({ base: fixedS, unit: "seconds" })).toBe("in 45 seconds");
      expect(fixedS.isInDST).toBe(false);
      expect(fixedSpy).toHaveBeenCalledTimes(0);
    } finally {
      ianaSpy.mockRestore();
      fixedSpy.mockRestore();
    }
  });
});
