import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { formatGbp, pence } from "@wealth/domain";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/data";
import { merchantKey, type LedgerEntry } from "../analysis/ledgerModel";
import { patchLedger } from "../analysis/TransactionList";
import { knownMerchant, type Category, type Destination } from "./sortingModel";

// Where a payment is sent: a category, or out of spending altogether.
export type MoveTo = Destination | "out";
export interface Payments {
  readonly busy: boolean;
  // Whether a payment's merchant is known well enough to make a rule for.
  readonly canRule: (entry: LedgerEntry) => boolean;
  // Moves one payment, or with `always` every payment from its merchant, now and from now on.
  readonly move: (entry: LedgerEntry, to: MoveTo, always: boolean) => void;
  // The last move, in words, while it can still be taken back.
  readonly done: string | null;
  // Confirming a payment's category changes nothing there is to take back.
  readonly canUndo: boolean;
  readonly error: string | null;
  readonly undo: () => void;
  readonly dismiss: () => void;
}
interface Change {
  entry: LedgerEntry;
  to: MoveTo;
  always: boolean;
}
const same = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Recategorising from the budget page. A saved move shows without waiting for the transactions
 * to be read again, and can be taken back: one payment is categorised by hand, every payment
 * from a merchant by a rule.
 */
export function usePayments(categories: readonly Category[]): Payments {
  const client = useQueryClient();
  const [done, setDone] = useState<{ text: string; undo?: () => Promise<unknown> } | null>(null);
  const reload = (...keys: string[]) =>
    void Promise.all(
      ["transaction-ledger", "endute-transactions", ...keys].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const assign = (entry: LedgerEntry, categoryId: string | null, expectedVersion: number) =>
    api.categories.assign.mutate({
      accountId: entry.accountId,
      transactionId: entry.id,
      categoryId,
      expectedVersion,
    });
  const exclude = (entry: LedgerEntry, excluded: boolean) =>
    api.analysis.exclude.mutate({ accountId: entry.accountId, transactionId: entry.id, excluded });
  // What the page shows before the saved result is read back.
  const show = ({ entry, to, always }: Change) => {
    const category = to === "out" ? null : categories.find((item) => item.id === to.categoryId);
    const merchant = merchantKey(entry.merchant);
    patchLedger(
      client,
      // A rule leaves payments categorised by hand where they are.
      always
        ? (other) =>
            other.key === entry.key ||
            (other.amount < 0 &&
              merchantKey(other.merchant) === merchant &&
              (to === "out" || other.status !== "manual"))
        : entry.key,
      // A choice made by hand or by rule has been looked at, so it is no longer up for review.
      ({ review: _review, ...other }) =>
        to === "out"
          ? null
          : {
              ...other,
              categoryId: to.categoryId,
              category: category?.name ?? null,
              countsAs: category?.countsAs ?? "spending",
              ...(always && other.status !== "manual"
                ? { status: "rule" as const }
                : { status: "manual" as const, version: other.version + 1 }),
            },
    );
  };
  const change = useMutation({
    mutationFn: async ({
      entry,
      to,
      always,
    }: Change): Promise<{ text: string; undo?: () => Promise<unknown> }> => {
      const amount = formatGbp(pence(Math.abs(entry.amount)));
      if (always) {
        const rule = { merchant: entry.merchant, description: null, direction: "out" as const };
        const before = (await api.rules.list.query()).find(
          (saved) =>
            same(saved.merchant, rule.merchant) && !saved.description && saved.direction === "out",
        );
        const { id } = await api.rules.save.mutate({
          ...rule,
          action:
            to === "out" ? { type: "exclude" } : { type: "category", categoryId: to.categoryId },
        });
        // A choice made by hand outranks any rule, so this payment is moved itself as well.
        const byHand = entry.status === "manual" && to !== "out";
        if (byHand) await assign(entry, to.categoryId, entry.version);
        return {
          text:
            to === "out"
              ? `${entry.merchant} payments are now left out of your spending.`
              : `${entry.merchant} payments now go to ${to.name}.`,
          undo: async () => {
            if (before) await api.rules.save.mutate({ ...rule, action: before.action });
            else {
              const saved = (await api.rules.list.query()).find((other) => other.id === id);
              if (saved) await api.rules.delete.mutate({ id, expectedVersion: saved.version });
            }
            if (byHand) await assign(entry, entry.categoryId, entry.version + 1);
          },
        };
      }
      if (to === "out") {
        await exclude(entry, true);
        return {
          text: `Left ${entry.merchant} ${amount} out of your spending.`,
          undo: () => exclude(entry, false),
        };
      }
      await assign(entry, to.categoryId, entry.version);
      // Keeping an automatic category makes it the user's own choice for this merchant.
      if (to.categoryId === entry.categoryId)
        return { text: `Kept ${entry.merchant} ${amount} in ${to.name}.` };
      return {
        text: `Moved ${entry.merchant} ${amount} to ${to.name}.`,
        undo: () => assign(entry, entry.categoryId, entry.version + 1),
      };
    },
    onSuccess: (result, input) => {
      show(input);
      setDone(result);
      reload("transaction-rules");
    },
  });
  const back = useMutation({
    mutationFn: (undo: () => Promise<unknown>) => undo(),
    onSuccess: () => {
      setDone(null);
      reload("transaction-rules");
    },
  });
  const failure = change.error ?? back.error;
  return {
    busy: change.isPending || back.isPending,
    canRule: knownMerchant,
    move: (entry, to, always) => {
      back.reset();
      change.mutate({ entry, to, always });
    },
    done: done?.text ?? null,
    canUndo: !!done?.undo,
    error: failure ? errorMessage(failure) : null,
    undo: () => done?.undo && back.mutate(done.undo),
    dismiss: () => {
      setDone(null);
      change.reset();
      back.reset();
    },
  };
}
