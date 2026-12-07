/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, SystemZone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;
const FORMATTER_URL = pathToFileURL(path.resolve(__dirname, "../../src/impl/formatter.js")).href;
const LOCALE_URL = pathToFileURL(path.resolve(__dirname, "../../src/impl/locale.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
const { default: Formatter } = await import(${JSON.stringify(FORMATTER_URL)});
const { default: Locale } = await import(${JSON.stringify(LOCALE_URL)});
const norm = (s) => s.replace(/\\s+/g, " ");
const joinParts = (parts) => parts.map((p) => p.value).join("");
const partVal = (parts, type) => {
  const found = parts.find((p) => p.type === type);
  return found ? found.value : undefined;
};
${body}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("DateTime#toLocaleString and toLocaleParts after live process.env.TZ switches", () => {
  test("preserves snapshot wall clock and zone offset across Southern/Northern Hemisphere TZ switches and restores steady-state names", () => {
    runTzSubprocess(`
// Australia/Sydney fall-back fold (2026-04-05 02:30 +11:00 vs +10:00)
const tsFold1 = Date.UTC(2026, 3, 4, 15, 30, 0);
const tsFold2 = Date.UTC(2026, 3, 4, 16, 30, 0);
process.env.TZ = "Australia/Sydney";
const dtFold1 = DateTime.fromMillis(tsFold1, { zone: "system", locale: "en-US" });
const dtFold2 = DateTime.fromMillis(tsFold2, { zone: "system", locale: "en-US" });

const origMed1 = dtFold1.toLocaleString(DateTime.DATETIME_MED);
const origMed2 = dtFold2.toLocaleString(DateTime.DATETIME_MED);
const origFull1 = dtFold1.toLocaleString(DateTime.DATETIME_FULL);
const origFull2 = dtFold2.toLocaleString(DateTime.DATETIME_FULL);
const origHuge1 = dtFold1.toLocaleString(DateTime.DATETIME_HUGE);
const origFr1 = dtFold1.toLocaleString(DateTime.DATETIME_MED, { locale: "fr-FR" });
const origPartsMed1 = dtFold1.toLocaleParts(DateTime.DATETIME_MED);

assert.strictEqual(norm(origMed1), "Apr 5, 2026, 2:30 AM");
assert.strictEqual(norm(origMed2), "Apr 5, 2026, 2:30 AM");

// Year-boundary date flip: 2023-12-31 23:00 EST (-05:00) vs 2024-01-01 13:00 JST (+09:00)
process.env.TZ = "America/New_York";
const dtNyYearEnd = DateTime.local(2023, 12, 31, 23, 0, { locale: "en-US" });
const origNyShort = dtNyYearEnd.toLocaleString();
const origNyMed = dtNyYearEnd.toLocaleString(DateTime.DATETIME_MED);
assert.strictEqual(origNyShort, "12/31/2023");

// While host TZ is America/New_York (-04:00 EDT), Sydney fold DateTimes must keep snapshot offset
assert.strictEqual(dtFold1.toLocaleString(DateTime.DATETIME_MED), origMed1);
assert.strictEqual(dtFold2.toLocaleString(DateTime.DATETIME_MED), origMed2);
assert.strictEqual(dtFold1.toLocaleString(DateTime.DATETIME_MED, { locale: "fr-FR" }), origFr1);
assert.deepStrictEqual(dtFold1.toLocaleParts(DateTime.DATETIME_MED), origPartsMed1);

const staleFull1 = dtFold1.toLocaleString(DateTime.DATETIME_FULL);
const staleFull2 = dtFold2.toLocaleString(DateTime.DATETIME_FULL);
assert.strictEqual(norm(staleFull1), "April 5, 2026 at 2:30 AM GMT+11");
assert.strictEqual(norm(staleFull2), "April 5, 2026 at 2:30 AM GMT+10");
assert.strictEqual(staleFull1, dtFold1.toFormat("fff"));
assert.strictEqual(staleFull2, dtFold2.toFormat("fff"));
assert.strictEqual(staleFull1.includes("EDT"), false, staleFull1);
assert.strictEqual(staleFull2.includes("EDT"), false, staleFull2);

const staleHuge1 = dtFold1.toLocaleString(DateTime.DATETIME_HUGE);
assert.ok(norm(staleHuge1).includes("Sunday, April 5, 2026 at 2:30 AM GMT+11:00"), staleHuge1);
assert.strictEqual(staleHuge1.includes("Eastern"), false, staleHuge1);

const partsFull1 = dtFold1.toLocaleParts(DateTime.DATETIME_FULL);
const partsFull2 = dtFold2.toLocaleParts(DateTime.DATETIME_FULL);
assert.strictEqual(joinParts(partsFull1), staleFull1);
assert.strictEqual(joinParts(partsFull2), staleFull2);
assert.strictEqual(partVal(partsFull1, "day"), "5");
assert.strictEqual(partVal(partsFull1, "hour"), "2");
assert.strictEqual(partVal(partsFull1, "timeZoneName"), "GMT+11");
assert.strictEqual(partVal(partsFull2, "timeZoneName"), "GMT+10");

// Fresh DateTime created under America/New_York uses live EDT
const dtNyFresh = DateTime.fromMillis(tsFold1, { zone: "system", locale: "en-US" });
assert.strictEqual(norm(dtNyFresh.toLocaleString(DateTime.DATETIME_FULL)), "April 4, 2026 at 11:30 AM EDT");

// Switch to Asia/Tokyo (+09:00): NY year-end DateTime must stay on 12/31/2023 (not 1/1/2024)
process.env.TZ = "Asia/Tokyo";
assert.strictEqual(dtNyYearEnd.toLocaleString(), origNyShort);
assert.strictEqual(dtNyYearEnd.toLocaleString(DateTime.DATETIME_MED), origNyMed);
assert.strictEqual(
  norm(dtNyYearEnd.toLocaleString(DateTime.DATETIME_FULL)),
  "December 31, 2023 at 11:00 PM GMT-5"
);
assert.strictEqual(partVal(dtNyYearEnd.toLocaleParts(), "year"), "2023");
assert.strictEqual(partVal(dtNyYearEnd.toLocaleParts(), "month"), "12");
assert.strictEqual(partVal(dtNyYearEnd.toLocaleParts(), "day"), "31");

// Switching back to Australia/Sydney restores steady-state localized names
process.env.TZ = "Australia/Sydney";
assert.strictEqual(dtFold1.toLocaleString(DateTime.DATETIME_FULL), origFull1);
assert.strictEqual(dtFold2.toLocaleString(DateTime.DATETIME_FULL), origFull2);
assert.strictEqual(dtFold1.toLocaleString(DateTime.DATETIME_HUGE), origHuge1);
assert.strictEqual(
  norm(dtNyFresh.toLocaleString(DateTime.DATETIME_FULL)),
  "April 4, 2026 at 11:30 AM GMT-4"
);
`);
  });

  test("preserves half-hour, 45-min, negative, dateline, UTC, and pre-1973 sub-minute LMT offsets", () => {
    runTzSubprocess(`
const cases = [
  ["Australia/Lord_Howe", Date.UTC(2026, 3, 4, 15, 15, 0), "America/New_York", "UTC+10:30", "UTC+10:30"],
  ["Pacific/Chatham", Date.UTC(2026, 3, 4, 14, 15, 0), "America/New_York", "UTC+12:45", "UTC+12:45"],
  ["Asia/Kathmandu", Date.UTC(2026, 3, 4, 18, 30, 0), "America/New_York", "UTC+5:45", "UTC+5:45"],
  ["America/St_Johns", Date.UTC(2026, 3, 4, 15, 30, 0), "Asia/Tokyo", "UTC-2:30", "UTC-2:30"],
  ["America/Santiago", Date.UTC(2026, 3, 5, 2, 30, 0), "Asia/Tokyo", "GMT-3", "GMT-03:00"],
  ["Pacific/Kiritimati", Date.UTC(2026, 3, 4, 15, 30, 0), "America/New_York", "GMT+14", "GMT+14:00"],
  ["Pacific/Pago_Pago", Date.UTC(2026, 3, 4, 15, 30, 0), "Asia/Tokyo", "GMT-11", "GMT-11:00"],
  ["UTC", Date.UTC(2026, 3, 4, 15, 30, 0), "Australia/Sydney", "UTC", "UTC"],
  ["Europe/Paris", Date.UTC(1899, 11, 31, 23, 55, 0), "America/New_York", "UTC+0:09", "UTC+0:09"],
  ["Africa/Monrovia", Date.UTC(1971, 5, 15, 0, 20, 0), "Asia/Tokyo", "UTC-0:44", "UTC-0:44"],
];

for (const [srcTz, ts, dstTz, expectedTzName, expectedLongTzName] of cases) {
  process.env.TZ = srcTz;
  const dt = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
  const beforeMed = dt.toLocaleString(DateTime.DATETIME_MED_WITH_SECONDS);
  const beforeParts = dt.toLocaleParts(DateTime.DATETIME_MED_WITH_SECONDS);

  process.env.TZ = dstTz;
  assert.strictEqual(
    dt.toLocaleString(DateTime.DATETIME_MED_WITH_SECONDS),
    beforeMed,
    srcTz + " -> " + dstTz + " DATETIME_MED_WITH_SECONDS"
  );
  assert.deepStrictEqual(
    dt.toLocaleParts(DateTime.DATETIME_MED_WITH_SECONDS),
    beforeParts,
    srcTz + " -> " + dstTz + " parts"
  );

  const full = dt.toLocaleString(DateTime.DATETIME_FULL_WITH_SECONDS);
  const fullParts = dt.toLocaleParts(DateTime.DATETIME_FULL_WITH_SECONDS);
  assert.strictEqual(joinParts(fullParts), full, srcTz + " joinParts");
  assert.strictEqual(partVal(fullParts, "timeZoneName"), expectedTzName, srcTz + " tzName");
  assert.strictEqual(full, dt.toFormat("FFF"), srcTz + " matches toFormat(FFF)");
  assert.ok(
    dt.toLocaleString({ timeStyle: "full" }).includes(expectedLongTzName),
    srcTz + " timeStyle full"
  );
}
`);
  });

  test("honors explicit timeZone option overrides on both this.opts and per-call opts when stale", () => {
    runTzSubprocess(`
const ts = Date.UTC(2026, 3, 4, 15, 30, 0);
process.env.TZ = "Australia/Sydney";
const dt = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
const expectedTokyo = DateTime.fromMillis(ts, { zone: "Asia/Tokyo", locale: "en-US" }).toLocaleString(
  DateTime.DATETIME_FULL
);
const expectedTokyoParts = DateTime.fromMillis(ts, {
  zone: "Asia/Tokyo",
  locale: "en-US",
}).toLocaleParts(DateTime.DATETIME_FULL);
const expectedLondon = DateTime.fromMillis(ts, {
  zone: "Europe/London",
  locale: "en-US",
}).toLocaleString(DateTime.DATETIME_FULL);

process.env.TZ = "America/New_York";
assert.strictEqual(
  dt.toLocaleString({ ...DateTime.DATETIME_FULL, timeZone: "Asia/Tokyo" }),
  expectedTokyo
);
assert.deepStrictEqual(
  dt.toLocaleParts({ ...DateTime.DATETIME_FULL, timeZone: "Asia/Tokyo" }),
  expectedTokyoParts
);
assert.strictEqual(
  dt.toLocaleString({ ...DateTime.DATETIME_FULL, timeZone: "Europe/London" }),
  expectedLondon
);

// Direct Formatter checks: both constructor formatOpts (this.opts.timeZone) and method opts.timeZone
const loc = Locale.create("en-US");
assert.strictEqual(
  Formatter.create(loc, { ...DateTime.DATETIME_FULL, timeZone: "Asia/Tokyo" }).formatDateTime(dt),
  expectedTokyo
);
assert.strictEqual(
  Formatter.create(loc, DateTime.DATETIME_FULL).formatDateTime(dt, { timeZone: "Asia/Tokyo" }),
  expectedTokyo
);
assert.deepStrictEqual(
  Formatter.create(loc, DateTime.DATETIME_FULL).formatDateTimeParts(dt, { timeZone: "Asia/Tokyo" }),
  expectedTokyoParts
);
// Per-call opts.timeZone overrides constructor this.opts.timeZone
assert.strictEqual(
  Formatter.create(loc, { ...DateTime.DATETIME_FULL, timeZone: "Europe/London" }).formatDateTime(
    dt,
    { timeZone: "Asia/Tokyo" }
  ),
  expectedTokyo
);
`);
  });

  test("handles invalid DateTime and avoids calling SystemZone.prototype.offset during formatting", () => {
    const invalid = DateTime.invalid("bad");
    expect(invalid.toLocaleString()).toBe("Invalid DateTime");
    expect(invalid.toLocaleString(DateTime.DATETIME_FULL)).toBe("Invalid DateTime");
    expect(invalid.toLocaleParts()).toEqual([]);
    expect(invalid.toLocaleParts(DateTime.DATETIME_FULL)).toEqual([]);

    const dt = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), {
      zone: "system",
      locale: "en-US",
    });
    const spy = jest.spyOn(SystemZone.prototype, "offset");
    try {
      expect(typeof dt.toLocaleString(DateTime.DATETIME_FULL)).toBe("string");
      expect(Array.isArray(dt.toLocaleParts(DateTime.DATETIME_FULL))).toBe(true);
      expect(spy).toHaveBeenCalledTimes(0);
    } finally {
      spy.mockRestore();
    }
  });
});
