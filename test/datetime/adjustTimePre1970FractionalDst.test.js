/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

class MidnightGapZone extends Zone {
  get type() {
    return "custom";
  }

  get name() {
    return "midnight-gap";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return "";
  }

  formatOffset() {
    return "";
  }

  offset(ts) {
    // Spring forward 00:00+00:00 -> 01:00+01:00 at 1970-01-02T00:00:00.000Z
    return ts >= 86400000 ? 60 : 0;
  }

  equals(other) {
    return other === this;
  }
}

describe("adjustTime floors negative localBase for fractional timestamps across DST and calendar boundaries", () => {
  test("avoids spring-forward gap -2h offset and timestamp collision in America/New_York", () => {
    const dur = { years: 54, months: 2, days: 10 };
    const beforeGap = DateTime.fromMillis(Date.UTC(1969, 11, 31, 7, 0, 0) - 0.5, {
      zone: "America/New_York",
    });
    const inGap = DateTime.fromMillis(Date.UTC(1969, 11, 31, 8, 0, 0) - 0.5, {
      zone: "America/New_York",
    });

    const shiftedBefore = beforeGap.plus(dur);
    const shiftedInGap = inGap.plus(dur);

    expect(shiftedBefore.toISO()).toBe("2024-03-10T01:59:59.999-05:00");
    expect(shiftedBefore.toMillis()).toBe(Date.UTC(2024, 2, 10, 7, 0, 0) - 0.5);
    expect(shiftedBefore.offset).toBe(-300);
    expect(shiftedBefore.wasHole).toBe(false);

    expect(shiftedInGap.toISO()).toBe("2024-03-10T03:59:59.999-04:00");
    expect(shiftedInGap.toMillis()).toBe(Date.UTC(2024, 2, 10, 8, 0, 0) - 0.5);
    expect(shiftedInGap.offset).toBe(-240);
    expect(shiftedInGap.wasHole).toBe(true);
    expect(shiftedInGap.toMillis() - shiftedBefore.toMillis()).toBe(3600000);

    for (const frac of [0.25, 0.5, 0.75]) {
      const ts = Date.UTC(1969, 11, 31, 8, 0, 0) - frac;
      const got = DateTime.fromMillis(ts, { zone: "America/New_York" }).plus(dur);
      const floorRef = DateTime.fromMillis(Math.floor(ts), { zone: "America/New_York" }).plus(dur);
      expect(got.toMillis()).toBe(floorRef.toMillis() + (ts - Math.floor(ts)));
      expect(got.offset).toBe(floorRef.offset);
      expect(got.wasHole).toBe(true);
    }
  });

  test("preserves calendar day across midnight spring-forward DST in America/Havana", () => {
    const dt = DateTime.fromMillis(Date.UTC(1969, 11, 31, 6, 0, 0) - 0.5, {
      zone: "America/Havana",
    });
    const shifted = dt.plus({ years: 54, months: 2, days: 10 });

    expect(shifted.toISO()).toBe("2024-03-10T01:59:59.999-04:00");
    expect(shifted.toMillis()).toBe(Date.UTC(2024, 2, 10, 6, 0, 0) - 0.5);
    expect(shifted.day).toBe(10);
    expect(shifted.offset).toBe(-240);
    expect(shifted.wasHole).toBe(true);
  });

  test("handles positive Unix timestamp with negative localBase in America/Nuuk", () => {
    const ts = Date.UTC(1970, 0, 1, 2, 0, 0) - 0.5;
    expect(ts).toBe(7199999.5);
    const dt = DateTime.fromMillis(ts, { zone: "America/Nuuk" });
    expect(ts + dt.offset * 60000).toBeLessThan(0);

    const shifted = dt.plus({ years: 53, months: 2, days: 25 });

    expect(shifted.toISO()).toBe("2023-03-25T23:59:59.999-02:00");
    expect(shifted.toMillis()).toBe(Date.UTC(2023, 2, 26, 2, 0, 0) - 0.5);
    expect(shifted.offset).toBe(-120);
    expect(shifted.wasHole).toBe(true);
  });

  test("handles Southern Hemisphere spring-forward DST in Australia/Sydney", () => {
    const dt = DateTime.fromMillis(Date.UTC(1969, 11, 30, 17, 0, 0) - 0.5, {
      zone: "Australia/Sydney",
    });
    const shifted = dt.plus({ years: 54, months: 9, days: 6 });

    expect(shifted.toISO()).toBe("2024-10-06T03:59:59.999+11:00");
    expect(shifted.toMillis()).toBe(Date.UTC(2024, 9, 5, 17, 0, 0) - 0.5);
    expect(shifted.offset).toBe(660);
    expect(shifted.wasHole).toBe(true);
  });

  test("keeps first fall-back fold occurrence (EDT) in America/New_York", () => {
    const dt = DateTime.fromMillis(Date.UTC(1969, 6, 1, 6, 0, 0) - 0.5, {
      zone: "America/New_York",
    });
    const shifted = dt.plus({ years: 55, months: 4, days: 2 });

    expect(shifted.toISO()).toBe("2024-11-03T01:59:59.999-04:00");
    expect(shifted.toMillis()).toBe(Date.UTC(2024, 10, 3, 6, 0, 0) - 0.5);
    expect(shifted.offset).toBe(-240);
    expect(shifted.wasHole).toBe(false);
  });

  test("handles pre-1970 same-year fall-back +1 day and Feb 28 +1 month clamping", () => {
    const nyPreFold = DateTime.fromMillis(Date.UTC(1969, 9, 25, 6, 0, 0) - 0.5, {
      zone: "America/New_York",
    });
    const nyNextDay = nyPreFold.plus({ days: 1 });
    expect(nyNextDay.toMillis()).toBe(Date.UTC(1969, 9, 26, 6, 0, 0) - 0.5);
    expect(nyNextDay.toMillis() - nyPreFold.toMillis()).toBe(24 * 3600 * 1000);
    expect(nyNextDay.wasHole).toBe(false);

    const nyPreFoldInterior = DateTime.fromMillis(Date.UTC(1969, 9, 25, 6, 0, 0) - 1.5, {
      zone: "America/New_York",
    });
    const nyNextDayInterior = nyPreFoldInterior.plus({ days: 1 });
    expect(nyNextDayInterior.toMillis() - nyPreFoldInterior.toMillis()).toBe(24 * 3600 * 1000);
    expect(nyNextDayInterior.offset).toBe(-240);

    const feb28 = DateTime.fromMillis(Date.UTC(1969, 2, 1, 0, 0, 0) - 0.5, { zone: "UTC" });
    const mar28 = feb28.plus({ months: 1 });
    expect(mar28.toMillis()).toBe(Date.UTC(1969, 2, 29, 0, 0, 0) - 0.5);
    expect(DateTime.fromMillis(Math.floor(mar28.toMillis()), { zone: "UTC" }).toISO()).toBe(
      "1969-03-28T23:59:59.999Z"
    );

    const mar31 = DateTime.fromMillis(Date.UTC(1969, 3, 1, 0, 0, 0) - 0.5, { zone: "UTC" });
    expect(mar31.minus({ months: 1 }).toMillis()).toBe(Date.UTC(1969, 2, 1, 0, 0, 0) - 0.5);
  });

  test("handles tiny negative fractions (-1e-17 rounding subMs to 1, and rounding across DST)", () => {
    const eps = -1e-17;
    expect(Math.floor(eps)).toBe(-1);
    expect(eps - Math.floor(eps)).toBe(1);

    const utcEps = DateTime.fromMillis(eps, { zone: "UTC" });
    expect(utcEps.plus({ milliseconds: 0 }).toMillis()).toBe(eps);
    expect(utcEps.plus({ milliseconds: 0.5 }).toMillis()).toBe(0.5);
    expect(utcEps.plus({ days: 0, milliseconds: 0.5 }).toMillis()).toBe(0.5);
    expect(utcEps.plus({ days: 1 }).toMillis()).toBe(86400000);
    expect(utcEps.plus({ months: 1 }).toMillis()).toBe(Date.UTC(1970, 1, 1));

    const gapZone = new MidnightGapZone();
    const gapEps = DateTime.fromMillis(eps, { zone: gapZone });
    const gapNext = gapEps.plus({ days: 1 });
    expect(gapNext.toMillis()).toBe(86400000);
    expect(gapNext.offset).toBe(60);
    expect(gapNext.wasHole).toBe(true);

    // When adding subMs < 1 rounds ts up in IEEE-754 across a DST boundary, offset stays in sync
    const nearBoundary = DateTime.fromMillis(Date.UTC(1969, 11, 31, 7, 0, 0) - 1e-7, {
      zone: "America/New_York",
    });
    const roundedAcross = nearBoundary.plus({ years: 54, months: 2, days: 10 });
    expect(roundedAcross.toMillis()).toBe(Date.UTC(2024, 2, 10, 7, 0, 0));
    expect(roundedAcross.offset).toBe(-240);
    expect(roundedAcross.offset).toBe(roundedAcross.zone.offset(roundedAcross.toMillis()));
  });

  test("preserves post-1970, sub-day, sub-minute LMT, SystemZone live TZ switch, and divideEqually sanity", () => {
    const post1970 = DateTime.fromMillis(Date.UTC(2024, 2, 9, 7, 59, 59, 999) + 0.5, {
      zone: "America/New_York",
    });
    const postShifted = post1970.plus({ days: 1 });
    expect(postShifted.toISO()).toBe("2024-03-10T03:59:59.999-04:00");
    expect(postShifted.toMillis()).toBe(Date.UTC(2024, 2, 10, 8, 0, 0) - 0.5);
    expect(postShifted.offset).toBe(-240);
    expect(postShifted.wasHole).toBe(true);

    expect(post1970.plus({ milliseconds: 0.5 }).toMillis()).toBe(Date.UTC(2024, 2, 9, 8, 0, 0));
    expect(post1970.plus({ days: 0, milliseconds: 0.5 }).toMillis()).toBe(
      Date.UTC(2024, 2, 9, 8, 0, 0)
    );

    // Sub-minute LMT zones (including oPre * 60000 IEEE-754 representation fuzz)
    const ny1880 = DateTime.fromMillis(Date.UTC(1880, 0, 1, 0, 0, 0) - 0.5, {
      zone: "America/New_York",
    });
    expect(ny1880.plus({ days: 1 }).toMillis()).toBe(ny1880.toMillis() + 86400000);
    const wh1880 = DateTime.fromMillis(Date.UTC(1880, 0, 1, 0, 0, 0) - 0.5, {
      zone: "America/Whitehorse",
    });
    expect(wh1880.plus({ days: 1 }).toMillis()).toBe(wh1880.toMillis() + 86400000);

    // Pre-1970 Interval#divideEqually parts shift cleanly across DST gap
    const ivStart = DateTime.fromMillis(Date.UTC(1969, 11, 31, 8, 0, 0) - 1, {
      zone: "America/New_York",
    });
    const ivEnd = DateTime.fromMillis(Date.UTC(1969, 11, 31, 8, 0, 0), {
      zone: "America/New_York",
    });
    const halves = Interval.fromDateTimes(ivStart, ivEnd).divideEqually(2);
    expect(halves).toHaveLength(2);
    expect(halves[0].end.toMillis()).toBe(Date.UTC(1969, 11, 31, 8, 0, 0) - 0.5);
    const midShifted = halves[0].end.plus({ years: 54, months: 2, days: 10 });
    expect(midShifted.toISO()).toBe("2024-03-10T03:59:59.999-04:00");
    expect(midShifted.wasHole).toBe(true);

    // SystemZone live TZ switch with pre-1970 fractional timestamp entering spring-forward gap
    const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
process.env.TZ = "UTC";
const dt = DateTime.fromMillis(Date.UTC(1969, 11, 31, 8, 0, 0) - 0.5, { zone: "local" });
process.env.TZ = "America/New_York";
const shifted = dt.plus({ years: 54, months: 2, days: 10 });
assert.strictEqual(shifted.toISO(), "2024-03-10T03:59:59.999-04:00");
assert.strictEqual(shifted.toMillis(), Date.UTC(2024, 2, 10, 8, 0, 0) - 0.5);
assert.strictEqual(shifted.offset, -240);
assert.strictEqual(shifted.wasHole, true);
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });
});
