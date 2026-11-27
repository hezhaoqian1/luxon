"use strict";

// Replicates Linux CI's `LANG=en_US.utf8` on Windows where Node/ICU ignores LANG/LC_ALL.
// Only substitutes "en-US" when Intl constructors are invoked with omitted/undefined locale;
// explicit locale arguments pass through unmodified.
for (const name of [
  "DateTimeFormat",
  "NumberFormat",
  "RelativeTimeFormat",
  "ListFormat",
  "Collator",
  "PluralRules",
]) {
  const Orig = Intl[name];
  if (typeof Orig !== "function") continue;
  Intl[name] = new Proxy(Orig, {
    construct(target, args, newTarget) {
      const effectiveArgs =
        args.length === 0 || args[0] === undefined ? ["en-US", ...args.slice(1)] : args;
      return Reflect.construct(target, effectiveArgs, newTarget);
    },
    apply(target, thisArg, args) {
      const effectiveArgs =
        args.length === 0 || args[0] === undefined ? ["en-US", ...args.slice(1)] : args;
      return Reflect.apply(target, thisArg, effectiveArgs);
    },
  });
}
