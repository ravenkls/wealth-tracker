import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  FormControlLabel,
  ListItemText,
  Menu,
  MenuItem,
  Switch,
  Typography,
} from "@mui/material";
import type { CategoryBudget, CategoryBudgets } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import type { LedgerEntry } from "../analysis/ledgerModel";
import { Dot } from "./parts";
import { moveTargets, type Category } from "./sortingModel";
import type { MoveTo, Payments } from "./usePayments";

export const pill = {
  minHeight: 40,
  px: 1.75,
  gap: 1,
  borderRadius: "999px",
  border: 1,
  borderColor: "var(--app-line-strong)",
  bgcolor: "background.paper",
  fontSize: 13,
  fontWeight: 550,
  whiteSpace: "nowrap",
  "&:hover": { borderColor: "primary.main" },
  "&.Mui-disabled": { opacity: 0.5 },
} as const;
export const suggestedPill = {
  ...pill,
  borderColor: "primary.main",
  bgcolor: "var(--app-accent-soft)",
} as const;
const quietPill = {
  ...pill,
  borderStyle: "dashed",
  bgcolor: "transparent",
  color: "text.secondary",
} as const;

// The last move in words, with the way to take it back, or why a move could not be saved. It
// sits in the panel the move was made from, where a sheet over the page cannot hide it.
export function PaymentNotice({ payments }: { readonly payments: Payments }) {
  if (payments.error)
    return (
      <Alert severity="error" onClose={payments.dismiss}>
        {payments.error}
      </Alert>
    );
  if (!payments.done) return null;
  return (
    <Box
      component="output"
      sx={{
        px: 1.5,
        py: 1.1,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 1.5,
        borderRadius: "12px",
        border: 1,
        borderColor: "color-mix(in srgb, var(--app-accent) 30%, transparent)",
        bgcolor: "var(--app-accent-soft)",
      }}
    >
      <Typography sx={{ fontSize: 12.5, textWrap: "pretty" }}>{payments.done}</Typography>
      {payments.canUndo ? (
        <Button
          size="small"
          variant="outlined"
          disabled={payments.busy}
          onClick={payments.undo}
          sx={{ flexShrink: 0 }}
        >
          Undo
        </Button>
      ) : (
        <Button size="small" onClick={payments.dismiss} sx={{ flexShrink: 0 }}>
          OK
        </Button>
      )}
    </Box>
  );
}

// Where one payment can go instead: another envelope, a category no envelope counts, or out
// of spending. One switch makes the choice stick for every payment from the same merchant.
export function PaymentMover({
  entry,
  all,
  from,
  categories,
  payments,
}: {
  readonly entry: LedgerEntry;
  readonly all: CategoryBudgets;
  // The envelope the payment counts towards now, if any.
  readonly from: CategoryBudget | null;
  readonly categories: readonly Category[];
  readonly payments: Payments;
}) {
  const [always, setAlways] = useState(false);
  // An envelope fed by several categories, opened to choose which one.
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const targets = moveTargets(all, categories, from);
  const rule = payments.canRule(entry);
  const go = (to: MoveTo) => payments.move(entry, to, always && rule);
  const parts = targets.envelopes.find((target) => target.row.name === open)?.categories ?? [];
  return (
    <Box
      // Brought into view: on a phone it opens below the fold of the sheet.
      ref={(node: HTMLElement | null) => node?.scrollIntoView({ block: "nearest" })}
      sx={{
        mb: 1.75,
        p: 1.75,
        borderRadius: "14px",
        border: 1,
        borderColor: "var(--app-line-strong)",
        bgcolor: "var(--app-inset)",
      }}
    >
      <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
        Move this payment to
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1.25 }}>
        {targets.envelopes.map(({ row, categories: feeds }) => (
          <ButtonBase
            key={row.name}
            disabled={payments.busy}
            aria-expanded={feeds.length > 1 ? open === row.name : undefined}
            onClick={() =>
              feeds.length > 1
                ? setOpen(open === row.name ? null : row.name)
                : go({ categoryId: feeds[0]!.categoryId, name: row.name })
            }
            sx={open === row.name ? suggestedPill : pill}
          >
            <Dot row={row} size={9} />
            {row.name}
          </ButtonBase>
        ))}
        {targets.others.length > 0 && (
          <ButtonBase
            disabled={payments.busy}
            aria-haspopup="menu"
            onClick={(event) => setMenu(event.currentTarget)}
            sx={pill}
          >
            Another category
            <Icon name="down" size={14} />
          </ButtonBase>
        )}
        <ButtonBase disabled={payments.busy} onClick={() => go("out")} sx={quietPill}>
          Not spending
        </ButtonBase>
      </Box>
      {parts.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
            {open} counts several categories. Which one?
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
            {parts.map((part) => (
              <ButtonBase
                key={part.categoryId}
                disabled={payments.busy}
                onClick={() => go({ categoryId: part.categoryId, name: open! })}
                sx={pill}
              >
                {part.name}
              </ButtonBase>
            ))}
          </Box>
        </Box>
      )}
      {rule && (
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={always}
              onChange={(_, next) => setAlways(next)}
              sx={{ mr: 0.75 }}
            />
          }
          label={`Do the same for every ${entry.merchant} payment`}
          slotProps={{ typography: { sx: { fontSize: 13, textWrap: "pretty" } } }}
          sx={{
            mx: 0,
            mt: 1.5,
            pt: 1.25,
            width: "100%",
            minHeight: 44,
            borderTop: 1,
            borderColor: "divider",
          }}
        />
      )}
      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
        {targets.others.map((other) => (
          <MenuItem
            key={other.categoryId}
            onClick={() => {
              setMenu(null);
              go({ categoryId: other.categoryId, name: other.name });
            }}
          >
            <ListItemText primary={other.name} secondary={other.note} />
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
