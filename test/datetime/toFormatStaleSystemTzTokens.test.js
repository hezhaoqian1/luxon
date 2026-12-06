/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, FixedOffsetZone, IANAZone, Settings, SystemZone, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Settings, SystemZone, Zone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
${body}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("DateTime#toFormat snapshot consistency after live process.env.TZ switches", () => {
  test("preserves snapshot weekday, month, meridiem, era, and week tokens across locales and TZ switches", () => {
    runTzSubprocess(`
// 2023-12-31T23:00:00-05:00 in America/New_York (Sun Dec 31, 2023; ISO 2023-W52-7)
// = 2024-01-01T13:00:00+09:00 in Asia/Tokyo (Mon Jan 1, 2024; ISO 2024-W01-1)
process.env.TZ = "America/New_York";
const dtFr = DateTime.local(2023, 12, 31, 23, 0, { locale: "fr-FR" });
const dtDe = DateTime.local(2023, 12, 31, 23, 0, { locale: "de-DE" });
const dtJa = DateTime.local(2023, 12, 31, 23, 0, { locale: "ja-JP" });
const dtUs = DateTime.local(2023, 12, 31, 23, 0, { locale: "en-US" });
const dtAr = DateTime.local(2023, 12, 31, 23, 0, { locale: "ar-EG" });
const dtFa = DateTime.local(2023, 12, 31, 23, 0, { locale: "fa-IR" });

const fmtFull = "yyyy-MM-dd HH:mm kkkk-'W'WW-c iiii-nn cccc ccc EEEE LLLL LLL MMMM a G GG ZZ";
const expectedFr = dtFr.toFormat(fmtFull);
const expectedDe = dtDe.toFormat("yyyy-MM-dd HH:mm kkkk-'W'WW-c cccc LLLL a G ZZ");
const expectedJa = dtJa.toFormat("yyyy-MM-dd HH:mm LLLL LLL cccc a G ZZ");
const expectedUs = dtUs.toFormat("cccc, D | DD | T | TT | f | F");
const expectedAr = dtAr.toFormat("yyyy-MM-dd HH:mm cccc LLLL MMMM a G D T ZZ");
const expectedFa = dtFa.toFormat("yyyy-MM-dd HH:mm cccc LLLL MMMM a G ZZ");

for (const nextTz of [
  "Asia/Tokyo",
  "Pacific/Auckland",
  "Australia/Lord_Howe",
  "Pacific/Chatham",
  "Europe/London",
  "UTC",
  "America/New_York",
]) {
  process.env.TZ = nextTz;

  assert.strictEqual(dtFr.toFormat(fmtFull), expectedFr, "fr-FR in " + nextTz);
  assert.strictEqual(dtFr.toFormat("cccc"), dtFr.weekdayLong, "fr-FR cccc in " + nextTz);
  assert.strictEqual(dtFr.toFormat("LLLL"), dtFr.monthLong, "fr-FR LLLL in " + nextTz);
  assert.strictEqual(dtFr.toFormat("LLL"), dtFr.monthShort, "fr-FR LLL in " + nextTz);

  assert.strictEqual(
    dtDe.toFormat("yyyy-MM-dd HH:mm kkkk-'W'WW-c cccc LLLL a G ZZ"),
    expectedDe,
    "de-DE in " + nextTz
  );
  assert.strictEqual(
    dtJa.toFormat("yyyy-MM-dd HH:mm LLLL LLL cccc a G ZZ"),
    expectedJa,
    "ja-JP in " + nextTz
  );
  assert.strictEqual(dtUs.toFormat("cccc, D | DD | T | TT | f | F"), expectedUs, "en-US in " + nextTz);
  assert.strictEqual(
    dtAr.toFormat("yyyy-MM-dd HH:mm cccc LLLL MMMM a G D T ZZ"),
    expectedAr,
    "ar-EG in " + nextTz
  );
  assert.strictEqual(
    dtFa.toFormat("yyyy-MM-dd HH:mm cccc LLLL MMMM a G ZZ"),
    expectedFa,
    "fa-IR in " + nextTz
  );
}

// Fractional-hour source zones -> America/New_York
for (const srcTz of ["Australia/Lord_Howe", "Pacific/Chatham", "Asia/Kathmandu", "UTC"]) {
  process.env.TZ = srcTz;
  const dt = DateTime.fromMillis(Date.UTC(2024, 5, 15, 22, 30, 0), { zone: "local", locale: "fr-FR" });
  const before = dt.toFormat("yyyy-MM-dd HH:mm c cccc LLLL D T ZZ");

  process.env.TZ = "America/New_York";
  assert.strictEqual(
    dt.toFormat("yyyy-MM-dd HH:mm c cccc LLLL D T ZZ"),
    before,
    srcTz + " -> America/New_York"
  );
  assert.strictEqual(dt.toFormat("cccc"), dt.weekdayLong, srcTz + " cccc === weekdayLong");
}
`);
  });

  test("preserves snapshot wall clock, era, and offset names for historical sub-minute LMT offsets across TZ switches", () => {
    runTzSubprocess(`
// 1. Europe/Paris 1900 (+9.35 min LMT): 1899-12-31T23:55:00Z -> 1900-01-01 00:04:21 (Monday, January, AM, AD)
process.env.TZ = "Europe/Paris";
const dtParis = DateTime.fromMillis(Date.UTC(1899, 11, 31, 23, 55, 0), {
  zone: "system",
  locale: "fr-FR",
});
assert.strictEqual(Number.isInteger(dtParis.offset), false);
const parisBefore = dtParis.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G D T ZZ");

for (const nextTz of ["America/New_York", "UTC", "Asia/Tokyo"]) {
  process.env.TZ = nextTz;
  assert.strictEqual(
    dtParis.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G D T ZZ"),
    parisBefore,
    "Europe/Paris 1900 in " + nextTz
  );
  assert.strictEqual(dtParis.toFormat("ZZZZ"), "UTC+0:09", "Paris ZZZZ in " + nextTz);
  assert.strictEqual(dtParis.toFormat("ZZZZZ"), "UTC+0:09", "Paris ZZZZZ in " + nextTz);
  assert.ok(dtParis.toFormat("fff").includes("UTC+0:09"), "Paris fff in " + nextTz);
  assert.ok(dtParis.toFormat("fff").includes("1900"), "Paris fff year in " + nextTz);
}

// 2. Africa/Monrovia 1971 (-44.5 min LMT): 1971-06-15T00:20:00Z -> 1971-06-14 23:35:30 (Monday, June, PM)
process.env.TZ = "Africa/Monrovia";
const dtMonroviaEn = DateTime.fromMillis(Date.UTC(1971, 5, 15, 0, 20, 0), {
  zone: "system",
  locale: "en-US",
});
const dtMonroviaFr = DateTime.fromMillis(Date.UTC(1971, 5, 15, 0, 20, 0), {
  zone: "system",
  locale: "fr-FR",
});
assert.strictEqual(dtMonroviaEn.offset, -44.5);
const monroviaEnBefore = dtMonroviaEn.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G D T ZZ");
const monroviaFrBefore = dtMonroviaFr.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G D T ZZ");

for (const nextTz of ["UTC", "Asia/Tokyo"]) {
  process.env.TZ = nextTz;
  assert.strictEqual(
    dtMonroviaEn.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G D T ZZ"),
    monroviaEnBefore,
    "Monrovia en-US in " + nextTz
  );
  assert.strictEqual(
    dtMonroviaFr.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G D T ZZ"),
    monroviaFrBefore,
    "Monrovia fr-FR in " + nextTz
  );
  assert.strictEqual(dtMonroviaEn.toFormat("ZZZZ"), "UTC-0:44", "Monrovia ZZZZ in " + nextTz);
  assert.ok(dtMonroviaEn.toFormat("fff").includes("June 14, 1971"), "Monrovia fff date in " + nextTz);
  assert.ok(dtMonroviaEn.toFormat("fff").includes("UTC-0:44"), "Monrovia fff tz in " + nextTz);
}

// 3. BC year 0 (-296.0333... min LMT in America/New_York):
// 0001-01-01T02:00:00Z is 0000-12-31 21:03:58 (1 BC, Sunday, December, PM) in NY,
// but 0001-01-01 (1 AD, Monday, January, AM) in UTC and Asia/Tokyo!
const bcDate = new Date(0);
bcDate.setUTCFullYear(1, 0, 1);
bcDate.setUTCHours(2, 0, 0, 0);
process.env.TZ = "America/New_York";
const dtBcFr = DateTime.fromMillis(bcDate.getTime(), { zone: "system", locale: "fr-FR" });
const dtBcGb = DateTime.fromMillis(bcDate.getTime(), { zone: "system", locale: "en-GB" });
assert.strictEqual(Number.isInteger(dtBcFr.offset), false);
assert.strictEqual(dtBcFr.year, 0);
const bcFrBefore = dtBcFr.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G GG ZZ");
const bcGbBefore = dtBcGb.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G GG ZZ");
assert.ok(bcFrBefore.includes("av. J.-C."), bcFrBefore);
assert.ok(bcGbBefore.includes("BC"), bcGbBefore);

for (const nextTz of ["UTC", "Asia/Tokyo"]) {
  process.env.TZ = nextTz;
  assert.strictEqual(
    dtBcFr.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G GG ZZ"),
    bcFrBefore,
    "BC fr-FR in " + nextTz
  );
  assert.strictEqual(
    dtBcGb.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL a G GG ZZ"),
    bcGbBefore,
    "BC en-GB in " + nextTz
  );
  assert.strictEqual(dtBcFr.toFormat("ZZZZ"), "UTC-4:56", "BC ZZZZ in " + nextTz);
  assert.strictEqual(dtBcFr.toFormat("ZZZZZ"), "UTC-4:56", "BC ZZZZZ in " + nextTz);
}
`);
  });

  test("keeps ZZZZ/ZZZZZ/fff/ffff consistent when stale while preserving steady-state names and offsetName overrides", () => {
    runTzSubprocess(`
// 1. Steady-state America/New_York preserves EST / Eastern Standard Time
process.env.TZ = "America/New_York";
const dtNy = DateTime.local(2023, 12, 31, 23, 0, { locale: "en-US" });
assert.strictEqual(dtNy.toFormat("ZZZZ"), "EST");
assert.strictEqual(dtNy.toFormat("ZZZZZ"), "Eastern Standard Time");
assert.ok(dtNy.toFormat("fff").includes("EST"));
assert.ok(dtNy.toFormat("ffff").includes("Eastern Standard Time"));

// 2. Stale America/New_York -> Asia/Tokyo: ZZZZ/ZZZZZ match snapshot offset, never live GMT+9 / JST
process.env.TZ = "Asia/Tokyo";
assert.strictEqual(dtNy.toFormat("yyyy-MM-dd HH:mm ZZ ZZZZ"), "2023-12-31 23:00 -05:00 UTC-5");
assert.strictEqual(dtNy.toFormat("ZZZZZ"), "UTC-5");
const fffZzzz = dtNy.toFormat("fff ZZZZ");
assert.ok(fffZzzz.includes("December 31, 2023"), fffZzzz);
assert.ok(fffZzzz.includes("11:00"), fffZzzz);
assert.ok(fffZzzz.includes("GMT-5"), fffZzzz);
assert.ok(fffZzzz.includes("UTC-5"), fffZzzz);
assert.strictEqual(fffZzzz.includes("GMT+9"), false, fffZzzz);
const ffffZzzzz = dtNy.toFormat("ffff ZZZZZ");
assert.ok(ffffZzzzz.includes("GMT-05:00"), ffffZzzzz);
assert.ok(ffffZzzzz.includes("UTC-5"), ffffZzzzz);
assert.strictEqual(ffffZzzzz.includes("GMT+9"), false, ffffZzzzz);

// 3. Stale UTC -> Asia/Tokyo & Australia/Lord_Howe (+10:30) -> America/New_York
process.env.TZ = "UTC";
const dtUtc = DateTime.fromMillis(Date.UTC(2024, 5, 15, 22, 30, 0), { zone: "system", locale: "en-US" });
process.env.TZ = "Australia/Lord_Howe";
const dtLh = DateTime.fromMillis(Date.UTC(2024, 5, 15, 22, 30, 0), { zone: "system", locale: "en-US" });
process.env.TZ = "Asia/Tokyo";
assert.strictEqual(dtUtc.toFormat("ZZZZ"), "UTC");
assert.strictEqual(dtUtc.toFormat("ZZZZZ"), "UTC");
assert.strictEqual(dtLh.toFormat("ZZZZ"), "UTC+10:30");
assert.strictEqual(dtLh.toFormat("ZZZZZ"), "UTC+10:30");
assert.ok(dtLh.toFormat("fff").includes("UTC+10:30"));

// 4. Returning TZ to America/New_York restores steady-state EST / Eastern Standard Time
process.env.TZ = "America/New_York";
assert.strictEqual(dtNy.toFormat("ZZZZ"), "EST");
assert.strictEqual(dtNy.toFormat("ZZZZZ"), "Eastern Standard Time");
`);

    // 5. Honors jest.spyOn(SystemZone.prototype, "offsetName")
    const dt = DateTime.fromMillis(Date.UTC(2024, 0, 1, 4, 0, 0), {
      zone: "system",
      locale: "en-US",
    });
    const spy = jest.spyOn(SystemZone.prototype, "offsetName").mockReturnValue("SPIED_TZ");
    try {
      expect(dt.toFormat("ZZZZ")).toBe("SPIED_TZ");
      expect(dt.toFormat("ZZZZZ")).toBe("SPIED_TZ");
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }

    // 6. Honors patching SystemZone.prototype.offsetName before SystemZone.instance construction and subclass overrides
    runTzSubprocess(`
const ts = Date.UTC(2024, 0, 1, 4, 0, 0);
const orig = SystemZone.prototype.offsetName;
let calls = 0;
SystemZone.prototype.offsetName = function () {
  calls += 1;
  return "PATCHED_TZ";
};
process.env.TZ = "America/New_York";
const dtNy = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
process.env.TZ = "Asia/Tokyo";
assert.strictEqual(dtNy.toFormat("ZZZZ"), "PATCHED_TZ");
assert.strictEqual(calls, 1);

SystemZone.prototype.offsetName = orig;
assert.strictEqual(dtNy.toFormat("ZZZZ"), "UTC-5");

class SubSystemZone extends SystemZone {
  offsetName(t, { format }) {
    return format === "long" ? "Subclass Long TZ" : "SUB_TZ";
  }
}
const subDt = DateTime.fromMillis(ts, { zone: new SubSystemZone(), locale: "fr-FR" });
process.env.TZ = "America/New_York";
assert.strictEqual(subDt.toFormat("ZZZZ|ZZZZZ"), "SUB_TZ|Subclass Long TZ");
assert.strictEqual(subDt.toFormat("yyyy-MM-dd cccc LLLL"), "2024-01-01 lundi janvier");
`);
  });

  test("handles custom type==='system' zones, throwing/NaN/fractional/out-of-range offsets, and makes 0 extra offset() calls", () => {
    runTzSubprocess(`
// Host TZ is UTC (offset 0) in runTzSubprocess
let mode = "const";
let currentOffset = -300;
let offsetCalls = 0;
let offsetNameCalls = 0;
class CustomSystemZone extends Zone {
  get type() {
    return "system";
  }
  get name() {
    return "Custom/System";
  }
  get isUniversal() {
    return false;
  }
  get isValid() {
    return true;
  }
  offset() {
    offsetCalls += 1;
    if (mode === "throw") {
      throw new Error("offset() should not be called during toFormat");
    }
    return currentOffset;
  }
  offsetName(ts, { format }) {
    offsetNameCalls += 1;
    return format === "long" ? "Custom Standard Time" : "CSZ";
  }
  formatOffset() {
    return "-05:00";
  }
  equals(other) {
    return other === this;
  }
}

const zone = new CustomSystemZone();
const ts = Date.UTC(2024, 0, 1, 4, 0, 0); // 2023-12-31 23:00 at -300, 2024-01-01 04:00 in UTC
const dtInt = DateTime.fromMillis(ts, { zone, locale: "fr-FR" });

currentOffset = 9.35; // fractional LMT
const dtFrac = DateTime.fromMillis(Date.UTC(1899, 11, 31, 23, 55, 0), { zone, locale: "fr-FR" });

currentOffset = 1500; // > 1440 (+25h)
const dtHuge = DateTime.fromMillis(Date.UTC(2024, 0, 1, 0, 0, 0), { zone, locale: "fr-FR" });

// 1. Constant custom offset differing from host TZ (UTC) formats snapshot wall clock with 0 offset() calls
currentOffset = -300;
offsetCalls = 0;
offsetNameCalls = 0;
assert.strictEqual(
  dtInt.toFormat("yyyy-MM-dd HH:mm cccc LLLL a ZZ ZZZZ ZZZZZ"),
  "2023-12-31 23:00 dimanche décembre PM -05:00 CSZ Custom Standard Time"
);
assert.strictEqual(offsetCalls, 0);
assert.strictEqual(offsetNameCalls, 2);

// 2. Throwing offset() after construction and NaN offset never throw under Settings.throwOnInvalid = false/true
for (const m of ["throw", "nan"]) {
  mode = m;
  currentOffset = NaN;
  const savedThrow = Settings.throwOnInvalid;
  try {
    for (const flag of [false, true]) {
      Settings.throwOnInvalid = flag;
      offsetCalls = 0;
      assert.strictEqual(dtInt.toFormat("yyyy-MM-dd cccc LLLL D"), "2023-12-31 dimanche décembre 31/12/2023");
      assert.strictEqual(dtFrac.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL"), "1900-01-01 00:04:21 lundi janvier");
      assert.strictEqual(dtHuge.toFormat("yyyy-MM-dd HH:mm cccc LLLL"), "2024-01-02 01:00 mardi janvier");
      assert.strictEqual(offsetCalls, 0);
    }
  } finally {
    Settings.throwOnInvalid = savedThrow;
  }
}
`);

    // 3. Mocked SystemZone.prototype.offset makes 0 calls during toFormat and avoids Frankendates
    const sysSpy = jest.spyOn(SystemZone.prototype, "offset");
    try {
      const dtSteady = DateTime.fromMillis(Date.UTC(2024, 0, 1, 4, 0, 0), {
        zone: "system",
        locale: "fr-FR",
      });
      sysSpy.mockClear();
      expect(typeof dtSteady.toFormat("yyyy-MM-dd cccc LLLL D fff ZZZZ")).toBe("string");
      expect(dtSteady.toRFC2822()).toBeTruthy();
      expect(dtSteady.toSQL()).toBeTruthy();
      expect(dtSteady.toISOWeekDate()).toBeTruthy();
      expect(dtSteady.toHTTP()).toBeTruthy();
      expect(sysSpy).toHaveBeenCalledTimes(0);

      // Even when SystemZone.prototype.offset is mocked to a different offset than host TZ
      const hostO = -new Date(Date.UTC(2024, 0, 1, 4, 0, 0)).getTimezoneOffset();
      const fakeO = hostO === -300 ? 540 : -300;
      sysSpy.mockReturnValue(fakeO);
      const dtMocked = DateTime.fromMillis(Date.UTC(2024, 0, 1, 4, 0, 0), {
        zone: "system",
        locale: "fr-FR",
      });
      sysSpy.mockClear();
      const formatted = dtMocked.toFormat("yyyy-MM-dd HH:mm cccc LLLL");
      expect(formatted).toBe(
        fakeO === -300 ? "2023-12-31 23:00 dimanche décembre" : "2024-01-01 13:00 lundi janvier"
      );
      expect(sysSpy).toHaveBeenCalledTimes(0);
    } finally {
      sysSpy.mockRestore();
    }

    // 4. Zero extra offset() calls on IANA, FixedOffsetZone, and custom non-system Zone
    const iana = IANAZone.create("America/New_York");
    const fixed = FixedOffsetZone.instance(330);
    class CustomNonSystemZone extends Zone {
      get type() {
        return "custom";
      }
      get name() {
        return "Custom/FixedLike";
      }
      get isUniversal() {
        return true;
      }
      get isValid() {
        return true;
      }
      offset() {
        return -300;
      }
      offsetName() {
        return "CNZ";
      }
      formatOffset() {
        return "-05:00";
      }
      equals(other) {
        return other === this;
      }
    }
    const custom = new CustomNonSystemZone();
    const dtIana = DateTime.fromMillis(Date.UTC(2023, 11, 31, 23, 0, 0), {
      zone: iana,
      locale: "fr-FR",
    });
    const dtFixed = DateTime.fromMillis(Date.UTC(2023, 11, 31, 23, 0, 0), {
      zone: fixed,
      locale: "fr-FR",
    });
    const dtCustom = DateTime.fromMillis(Date.UTC(2024, 0, 1, 4, 0, 0), {
      zone: custom,
      locale: "fr-FR",
    });

    const ianaSpy = jest.spyOn(iana, "offset");
    const fixedSpy = jest.spyOn(fixed, "offset");
    const customSpy = jest.spyOn(custom, "offset");
    try {
      expect(dtIana.toFormat("yyyy-MM-dd kkkk-'W'WW-c cccc LLLL D ZZZZ")).toContain("dimanche");
      expect(dtFixed.toFormat("yyyy-MM-dd kkkk-'W'WW-c cccc LLLL D ZZZZ")).toContain("lundi");
      expect(dtCustom.toFormat("yyyy-MM-dd kkkk-'W'WW-c cccc LLLL D ZZZZ")).toContain("dimanche");
      expect(ianaSpy).toHaveBeenCalledTimes(0);
      expect(fixedSpy).toHaveBeenCalledTimes(0);
      expect(customSpy).toHaveBeenCalledTimes(0);
    } finally {
      ianaSpy.mockRestore();
      fixedSpy.mockRestore();
      customSpy.mockRestore();
    }
  });

  test("preserves non-Gregorian toFormat, monthLong, and monthShort across live TZ switches", () => {
    runTzSubprocess(`
// 2024-06-20T22:00:00-04:00 (America/New_York) = 2024-06-21T11:00:00+09:00 (Asia/Tokyo)
// Crosses Persian month boundary (Khordad 31 -> Tir 1)
process.env.TZ = "America/New_York";
const dtPersian = DateTime.local(2024, 6, 20, 22, 0, { locale: "en-US", outputCalendar: "persian" });
const dtPersianFa = DateTime.local(2024, 6, 20, 22, 0, { locale: "fa-IR", outputCalendar: "persian" });
// 2023-12-31T23:00:00-05:00 (NY) = 2024-01-01T13:00:00+09:00 (Tokyo)
// Crosses Gregorian/Buddhist/Japanese year & month boundary, and Hebrew day boundary
const dtHebrew = DateTime.local(2023, 12, 31, 23, 0, { locale: "en-US", outputCalendar: "hebrew" });
const dtJapanese = DateTime.local(2023, 12, 31, 23, 0, { locale: "ja-JP", outputCalendar: "japanese" });
const dtBuddhist = DateTime.local(2023, 12, 31, 23, 0, { locale: "th-TH", outputCalendar: "buddhist" });
// Eraless iso8601 calendar keeps G === ""
const dtIso = DateTime.local(2023, 12, 31, 23, 0, { locale: "fr-FR", outputCalendar: "iso8601" });

const cases = [
  ["persian-en", dtPersian],
  ["persian-fa", dtPersianFa],
  ["hebrew", dtHebrew],
  ["japanese", dtJapanese],
  ["buddhist", dtBuddhist],
  ["iso8601", dtIso],
];

const snapshots = cases.map(([name, dt]) => ({
  name,
  dt,
  fmt: dt.toFormat("yyyy-MM-dd cccc LLLL LLL MMMM G GG ZZ"),
  monthLong: dt.monthLong,
  monthShort: dt.monthShort,
}));

assert.strictEqual(dtPersian.monthLong, "Khordad");
assert.strictEqual(dtIso.toFormat("G"), "");

for (const nextTz of ["Asia/Tokyo", "Pacific/Auckland", "UTC"]) {
  process.env.TZ = nextTz;
  for (const { name, dt, fmt, monthLong, monthShort } of snapshots) {
    assert.strictEqual(
      dt.toFormat("yyyy-MM-dd cccc LLLL LLL MMMM G GG ZZ"),
      fmt,
      name + " toFormat in " + nextTz
    );
    assert.strictEqual(dt.monthLong, monthLong, name + " monthLong in " + nextTz);
    assert.strictEqual(dt.monthShort, monthShort, name + " monthShort in " + nextTz);
    assert.strictEqual(dt.monthLong, dt.toFormat("LLLL"), name + " monthLong === LLLL in " + nextTz);
    assert.strictEqual(dt.monthShort, dt.toFormat("LLL"), name + " monthShort === LLL in " + nextTz);
  }
  assert.strictEqual(dtIso.toFormat("G"), "", "iso8601 G in " + nextTz);
}
`);
  });

  test("handles ±MAX_DATE safely under Settings.throwOnInvalid = true across TZ switches", () => {
    runTzSubprocess(`
const MAX_DATE = 8.64e15;
Settings.throwOnInvalid = true;

const scenarios = [
  ["UTC", MAX_DATE, "America/New_York"],
  ["UTC", -MAX_DATE, "Asia/Tokyo"],
  ["America/New_York", MAX_DATE, "Asia/Tokyo"],
  ["America/St_Johns", MAX_DATE, "Asia/Tokyo"],
  ["Europe/Paris", -MAX_DATE, "America/New_York"],
  ["Asia/Tokyo", -MAX_DATE, "UTC"],
];

for (const [srcTz, ts, dstTz] of scenarios) {
  process.env.TZ = srcTz;
  const dt = DateTime.fromMillis(ts, { zone: "system", locale: "fr-FR" });
  assert.strictEqual(dt.isValid, true, srcTz + " valid at " + ts);
  const before = dt.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL ZZ");

  process.env.TZ = dstTz;
  const after = dt.toFormat("yyyy-MM-dd HH:mm:ss cccc LLLL ZZ");
  assert.strictEqual(after, before, srcTz + " -> " + dstTz + " at " + ts);
  const full = dt.toFormat("D T fff ZZZZ ZZZZZ");
  assert.strictEqual(typeof full, "string");
  assert.ok(full.length > 0);
}
`);
  });
});
