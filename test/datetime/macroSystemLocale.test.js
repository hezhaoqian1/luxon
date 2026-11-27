/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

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

function withSimulatedSystemLocale(sysLocale, fn) {
  const oldDefaultLocale = Settings.defaultLocale;
  const originals = {};
  const names = ["DateTimeFormat", "NumberFormat", "RelativeTimeFormat", "ListFormat"];
  try {
    for (const name of names) {
      const Orig = Intl[name];
      if (typeof Orig !== "function") continue;
      originals[name] = Orig;
      Intl[name] = new Proxy(Orig, {
        construct(target, args, newTarget) {
          const effectiveArgs =
            args.length === 0 || args[0] === undefined ? [sysLocale, ...args.slice(1)] : args;
          return Reflect.construct(target, effectiveArgs, newTarget);
        },
        apply(target, thisArg, args) {
          const effectiveArgs =
            args.length === 0 || args[0] === undefined ? [sysLocale, ...args.slice(1)] : args;
          return Reflect.apply(target, thisArg, effectiveArgs);
        },
      });
    }
    Settings.defaultLocale = null;
    Settings.resetCaches();
    fn();
  } finally {
    for (const [name, Orig] of Object.entries(originals)) {
      Intl[name] = Orig;
    }
    Settings.defaultLocale = oldDefaultLocale;
    Settings.resetCaches();
  }
}

describe("Macro token default system locale in DateTime.fromFormat", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips macro tokens under non-en-US system locale while non-macro tokens remain en-US", () => {
        withFrozenNow(nowTs, () => {
          for (const sysLoc of ["fr", "de", "es"]) {
            withSimulatedSystemLocale(sysLoc, () => {
              const orig = DateTime.utc(2024, 5, 14, 15, 30, 45);

              // Macro tokens DD, DDD, DDDD follow system default locale in both toFormat and fromFormat
              for (const tok of ["DD", "DDD", "DDDD"]) {
                const formatted = orig.toFormat(tok);
                const parsed = DateTime.fromFormat(formatted, tok, { zone: "utc" });
                expect(parsed.isValid).toBe(true);
                expect(parsed.year).toBe(2024);
                expect(parsed.month).toBe(5);
                expect(parsed.day).toBe(14);

                // fromFormatExplain().tokens must not leak extra internal properties
                const explained = DateTime.fromFormatExplain(formatted, tok);
                expect(explained.tokens.length).toBeGreaterThan(0);
                for (const t of explained.tokens) {
                  expect(Object.keys(t).sort()).toEqual(["literal", "val"]);
                }
              }

              // Date+time macro token ff also round-trips under system locale
              const formattedFF = orig.toFormat("ff");
              const parsedFF = DateTime.fromFormat(formattedFF, "ff", { zone: "utc" });
              expect(parsedFF.isValid).toBe(true);
              expect(parsedFF.year).toBe(2024);
              expect(parsedFF.month).toBe(5);
              expect(parsedFF.day).toBe(14);
              expect(parsedFF.hour).toBe(15);
              expect(parsedFF.minute).toBe(30);

              // Non-macro tokens still default to en-US regardless of system locale
              const nonMacroEn = DateTime.fromFormat("May 14, 2024", "MMM dd, yyyy", {
                zone: "utc",
              });
              expect(nonMacroEn.isValid).toBe(true);
              expect(nonMacroEn.year).toBe(2024);
              expect(nonMacroEn.month).toBe(5);
              expect(nonMacroEn.day).toBe(14);

              // Explicit opts.locale overrides system locale for macro tokens
              const explicitEn = DateTime.fromFormat("May 14, 2024", "DD", {
                locale: "en-US",
                zone: "utc",
              });
              expect(explicitEn.isValid).toBe(true);
              expect(explicitEn.year).toBe(2024);
              expect(explicitEn.month).toBe(5);
              expect(explicitEn.day).toBe(14);
            });
          }
        });
      });

      test("round-trips macro tokens when Settings.defaultLocale is set to fr, de, or es", () => {
        withFrozenNow(nowTs, () => {
          const oldDefaultLocale = Settings.defaultLocale;
          try {
            for (const defLoc of ["fr", "de", "es"]) {
              Settings.defaultLocale = defLoc;
              Settings.resetCaches();

              const orig = DateTime.utc(2024, 5, 14, 15, 30, 0);
              const formatted = orig.toFormat("DD");
              const parsed = DateTime.fromFormat(formatted, "DD", { zone: "utc" });
              expect(parsed.isValid).toBe(true);
              expect(parsed.year).toBe(2024);
              expect(parsed.month).toBe(5);
              expect(parsed.day).toBe(14);

              const explained = DateTime.fromFormatExplain(formatted, "DD");
              for (const t of explained.tokens) {
                expect(Object.keys(t).sort()).toEqual(["literal", "val"]);
              }
            }
          } finally {
            Settings.defaultLocale = oldDefaultLocale;
            Settings.resetCaches();
          }
        });
      });
    });
  }
});
