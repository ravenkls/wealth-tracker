import { expect, it } from "vitest";
import { guessInvestmentType } from "./investment-types";

it.each([
  ["Vanguard FTSE All-World", "shares"],
  ["Vanguard S&P 500 (Acc)", "shares"],
  ["Goldman Sachs", "shares"],
  ["Coinbase Global", "shares"],
  ["Vanguard Global Aggregate Bond", "bonds"],
  ["iShares UK Gilts 0-5yr", "bonds"],
  ["iShares $ Treasury Bond 1-3yr", "bonds"],
  ["iShares Physical Gold", "commodities"],
  ["WisdomTree Physical Silver", "commodities"],
  ["WisdomTree Physical Bitcoin", "crypto"],
  ["CoinShares Physical Staked Ethereum", "crypto"],
  ["Royal London Short Term Money Market", "cash"],
] as const)("reads the position %s as %s", (name, type) => {
  expect(guessInvestmentType(name, "position")).toBe(type);
});
it.each([
  ["Coinbase", "crypto"],
  ["Kraken", "crypto"],
  ["Hargreaves Lansdown S&S ISA", "shares"],
  ["Royal Mint gold", "commodities"],
] as const)("reads the account %s as %s", (name, type) => {
  expect(guessInvestmentType(name, "account")).toBe(type);
});
