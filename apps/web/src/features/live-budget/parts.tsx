import { Box, ButtonBase, Paper, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import type { BudgetPeriod, CategoryBudget, CategoryBudgets } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import { useNow } from "../../lib/useNow";
import { categoryColour } from "../analysis/categoryColours";
import { screenReaderOnly } from "../overview/widgets/Widget";
import {
  countdown,
  freeNow,
  monthNote,
  periodSteps,
  periodWords,
  summary,
  tickingParts,
  type EnvelopeView,
  type Tone,
} from "./liveBudgetModel";

export const toneColour: Record<Tone, string> = {
  ok: "primary.main",
  ahead: "warning.main",
  over: "error.main",
  neutral: "text.secondary",
};
const periodLabels: Record<BudgetPeriod, string> = { week: "Week", month: "Month" };
const WELL = 104;

// A budget category takes the colour of the first transaction category linked to it.
export const envelopeColour = (row: Pick<CategoryBudget, "categoryIds">) =>
  categoryColour(row.categoryIds[0]);
export function Dot({
  row,
  size = 10,
}: {
  readonly row: Pick<CategoryBudget, "categoryIds">;
  readonly size?: number;
}) {
  return (
    <Box
      aria-hidden
      sx={{
        width: size,
        height: size,
        borderRadius: `${size * 0.3}px`,
        flexShrink: 0,
        bgcolor: envelopeColour(row),
      }}
    />
  );
}

export function PeriodControl({
  value,
  disabled,
  onChange,
}: {
  readonly value: BudgetPeriod;
  readonly disabled: boolean;
  readonly onChange: (period: BudgetPeriod) => void;
}) {
  return (
    <ToggleButtonGroup
      exclusive
      value={value}
      disabled={disabled}
      onChange={(_, next: BudgetPeriod | null) => next && onChange(next)}
      aria-label="Everyday budgets start again every"
    >
      {(Object.keys(periodLabels) as BudgetPeriod[]).map((period) => (
        <ToggleButton key={period} value={period} sx={{ px: 2.25, fontSize: 13, minHeight: 36 }}>
          {periodLabels[period]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

// What has accrued and not been spent, to the second. Redrawn every frame, so kept on its own.
function FreeNow({ all }: { readonly all: CategoryBudgets }) {
  const { available, waiting } = freeNow(all, useNow("frame"));
  const [whole, rest] = tickingParts(available);
  return (
    <Typography
      color="text.secondary"
      role="timer"
      aria-live="off"
      sx={{ fontSize: 13, mt: 0.5, textWrap: "pretty" }}
    >
      {available > 0 ? (
        <>
          <Box component="span" sx={{ color: "text.primary", fontWeight: 600 }}>
            {whole}
            <Box component="span" sx={{ opacity: 0.5, fontSize: "0.8em" }}>
              {rest}
            </Box>
          </Box>{" "}
          free to spend right now
        </>
      ) : (
        (waiting ?? `Nothing more is free until it refills ${periodWords(all).refillShort}`)
      )}
    </Typography>
  );
}

const stepColour = {
  past: "var(--series-none)",
  current: "text.primary",
  future: "action.selected",
};
// What is left across the everyday envelopes, how far through the period today is, and when
// they all fill up again.
export function Summary({ all }: { readonly all: CategoryBudgets }) {
  const total = summary(all);
  const words = periodWords(all);
  const until = countdown(all, useNow(60000));
  const month = monthNote(all);
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label={`Left to spend this ${all.period}`}
      sx={{
        px: { xs: 2.5, sm: 3.5 },
        py: 2.75,
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "20px 44px",
      }}
    >
      <Box sx={{ flex: "0 1 auto", minWidth: 0 }}>
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          {total.count ? total.label : `Nothing resets each ${all.period} yet`}
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.25 }}>
          <Typography
            sx={{
              fontSize: { xs: 40, sm: 44 },
              fontWeight: 600,
              letterSpacing: "-1.4px",
              lineHeight: 1.1,
              whiteSpace: "nowrap",
              color: total.over ? "error.main" : "text.primary",
            }}
          >
            {total.value}
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 15, whiteSpace: "nowrap" }}>
            {total.of}
          </Typography>
        </Box>
        {total.count > 0 && <FreeNow all={all} />}
        {month && (
          <Typography
            sx={{
              mt: 0.5,
              display: "flex",
              alignItems: "baseline",
              gap: 1,
              fontSize: 12.5,
              textWrap: "pretty",
              color: toneColour[month.tone],
            }}
          >
            <Box
              component="span"
              aria-hidden
              sx={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                flexShrink: 0,
                bgcolor: "currentColor",
                transform: "translateY(-1px)",
              }}
            />
            {month.text}
          </Typography>
        )}
      </Box>
      <Box aria-hidden sx={{ flex: "1 1 260px", minWidth: 0, display: "flex", gap: 0.75 }}>
        {periodSteps(all).map((step) => (
          <Box key={step.label} sx={{ flex: step.size, minWidth: 0, display: "grid", gap: 0.9 }}>
            <Box
              sx={{
                height: 6,
                borderRadius: "3px",
                bgcolor: stepColour[step.state as keyof typeof stepColour],
              }}
            />
            <Typography
              noWrap
              sx={{
                fontSize: 12,
                fontWeight: step.state === "current" ? 700 : 400,
                color: step.state === "current" ? "text.primary" : "text.secondary",
              }}
            >
              {step.label}
            </Typography>
          </Box>
        ))}
      </Box>
      <Box sx={{ flex: "0 1 auto", display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box
          aria-hidden
          sx={{
            width: 40,
            height: 40,
            borderRadius: "12px",
            flexShrink: 0,
            display: "grid",
            placeItems: "center",
            color: "primary.main",
            bgcolor: "var(--app-accent-soft)",
          }}
        >
          <Icon name="refresh" size={18} />
        </Box>
        <Box>
          <Typography sx={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap" }}>
            {words.refillTitle}
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
            {until}
          </Typography>
        </Box>
      </Box>
    </Paper>
  );
}

// The hatching that marks money set aside: held back, or lent to another envelope.
export const asideHatch =
  "repeating-linear-gradient(135deg, currentColor 0 2px, transparent 2px 7px)";
// The well under a tile: money drains out of it as it is spent, and the dashed line is where
// the level should be by tonight. Money set aside is a hatched band off the top.
function Well({
  view,
  colour,
  quick,
}: {
  readonly view: EnvelopeView;
  readonly colour: string;
  // Follows a drag rather than easing after it.
  readonly quick: boolean;
}) {
  const level = view.level > 0 ? Math.max(6, Math.round(view.level * WELL)) : 0;
  const band = view.band > 0 ? Math.max(7, Math.round(view.band * WELL)) : 0;
  return (
    <Box
      aria-hidden
      sx={{
        position: "relative",
        height: WELL,
        bgcolor: "var(--app-inset)",
        borderTop: 1,
        borderColor: "divider",
      }}
    >
      <Box
        sx={{
          position: "absolute",
          inset: "auto 0 0 0",
          height: level,
          bgcolor: `color-mix(in srgb, ${colour} 26%, transparent)`,
          boxShadow: level ? `inset 0 2px 0 ${colour}` : "none",
          transition: quick ? "height .15s ease-out" : "height .5s cubic-bezier(.2,.8,.2,1)",
          "@media (prefers-reduced-motion: reduce)": { transition: "none" },
        }}
      />
      {view.over && (
        <Box
          sx={{
            position: "absolute",
            inset: "auto 0 0 0",
            height: 12,
            color: "error.main",
            opacity: 0.85,
            backgroundImage:
              "repeating-linear-gradient(135deg, currentColor 0 3px, transparent 3px 8px)",
          }}
        />
      )}
      {band > 0 && (
        <Box
          sx={{
            position: "absolute",
            inset: "0 0 auto 0",
            height: band,
            color: "text.secondary",
            opacity: 0.6,
            backgroundImage: asideHatch,
            borderBottom: "1px solid",
          }}
        />
      )}
      {view.pace !== null && (
        <Box
          sx={{
            position: "absolute",
            inset: "auto 0 0 0",
            bottom: Math.round(view.pace * WELL),
            borderTop: "1.5px dashed",
            borderColor: "text.secondary",
            opacity: 0.6,
          }}
        />
      )}
    </Box>
  );
}

export function EnvelopeTile({
  row,
  view,
  selected,
  preview = false,
  onSelect,
}: {
  readonly row: CategoryBudget;
  readonly view: EnvelopeView;
  readonly selected: boolean;
  // Showing where a move that is not made yet would leave it.
  readonly preview?: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <ButtonBase
      aria-pressed={selected}
      onClick={onSelect}
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        textAlign: "left",
        minWidth: 0,
        borderRadius: "20px",
        overflow: "hidden",
        bgcolor: "background.paper",
        border: 1,
        borderStyle: preview ? "dashed" : "solid",
        borderColor: preview ? "primary.main" : selected ? "text.secondary" : "divider",
        boxShadow: (theme) =>
          selected && !preview ? `0 0 0 1px ${theme.palette.text.secondary}` : "none",
        transition: "transform .15s, border-color .15s",
        "@media (hover: hover)": { "&:hover": { transform: "translateY(-2px)" } },
      }}
    >
      <Box sx={{ px: { xs: 1.75, sm: 2.25 }, pt: 2, pb: 1.75, minWidth: 0, flex: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.1, minWidth: 0 }}>
          <Dot row={row} />
          <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 550 }}>
            {view.name}
          </Typography>
          {preview && (
            <Typography
              component="span"
              sx={{
                ml: "auto",
                flexShrink: 0,
                px: 0.75,
                py: 0.25,
                borderRadius: "6px",
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: ".5px",
                textTransform: "uppercase",
                color: "primary.main",
                bgcolor: "var(--app-accent-soft)",
              }}
            >
              Preview
            </Typography>
          )}
        </Box>
        {/* The words after the figure drop to their own line on a narrow tile instead of being cut off. */}
        <Box
          sx={{
            mt: 1.5,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "baseline",
            columnGap: 0.75,
            color: view.over ? "error.main" : "text.primary",
          }}
        >
          <Typography
            component="span"
            noWrap
            sx={{
              fontSize: { xs: 24, sm: 30 },
              fontWeight: 600,
              letterSpacing: "-.8px",
              lineHeight: 1.15,
            }}
          >
            {view.amount}
          </Typography>
          {view.suffix && (
            <Typography component="span" noWrap sx={{ fontSize: 14, fontWeight: 500 }}>
              {view.suffix}
            </Typography>
          )}
        </Box>
        <Box
          sx={{
            mt: 0.4,
            display: "flex",
            flexWrap: "wrap",
            columnGap: 0.6,
            fontSize: 12.5,
            lineHeight: 1.45,
            color: "text.secondary",
          }}
        >
          <Box component="span" sx={{ fontWeight: 600, color: toneColour[view.tone] }}>
            {view.status}
          </Box>
          <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }} aria-hidden>
            ·
          </Box>
          <Box component="span">{view.detail}</Box>
        </Box>
        {view.month && (
          <Typography
            noWrap
            sx={{ mt: 0.4, fontSize: 12, fontWeight: 500, color: toneColour[view.month.tone] }}
          >
            {view.month.text}
          </Typography>
        )}
      </Box>
      <Well view={view} colour={envelopeColour(row)} quick={preview} />
      <Box component="span" sx={screenReaderOnly}>
        {selected ? "Selected" : "Show details"}
      </Box>
    </ButtonBase>
  );
}

export function SectionHeading({
  title,
  children,
}: {
  readonly title: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: "4px 16px",
        px: 0.5,
      }}
    >
      <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>
        {title}
      </Typography>
      <Typography component="div" color="text.secondary" sx={{ fontSize: 12.5 }}>
        {children}
      </Typography>
    </Box>
  );
}
export const envelopeGrid = {
  display: "grid",
  gridTemplateColumns: {
    xs: "repeat(2, minmax(0, 1fr))",
    sm: "repeat(auto-fill, minmax(200px, 1fr))",
  },
  gap: 1.75,
} as const;
