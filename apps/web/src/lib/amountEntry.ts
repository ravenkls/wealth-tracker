import { parseGbp, pence } from "@wealth/domain";
import type { Pence } from "@wealth/domain";

export type AmountKey =
  | "0"
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "00"
  | "."
  | "back";

/** Removes the separators people type or paste, leaving what the money parser accepts. */
export function cleanAmount(input: string) {
  return input.replace(/[\s,£]/g, "").replace(/[−–]/g, "-");
}
export const isNegative = (amount: string) => amount.trim().startsWith("-");
export const unsigned = (amount: string) => amount.trim().replace(/^-/, "");
/** Flips the sign of an amount as typed, so it works part way through an entry. */
export function toggleSign(amount: string) {
  return isNegative(amount) ? unsigned(amount) : `-${amount.trim()}`;
}

/**
 * Applies one keypad press to the digits of an amount. A fresh amount is one the person has
 * not edited yet, so the first digit replaces it rather than adding to it.
 */
export function pressKey(digits: string, key: AmountKey, fresh: boolean) {
  if (key === "back") return fresh ? "" : digits.slice(0, -1);
  const current = fresh ? "" : digits;
  if (key === ".") return current.includes(".") ? current : `${current || "0"}.`;
  let next = current;
  for (const digit of key) {
    const [whole = "", fraction] = next.split(".");
    if (fraction !== undefined ? fraction.length >= 2 : whole.length >= 11) break;
    next = next === "0" ? digit : next + digit;
  }
  return next;
}

/** Shows a partly typed amount with thousands separators, keeping exactly what was typed. */
export function groupDigits(digits: string) {
  const [whole = "", fraction] = digits.split(".");
  const grouped = (whole || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** Reads an amount as typed. Unfinished entries such as "12." count; nothing typed does not. */
export function amountValue(amount: string): Pence | null {
  const text = cleanAmount(amount).replace(/\.$/, "");
  if (!unsigned(text)) return null;
  try {
    return parseGbp(text);
  } catch {
    return null;
  }
}

/** The stored form of a typed amount: two decimal places, or zero when left blank. */
export function settleAmount(amount: string, blank: "zero" | "empty" = "zero") {
  const value = amountValue(amount);
  if (value === null)
    return unsigned(cleanAmount(amount)) ? amount : blank === "zero" ? "0.00" : "";
  return (pence(value) / 100).toFixed(2);
}
