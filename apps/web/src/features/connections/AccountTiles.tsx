import { Box, ButtonBase, IconButton, Tooltip, Typography } from "@mui/material";
import { accountAsset, formatGbp, formatMonth, pence } from "@wealth/domain";
import type { Month, Snapshot } from "@wealth/domain";
import { colors } from "../../components/charts/chartData";
import { Icon } from "../../components/Icon";
import type { ConnectionRow } from "./connectionRows";

const assetOf = (row: ConnectionRow) =>
  row.trading
    ? "investments"
    : (row.manual ?? row.synced)
      ? accountAsset((row.manual ?? row.synced)!.kind)
      : null;

// What an account was worth in each recorded month, oldest first, up to the last month before
// this one. A broker account shown holding by holding has no history of its own.
export function tileHistory(
  row: ConnectionRow,
  snapshots: readonly Pick<Snapshot, "month" | "balances" | "investments">[],
  currentMonth: Month,
) {
  const recorded = [...snapshots]
    .filter((snapshot) => snapshot.month < currentMonth)
    .sort((a, b) => a.month.localeCompare(b.month))
    .flatMap((snapshot) => {
      const value = row.trading
        ? snapshot.investments.find((item) => item.connectionId === row.id)?.total
        : snapshot.balances.find((item) => item.accountId === row.id)?.balance;
      return value === undefined ? [] : [{ month: snapshot.month, value }];
    })
    .slice(-12);
  const last = recorded.at(-1);
  return {
    values: [...recorded.map((item) => item.value), ...(row.total === null ? [] : [row.total])],
    since:
      last && row.total !== null ? { month: last.month, change: row.total - last.value } : null,
  };
}

// The line an account has drawn, stretched to the width of its tile.
function Trend({
  values,
  colour,
}: {
  readonly values: readonly number[];
  readonly colour: string;
}) {
  if (values.length < 2) return <Box sx={{ height: 34 }} />;
  const low = Math.min(...values),
    range = Math.max(...values) - low || 1;
  const points = values
    .map(
      (value, index) =>
        `${((index / (values.length - 1)) * 100).toFixed(1)} ${(28 - ((value - low) / range) * 26).toFixed(1)}`,
    )
    .join(" L");
  return (
    <Box
      component="svg"
      aria-hidden
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      sx={{ display: "block", width: "100%", height: 34, overflow: "visible" }}
    >
      <path
        d={`M${points}`}
        fill="none"
        stroke={colour}
        strokeWidth={1.8}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </Box>
  );
}

const tile = {
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: 1.75,
  minWidth: 0,
  px: 2.25,
  pt: 2.25,
  pb: 2,
  borderRadius: "18px",
  border: 1,
  borderColor: "divider",
  bgcolor: "background.paper",
  transition: "transform .15s, border-color .15s",
  "@media (hover: hover)": {
    "&:hover": { transform: "translateY(-2px)", borderColor: "var(--app-line-strong)" },
  },
} as const;

