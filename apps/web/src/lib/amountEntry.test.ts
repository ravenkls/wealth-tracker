import { expect, it } from "vitest";
import {
  amountValue,
  cleanAmount,
  groupDigits,
  pressKey,
  settleAmount,
  toggleSign,
} from "./amountEntry";

it("replaces an untouched amount with the first digit typed", () => {
  expect(pressKey("3879.26", "4", true)).toBe("4");
  expect(pressKey("3879.26", "back", true)).toBe("");
  expect(pressKey("3879.26", ".", true)).toBe("0.");
});

it("builds an amount key by key and stops at two decimal places", () => {
  let digits = "";
  for (const key of ["1", "2", "00", ".", "5", "0", "9"] as const)
    digits = pressKey(digits, key, false);
  expect(digits).toBe("1200.50");
  expect(pressKey("0", "7", false)).toBe("7");
  expect(pressKey("12.5", ".", false)).toBe("12.5");
  expect(pressKey("12.5", "00", false)).toBe("12.50");
  expect(pressKey("12.", "back", false)).toBe("12");
});

it("groups thousands without changing what was typed", () => {
  expect(groupDigits("")).toBe("0");
  expect(groupDigits("1234567.5")).toBe("1,234,567.5");
  expect(groupDigits("1000.")).toBe("1,000.");
});

it("flips the sign of a partly typed amount", () => {
  expect(toggleSign("812.4")).toBe("-812.4");
  expect(toggleSign("-812.4")).toBe("812.4");
  expect(toggleSign("")).toBe("-");
});

it("reads pasted and unfinished amounts", () => {
  expect(cleanAmount("−£1,234.50")).toBe("-1234.50");
  expect(amountValue("-£4,120")).toBe(-412000);
  expect(amountValue("12.")).toBe(1200);
  expect(amountValue("-")).toBeNull();
  expect(amountValue("")).toBeNull();
  expect(amountValue("1.234")).toBeNull();
});

it("settles a typed amount to two decimal places", () => {
  expect(settleAmount("-812.4")).toBe("-812.40");
  expect(settleAmount("")).toBe("0.00");
  expect(settleAmount("-")).toBe("0.00");
  expect(settleAmount("", "empty")).toBe("");
  expect(settleAmount("1.234")).toBe("1.234");
});
