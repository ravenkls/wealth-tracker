import { UpdateBalances } from "./UpdateBalances";
import type { BalanceRow, ExtraField, FixedRow } from "./UpdateBalances";
import { useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { formatMonth, hasManualBalance, month, pence, sumMoney, readingAt } from "@wealth/domain";
import type { Snapshot } from "@wealth/domain";
import { MoneyField, moneyInput, nullableMoney, readMoney } from "../../components/Fields";
import { api } from "../../lib/api";
import { settleAmount } from "../../lib/amountEntry";
import { errorMessage, useRefresh } from "../../lib/data";
import type { AppData } from "../../lib/data";
export function SnapshotDialog({
  data,
  mode,
  initial,
  onClose,
}: {
  readonly data: AppData;
  readonly mode: "current" | "historical" | "correction";
  readonly initial?: Snapshot;
  readonly onClose: () => void;
}) {
  const refresh = useRefresh();
  const [period, setPeriod] = useState<string>(
    initial?.month ?? (mode === "current" ? data.currentMonth : ""),
  );
  const [existing, setExisting] = useState<Snapshot | null>(
    initial ??
      (mode === "current"
        ? (data.snapshots.find((snapshot) => snapshot.month === data.currentMonth) ?? null)
        : null),
  );
  const rows =
    mode === "correction"
      ? initial!.balances
          .filter((balance) => !balance.automation)
          .map((balance) => ({
            id: balance.accountId,
            name: balance.name,
            kind: balance.kind,
            archived:
              data.accounts.find((account) => account.id === balance.accountId)?.archived ?? false,
          }))
      : data.accounts.filter((account) => !account.archived && hasManualBalance(account));
  const priorBalance = (id: string) =>
    [...data.snapshots]
      .reverse()
      .flatMap((snapshot) =>
        snapshot.balances
          .filter((balance) => balance.accountId === id)
          .map((balance) => ({ value: balance.balance, month: snapshot.month })),
      )[0];
  const [balances, setBalances] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      rows.map((row) => [
        row.id,
        moneyInput(
          initial?.balances.find((balance) => balance.accountId === row.id)?.balance ??
            (mode === "current"
              ? data.accounts.find((account) => account.id === row.id)?.workingBalance
              : undefined) ??
            priorBalance(row.id)?.value,
        ),
      ]),
    ),
  );
  const [cash, setCash] = useState(moneyInput(initial?.cash)),
    [investments, setInvestments] = useState(moneyInput(initial?.investmentTotal)),
    [pensions, setPensions] = useState(moneyInput(initial?.pensions));
  const [income, setIncome] = useState(
      moneyInput(initial?.periodIncome ?? data.budgetSummary?.income),
    ),
    [pensionCash, setPensionCash] = useState(moneyInput(initial?.cashPensionContributions ?? 0)),
    [notes, setNotes] = useState(initial?.notes ?? ""),
    [confirmed, setConfirmed] = useState(false),
    [localError, setLocalError] = useState("");
  const operation = useRef({ signature: "", id: crypto.randomUUID() });
  const save = useMutation({
    mutationFn: async () => {
      setLocalError("");
      const selectedMonth = month(period);
      const base = {
        month: selectedMonth,
        expectedVersion: existing?.version ?? 0,
        // Updating balances says outright that it replaces this month, so only the
        // free month picker asks for a separate confirmation.
        replaceConfirmed: mode === "historical" ? confirmed : !!existing,
        notes,
      };
      const values =
        mode === "historical"
          ? {
              ...base,
              cash: readMoney(cash, "Cash"),
              investments: readMoney(investments, "Investments"),
              pensions: readMoney(pensions, "Pensions"),
            }
          : {
              ...base,
              balances: rows.map((row) => ({
                accountId: row.id,
                balance: readMoney(settleAmount(balances[row.id] ?? ""), row.name),
              })),
              periodIncome: nullableMoney(settleAmount(income, "empty"), "Income"),
              cashPensionContributions: nullableMoney(
                settleAmount(pensionCash, "empty"),
                "Pension contributions",
              ),
            };
      const signature = JSON.stringify({ mode, ...values });
      if (signature !== operation.current.signature)
        operation.current = { signature, id: crypto.randomUUID() };
      const input = { ...values, operationId: operation.current.id };
      if ("cash" in input) return api.snapshots.historical.mutate(input);
      return mode === "correction"
        ? api.snapshots.correct.mutate(input)
        : api.snapshots.record.mutate(input);
    },
    onError: () => {
      void refresh();
    },
    onSuccess: async () => {
      if (mode === "current")
        await Promise.allSettled(
          data.connections.map((connection) =>
            api.connections.historyStart.mutate({ id: connection.id }),
          ),
        );
      await refresh();
      onClose();
    },
  });
  const previous = existing
    ? data.snapshots.filter((snapshot) => snapshot.month < existing.month).at(-1)
    : data.snapshots.at(-1);
  const previousReading = previous ? readingAt(previous) : null;
  const hasManualInvestments =
    rows.some((row) => row.kind === "investment") ||
    previous?.balances.some((row) => row.kind === "investment");
  function selectMonth(value: string) {
    setPeriod(value);
    setExisting(data.snapshots.find((snapshot) => snapshot.month === value) ?? null);
    setConfirmed(false);
  }
  const order = useMemo(
    () =>
      new Map(
        data.preferences
          .find((item) => item.id === "accounts")
          ?.preferences.rowOrder.map((id, index) => [id, index]),
      ),
    [data.preferences],
  );
  if (mode !== "historical") {
    const entries: BalanceRow[] = [...rows]
      .sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
      .map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind,
        previous: priorBalance(row.id),
      }));
    const fixedRows: FixedRow[] =
      mode === "current"
        ? [
            ...data.accounts
              .filter((account) => !account.archived && !hasManualBalance(account))
              .map((account) => ({
                id: account.id,
                name: account.name,
                detail: "Synced account",
                value: account.workingBalance ?? null,
              })),
            ...data.connections
              .filter((connection) => !connection.disconnected)
              .map((connection) => ({
                id: connection.id,
                name: connection.name,
                detail: "Trading 212",
                value: connection.valuation.total,
              })),
          ]
        : [
            ...initial!.balances
              .filter((balance) => balance.automation)
              .map((balance) => ({
                id: balance.accountId,
                name: balance.name,
                detail: "Synced account",
                value: balance.balance,
              })),
            ...initial!.investments.map((investment) => ({
              id: investment.connectionId,
              name: investment.name,
              detail: "Trading 212",
              value: investment.total,
            })),
          ];
    const since = previousReading
      ? `Since ${new Date(previousReading).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" })}`
      : "Needs an earlier snapshot to compare with";
    const fields: ExtraField[] = hasManualInvestments
      ? []
      : [
          {
            id: "income",
            label: "Income received",
            detail: since,
            icon: "income",
            value: income,
            onChange: setIncome,
          },
          {
            id: "pension-contributions",
            label: "Pension paid from cash",
            detail: "Contributions you paid yourself",
            icon: "plus",
            value: pensionCash,
            onChange: setPensionCash,
          },
        ];
    const replaced = existing?.capturedAt ?? existing?.updatedAt;
    return (
      <UpdateBalances
        title={mode === "current" ? "Update balances" : "Correct snapshot"}
        subtitle={
          mode === "correction"
            ? `${formatMonth(month(period))} · saved as a new revision`
            : existing && replaced
              ? `${formatMonth(month(period)).split(" ")[0]} · replaces your ${new Date(replaced).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" })} snapshot`
              : formatMonth(month(period))
        }
        rows={entries}
        balances={balances}
        onBalance={(id, value) => setBalances((current) => ({ ...current, [id]: value }))}
        fixed={{
          title: mode === "current" ? "Synced automatically" : "Kept as recorded",
          note:
            mode === "current"
              ? "Fetched fresh when you record, so these may differ slightly."
              : "Corrections do not fetch new balances or prices.",
          rows: fixedRows,
        }}
        extras={{ title: "This month", fields }}
        notice={
          hasManualInvestments ? (
            <Alert severity="info">
              This interval includes manually tracked investments. Net worth will be saved, but
              savings and spending metrics will be unavailable.
            </Alert>
          ) : undefined
        }
        notes={notes}
        onNotes={setNotes}
        baseTotal={sumMoney(fixedRows.map((row) => row.value ?? pence(0)))}
        previousTotal={previous ? { value: previous.total, month: previous.month } : null}
        error={save.isError ? errorMessage(save.error) : ""}
        saving={save.isPending}
        submitLabel={mode === "current" ? "Record snapshot" : "Save correction"}
        onSubmit={() => save.mutate()}
        onClose={onClose}
      />
    );
  }
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={save.isPending ? undefined : onClose}>
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (existing && !confirmed) {
            setLocalError("Confirm replacing the saved month.");
            return;
          }
          save.mutate();
        }}
      >
        <DialogTitle>Monthly totals</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {(save.isError || localError) && (
              <Alert severity="error">{localError || errorMessage(save.error)}</Alert>
            )}
            <TextField
              label="Month"
              type="month"
              value={period}
              onChange={(event) => selectMonth(event.target.value)}
              disabled={!!initial}
              required
              slotProps={{ inputLabel: { shrink: true } }}
              size="small"
            />
            {existing && (
              <Alert severity="warning">
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={confirmed}
                      onChange={(event) => setConfirmed(event.target.checked)}
                    />
                  }
                  label={`Replace the saved ${formatMonth(existing.month)} snapshot`}
                />
                <Typography sx={{ fontSize: 12 }}>
                  The previous revision will remain available.
                </Typography>
              </Alert>
            )}
            <MoneyField
              label="Net cash (including debts)"
              value={cash}
              onChange={setCash}
              required
              allowNegative
            />
            <MoneyField
              label="Investments"
              value={investments}
              onChange={setInvestments}
              required
            />
            <MoneyField label="Pensions" value={pensions} onChange={setPensions} required />
            <TextField
              label="Notes"
              multiline
              minRows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" loading={save.isPending}>
            Save month
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
