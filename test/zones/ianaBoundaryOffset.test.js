/* global test expect describe */

import { DateTime, IANAZone, Settings } from "../../src/luxon";

const MAX_DATE = 8.64e15;
const WINTER_NOW = Date.UTC(2024, 0, 15, 12, 0, 0);
const SUMMER_NOW = Date.UTC(2024, 6, 15, 12, 0, 0);

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.resetCaches();
  }
}

describe("IANAZone#offset and DateTime boundary resolution near +-MAX_DATE", () => {
  test("IANAZone#offset and #formatOffset return finite offsets at +-MAX_DATE without Date.UTC overflow", () => {
    const berlin = IANAZone.create("Europe/Berlin");
    expect(berlin.offset(MAX_DATE)).toBe(120);
    expect(berlin.offset(MAX_DATE - 3600000)).toBe(120);
    expect(berlin.formatOffset(MAX_DATE, "short")).toBe("+02:00");

    const sydney = IANAZone.create("Australia/Sydney");
    expect(sydney.offset(MAX_DATE)).toBe(600);
    expect(sydney.formatOffset(MAX_DATE, "short")).toBe("+10:00");

    const auckland = IANAZone.create("Pacific/Auckland");
    expect(auckland.offset(MAX_DATE)).toBe(720);
    expect(auckland.formatOffset(MAX_DATE, "short")).toBe("+12:00");

    const kiritimati = IANAZone.create("Pacific/Kiritimati");
    expect(kiritimati.offset(MAX_DATE)).toBe(840);
    expect(kiritimati.formatOffset(MAX_DATE, "short")).toBe("+14:00");
    expect(kiritimati.offset(-MAX_DATE)).toBeCloseTo(-(10 * 60 + 29 + 20 / 60), 6);
    expect(kiritimati.formatOffset(-MAX_DATE, "short")).toBe("-10:29");

    const ny = IANAZone.create("America/New_York");
    expect(ny.offset(-MAX_DATE)).toBeCloseTo(-(4 * 60 + 56 + 2 / 60), 6);
    expect(ny.offset(-MAX_DATE + 3600000)).toBeCloseTo(-(4 * 60 + 56 + 2 / 60), 6);
    expect(ny.formatOffset(-MAX_DATE, "short")).toBe("-04:56");

    const santiago = IANAZone.create("America/Santiago");
    expect(santiago.offset(-MAX_DATE)).toBe(santiago.offset(-MAX_DATE + 86400000));
    expect(santiago.offset(-MAX_DATE)).toBeCloseTo(-(4 * 60 + 42 + 45 / 60), 6);
    expect(santiago.formatOffset(-MAX_DATE, "short")).toBe("-04:42");

    const honolulu = IANAZone.create("Pacific/Honolulu");
    expect(honolulu.offset(-MAX_DATE)).toBe(honolulu.offset(-MAX_DATE + 86400000));
    expect(honolulu.offset(-MAX_DATE)).toBeCloseTo(-(10 * 60 + 31 + 26 / 60), 6);
    expect(honolulu.formatOffset(-MAX_DATE, "short")).toBe("-10:31");

    // Timestamps genuinely outside +-MAX_DATE still yield NaN
    expect(Number.isNaN(berlin.offset(MAX_DATE + 1))).toBe(true);
    expect(Number.isNaN(ny.offset(-MAX_DATE - 1))).toBe(true);
  });

  test("DateTime.fromObject, fromISO, and local resolve valid +275760-09-13 and -271821-04-20 dates regardless of Settings.now season", () => {
    for (const nowTs of [WINTER_NOW, SUMMER_NOW]) {
      withFrozenNow(nowTs, () => {
        // Positive-offset DST zones at +275760-09-13T00:00:00 (CEST +02:00 -> ts = MAX_DATE - 2h)
        for (const tz of ["Europe/Berlin", "Europe/Paris", "Europe/Amsterdam"]) {
          const fromObj = DateTime.fromObject(
            { year: 275760, month: 9, day: 13, hour: 0 },
            { zone: tz }
          );
          expect(fromObj.isValid).toBe(true);
          expect(fromObj.toMillis()).toBe(MAX_DATE - 2 * 3600000);
          expect(fromObj.year).toBe(275760);
          expect(fromObj.month).toBe(9);
          expect(fromObj.day).toBe(13);
          expect(fromObj.offset).toBe(120);

          const fromIso = DateTime.fromISO("+275760-09-13T00:00:00", { zone: tz });
          expect(fromIso.isValid).toBe(true);
          expect(fromIso.toMillis()).toBe(MAX_DATE - 2 * 3600000);

          const fromLoc = DateTime.local(275760, 9, 13, { zone: tz });
          expect(fromLoc.isValid).toBe(true);
          expect(fromLoc.toMillis()).toBe(MAX_DATE - 2 * 3600000);
        }

        // Negative-offset / historical-LMT / dateline-flip zones at -271821-04-20T00:00:00
        const minCases = [
          ["America/New_York", -MAX_DATE + (4 * 3600 + 56 * 60 + 2) * 1000],
          ["America/Santiago", -MAX_DATE + (4 * 3600 + 42 * 60 + 45) * 1000],
          ["Pacific/Honolulu", -MAX_DATE + (10 * 3600 + 31 * 60 + 26) * 1000],
          ["Africa/Monrovia", -MAX_DATE + (43 * 60 + 8) * 1000],
          ["Pacific/Kiritimati", -MAX_DATE + (10 * 3600 + 29 * 60 + 20) * 1000],
        ];
        for (const [tz, expectedTs] of minCases) {
          const interiorOffset = IANAZone.create(tz).offset(-MAX_DATE + 86400000);
          const expectedFromZone = -MAX_DATE - Math.round(interiorOffset * 60000);
          expect(expectedFromZone).toBe(expectedTs);

          const fromObj = DateTime.fromObject(
            { year: -271821, month: 4, day: 20, hour: 0 },
            { zone: tz }
          );
          expect(fromObj.isValid).toBe(true);
          expect(fromObj.toMillis()).toBe(expectedFromZone);
          expect(fromObj.year).toBe(-271821);
          expect(fromObj.month).toBe(4);
          expect(fromObj.day).toBe(20);

          const fromIso = DateTime.fromISO("-271821-04-20T00:00:00", { zone: tz });
          expect(fromIso.isValid).toBe(true);
          expect(fromIso.toMillis()).toBe(expectedFromZone);

          const fromLoc = DateTime.local(-271821, 4, 20, { zone: tz });
          expect(fromLoc.isValid).toBe(true);
          expect(fromLoc.toMillis()).toBe(expectedFromZone);
        }

        // Genuinely unrepresentable boundary dates still return invalid
        expect(
          DateTime.fromObject(
            { year: -271821, month: 4, day: 20, hour: 0 },
            { zone: "Australia/Sydney" }
          ).isValid
        ).toBe(false);
        expect(
          DateTime.fromObject(
            { year: 275760, month: 9, day: 13, hour: 0 },
            { zone: "America/New_York" }
          ).isValid
        ).toBe(false);
      });
    }
  });

  test("DateTime#plus and DateTime#set targeting valid +-MAX_DATE boundary instants succeed across DST and dateline offsets", () => {
    const berlinJan = DateTime.fromObject(
      { year: 275760, month: 1, day: 13, hour: 0 },
      { zone: "Europe/Berlin" }
    );
    const berlinSep = berlinJan.plus({ months: 8 });
    expect(berlinSep.isValid).toBe(true);
    expect(berlinSep.toMillis()).toBe(MAX_DATE - 2 * 3600000);
    expect(berlinSep.toISO()).toBe("+275760-09-13T00:00:00.000+02:00");

    const nySummer = DateTime.fromObject(
      { year: 2024, month: 7, day: 20, hour: 0 },
      { zone: "America/New_York" }
    );
    const nyMin = nySummer.set({ year: -271821, month: 4, day: 20 });
    expect(nyMin.isValid).toBe(true);
    expect(nyMin.toMillis()).toBe(-MAX_DATE + (4 * 3600 + 56 * 60 + 2) * 1000);

    // Pacific/Kiritimati flipped from -10:29:20 (pre-1994 LMT) to +14:00 (modern)
    const kirModern = DateTime.fromObject(
      { year: 2024, month: 7, day: 20, hour: 0 },
      { zone: "Pacific/Kiritimati" }
    );
    const kirMin = kirModern.set({ year: -271821, month: 4, day: 20 });
    expect(kirMin.isValid).toBe(true);
    expect(kirMin.toMillis()).toBe(-MAX_DATE + (10 * 3600 + 29 * 60 + 20) * 1000);

    const kirHist = DateTime.fromObject(
      { year: 1880, month: 1, day: 1, hour: 0 },
      { zone: "Pacific/Kiritimati" }
    );
    const kirMax = kirHist.set({ year: 275760, month: 9, day: 13 });
    expect(kirMax.isValid).toBe(true);
    expect(kirMax.toMillis()).toBe(MAX_DATE - 14 * 3600000);
  });

  test("IANAZone#offset preserves exact year 0..99 and pre-1973 LMT offsets", () => {
    const ny = IANAZone.create("America/New_York");
    const paris = IANAZone.create("Europe/Paris");
    const year0Feb29 = Date.UTC(400, 1, 29, 12, 0, 0) - 146097 * 86400000;
    const year50Jun15 = Date.UTC(450, 5, 15, 12, 0, 0) - 146097 * 86400000;

    expect(ny.offset(year0Feb29)).toBeCloseTo(-(4 * 60 + 56 + 2 / 60), 6);
    expect(ny.offset(year50Jun15)).toBeCloseTo(-(4 * 60 + 56 + 2 / 60), 6);
    expect(paris.offset(year0Feb29)).toBeCloseTo(9 + 21 / 60, 6);
    expect(paris.offset(year50Jun15)).toBeCloseTo(9 + 21 / 60, 6);
  });
});