// One account as something you can pick up: what it holds, how that has moved, where the
// figure comes from. The whole tile opens it; the dots open everything else you can do.
export function AccountTile({
  row,
  snapshots,
  currentMonth,
  disabled,
  onOpen,
  onMenu,
}: {
  readonly row: ConnectionRow;
  readonly snapshots: readonly Pick<Snapshot, "month" | "balances" | "investments">[];
  readonly currentMonth: Month;
  readonly disabled: boolean;
  readonly onOpen: () => void;
  readonly onMenu: (anchor: HTMLElement) => void;
}) {
  const asset = assetOf(row);
  const colour = asset ? colors[asset] : "var(--app-faint)";
  const { values, since } = tileHistory(row, snapshots, currentMonth);
  const archived = !!row.manual?.archived;
  const label = `${row.name}${row.detail ? ` (${row.detail})` : ""}`;
  return (
    <Box component="li" sx={{ ...tile, opacity: archived ? 0.6 : 1 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
        <Box
          aria-hidden
          sx={{ width: 9, height: 9, borderRadius: "3px", bgcolor: colour, flexShrink: 0 }}
        />
        <ButtonBase
          onClick={onOpen}
          disabled={disabled}
          sx={{
            minWidth: 0,
            flex: "0 1 auto",
            justifyContent: "flex-start",
            textAlign: "left",
            fontSize: 14,
            fontWeight: 600,
            borderRadius: "6px",
            // The name is the button; this stretches it over the whole tile.
            "&::after": { content: '""', position: "absolute", inset: 0, borderRadius: "18px" },
            "&:focus-visible::after": { outline: "2px solid var(--app-accent)", outlineOffset: 2 },
            "&:focus-visible": { outline: "none" },
          }}
        >
          <Box
            component="span"
            sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {row.name}
          </Box>
        </ButtonBase>
        {row.warning && (
          <Tooltip title={row.warning}>
            <IconButton
              size="small"
              aria-label={`Warning: ${row.warning}`}
              sx={{ p: 0.25, color: "warning.main", zIndex: 1 }}
            >
              <Icon name="warning" size={16} />
            </IconButton>
          </Tooltip>
        )}
        <IconButton
          size="small"
          disabled={disabled}
          aria-label={`Actions for ${label}`}
          aria-haspopup="menu"
          onClick={(event) => onMenu(event.currentTarget)}
          sx={{ ml: "auto", mr: -0.75, my: -0.5, zIndex: 1 }}
        >
          <Icon name="dots" size={18} width={2.4} />
        </IconButton>
      </Box>
      {row.total === null ? (
        // A connection with nothing tracked yet has no figure, only what to do next.
        <Typography color="text.secondary" sx={{ fontSize: 14, lineHeight: 1.5, minHeight: 53 }}>
          {row.detail ?? row.warning ?? "No balance yet"}
        </Typography>
      ) : (
        <Box sx={{ display: "grid", gap: 0.5, minWidth: 0 }}>
          <Typography
            noWrap
            sx={{
              fontSize: 27,
              fontWeight: 600,
              letterSpacing: "-.8px",
              lineHeight: 1.15,
              color: row.total < 0 ? "error.main" : "text.primary",
            }}
          >
            {formatGbp(row.total)}
          </Typography>
          <Typography noWrap color="text.secondary" sx={{ fontSize: 12.5, minHeight: 18 }}>
            {since ? (
              <>
                {since.change !== 0 && (
                  <Box
                    component="span"
                    sx={{
                      fontWeight: 650,
                      color: since.change > 0 ? "success.main" : "error.main",
                    }}
                  >
                    {since.change > 0 ? "▲" : "▼"} {formatGbp(pence(Math.abs(since.change)))}{" "}
                  </Box>
                )}
                {since.change === 0 ? "No change " : since.change > 0 ? "up " : "down "}
                since {formatMonth(since.month).split(" ")[0]}
              </>
            ) : (
              (row.detail ?? (archived ? "Archived" : "Not in a recorded month yet"))
            )}
          </Typography>
        </Box>
      )}
      <Trend values={values} colour={colour} />
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          gap: 1.25,
          mt: "auto",
          pt: 1.5,
          borderTop: 1,
          borderColor: "divider",
          fontSize: 12.5,
          color: "text.secondary",
        }}
      >
        <Box
          component="span"
          sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {archived ? "Archived" : row.type} · {row.provider}
        </Box>
        {row.fetchedAt && (
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {new Date(row.fetchedAt).toLocaleString("en-GB", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
}

// The empty place at the end of the tiles, where the next account goes.
export function AddAccountTile({ onClick }: { readonly onClick: (anchor: HTMLElement) => void }) {
  return (
    <Box component="li" sx={{ display: "flex", minWidth: 0 }}>
      <ButtonBase
        aria-haspopup="menu"
        onClick={(event) => onClick(event.currentTarget)}
        sx={{
          flex: 1,
          flexDirection: "column",
          gap: 1.25,
          minHeight: 180,
          px: 2,
          borderRadius: "18px",
          border: "1px dashed var(--app-line-strong)",
          color: "text.secondary",
          fontSize: 13.5,
          fontWeight: 600,
          textAlign: "center",
          transition: "color .15s, border-color .15s",
          "&:hover": { color: "text.primary", borderColor: "var(--app-accent)" },
        }}
      >
        <Icon name="plus" size={20} width={2} />
        Connect a bank or add by hand
      </ButtonBase>
    </Box>
  );
}

export const tileGrid = {
  listStyle: "none",
  m: 0,
  p: 0,
  display: "grid",
  gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(auto-fill, minmax(260px, 1fr))" },
  gap: 1.75,
} as const;
