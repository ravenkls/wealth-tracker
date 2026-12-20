import { useState } from "react";
import {
  Alert,
  Box,
  InputAdornment,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import type { BudgetBehaviour, CategoryBudget, CategoryBudgets, Pence } from "@wealth/domain";
import { moneyInput, readMoney, SignToggle } from "../../components/Fields";
import { categoryColour } from "../analysis/categoryColours";
import { screenReaderOnly } from "../overview/widgets/Widget";
import {
  behaviourLabels,
  monthName,
  weekViews,
  type Lens,
  type RowView,
  type Tone,
} from "./liveBudgetModel";

export const toneColour: Record<Tone, string> = {
  ok: "primary.main",
  ahead: "warning.main",
  over: "error.main",
  neutral: "var(--series-none)",
};
const lensLabels: Record<Lens, string> = { now: "Now", week: "Week", month: "Month" };

// A budget category takes the colour of the first transaction category linked to it.
export function Dot({ row }: { readonly row: Pick<CategoryBudget, "categoryIds"> }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: 10,
        height: 10,
        borderRadius: "3px",
        flexShrink: 0,
        bgcolor: categoryColour(row.categoryIds[0]),
      }}
    />
  );
}

export function LensControl({
  value,
  options,
  fullWidth = false,
  onChange,
}: {
  readonly value: Lens;
  readonly options: readonly Lens[];
  readonly fullWidth?: boolean;
  readonly onChange: (lens: Lens) => void;
}) {
  return (
    <ToggleButtonGroup
      exclusive
      fullWidth={fullWidth}
      value={value}
      onChange={(_, next: Lens | null) => next && onChange(next)}
      aria-label="Show budgets by"
    >
      {options.map((lens) => (
        <ToggleButton key={lens} value={lens} sx={{ px: 2.25, fontSize: 13, minHeight: 36 }}>
          {lensLabels[lens]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

// Spending fills the track from the left. The mark is where today sits, and the hatched
// stretch is money carried in from earlier months.
export function BudgetBar({
  view,
  height = 8,
}: {
  readonly view: Pick<RowView, "fill" | "marker" | "carriedShare" | "tone" | "name" | "spentLabel">;
  readonly height?: number;
}) {
  const percent = (value: number) => `${Math.max(0, Math.min(1, value)) * 100}%`;
  const track = { bgcolor: "action.selected", borderRadius: `${height / 2}px` };
  return (
    <Box sx={{ position: "relative" }}>
      <Box aria-hidden sx={{ position: "relative", display: "flex", gap: "2px", height }}>
        {view.carriedShare > 0 && (
          <Box
            sx={{
              ...track,
              flex: `0 0 ${percent(view.carriedShare)}`,
              color: "text.secondary",
              backgroundImage:
                "repeating-linear-gradient(135deg, color-mix(in srgb, currentColor 45%, transparent) 0 2px, transparent 2px 6px)",
            }}
          />
        )}
        <Box sx={{ ...track, flex: 1 }} />
        <Box
          sx={{
            position: "absolute",
            inset: "0 auto 0 0",
            width: percent(view.fill),
            borderRadius: `${height / 2}px`,
            bgcolor: toneColour[view.tone],
          }}
        />
        {view.marker !== null && (
          <Box
            sx={{
              position: "absolute",
              top: -4,
              bottom: -4,
              left: `calc(${percent(view.marker)} - 1px)`,
              width: 2,
              borderRadius: "1px",
              bgcolor: "text.primary",
              boxShadow: "0 0 0 2px var(--paper-bg)",
            }}
          />
        )}
      </Box>
      <Box component="span" sx={screenReaderOnly}>
        {view.name}: {view.spentLabel}
      </Box>
    </Box>
  );
}

function CarriedInField({
  label,
  carried,
  disabled,
  onCommit,
}: {
  readonly label: string;
  readonly carried: Pence;
  readonly disabled: boolean;
  readonly onCommit: (value: Pence) => void;
}) {
  const [draft, setDraft] = useState(() => moneyInput(carried));
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    try {
      const value = readMoney(draft, label);
      setError(null);
      if (value !== carried) onCommit(value);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Enter an amount.");
    }
  };
  return (
    <TextField
      label={label}
      value={draft}
      disabled={disabled}
      size="small"
      error={!!error}
      helperText={error ?? "Changing this restarts the pot from this month."}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SignToggle value={draft} onChange={setDraft} label={label} />£
            </InputAdornment>
          ),
        },
        htmlInput: { inputMode: "decimal" },
      }}
      sx={{ maxWidth: 320, mt: 1 }}
    />
  );
}

const heading = { fontSize: 12.5, color: "text.secondary" } as const;

// How a category's figure adds up, and what happens to it when the month ends.
export function BudgetDetail({
  all,
  row,
  view,
  saving,
  showWeeks,
  incompleteBefore,
  onBehaviour,
  onCarriedIn,
}: {
  readonly all: CategoryBudgets;
  readonly row: CategoryBudget;
  readonly view: RowView;
  readonly saving: boolean;
  readonly showWeeks: boolean;
  // The first month the loaded transactions cover, when a pot started before it.
  readonly incompleteBefore: string | null;
  readonly onBehaviour: (behaviour: BudgetBehaviour) => void;
  readonly onCarriedIn: (value: Pence) => void;
}) {
  const carriedLabel = `Carried in at the start of ${monthName(all.month)}`;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: { xs: 3, md: 5 } }}>
      <Box
        sx={{ flex: "1 1 300px", minWidth: 0, display: "grid", gap: 1.75, alignContent: "start" }}
      >
        <Typography sx={heading}>How this adds up</Typography>
        <Box component="dl" sx={{ m: 0 }}>
          {view.terms.map((term, index) => (
            <Box
              key={term.label}
              sx={{
                display: "flex",
                justifyContent: "space-between",
                gap: 2,
                py: 0.9,
                borderTop: index ? 1 : 0,
                borderColor: "divider",
                fontWeight: term.total ? 600 : 400,
              }}
            >
              <Box component="dt" sx={{ color: term.total ? "text.primary" : "text.secondary" }}>
                {term.label}
              </Box>
              <Box component="dd" sx={{ m: 0, whiteSpace: "nowrap" }}>
                {term.value}
              </Box>
            </Box>
          ))}
        </Box>
        {showWeeks && row.behaviour === "reset" && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(${row.weeks.length}, minmax(0, 1fr))`,
              gap: 1,
            }}
          >
            {weekViews(all, row).map((week) => (
              <Box key={week.label} sx={{ display: "grid", gap: 0.6, minWidth: 0 }}>
                <Typography
                  noWrap
                  sx={{
                    fontSize: 12,
                    fontWeight: week.current ? 600 : 400,
                    color: week.current ? "text.primary" : "text.secondary",
                  }}
                >
                  {week.label}
                </Typography>
                <Box
                  aria-hidden
                  sx={{ height: 6, borderRadius: "3px", bgcolor: "action.selected" }}
                >
                  <Box
                    sx={{
                      height: "100%",
                      width: `${week.fill * 100}%`,
                      borderRadius: "3px",
                      bgcolor: week.over ? "error.main" : "primary.main",
                    }}
                  />
                </Box>
                <Typography noWrap sx={{ fontSize: 12, color: "text.secondary" }}>
                  {week.text}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>
      <Box
        sx={{ flex: "1 1 300px", minWidth: 0, display: "grid", gap: 1.5, alignContent: "start" }}
      >
        <Typography sx={heading}>When the month ends</Typography>
        <ToggleButtonGroup
          exclusive
          value={row.behaviour}
          disabled={saving}
          onChange={(_, next: BudgetBehaviour | null) => next && onBehaviour(next)}
          aria-label={`What happens to ${row.name} when the month ends`}
          sx={{ justifySelf: "start", maxWidth: "100%" }}
        >
          {(Object.keys(behaviourLabels) as BudgetBehaviour[]).map((behaviour) => (
            <ToggleButton key={behaviour} value={behaviour} sx={{ fontSize: 13, minHeight: 36 }}>
              {behaviourLabels[behaviour]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Typography sx={{ fontSize: 13, lineHeight: 1.55, textWrap: "pretty" }}>
          {view.explain}
        </Typography>
        {row.behaviour === "roll" && (
          <CarriedInField
            key={row.carried}
            label={carriedLabel}
            carried={row.carried}
            disabled={saving}
            onCommit={onCarriedIn}
          />
        )}
        {row.behaviour === "roll" && incompleteBefore && (
          <Alert severity="warning">
            This pot started before {monthName(incompleteBefore)}, the earliest month loaded here,
            so older spending is missing from it. Set what it carried in to bring it up to date.
          </Alert>
        )}
        {!view.linked && (
          <Alert severity="info">
            No transaction category is linked to {row.name} yet, so nothing counts against it.
          </Alert>
        )}
      </Box>
    </Box>
  );
}
