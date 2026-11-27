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

function assertContiguousPartition(iv, chunks) {
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks[0].start.toMillis()).toBe(iv.start.toMillis());
  expect(chunks[chunks.length - 1].end.toMillis()).toBe(iv.end.toMillis());
  for (let i = 0; i < chunks.length; i++) {
    expect(chunks[i].isValid).toBe(true);
    expect(chunks[i].isEmpty()).toBe(false);
    if (i > 0) {
      expect(chunks[i - 1].end.toMillis()).toBe(chunks[i].start.toMillis());
    }
  }
}

describe("Interval partitioning hardening (splitBy 24h dateline skips, splitAt deduplication, divideEqually)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval#splitBy({ days: 1 }) seamlessly partitions across 24h dateline-skip days", () => {
        withFrozenNow(nowTs, () => {
          const datelineCases = [
            {
              zone: "Pacific/Apia",
              start: "2011-12-28T12:00:00-10:00",
              end: "2012-01-02T12:00:00+14:00",
              expectedStartDates: ["2011-12-28", "2011-12-29", "2011-12-31", "2012-01-01"],
            },
            {
              zone: "Pacific/Kiritimati",
              start: "1994-12-29T12:00:00-10:00",
              end: "1995-01-03T12:00:00+14:00",
              expectedStartDates: ["1994-12-29", "1994-12-30", "1995-01-01", "1995-01-02"],
            },
            {
              zone: "Pacific/Kwajalein",
              start: "1993-08-18T12:00:00-12:00",
              end: "1993-08-23T12:00:00+12:00",
              expectedStartDates: ["1993-08-18", "1993-08-19", "1993-08-20", "1993-08-22"],
            },
          ];

          for (const tc of datelineCases) {
            const iv = Interval.fromDateTimes(
              DateTime.fromISO(tc.start, { zone: tc.zone }),
              DateTime.fromISO(tc.end, { zone: tc.zone })
            );
            const chunks = iv.splitBy({ days: 1 });
            expect(chunks.length).toBe(4);
            assertContiguousPartition(iv, chunks);
            expect(chunks.map((c) => c.start.toISODate())).toEqual(tc.expectedStartDates);
          }

          // Guardrail: genuinely backwards mixed-sign calendar duration still safely returns []
          const feb2023 = Interval.fromDateTimes(
            DateTime.utc(2023, 2, 1),
            DateTime.utc(2023, 3, 1)
          );
          expect(feb2023.splitBy({ months: 1, days: -29 })).toEqual([]);
        });
      });

      test("Interval#splitAt ignores start/end boundaries, handles empty intervals, and deduplicates identical split instants across zones", () => {
        withFrozenNow(nowTs, () => {
          const iv = Interval.fromDateTimes(
            DateTime.utc(2024, 6, 1, 8),
            DateTime.utc(2024, 6, 1, 14)
          );

          // Empty interval splitAt returns [] (consistent with half-open semantics)
          const t0 = DateTime.utc(2024, 6, 1, 8);
          const empty = Interval.fromDateTimes(t0, t0);
          expect(empty.splitAt()).toEqual([]);
          expect(empty.splitAt(t0)).toEqual([]);

          // Split at exact start or end returns single unchanged interval (no empty [s,s) chunk)
          const atStart = iv.splitAt(DateTime.utc(2024, 6, 1, 8));
          expect(atStart.length).toBe(1);
          expect(atStart[0].equals(iv)).toBe(true);

          const atEnd = iv.splitAt(DateTime.utc(2024, 6, 1, 14));
          expect(atEnd.length).toBe(1);
          expect(atEnd[0].equals(iv)).toBe(true);

          // Duplicate split point (same zone and cross-zone same instant) yields 2 non-empty chunks
          const midUtc = DateTime.utc(2024, 6, 1, 10);
          const midTokyo = midUtc.setZone("Asia/Tokyo");
          for (const pts of [
            [midUtc, midUtc],
            [midUtc, midTokyo],
            [iv.start, midTokyo, midUtc, iv.end],
          ]) {
            const chunks = iv.splitAt(...pts);
            expect(chunks.length).toBe(2);
            assertContiguousPartition(iv, chunks);
            expect(chunks[0].end.toMillis()).toBe(midUtc.toMillis());
          }

          // Unsorted points mixed with start boundary and Invalid DateTime
          const mid12 = DateTime.utc(2024, 6, 1, 12);
          const mixed = iv.splitAt(mid12, DateTime.invalid("bad"), iv.start, midUtc, mid12);
          expect(mixed.length).toBe(3);
          assertContiguousPartition(iv, mixed);
          expect(mixed.map((c) => [c.start.toMillis(), c.end.toMillis()])).toEqual([
            [iv.start.toMillis(), midUtc.toMillis()],
            [midUtc.toMillis(), mid12.toMillis()],
            [mid12.toMillis(), iv.end.toMillis()],
          ]);
        });
      });

      test("Interval#divideEqually rejects non-integer counts and anchors last chunk end exactly to interval.end", () => {
        withFrozenNow(nowTs, () => {
          const oneSec = Interval.fromDateTimes(
            DateTime.fromMillis(0, { zone: "UTC" }),
            DateTime.fromMillis(1000, { zone: "UTC" })
          );

          // Non-integer and unsafe-integer counts safely return [] without dropping tail or hanging
          for (const badN of [0.5, 1.5, 2.5, 3.9, 0, -1, NaN, Infinity, -Infinity, 1e100]) {
            expect(oneSec.divideEqually(badN)).toEqual([]);
          }

          // Nested divideEqually on fractional-ms starts (positive UTC and negative non-UTC)
          const thirds = Interval.fromDateTimes(
            DateTime.fromMillis(0, { zone: "UTC" }),
            DateTime.fromMillis(10, { zone: "UTC" })
          ).divideEqually(3);
          const nested10 = thirds[1].divideEqually(10);
          expect(nested10.length).toBe(10);
          assertContiguousPartition(thirds[1], nested10);

          const nested3 = thirds[1].divideEqually(3);
          expect(nested3.length).toBe(3);
          assertContiguousPartition(thirds[1], nested3);
          for (const part of nested3) {
            expect(part.length("milliseconds")).toBeCloseTo(10 / 9, 9);
          }

          const negThirds = Interval.fromDateTimes(
            DateTime.fromMillis(-10, { zone: "UTC+1" }),
            DateTime.fromMillis(0, { zone: "UTC+1" })
          ).divideEqually(3);
          const negNested = negThirds[1].divideEqually(3);
          expect(negNested.length).toBe(3);
          assertContiguousPartition(negThirds[1], negNested);
          for (const part of negNested) {
            expect(part.length("milliseconds")).toBeCloseTo(10 / 9, 9);
          }

          // Tail-anchoring at epoch 0 with IEEE-754 tricky divisor 49: [0, 1000) / 49
          const parts49 = oneSec.divideEqually(49);
          expect(parts49.length).toBe(49);
          assertContiguousPartition(oneSec, parts49);

          // Tiny 1ms span divided by 49 at epoch 0
          const oneMs = Interval.fromDateTimes(
            DateTime.fromMillis(0, { zone: "UTC" }),
            DateTime.fromMillis(1, { zone: "UTC" })
          );
          const tiny49 = oneMs.divideEqually(49);
          expect(tiny49.length).toBe(49);
          assertContiguousPartition(oneMs, tiny49);

          // Upstream 7-minute / 17 check with exact end coverage
          const sevenMin = Interval.after(DateTime.utc(2024, 6, 1, 12), { minutes: 7 });
          const parts17 = sevenMin.divideEqually(17);
          expect(parts17.length).toBe(17);
          assertContiguousPartition(sevenMin, parts17);
        });
      });
    });
  }
});
