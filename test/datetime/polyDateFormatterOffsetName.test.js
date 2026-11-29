/* global test expect describe jest */

import { DateTime, FixedOffsetZone, IANAZone, Settings, Zone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

class WrappedIANAZone extends Zone {
  constructor(ianaName) {
    super();
    this.inner = IANAZone.create(ianaName);
    this.offsetNameCalls = [];
  }

  get type() {
    return "custom";
  }

  get name() {
    return `Custom/${this.inner.name}`;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  offsetName(ts, opts) {
    this.offsetNameCalls.push({ ts, opts });
    return this.inner.offsetName(ts, opts);
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  equals(other) {
    return other instanceof WrappedIANAZone && other.inner.equals(this.inner);
  }
}

class SyntheticTransitionZone extends Zone {
  constructor(name, transitionTs, before, after) {
    super();
    this._name = name;
    this.transitionTs = transitionTs;
    this.before = before;
    this.after = after;
    this.offsetNameCalls = [];
  }

  get type() {
    return "custom";
  }

  get name() {
    return this._name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    return ts < this.transitionTs ? this.before.offset : this.after.offset;
  }

  offsetName(ts, opts = {}) {
    this.offsetNameCalls.push({ ts, opts });
    const entry = ts < this.transitionTs ? this.before : this.after;
    return opts.format === "long" ? entry.long : entry.short;
  }

  formatOffset(ts, format) {
    return FixedOffsetZone.instance(this.offset(ts)).formatOffset(ts, format);
  }

  equals(other) {
    return other === this;
  }
}

class RecordingFixedOffsetZone extends FixedOffsetZone {
  constructor(offset, transitionTs, beforeName, afterName) {
    super(offset);
    this.transitionTs = transitionTs;
    this.beforeName = beforeName;
    this.afterName = afterName;
    this.offsetNameCalls = [];
  }

  offsetName(ts, opts) {
    this.offsetNameCalls.push({ ts, opts });
    if (this.transitionTs !== undefined) {
      return ts < this.transitionTs ? this.beforeName : this.afterName;
    }
    return super.offsetName(ts, opts);
  }
}

function withFrozenSettings(nowTs, fn) {
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldDefaultWeekSettings = Settings.defaultWeekSettings;
  const oldTwoDigitCutoffYear = Settings.twoDigitCutoffYear;
  const oldThrowOnInvalid = Settings.throwOnInvalid;

  try {
    Settings.now = () => nowTs;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultWeekSettings = null;
    Settings.twoDigitCutoffYear = 60;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
    Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
    Settings.defaultWeekSettings = oldDefaultWeekSettings;
    Settings.twoDigitCutoffYear = oldTwoDigitCutoffYear;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

function timeZoneNamePart(dt, opts) {
  const part = dt.toLocaleParts(opts).find((p) => p.type === "timeZoneName");
  return part ? part.value : null;
}

describe("PolyDateFormatter passes unshifted epoch timestamp to originalZone.offsetName()", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("matches IANAZone across Northern Hemisphere DST transitions (America/New_York, Europe/Berlin)", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            // America/New_York spring-forward: 2024-03-10T07:00:00Z (EST -5 -> EDT -4)
            // Negative offset (-240m) previously shifted dt.ts 4h earlier into EST!
            {
              zone: "America/New_York",
              ts: Date.UTC(2024, 2, 10, 7, 0, 0),
              expectShort: "EDT",
              expectLong: "Eastern Daylight Time",
            },
            {
              zone: "America/New_York",
              ts: Date.UTC(2024, 2, 10, 7, 30, 0),
              expectShort: "EDT",
              expectLong: "Eastern Daylight Time",
            },
            {
              zone: "America/New_York",
              ts: Date.UTC(2024, 2, 10, 10, 59, 59),
              expectShort: "EDT",
              expectLong: "Eastern Daylight Time",
            },
            // America/New_York fall-back: 2024-11-03T06:00:00Z (EDT -4 -> EST -5)
            // Negative offset (-300m) previously shifted dt.ts 5h earlier into EDT!
            {
              zone: "America/New_York",
              ts: Date.UTC(2024, 10, 3, 6, 0, 0),
              expectShort: "EST",
              expectLong: "Eastern Standard Time",
            },
            {
              zone: "America/New_York",
              ts: Date.UTC(2024, 10, 3, 6, 30, 0),
              expectShort: "EST",
              expectLong: "Eastern Standard Time",
            },
            {
              zone: "America/New_York",
              ts: Date.UTC(2024, 10, 3, 10, 59, 59),
              expectShort: "EST",
              expectLong: "Eastern Standard Time",
            },
            // Europe/Berlin spring-forward: 2024-03-31T01:00:00Z (CET +1 -> CEST +2)
            // Positive offset (+60m) previously shifted dt.ts 1h later into CEST!
            {
              zone: "Europe/Berlin",
              ts: Date.UTC(2024, 2, 31, 0, 30, 0),
              expectLong: "Central European Standard Time",
            },
            // Europe/Berlin fall-back: 2024-10-27T01:00:00Z (CEST +2 -> CET +1)
            // Positive offset (+120m) previously shifted dt.ts 2h later into CET!
            {
              zone: "Europe/Berlin",
              ts: Date.UTC(2024, 9, 27, 0, 0, 0),
              expectLong: "Central European Summer Time",
            },
          ];

          for (const { zone, ts, expectShort, expectLong } of cases) {
            const wrapped = new WrappedIANAZone(zone);
            const dtCustom = DateTime.fromMillis(ts, { zone: wrapped, locale: "en-US" });
            const dtIana = DateTime.fromMillis(ts, { zone, locale: "en-US" });

            expect(dtCustom.toLocaleString(DateTime.DATETIME_FULL)).toBe(
              dtIana.toLocaleString(DateTime.DATETIME_FULL)
            );
            expect(dtCustom.toLocaleString(DateTime.DATETIME_HUGE)).toBe(
              dtIana.toLocaleString(DateTime.DATETIME_HUGE)
            );
            expect(dtCustom.toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)).toBe(
              dtIana.toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)
            );
            expect(dtCustom.toLocaleString(DateTime.TIME_WITH_LONG_OFFSET)).toBe(
              dtIana.toLocaleString(DateTime.TIME_WITH_LONG_OFFSET)
            );
            expect(timeZoneNamePart(dtCustom, DateTime.DATETIME_FULL)).toBe(dtIana.offsetNameShort);
            expect(timeZoneNamePart(dtCustom, DateTime.DATETIME_HUGE)).toBe(dtIana.offsetNameLong);
            expect(dtCustom.toFormat("fff")).toBe(dtIana.toFormat("fff"));
            expect(dtCustom.toFormat("ffff")).toBe(dtIana.toFormat("ffff"));
            expect(dtCustom.toFormat("ttt")).toBe(dtIana.toFormat("ttt"));
            expect(dtCustom.toFormat("tttt")).toBe(dtIana.toFormat("tttt"));
            expect(dtCustom.toFormat("TTT")).toBe(dtIana.toFormat("TTT"));
            expect(dtCustom.toFormat("TTTT")).toBe(dtIana.toFormat("TTTT"));
            expect(dtCustom.toFormat("ZZZZ")).toBe(dtIana.offsetNameShort);
            expect(dtCustom.toFormat("ZZZZZ")).toBe(dtIana.offsetNameLong);

            if (expectShort) {
              expect(timeZoneNamePart(dtCustom, DateTime.DATETIME_FULL)).toBe(expectShort);
            }
            if (expectLong) {
              expect(timeZoneNamePart(dtCustom, DateTime.DATETIME_HUGE)).toBe(expectLong);
            }

            expect(wrapped.offsetNameCalls.length).toBeGreaterThan(0);
            for (const call of wrapped.offsetNameCalls) {
              expect(call.ts).toBe(ts);
            }
          }
        });
      });

      test("matches IANAZone across Southern Hemisphere DST transitions (Sydney, Lord Howe, Santiago, Auckland, Chatham)", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            // Australia/Sydney: fall-back 2024-04-06T16:00Z (+11 -> +10), spring 2024-10-05T16:00Z (+10 -> +11)
            { zone: "Australia/Sydney", ts: Date.UTC(2024, 3, 6, 6, 0, 0) },
            { zone: "Australia/Sydney", ts: Date.UTC(2024, 9, 5, 7, 0, 0) },
            // Australia/Lord_Howe (30-min DST): fall-back 2024-04-06T15:00Z (+11 -> +10:30), spring 2024-10-05T15:30Z (+10:30 -> +11)
            { zone: "Australia/Lord_Howe", ts: Date.UTC(2024, 3, 6, 5, 0, 0) },
            { zone: "Australia/Lord_Howe", ts: Date.UTC(2024, 9, 5, 6, 0, 0) },
            // America/Santiago (Southern Hemisphere negative offset): fall-back 2024-04-07T03:00Z (-3 -> -4), spring 2024-09-08T04:00Z (-4 -> -3)
            { zone: "America/Santiago", ts: Date.UTC(2024, 3, 7, 4, 30, 0) },
            { zone: "America/Santiago", ts: Date.UTC(2024, 8, 8, 5, 30, 0) },
            // Pacific/Auckland: fall-back 2024-04-06T14:00Z (+13 -> +12), spring 2024-09-28T14:00Z (+12 -> +13)
            { zone: "Pacific/Auckland", ts: Date.UTC(2024, 3, 6, 2, 0, 0) },
            { zone: "Pacific/Auckland", ts: Date.UTC(2024, 8, 28, 3, 0, 0) },
            // Pacific/Chatham (45-min offset): fall-back 2024-04-06T14:00Z (+13:45 -> +12:45), spring 2024-09-28T14:00Z (+12:45 -> +13:45)
            { zone: "Pacific/Chatham", ts: Date.UTC(2024, 3, 6, 1, 0, 0) },
            { zone: "Pacific/Chatham", ts: Date.UTC(2024, 8, 28, 2, 0, 0) },
          ];

          for (const { zone, ts } of cases) {
            const wrapped = new WrappedIANAZone(zone);
            const dtCustom = DateTime.fromMillis(ts, { zone: wrapped, locale: "en-US" });
            const dtIana = DateTime.fromMillis(ts, { zone, locale: "en-US" });

            // Confirm the shifted timestamp really would cross the transition in this zone
            const shiftedTs = ts + dtIana.offset * 60000;
            expect(dtIana.zone.offsetName(shiftedTs, { format: "long", locale: "en-US" })).not.toBe(
              dtIana.offsetNameLong
            );

            expect(dtCustom.toLocaleString(DateTime.DATETIME_FULL)).toBe(
              dtIana.toLocaleString(DateTime.DATETIME_FULL)
            );
            expect(dtCustom.toLocaleString(DateTime.DATETIME_HUGE)).toBe(
              dtIana.toLocaleString(DateTime.DATETIME_HUGE)
            );
            expect(timeZoneNamePart(dtCustom, DateTime.DATETIME_FULL)).toBe(dtIana.offsetNameShort);
            expect(timeZoneNamePart(dtCustom, DateTime.DATETIME_HUGE)).toBe(dtIana.offsetNameLong);
            expect(dtCustom.toFormat("fff")).toBe(dtIana.toFormat("fff"));
            expect(dtCustom.toFormat("ffff")).toBe(dtIana.toFormat("ffff"));
            expect(dtCustom.toFormat("ZZZZ")).toBe(dtIana.offsetNameShort);
            expect(dtCustom.toFormat("ZZZZZ")).toBe(dtIana.offsetNameLong);

            for (const call of wrapped.offsetNameCalls) {
              expect(call.ts).toBe(ts);
            }
          }
        });
      });

      test("handles large UTC+14 / UTC-11 offsets and historical zone name changes (Kiritimati, Apia, Niue, Kolkata, Moscow, Scoresbysund, Casablanca)", () => {
        withFrozenSettings(nowTs, () => {
          const historicalCases = [
            // Pacific/Kiritimati historical offset change 1979-10-01T10:40Z (-10:40 -> -10:00)
            { zone: "Pacific/Kiritimati", ts: Date.UTC(1979, 9, 1, 12, 0, 0), format: "short" },
            // Pacific/Apia UTC+14 DST fall-back 2015-04-04T14:00Z (+14 -> +13)
            { zone: "Pacific/Apia", ts: Date.UTC(2015, 3, 4, 2, 0, 0), format: "long" },
            // Pacific/Niue UTC-11 historical transitions (1964-07-01T11:20Z and 1970-01-01T00:00Z)
            { zone: "Pacific/Niue", ts: Date.UTC(1964, 6, 1, 15, 0, 0), format: "short" },
            { zone: "Pacific/Niue", ts: Date.UTC(1970, 0, 1, 5, 0, 0), format: "long" },
            // Asia/Kolkata wartime DST (1942-08-31T18:30Z +5:30 -> +6:30, 1945-10-14T17:30Z +6:30 -> +5:30)
            { zone: "Asia/Kolkata", ts: Date.UTC(1942, 7, 31, 15, 0, 0), format: "short" },
            { zone: "Asia/Kolkata", ts: Date.UTC(1945, 9, 14, 14, 0, 0), format: "short" },
            // Europe/Moscow DST & permanent offset transitions (2010-03-27, 2010-10-30, 2014-10-25)
            { zone: "Europe/Moscow", ts: Date.UTC(2010, 2, 27, 21, 0, 0), format: "long" },
            { zone: "Europe/Moscow", ts: Date.UTC(2010, 9, 30, 21, 0, 0), format: "long" },
            { zone: "Europe/Moscow", ts: Date.UTC(2014, 9, 25, 20, 0, 0), format: "short" },
            // America/Scoresbysund 2024-03-31T01:00Z: offset stays -60, ONLY zone name changes!
            { zone: "America/Scoresbysund", ts: Date.UTC(2024, 2, 31, 1, 30, 0), format: "long" },
            // Africa/Casablanca Ramadan transition 2024-03-10T02:00Z (+60 -> 0)
            { zone: "Africa/Casablanca", ts: Date.UTC(2024, 2, 10, 1, 30, 0), format: "short" },
          ];

          for (const { zone, ts, format } of historicalCases) {
            const wrapped = new WrappedIANAZone(zone);
            const dtCustom = DateTime.fromMillis(ts, { zone: wrapped, locale: "en-US" });
            const dtIana = DateTime.fromMillis(ts, { zone, locale: "en-US" });
            const preset = format === "long" ? DateTime.DATETIME_HUGE : DateTime.DATETIME_FULL;

            expect(dtCustom.toLocaleString(preset)).toBe(dtIana.toLocaleString(preset));
            expect(timeZoneNamePart(dtCustom, preset)).toBe(
              format === "long" ? dtIana.offsetNameLong : dtIana.offsetNameShort
            );
            expect(dtCustom.toFormat(format === "long" ? "ffff" : "fff")).toBe(
              dtIana.toFormat(format === "long" ? "ffff" : "fff")
            );
            for (const call of wrapped.offsetNameCalls) {
              expect(call.ts).toBe(ts);
            }
          }

          // Modern Pacific/Kiritimati (UTC+14, +840m) and Pacific/Niue (UTC-11, -660m) exact ts check
          const modernTs = Date.UTC(2024, 5, 15, 12, 0, 0);
          for (const [zone, expectedOffset] of [
            ["Pacific/Kiritimati", 840],
            ["Pacific/Niue", -660],
          ]) {
            const wrapped = new WrappedIANAZone(zone);
            const dt = DateTime.fromMillis(modernTs, { zone: wrapped, locale: "en-US" });
            expect(dt.offset).toBe(expectedOffset);
            dt.toLocaleString(DateTime.DATETIME_FULL);
            dt.toLocaleString(DateTime.DATETIME_HUGE);
            expect(wrapped.offsetNameCalls.length).toBe(2);
            expect(wrapped.offsetNameCalls[0].ts).toBe(modernTs);
            expect(wrapped.offsetNameCalls[1].ts).toBe(modernTs);
          }

          // Synthetic UTC+14 and UTC-11 zones with zone-name transitions across their 14h/11h shift windows
          const kiritimatiTransition = Date.UTC(2024, 6, 1, 0, 0, 0);
          const customPlus14 = new SyntheticTransitionZone(
            "Custom/Plus14",
            kiritimatiTransition,
            { offset: 840, short: "K14A", long: "Kiritimati Phase A" },
            { offset: 840, short: "K14B", long: "Kiritimati Phase B" }
          );
          const dtPlus14 = DateTime.fromMillis(kiritimatiTransition - 10 * 3600 * 1000, {
            zone: customPlus14,
            locale: "en-US",
          });
          expect(timeZoneNamePart(dtPlus14, DateTime.DATETIME_FULL)).toBe("K14A");
          expect(timeZoneNamePart(dtPlus14, DateTime.DATETIME_HUGE)).toBe("Kiritimati Phase A");
          expect(dtPlus14.toFormat("ffff")).toContain("Kiritimati Phase A");
          expect(customPlus14.offsetNameCalls.every((c) => c.ts === dtPlus14.ts)).toBe(true);

          const niueTransition = Date.UTC(2024, 6, 1, 0, 0, 0);
          const customMinus11 = new SyntheticTransitionZone(
            "Custom/Minus11",
            niueTransition,
            { offset: -660, short: "N11A", long: "Niue Phase A" },
            { offset: -660, short: "N11B", long: "Niue Phase B" }
          );
          const dtMinus11 = DateTime.fromMillis(niueTransition + 8 * 3600 * 1000, {
            zone: customMinus11,
            locale: "en-US",
          });
          expect(timeZoneNamePart(dtMinus11, DateTime.DATETIME_FULL)).toBe("N11B");
          expect(timeZoneNamePart(dtMinus11, DateTime.DATETIME_HUGE)).toBe("Niue Phase B");
          expect(dtMinus11.toFormat("ffff")).toContain("Niue Phase B");
          expect(customMinus11.offsetNameCalls.every((c) => c.ts === dtMinus11.ts)).toBe(true);
        });
      });

      test("passes unshifted epoch ts to FixedOffsetZone fallback paths (half-hour, 45-min, out-of-range, UTC) and custom FixedOffsetZone subclasses", () => {
        withFrozenSettings(nowTs, () => {
          const ts = Date.UTC(2024, 5, 15, 12, 0, 0);
          const fallbackOffsets = [0, 270, 330, -210, 765, 900, -780];

          const spy = jest.spyOn(FixedOffsetZone.prototype, "offsetName");
          try {
            for (const offset of fallbackOffsets) {
              spy.mockClear();
              const zone = FixedOffsetZone.instance(offset);
              const dt = DateTime.fromMillis(ts, { zone, locale: "en-US" });

              expect(timeZoneNamePart(dt, DateTime.DATETIME_FULL)).toBe(zone.name);
              expect(timeZoneNamePart(dt, DateTime.DATETIME_HUGE)).toBe(zone.name);
              expect(dt.toFormat("fff")).toContain(zone.name);
              expect(spy).toHaveBeenCalledTimes(3);
              for (const call of spy.mock.calls) {
                expect(call[0]).toBe(ts);
              }
            }
          } finally {
            spy.mockRestore();
          }

          // Custom FixedOffsetZone subclass with a historical name change on an unsupported offset (+5:30)
          const cutover = Date.UTC(2024, 5, 15, 15, 0, 0);
          const subZone = new RecordingFixedOffsetZone(330, cutover, "OLD+5:30", "NEW+5:30");
          const dtBeforeCutover = DateTime.fromMillis(Date.UTC(2024, 5, 15, 12, 0, 0), {
            zone: subZone,
            locale: "en-US",
          });
          expect(timeZoneNamePart(dtBeforeCutover, DateTime.DATETIME_FULL)).toBe("OLD+5:30");
          expect(dtBeforeCutover.toLocaleString(DateTime.DATETIME_FULL)).toContain("OLD+5:30");
          expect(dtBeforeCutover.toFormat("fff")).toContain("OLD+5:30");
          expect(subZone.offsetNameCalls.every((c) => c.ts === dtBeforeCutover.ts)).toBe(true);
        });
      });

      test("preserves epoch ts=0, zero-offset custom zones, timeStyle full/long, locale overrides, and explicit opts.timeZone", () => {
        withFrozenSettings(nowTs, () => {
          // 1. Falsy epoch ts === 0 with non-zero offset custom zone
          const epochZone = new SyntheticTransitionZone(
            "Custom/Epoch",
            0,
            { offset: -300, short: "PRE", long: "Pre-Epoch Time" },
            { offset: -300, short: "POST", long: "Post-Epoch Time" }
          );
          const dtEpoch = DateTime.fromMillis(0, { zone: epochZone, locale: "en-US" });
          expect(timeZoneNamePart(dtEpoch, DateTime.DATETIME_FULL)).toBe("POST");
          expect(timeZoneNamePart(dtEpoch, DateTime.DATETIME_HUGE)).toBe("Post-Epoch Time");
          expect(epochZone.offsetNameCalls.every((c) => c.ts === 0)).toBe(true);

          // 2. Zero-offset custom zone (dt.offset === 0)
          const zeroCustom = new SyntheticTransitionZone(
            "Custom/Zero",
            Date.UTC(2024, 5, 1),
            { offset: 0, short: "Z0A", long: "Zero Zone A" },
            { offset: 0, short: "Z0B", long: "Zero Zone B" }
          );
          const dtZero = DateTime.fromMillis(Date.UTC(2024, 5, 15, 10, 0, 0), {
            zone: zeroCustom,
            locale: "en-US",
          });
          expect(timeZoneNamePart(dtZero, DateTime.DATETIME_FULL)).toBe("Z0B");
          expect(dtZero.toLocaleString(DateTime.DATETIME_HUGE)).toContain("Zero Zone B");
          expect(zeroCustom.offsetNameCalls.every((c) => c.ts === dtZero.ts)).toBe(true);

          // 3. timeStyle "full" and "long" + locale override match IANAZone
          const nySpringTs = Date.UTC(2024, 2, 10, 7, 30, 0);
          const wrappedNY = new WrappedIANAZone("America/New_York");
          const dtCustom = DateTime.fromMillis(nySpringTs, { zone: wrappedNY, locale: "en-US" });
          const dtIana = DateTime.fromMillis(nySpringTs, {
            zone: "America/New_York",
            locale: "en-US",
          });

          expect(dtCustom.toLocaleString({ timeStyle: "full" })).toBe(
            dtIana.toLocaleString({ timeStyle: "full" })
          );
          expect(dtCustom.toLocaleString({ timeStyle: "long" })).toBe(
            dtIana.toLocaleString({ timeStyle: "long" })
          );
          expect(dtCustom.toLocaleString(DateTime.DATETIME_HUGE, { locale: "fr-FR" })).toBe(
            dtIana.toLocaleString(DateTime.DATETIME_HUGE, { locale: "fr-FR" })
          );
          expect(timeZoneNamePart(dtCustom, { ...DateTime.DATETIME_HUGE, locale: "fr-FR" })).toBe(
            timeZoneNamePart(dtIana, { ...DateTime.DATETIME_HUGE, locale: "fr-FR" })
          );
          expect(dtCustom.toFormat("ffff", { locale: "fr-FR" })).toBe(
            dtIana.toFormat("ffff", { locale: "fr-FR" })
          );
          expect(wrappedNY.offsetNameCalls.every((c) => c.ts === nySpringTs)).toBe(true);

          // 4. Explicit opts.timeZone bypasses originalZone substitution and stays accurate
          const callsBefore = wrappedNY.offsetNameCalls.length;
          expect(
            dtCustom.toLocaleString({
              ...DateTime.DATETIME_FULL,
              timeZone: "America/Los_Angeles",
            })
          ).toBe(
            dtIana.toLocaleString({
              ...DateTime.DATETIME_FULL,
              timeZone: "America/Los_Angeles",
            })
          );
          expect(wrappedNY.offsetNameCalls.length).toBe(callsBefore);
        });
      });
    });
  }
});
