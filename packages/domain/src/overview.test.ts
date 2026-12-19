import { expect, it } from "vitest";
import { includesPensions, pensionSetting, subtractsCommitted } from "./overview";

it("counts pensions until they are turned off, and round-trips the stored setting", () => {
  expect(includesPensions(null)).toBe(true);
  expect(includesPensions(undefined)).toBe(true);
  expect(pensionSetting(true)).toEqual({ netWorthAssets: ["cash", "investments", "pensions"] });
  expect(pensionSetting(false)).toEqual({ netWorthAssets: ["cash", "investments"] });
  expect(includesPensions(pensionSetting(false))).toBe(false);
  expect(includesPensions(pensionSetting(true))).toBe(true);
  // A selection saved by the old per-asset picker still reads sensibly.
  expect(includesPensions({ netWorthAssets: ["cash"] })).toBe(false);
  expect(includesPensions({ netWorthAssets: ["pensions"] })).toBe(true);
});

it("subtracts committed spending only once it is turned on", () => {
  expect(subtractsCommitted(null)).toBe(false);
  expect(subtractsCommitted(pensionSetting(true))).toBe(false);
  expect(subtractsCommitted({ subtractCommitted: true })).toBe(true);
});
