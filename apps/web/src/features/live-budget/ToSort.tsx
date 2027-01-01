import { useState, type ReactNode } from "react";
import { Box, Button, ButtonBase, Typography } from "@mui/material";
import type { CategoryBudgets } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import { AddToBudgetDialog } from "../analysis/AddToBudget";
import type { LedgerEntry } from "../analysis/ledgerModel";
import { PaymentMover, PaymentNotice, pill, suggestedPill } from "./PaymentMover";
import { Dot } from "./parts";
import { monthlyAverage, type Category, type SortView } from "./sortingModel";
import type { Payments } from "./usePayments";

// The way into what the budget is not counting yet. It sits above the envelopes, and goes
// once everything has a place.
export function ToSortCard({
  view,
  selected,
  onOpen,
}: {
  readonly view: SortView;
  readonly selected: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <ButtonBase
      onClick={onOpen}
      aria-pressed={selected}
      sx={{
        width: "100%",
        px: 2,
        py: 1.75,
        gap: 1.75,
        justifyContent: "flex-start",
        textAlign: "left",
        borderRadius: "20px",
        border: "1.5px dashed",
        borderColor: selected ? "primary.main" : "var(--app-line-strong)",
        bgcolor: "background.paper",
        "&:hover": { borderColor: "primary.main" },
      }}
    >
      <Box
        aria-hidden
        sx={{
          flexShrink: 0,
          width: 40,
          height: 40,
          borderRadius: "12px",
          display: "grid",
          placeItems: "center",
          fontSize: 16,
          fontWeight: 700,
          color: "primary.main",
          bgcolor: "var(--app-accent-soft)",
        }}
      >
        {view.count}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 600 }}>To sort</Typography>
        <Typography color="text.secondary" sx={{ fontSize: 12.5, textWrap: "pretty" }}>
          {view.line}
        </Typography>
      </Box>
      <Box sx={{ display: "flex", flexShrink: 0, color: "text.secondary" }}>
        <Icon name="chevron" size={16} />
      </Box>
    </ButtonBase>
  );
}

// One payment with the quickest answers as pills, and everywhere else it could go behind the last.
function PaymentRow({
  what,
  amount,
  note,
  open,
  onToggle,
  other,
  mover,
  children,
}: {
  readonly what: string;
  readonly amount: string;
  readonly note: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly other: string;
  readonly mover: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Box sx={{ py: 1.75, borderTop: 1, borderColor: "divider" }}>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5 }}>
        <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 550 }}>
          {what}
        </Typography>
        <Typography sx={{ fontSize: 15, whiteSpace: "nowrap" }}>{amount}</Typography>
      </Box>
      <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
        {note}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.25 }}>
        {children}
        <ButtonBase
          aria-expanded={open}
          onClick={onToggle}
          sx={{ ...pill, color: "text.secondary" }}
        >
          {other}
        </ButtonBase>
      </Box>
      {open && <Box sx={{ mt: 1.5, mb: -1.75 }}>{mover}</Box>}
    </Box>
  );
}

// Everything the budget is not counting yet, each with the quickest way to give it a place, and
// the automatic choices worth a second look.
export function ToSort({
  view,
  all,
  entries,
  categories,
  payments,
}: {
  readonly view: SortView;
  readonly all: CategoryBudgets;
  readonly entries: readonly LedgerEntry[];
  readonly categories: readonly Category[];
  readonly payments: Payments;
}) {
  // The payment opened to choose from everywhere it could go.
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ id: string; name: string } | null>(null);
  return (
    <Box sx={{ display: "grid", gap: 2.5, minWidth: 0 }}>
      <Box>
        <Typography component="h2" sx={{ fontSize: 19, fontWeight: 650, letterSpacing: "-.3px" }}>
          To sort
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: 13, textWrap: "pretty" }}>
          {view.count ? view.caption : "Every payment this month is in an envelope."}
        </Typography>
      </Box>
      <PaymentNotice payments={payments} />
      {view.payments.length > 0 && (
        <Box>
          {view.payments.map(({ entry, what, amount, note, suggestion }) => (
            <PaymentRow
              key={entry.key}
              what={what}
              amount={amount}
              note={note}
              open={open === entry.key}
              onToggle={() => setOpen(open === entry.key ? null : entry.key)}
              other={suggestion ? "Somewhere else" : "Choose where it goes"}
              mover={
                <PaymentMover
                  entry={entry}
                  all={all}
                  from={null}
                  categories={categories}
                  payments={payments}
                />
              }
            >
              {suggestion && (
                <ButtonBase
                  disabled={payments.busy}
                  onClick={() => payments.move(entry, suggestion, false)}
                  sx={suggestedPill}
                >
                  {suggestion.row && <Dot row={suggestion.row} size={9} />}
                  {suggestion.name}
                </ButtonBase>
              )}
            </PaymentRow>
          ))}
        </Box>
      )}
      {view.checks.length > 0 && (
        <Box>
          <Typography color="text.secondary" sx={{ mb: 1.25, fontSize: 12.5, textWrap: "pretty" }}>
            Categorised automatically, and worth a check. What you choose here is remembered for the
            merchant.
          </Typography>
          {view.checks.map(({ entry, what, amount, note, current, suggestion }) => (
            <PaymentRow
              key={entry.key}
              what={what}
              amount={amount}
              note={note}
              open={open === entry.key}
              onToggle={() => setOpen(open === entry.key ? null : entry.key)}
              other="Somewhere else"
              mover={
                <PaymentMover
                  entry={entry}
                  all={all}
                  from={current.row}
                  categories={categories}
                  payments={payments}
                />
              }
            >
              <ButtonBase
                disabled={payments.busy}
                onClick={() => payments.move(entry, current, false)}
                sx={suggestedPill}
              >
                <Icon name="check" size={14} />
                Keep in {current.name}
              </ButtonBase>
              {suggestion && (
                <ButtonBase
                  disabled={payments.busy}
                  onClick={() => payments.move(entry, suggestion, false)}
                  sx={pill}
                >
                  {suggestion.row && <Dot row={suggestion.row} size={9} />}
                  {suggestion.name}
                </ButtonBase>
              )}
            </PaymentRow>
          ))}
        </Box>
      )}
      {view.unbudgeted.length > 0 && (
        <Box sx={{ display: "grid", gap: 1.25 }}>
          <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
            Categorised, but no envelope yet
          </Typography>
          {view.unbudgeted.map((category) => (
            <Box
              key={category.id}
              sx={{
                p: 2,
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px 16px",
                borderRadius: "16px",
                border: 1,
                borderColor: "var(--app-line-strong)",
                bgcolor: "var(--app-inset)",
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: 15, fontWeight: 600 }}>
                  {category.name}
                </Typography>
                <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
                  {category.spent}
                </Typography>
              </Box>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setAdding({ id: category.id, name: category.name })}
              >
                Give it an envelope
              </Button>
            </Box>
          ))}
        </Box>
      )}
      <AddToBudgetDialog
        open={!!adding}
        category={adding}
        average={(months) => monthlyAverage(entries, adding?.id ?? "", all.month, months)}
        onClose={() => setAdding(null)}
      />
    </Box>
  );
}
