/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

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

describe("DateTime.fromISO with offset and [IANA] extended zone", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("disambiguates both halves of Europe/Berlin DST fall-back fold (setZone: true & false)", () => {
        withFrozenNow(nowTs, () => {
          const earlierIso = "2023-10-29T02:30:00+02:00[Europe/Berlin]";
          const laterIso = "2023-10-29T02:30:00+01:00[Europe/Berlin]";

          const earlierSetZone = DateTime.fromISO(earlierIso, { setZone: true });
          const laterSetZone = DateTime.fromISO(laterIso, { setZone: true });

          expect(earlierSetZone.isValid).toBe(true);
          expect(laterSetZone.isValid).toBe(true);
          expect(earlierSetZone.zoneName).toBe("Europe/Berlin");
          expect(laterSetZone.zoneName).toBe("Europe/Berlin");
          expect(earlierSetZone.offset).toBe(120);
          expect(laterSetZone.offset).toBe(60);
          expect(earlierSetZone.toMillis()).toBe(Date.UTC(2023, 9, 29, 0, 30, 0));
          expect(laterSetZone.toMillis()).toBe(Date.UTC(2023, 9, 29, 1, 30, 0));
          expect(laterSetZone.toMillis() - earlierSetZone.toMillis()).toBe(3600_000);
          expect(earlierSetZone.toISO({ extendedZone: true })).toBe(
            "2023-10-29T02:30:00.000+02:00[Europe/Berlin]"
          );
          expect(laterSetZone.toISO({ extendedZone: true })).toBe(
            "2023-10-29T02:30:00.000+01:00[Europe/Berlin]"
          );

          // setZone: false keeps exact instant while converting into requested zone
          const earlierConverted = DateTime.fromISO(earlierIso, { zone: "utc", setZone: false });
          const laterConverted = DateTime.fromISO(laterIso, { zone: "utc", setZone: false });
          expect(earlierConverted.zoneName).toBe("UTC");
          expect(laterConverted.zoneName).toBe("UTC");
          expect(earlierConverted.toMillis()).toBe(earlierSetZone.toMillis());
          expect(laterConverted.toMillis()).toBe(laterSetZone.toMillis());
          expect(earlierConverted.hour).toBe(0);
          expect(laterConverted.hour).toBe(1);
        });
      });

      test("losslessly round-trips DateTime#toISO({ extendedZone: true }) across both sides of America/New_York fold", () => {
        withFrozenNow(nowTs, () => {
          const earlierOrig = DateTime.fromMillis(Date.UTC(2020, 10, 1, 5, 30, 0), {
            zone: "America/New_York",
          });
          const laterOrig = DateTime.fromMillis(Date.UTC(2020, 10, 1, 6, 30, 0), {
            zone: "America/New_York",
          });

          const earlierIso = earlierOrig.toISO({ extendedZone: true });
          const laterIso = laterOrig.toISO({ extendedZone: true });
          expect(earlierIso).toBe("2020-11-01T01:30:00.000-04:00[America/New_York]");
          expect(laterIso).toBe("2020-11-01T01:30:00.000-05:00[America/New_York]");

          const earlierParsed = DateTime.fromISO(earlierIso, { setZone: true });
          const laterParsed = DateTime.fromISO(laterIso, { setZone: true });

          expect(earlierParsed.toMillis()).toBe(earlierOrig.toMillis());
          expect(earlierParsed.offset).toBe(-240);
          expect(earlierParsed.toISO({ extendedZone: true })).toBe(earlierIso);

          expect(laterParsed.toMillis()).toBe(laterOrig.toMillis());
          expect(laterParsed.offset).toBe(-300);
          expect(laterParsed.toISO({ extendedZone: true })).toBe(laterIso);
        });
      });

      test("preserves UTC instant for Z[IANA] and lowercase z[IANA] per RFC 9557", () => {
        withFrozenNow(nowTs, () => {
          const expectedMs = Date.UTC(2020, 2, 8, 7, 0, 0);

          for (const input of [
            "2020-03-08T07:00:00.000Z[America/New_York]",
            "2020-03-08T07:00:00.000z[America/New_York]",
          ]) {
            const inIana = DateTime.fromISO(input, { setZone: true });
            expect(inIana.isValid).toBe(true);
            expect(inIana.toMillis()).toBe(expectedMs);
            expect(inIana.zoneName).toBe("America/New_York");
            expect(inIana.offset).toBe(-240);
            expect(inIana.hour).toBe(3);
            expect(inIana.toISO({ extendedZone: true })).toBe(
              "2020-03-08T03:00:00.000-04:00[America/New_York]"
            );

            const inTokyo = DateTime.fromISO(input, { zone: "Asia/Tokyo", setZone: false });
            expect(inTokyo.isValid).toBe(true);
            expect(inTokyo.toMillis()).toBe(expectedMs);
            expect(inTokyo.zoneName).toBe("Asia/Tokyo");
            expect(inTokyo.offset).toBe(540);
            expect(inTokyo.hour).toBe(16);
            expect(inTokyo.toISO({ extendedZone: true })).toBe(
              "2020-03-08T16:00:00.000+09:00[Asia/Tokyo]"
            );
          }
        });
      });

      test("rejects invalid [IANA] zone when combined with Z regardless of setZone", () => {
        withFrozenNow(nowTs, () => {
          const withSetZone = DateTime.fromISO("2020-03-08T07:00:00Z[Invalid/Zone]", {
            setZone: true,
          });
          const withoutSetZone = DateTime.fromISO("2020-03-08T07:00:00Z[Invalid/Zone]", {
            setZone: false,
            zone: "utc",
          });

          expect(withSetZone.isValid).toBe(false);
          expect(withSetZone.invalidReason).toBe("unsupported zone");
          expect(withoutSetZone.isValid).toBe(false);
          expect(withoutSetZone.invalidReason).toBe("unsupported zone");
        });
      });

      test("preserves prefer-wall-clock semantics for numeric +00:00/-00:00 and conflicting offset with [IANA]", () => {
        withFrozenNow(nowTs, () => {
          const plusZero = DateTime.fromISO("2023-05-15T10:23:54+00:00[Europe/Berlin]", {
            setZone: true,
          });
          const minusZero = DateTime.fromISO("2023-05-15T10:23:54-00:00[Europe/Berlin]", {
            setZone: true,
          });
          const conflictingParis = DateTime.fromISO("2023-05-15T10:23:54+01:00[Europe/Paris]", {
            setZone: true,
          });

          expect(plusZero.isValid).toBe(true);
          expect(plusZero.toISO({ extendedZone: true })).toBe(
            "2023-05-15T10:23:54.000+02:00[Europe/Berlin]"
          );

          expect(minusZero.isValid).toBe(true);
          expect(minusZero.toISO({ extendedZone: true })).toBe(
            "2023-05-15T10:23:54.000+02:00[Europe/Berlin]"
          );

          expect(conflictingParis.isValid).toBe(true);
          expect(conflictingParis.toISO({ extendedZone: true })).toBe(
            "2023-05-15T10:23:54.000+02:00[Europe/Paris]"
          );
        });
      });

      test("does not leak -0 into offset for -00:00 while preserving -00:30 negative sign", () => {
        withFrozenNow(nowTs, () => {
          const fixedMinusZero = DateTime.fromISO("2016-05-25T09:08:34.123-00:00", {
            setZone: true,
          });
          expect(fixedMinusZero.isValid).toBe(true);
          expect(fixedMinusZero.offset).toBe(0);
          expect(Object.is(fixedMinusZero.offset, 0)).toBe(true);

          const londonFoldMinusZero = DateTime.fromISO("2024-10-27T01:30:00-00:00[Europe/London]", {
            setZone: true,
          });
          expect(londonFoldMinusZero.isValid).toBe(true);
          expect(londonFoldMinusZero.zoneName).toBe("Europe/London");
          expect(londonFoldMinusZero.offset).toBe(0);
          expect(Object.is(londonFoldMinusZero.offset, 0)).toBe(true);
          expect(londonFoldMinusZero.toMillis()).toBe(Date.UTC(2024, 9, 27, 1, 30, 0));

          const fixedMinusHalfHour = DateTime.fromISO("2016-05-25T09:08:34.123-00:30", {
            setZone: true,
          });
          expect(fixedMinusHalfHour.isValid).toBe(true);
          expect(fixedMinusHalfHour.offset).toBe(-30);
          expect(fixedMinusHalfHour.zoneName).toBe("UTC-0:30");

          const londonConflictingMinusHalfHour = DateTime.fromISO(
            "2024-10-27T01:30:00-00:30[Europe/London]",
            { setZone: true }
          );
          expect(londonConflictingMinusHalfHour.isValid).toBe(true);
          expect(londonConflictingMinusHalfHour.zoneName).toBe("Europe/London");
          expect(londonConflictingMinusHalfHour.hour).toBe(1);
          expect(londonConflictingMinusHalfHour.minute).toBe(30);
          expect(londonConflictingMinusHalfHour.offset).toBe(
            londonConflictingMinusHalfHour.zone.offset(londonConflictingMinusHalfHour.toMillis())
          );
          expect(Object.is(londonConflictingMinusHalfHour.offset, -0)).toBe(false);
        });
      });

      test("rejects invalid calendar date combined with Z[IANA]", () => {
        withFrozenNow(nowTs, () => {
          const dt = DateTime.fromISO("2020-02-30T12:00:00Z[America/New_York]", { setZone: true });
          expect(dt.isValid).toBe(false);
        });
      });
    });
  }

  test("resolves bare time with offset+[IANA] using target IANA local date across UTC midnight", () => {
    // 2023-11-20T23:30:00Z is already 2023-11-21T00:30:00+01:00 in Europe/Paris
    withFrozenNow(Date.UTC(2023, 10, 20, 23, 30, 0), () => {
      const dt = DateTime.fromISO("10:23:54-05:00[Europe/Paris]", { setZone: true });
      expect(dt.isValid).toBe(true);
      expect(dt.zoneName).toBe("Europe/Paris");
      expect(dt.year).toBe(2023);
      expect(dt.month).toBe(11);
      expect(dt.day).toBe(21);
      expect(dt.hour).toBe(10);
      expect(dt.minute).toBe(23);
      expect(dt.second).toBe(54);
      expect(dt.offset).toBe(60);
    });
  });

  test("Interval.fromISO respects offset+[CET] fold endpoints and Z[CET] endpoints", () => {
    withFrozenNow(NOW_SAMPLES.winter, () => {
      const foldIv = Interval.fromISO(
        "2023-10-29T02:30:00+02:00[CET]/2023-10-29T02:30:00+01:00[CET]",
        { setZone: true }
      );
      expect(foldIv.isValid).toBe(true);
      expect(foldIv.length("hours")).toBe(1);
      expect(foldIv.start.offset).toBe(120);
      expect(foldIv.end.offset).toBe(60);

      const utcAnnotIv = Interval.fromISO("2023-10-29T00:30:00Z[CET]/2023-10-29T01:30:00Z[CET]", {
        setZone: true,
      });
      expect(utcAnnotIv.isValid).toBe(true);
      expect(utcAnnotIv.length("hours")).toBe(1);
      expect(utcAnnotIv.start.toISO({ extendedZone: true })).toBe(
        "2023-10-29T02:30:00.000+02:00[CET]"
      );
      expect(utcAnnotIv.end.toISO({ extendedZone: true })).toBe(
        "2023-10-29T02:30:00.000+01:00[CET]"
      );
    });
  });
});
