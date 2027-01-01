import { expect, it } from "vitest";
import { MerchantMemory } from "./merchant-memory";

const row = (
  merchant: string | null,
  amount = "-10.00",
  description = "",
  counterparty: string | null = null,
) => ({
  amount,
  description,
  counterparty,
  enrichment: {
    merchant_name: merchant,
    category: null,
    brand_domain: null,
    confidence: null,
    source: null,
  },
});

it("reuses the user's own choice for a shop, and nothing Gemini only guessed", () => {
  const memory = new MerchantMemory();
  memory.add(row("The Lighterman"), "pubs", true);
  memory.add(row("Medusa"), "eating-out", false);
  memory.add(row("Medusa"), "eating-out", false);
  // Names are matched whatever their case and spacing.
  expect(memory.settled(row(" the  LIGHTERMAN "))).toBe("pubs");
  expect(memory.settled(row("Medusa"))).toBeNull();
  expect(memory.settled(row("Somewhere New"))).toBeNull();
});

it("treats one correction against a settled history as an exception until it is repeated", () => {
  const memory = new MerchantMemory();
  memory.add(row("Roka"), "eating-out", false);
  memory.add(row("Roka"), "eating-out", false);
  memory.add(row("Roka"), "pubs", true);
  expect(memory.settled(row("Roka"))).toBeNull();
  // The user's choice is still what a new answer is checked against.
  expect(memory.usual(row("Roka"))).toBe("pubs");
  memory.add(row("Roka"), "pubs", true);
  expect(memory.settled(row("Roka"))).toBe("pubs");
});

it("asks again once the user's own choices for a merchant disagree", () => {
  const memory = new MerchantMemory();
  memory.add(row("Amazon"), "shopping", true);
  memory.add(row("Amazon"), "shopping", true);
  memory.add(row("Amazon"), "subscriptions", true);
  expect(memory.settled(row("Amazon"))).toBeNull();
  expect(memory.usual(row("Amazon"))).toBe("shopping");
  expect(memory.history(row("Amazon"))).toEqual({
    same: [
      { categoryId: "shopping", count: 2, byUser: true },
      { categoryId: "subscriptions", count: 1, byUser: true },
    ],
    payments: [],
  });
  memory.add(row("Amazon"), "subscriptions", true);
  // A tie is no habit at all.
  expect(memory.usual(row("Amazon"))).toBeNull();
});

it("needs a person to be paid for the same thing twice before assuming the third", () => {
  const memory = new MerchantMemory();
  const friend = (amount = "-41.95") => row(null, amount, "Rahul Basi", "Rahul Basi");
  memory.add(friend(), "eating-out", true);
  expect(memory.settled(friend())).toBeNull();
  memory.add(friend(), "eating-out", true);
  expect(memory.settled(friend())).toBe("eating-out");
});

it("keeps money in and money out apart, and shows a refund where the payments go", () => {
  const memory = new MerchantMemory();
  memory.add(row("Insite Energy"), "bills", true);
  memory.add(row("Insite Energy"), "bills", false);
  const refund = row("Insite Energy", "60.00");
  expect(memory.settled(refund)).toBeNull();
  expect(memory.usual(refund)).toBeNull();
  expect(memory.history(refund)).toEqual({
    same: [],
    payments: [
      { categoryId: "bills", count: 1, byUser: true },
      { categoryId: "bills", count: 1, byUser: false },
    ],
  });
  // A payment is not shown what refunds were filed under.
  memory.add(refund, "income", false);
  expect(memory.history(row("Insite Energy"))!.payments).toEqual([]);
  expect(memory.history(row("Nowhere"))).toBeUndefined();
});

it("remembers a transaction with no merchant by its description", () => {
  const memory = new MerchantMemory();
  memory.add(row(null, "-9.00", "Perks"), "subscriptions", true);
  memory.add(row(null, "-9.00", "Perks"), "subscriptions", true);
  expect(memory.settled(row(null, "-9.00", "perks"))).toBe("subscriptions");
  expect(memory.settled(row(null, "-9.00", "Something else"))).toBeNull();
  expect(memory.settled(row(null, "-9.00", ""))).toBeNull();
  expect(memory.settled(row("Perks", "0.00"))).toBeNull();
});

it("counts a habit from automatic answers only once they agree more than once", () => {
  const memory = new MerchantMemory();
  memory.add(row("Pret"), "eating-out", false);
  expect(memory.usual(row("Pret"))).toBeNull();
  memory.add(row("Pret"), "eating-out", false);
  expect(memory.usual(row("Pret"))).toBe("eating-out");
});

it("flags a first, large payment to a merchant and nothing smaller or familiar", () => {
  const memory = new MerchantMemory();
  memory.add(row("Tesco"), "groceries", false);
  // The payment being looked at is itself among those seen.
  memory.see(row("World Duty Free", "-180.39"));
  expect(memory.fresh(row("World Duty Free", "-180.39"))).toBe(true);
  expect(memory.fresh(row("World Duty Free", "-49.99"))).toBe(false);
  expect(memory.fresh(row("Tesco", "-180.39"))).toBe(false);
  expect(memory.fresh(row("Employer", "2500.00"))).toBe(false);
  expect(memory.fresh(row(null, "-180.39", ""))).toBe(false);
  // Seen before, even with nothing settled about it: a recategorise does not make it new.
  memory.see(row("World Duty Free", "-20.00"));
  expect(memory.fresh(row("World Duty Free", "-180.39"))).toBe(false);
});
