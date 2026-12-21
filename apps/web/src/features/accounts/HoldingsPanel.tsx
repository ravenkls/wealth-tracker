import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import { investmentTypeLabels, investmentTypes } from "@wealth/domain";
import type { InvestmentType } from "@wealth/domain";
import { ChartEmpty, ChartFrame, chartMoney } from "../../components/charts/ChartFrame";
import { Icon } from "../../components/Icon";
import { api } from "../../lib/api";
import { errorMessage, useRefresh } from "../../lib/data";
import { formatPounds } from "../../lib/money";
import { foldRows } from "./balanceComposition";
import { foldedColor, holdingsView, typedHoldings } from "./investmentHoldings";
import type { HoldingLot, HoldingMode, HoldingRow } from "./investmentHoldings";

const modes: readonly { readonly id: HoldingMode; readonly label: string }[] = [
  { id: "holding", label: "Holding" },
  { id: "type", label: "Type" },
  { id: "account", label: "Account" },
];
const subtitles: Record<HoldingMode, string> = {
  holding: "Every holding, largest first",
  type: "By type of investment",
  account: "By account",
};
// The ring: one stroked circle per slice, each drawn as a dash that starts where the last ended.
const size = 196,
  radius = 80,
  stroke = 22,
  gap = 2.5,
  round = 2 * Math.PI * radius;
