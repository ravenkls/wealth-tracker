import { expect, it } from "vitest";
import type { MonzoTransaction } from "../integrations/monzo";
import { merchantName } from "./rules";
import { monzoRow } from "./monzo-transactions";

const transaction = (patch: Partial<MonzoTransaction> = {}): MonzoTransaction => ({
  id: "tx_00008zIcpb1TB4yeIFXMzx",
  created: "2026-12-17T09:15:00.000Z",
  settled: "2026-12-18T02:00:00.000Z",
  amount: -1210,
  currency: "GBP",
  description: "GAILS BAKERY  LONDON  GBR",
  merchantName: "GAIL's Bakery",
  counterpartyName: null,
  category: "eating_out",
  scheme: "mastercard",
  potId: null,
  declined: false,
  ...patch,
});
it("stores a card payment under the merchant's name with the bank's ID as its alias", () => {
  const row = monzoRow(transaction(), new Map());
  expect(row).toMatchObject({
    id: "tx_00008zIcpb1TB4yeIFXMzx",
    upstream_transaction_id: "tx_00008zIcpb1TB4yeIFXMzx",
    booking_date: "2026-12-17",
    value_date: "2026-12-18",
    amount: "-12.10",
    currency: "GBP",
    description: "GAIL's Bakery",
    sandbox: false,
  });
  expect(merchantName(row)).toBe("GAIL's Bakery");
});
it("dates a transaction by the London day it was made on", () => {
  expect(
    monzoRow(transaction({ created: "2026-06-30T23:30:00.000Z" }), new Map()).booking_date,
  ).toBe("2026-07-01");
  expect(
    monzoRow(transaction({ created: "2026-12-31T23:30:00.000Z" }), new Map()).booking_date,
  ).toBe("2026-12-31");
});
it("describes a pot transfer by the pot's name and a bank transfer by its reference", () => {
  const pots = new Map([["pot_1", "Bills"]]);
  const transfer = { merchantName: null, description: "pot_1", potId: "pot_1", amount: 167700 };
  expect(monzoRow(transaction(transfer), pots)).toMatchObject({
    description: "Bills",
    amount: "1677.00",
    value_date: "2026-12-18",
  });
  expect(monzoRow(transaction({ ...transfer, potId: "pot_gone" }), pots).description).toBe(
    "Pot transfer",
  );
  const payment = monzoRow(
    transaction({ merchantName: null, counterpartyName: "A Friend", description: "Dinner" }),
    pots,
  );
  expect(payment.description).toBe("Dinner");
  expect(merchantName(payment)).toBe("A Friend");
});
