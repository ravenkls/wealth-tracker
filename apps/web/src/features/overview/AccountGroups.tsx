import { Box, Button, Paper, Typography } from "@mui/material";
import { Link } from "react-router";
import { accountAsset, formatGbp, formatMonth, pence, sumMoney } from "@wealth/domain";
import type { ManualAccountKind, Pence, Snapshot } from "@wealth/domain";
import { formatSignedGbp } from "../../lib/money";
import type { AssetKind } from "./assetSelection";

const groups: readonly [ManualAccountKind, string][] = [
  ["cash", "Cash"],
  ["debt", "Debts"],
  ["investment", "Investments"],
  ["pension", "Pensions"],
];

interface Row {
  id: string;
  name: string;
  kind: ManualAccountKind;
  value: Pence;
  synced: boolean;
  change: Pence | null;
}

// The latest snapshot's accounts, gathered by type with a subtotal for each.
export function AccountGroups({
  latest,
  previous,
  assets,
}: {
  readonly latest: Snapshot;
  readonly previous: Snapshot | undefined;
  readonly assets: readonly AssetKind[];
}) {
  const before = new Map<string, Pence>([
    ...(previous?.balances.map((row) => [row.accountId, row.balance] as const) ?? []),
    ...(previous?.investments.map((row) => [row.connectionId, row.total] as const) ?? []),
  ]);
  const change = (id: string, value: Pence) =>
    before.has(id) ? pence(value - before.get(id)!) : null;
  const rows: Row[] = [
    ...latest.balances.map((row) => ({
      id: row.accountId,
      name: row.name,
      kind: row.kind,
      value: row.balance,
      synced: !!row.automation,
      change: change(row.accountId, row.balance),
    })),
    ...latest.investments.map((row) => ({
      id: row.connectionId,
      name: row.name,
      kind: "investment" as const,
      value: row.total,
      synced: true,
      change: change(row.connectionId, row.total),
    })),
  ].filter((row) => assets.includes(accountAsset(row.kind)));
  const shown = groups
    .map(([kind, label]) => ({ kind, label, members: rows.filter((row) => row.kind === kind) }))
    .filter((group) => group.members.length);
  return (
    <Box component="section" aria-labelledby="overview-accounts" sx={{ mt: 4 }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1.5 }}>
        <Box>
          <Typography id="overview-accounts" component="h2" sx={{ fontSize: 17, fontWeight: 550 }}>
            Accounts
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 12, mt: 0.25 }}>
            {previous
              ? `Changes since ${formatMonth(previous.month)}`
              : `${formatMonth(latest.month)} snapshot`}
          </Typography>
        </Box>
        <Button component={Link} to="/accounts" size="small" sx={{ mr: -1 }}>
          Manage
        </Button>
      </Box>
      {latest.source === "historical" ? (
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          This month was entered as totals, so there are no account balances to list.
        </Typography>
      ) : !shown.length ? (
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          No accounts were recorded for the selected assets.
        </Typography>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "minmax(0,1fr)",
              sm: "repeat(2,minmax(0,1fr))",
              xl: `repeat(${Math.min(4, shown.length)},minmax(0,1fr))`,
            },
            gap: { xs: 2.5, sm: 3 },
            alignItems: "start",
          }}
        >
          {shown.map((group) => (
            <Box key={group.kind}>
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: 2,
                  px: 0.5,
                  mb: 1,
                }}
              >
                <Typography
                  component="h3"
                  color="text.secondary"
                  sx={{ fontSize: 13, fontWeight: 600 }}
                >
                  {group.label}
                </Typography>
                <Typography
                  color="text.secondary"
                  sx={{ fontSize: 13, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}
                >
                  {formatGbp(sumMoney(group.members.map((row) => row.value)))}
                </Typography>
              </Box>
              <Paper variant="outlined" component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
                {group.members.map((row, index) => (
                  <Box
                    component="li"
                    key={row.id}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 2,
                      px: 2,
                      py: 1.5,
                      borderTop: index ? 1 : 0,
                      borderColor: "divider",
                    }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        sx={{ fontSize: 14.5, fontWeight: 500, overflowWrap: "anywhere" }}
                      >
                        {row.name}
                      </Typography>
                      <Typography color="text.secondary" sx={{ fontSize: 12, mt: 0.25 }}>
                        {[
                          row.synced ? "Synced" : null,
                          row.change === null
                            ? "New this month"
                            : row.change === 0
                              ? "No change"
                              : formatSignedGbp(row.change),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Typography>
                    </Box>
                    <Typography
                      sx={{
                        fontSize: 15,
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                        fontVariantNumeric: "tabular-nums",
                        color: row.value < 0 ? "error.main" : "text.primary",
                      }}
                    >
                      {formatGbp(row.value)}
                    </Typography>
                  </Box>
                ))}
              </Paper>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