// One more row than this and the smallest are added up, so a slice always has a row beside it.
const limit = 7;
const rest = "#rest";
const percent = (share: number) =>
  share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`;
const plural = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;
const sum = (rows: readonly HoldingRow[]) => rows.reduce((total, row) => total + row.value, 0);
// The panel sits in columns of very different widths, so it lays itself out by its own width:
// under `stacked` the ring goes above the list, and up to `tight` each share sits under its value.
const stacked = "@container (max-width: 423px)";
const tight = "@container (min-width: 424px) and (max-width: 519px)";
const fade = {
  transition: "opacity .15s",
  "@media (prefers-reduced-motion: reduce)": { transition: "none" },
};
const columns = (group: boolean) => ({
  display: "grid",
  gridTemplateColumns: `3px minmax(0,1fr) auto${group ? " 14px" : ""}`,
  alignItems: "center",
  columnGap: 1.25,
  width: "100%",
  fontSize: 13,
  textAlign: "left",
});

// What a row says, whether it is a holding, a group that opens, or everything too small to list.
function RowText({
  color,
  name,
  detail,
  value,
  share,
  action,
}: {
  readonly color: string;
  readonly name: string;
  readonly detail: string;
  readonly value: number;
  readonly share: string;
  readonly action?: boolean;
}) {
  return (
    <>
      <Box aria-hidden sx={{ width: 3, height: 30, borderRadius: "2px", bgcolor: color }} />
      <Box sx={{ minWidth: 0 }}>
        <Typography noWrap title={name} sx={{ fontSize: "inherit" }}>
          {name}
        </Typography>
        <Typography
          noWrap
          title={action ? undefined : detail}
          sx={{
            fontSize: 11,
            ...(action ? { color: "primary.main", fontWeight: 600 } : { color: "text.secondary" }),
          }}
        >
          {detail}
        </Typography>
      </Box>
      <Box
        component="span"
        sx={{
          display: "flex",
          alignItems: "baseline",
          columnGap: 1.25,
          whiteSpace: "nowrap",
          [tight]: { flexDirection: "column", alignItems: "flex-end" },
        }}
      >
        <Box component="span" sx={{ fontWeight: 600 }}>
          {chartMoney(value)}
        </Box>
        <Box
          component="span"
          sx={{
            width: 36,
            fontSize: 12,
            color: "text.secondary",
            textAlign: "right",
            [tight]: { width: "auto", fontSize: 11 },
          }}
        >
          {share}
        </Box>
      </Box>
    </>
  );
}

/**
 * Everything invested as a ring beside a ranked list, split by holding, type or account. Colour
 * follows the type, the list folds past its largest rows, and a type or account opens into its
 * own holdings, so the panel reads the same with eight holdings or eighty.
 */
export function HoldingsPanel({
  lots,
  choices,
}: {
  readonly lots: readonly HoldingLot[];
  readonly choices: {
    readonly types: Readonly<Record<string, InvestmentType>>;
    readonly version: number;
  };
}) {
  const [mode, setMode] = useState<HoldingMode>("holding");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const view = holdingsView(lots, mode, focusId);
  const { shown, folded } = foldRows(view.rows, limit);
  const listed = expanded ? view.rows : shown;
  const show = (next: HoldingMode, focus: string | null) => {
    setMode(next);
    setFocusId(focus);
    setExpanded(false);
    setHover(null);
  };
  const lit = (id: string) => hover === null || hover === id;
  let start = 0;
  const slices = [
    ...shown.map((row) => ({ ...row, lit: lit(row.id) })),
    ...(folded.length
      ? [
          {
            id: rest,
            name: plural(folded.length, `smaller ${view.noun}`),
            value: sum(folded),
            color: foldedColor,
            lit: lit(rest) || folded.some((row) => row.id === hover),
          },
        ]
      : []),
  ].map((slice) => {
    const length = (slice.value / view.total) * round;
    const drawn = Math.max(length - gap, 0.5);
    const dash = { array: `${drawn} ${round - drawn}`, offset: -start };
    start += length;
    return { ...slice, dash };
  });
  const valued = view.focus?.valuedAt
    ? new Date(view.focus.valuedAt).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  return (
    <ChartFrame
      major
      title="Investment holdings"
      subtitle={
        view.focus
          ? valued
            ? `Inside ${view.focus.name}, valued ${valued}`
            : `Inside ${view.focus.name}, as a share of it`
          : subtitles[mode]
      }
      action={
        lots.length ? (
          <ToggleButtonGroup
            size="small"
            exclusive
            value={mode}
            onChange={(_, next: HoldingMode | null) => next && show(next, null)}
            aria-label="Split investments by"
          >
            {modes.map((item) => (
              <ToggleButton key={item.id} value={item.id}>
                {item.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        ) : undefined
      }
    >
      {lots.length === 0 ? (
        <ChartEmpty>
          Connect Trading 212 or add an investment account to see how it is split.
        </ChartEmpty>
      ) : (
        <>
          <Box sx={{ containerType: "inline-size" }}>
            <Box
              sx={{
                display: "flex",
                alignItems: "flex-start",
                gap: 3,
                [stacked]: { flexDirection: "column", alignItems: "stretch", gap: 2.5 },
              }}
            >
              {/* Decoration to a screen reader: the list beside it carries every figure. */}
              <Box
                aria-hidden
                sx={{
                  position: "relative",
                  flexShrink: 0,
                  // Smaller in a narrow column, so the names beside it keep their room.
                  width: `clamp(150px, 34cqw, ${size}px)`,
                  aspectRatio: "1",
                  mt: 4,
                  [stacked]: { width: 172, mt: 0, mx: "auto" },
                }}
              >
                <Box
                  component="svg"
                  viewBox={`0 0 ${size} ${size}`}
                  sx={{
                    width: "100%",
                    height: "100%",
                    transform: "rotate(-90deg)",
                    display: "block",
                  }}
                >
                  {slices.map((slice) => (
                    <Tooltip
                      key={slice.id}
                      arrow
                      followCursor
                      title={`${slice.name} · ${chartMoney(slice.value)} · ${percent(slice.value / view.total)}`}
                    >
                      <Box
                        component="circle"
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke={slice.color}
                        strokeWidth={stroke}
                        strokeDasharray={slice.dash.array}
                        strokeDashoffset={slice.dash.offset}
                        onMouseEnter={() => setHover(slice.id)}
                        onMouseLeave={() => setHover(null)}
                        sx={{ opacity: slice.lit ? 1 : 0.28, ...fade }}
                      />
                    </Tooltip>
                  ))}
                </Box>
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    px: "19%",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    pointerEvents: "none",
                  }}
                >
                  <Typography
                    noWrap
                    color="text.secondary"
                    sx={{
                      fontSize: 12,
                      lineHeight: 1.25,
                      maxWidth: "100%",
                      [tight]: { fontSize: 11 },
                    }}
                  >
                    {view.focus?.short ?? "Invested"}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: "clamp(19px, 4.4cqw, 24px)",
                      lineHeight: 1.2,
                      fontWeight: 600,
                      letterSpacing: "-.5px",
                      [stacked]: { fontSize: 21 },
                    }}
                  >
                    {formatPounds(view.total)}
                  </Typography>
                  <Typography
                    noWrap
                    color="text.secondary"
                    sx={{ fontSize: 12, mt: 0.25, [tight]: { fontSize: 11 } }}
                  >
                    {view.focus
                      ? `${percent(view.total / view.grand)} of total`
                      : plural(view.holdings, "holding")}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ flex: "1 1 0", minWidth: 0 }}>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 1.5,
                    minHeight: 26,
                    mb: 1,
                    fontSize: 12,
                    color: "text.secondary",
                  }}
                >
                  {view.focus ? (
                    <ButtonBase
                      onClick={() => show(mode, null)}
                      sx={{
                        gap: 0.25,
                        ml: -0.75,
                        pl: 0.25,
                        pr: 1,
                        minHeight: 26,
                        borderRadius: 1,
                        color: "primary.main",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      <Icon name="back" size={14} width={2.2} />
                      {mode === "account" ? "All accounts" : "All types"}
                    </ButtonBase>
                  ) : (
                    <span>{plural(view.rows.length, view.noun)}</span>
                  )}
                  {view.rows.length > 5 && (
                    <Box component="span" sx={{ textAlign: "right" }}>
                      Largest 5 make up {percent(sum(view.rows.slice(0, 5)) / view.total)}
                    </Box>
                  )}
                </Box>
                <Box
                  component="ul"
                  onMouseLeave={() => setHover(null)}
                  sx={{
                    listStyle: "none",
                    m: 0,
                    p: 0,
                    display: "grid",
                    rowGap: 1.125,
                    ...(expanded && folded.length
                      ? { maxHeight: 264, overflowY: "auto", pr: 1, scrollbarWidth: "thin" }
                      : {}),
                  }}
                >
                  {listed.map((row) => {
                    const text = (
                      <RowText
                        color={row.color}
                        name={row.name}
                        detail={row.detail}
                        value={row.value}
                        share={percent(row.value / view.total)}
                      />
                    );
                    return (
                      <Box
                        component="li"
                        key={row.id}
                        onMouseEnter={() => setHover(row.id)}
                        sx={{ opacity: lit(row.id) ? 1 : 0.45, ...fade }}
                      >
                        {row.group ? (
                          <ButtonBase
                            onClick={() => show(mode, row.id)}
                            onFocus={() => setHover(row.id)}
                            onBlur={() => setHover(null)}
                            aria-label={`${row.name}, ${chartMoney(row.value)}, ${row.detail}. Show its holdings`}
                            sx={{ ...columns(true), borderRadius: 1 }}
                          >
                            {text}
                            <Box component="span" sx={{ display: "flex", color: "text.secondary" }}>
                              <Icon name="chevron" size={14} width={2.2} />
                            </Box>
                          </ButtonBase>
                        ) : (
                          <Box sx={columns(false)}>{text}</Box>
                        )}
                      </Box>
                    );
                  })}
                </Box>
                {folded.length > 0 &&
                  (expanded ? (
                    <Button
                      size="small"
                      onClick={() => setExpanded(false)}
                      sx={{ mt: 1, ml: -0.75 }}
                    >
                      Show the largest {shown.length}
                    </Button>
                  ) : (
                    <ButtonBase
                      onClick={() => {
                        setExpanded(true);
                        setHover(null);
                      }}
                      onMouseEnter={() => setHover(rest)}
                      onMouseLeave={() => setHover(null)}
                      sx={{
                        ...columns(false),
                        mt: 1.125,
                        pt: 1,
                        borderTop: 1,
                        borderColor: "divider",
                        opacity: lit(rest) ? 1 : 0.45,
                        ...fade,
                      }}
                    >
                      <RowText
                        color={foldedColor}
                        name={plural(folded.length, `smaller ${view.noun}`)}
                        detail={`Show all ${view.rows.length}`}
                        value={sum(folded)}
                        share={percent(sum(folded) / view.total)}
                        action
                      />
                    </ButtonBase>
                  ))}
              </Box>
            </Box>
          </Box>
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              columnGap: 1,
              mt: 2.5,
              fontSize: 12,
              color: "text.secondary",
            }}
          >
            <span>A type is read from each holding&rsquo;s name unless you set it.</span>
            <Button size="small" onClick={() => setEditing(true)} sx={{ fontSize: 12, ml: -0.5 }}>
              Edit types
            </Button>
          </Box>
          {editing && (
            <TypesDialog lots={lots} choices={choices} onClose={() => setEditing(false)} />
          )}
        </>
      )}
    </ChartFrame>
  );
}

const automatic = "automatic";
function TypesDialog({
  lots,
  choices,
  onClose,
}: {
  readonly lots: readonly HoldingLot[];
  readonly choices: {
    readonly types: Readonly<Record<string, InvestmentType>>;
    readonly version: number;
  };
  readonly onClose: () => void;
}) {
  const holdings = typedHoldings(lots);
  // Choices for holdings that are no longer held are kept, in case they come back.
  const [types, setTypes] = useState(choices.types);
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: () =>
      api.investments.saveTypes.mutate({ types: { ...types }, expectedVersion: choices.version }),
    onSuccess: () => {
      void refresh();
      onClose();
    },
  });
  const choose = (key: string, value: string) =>
    setTypes((current) => {
      const { [key]: _removed, ...others } = current;
      return value === automatic ? others : { ...others, [key]: value as InvestmentType };
    });
  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <DialogTitle>Investment types</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary" sx={{ fontSize: 13, mb: 2 }}>
            Each holding starts with a type read from its name. Set one here where that is wrong.
          </Typography>
          {save.isError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorMessage(save.error)}
            </Alert>
          )}
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", rowGap: 1.5 }}>
            {holdings.map((holding) => (
              <Box
                component="li"
                key={holding.key}
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "minmax(0,1fr) 250px" },
                  alignItems: "center",
                  gap: { xs: 0.75, sm: 2 },
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography noWrap title={holding.name} sx={{ fontSize: 14 }}>
                    {holding.name}
                  </Typography>
                  <Typography noWrap color="text.secondary" sx={{ fontSize: 12 }}>
                    {chartMoney(holding.value)} · {holding.held}
                  </Typography>
                </Box>
                <TextField
                  select
                  size="small"
                  fullWidth
                  value={types[holding.key] ?? automatic}
                  onChange={(event) => choose(holding.key, event.target.value)}
                  slotProps={{ htmlInput: { "aria-label": `Type of ${holding.name}` } }}
                >
                  <MenuItem value={automatic}>
                    Automatic · {investmentTypeLabels[holding.guess]}
                  </MenuItem>
                  {investmentTypes.map((type) => (
                    <MenuItem key={type} value={type}>
                      {investmentTypeLabels[type]}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" loading={save.isPending}>
            Save types
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
