import { ConnectEnduteDialog } from "./EnduteDialogs";
import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  SvgIcon,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { SectionTitle, sectionRule } from "../../components/open";
import { AccountTile, AddAccountTile, tileGrid } from "./AccountTiles";
import { Icon } from "../../components/Icon";
import { RenameAccountDialog } from "./RenameAccountDialog";
import { formatGbp, type ManualAccount } from "@wealth/domain";
import { ConnectMonzoDialog, ManageBankDialog } from "./MonzoDialogs";
import { ConnectTradingDialog, ManageTradingDialog } from "./TradingDialogs";
import { bankRows, tradingRows, manualRows, type ConnectionRow } from "./connectionRows";
import { moneyGroupTotal } from "../../components/table/groupTotals";
import { DataTable } from "../../components/table/DataTable";
import { useTableSave } from "../../components/table/useTableSave";
import { api } from "../../lib/api";
import type { AppData } from "../../lib/data";

const viewKey = "wealth.accounts.view";

export function ConnectionsPanel({
  data,
  onAddManual,
  onEditManual,
}: {
  readonly data: AppData;
  readonly onAddManual: () => void;
  readonly onEditManual: (account: ManualAccount) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  // Tiles to look at, the table to sort, group and reorder. The choice stays on this device.
  const [view, setView] = useState<"tiles" | "table">(() =>
    localStorage.getItem(viewKey) === "table" ? "table" : "tiles",
  );
  const [renaming, setRenaming] = useState<ManualAccount | null>(null);
  const saving = useTableSave();
  const [enduteConnect, setEnduteConnect] = useState(false);
  const [open, setOpen] = useState(false);
  const [connectAnchor, setConnectAnchor] = useState<HTMLElement | null>(null);
  const [rowMenu, setRowMenu] = useState<{ anchor: HTMLElement; row: ConnectionRow } | null>(null);
  const [tradingId, setTradingId] = useState<string | null>(null);
  const [monzoConnect, setMonzoConnect] = useState<string | null>(null);
  const [monzoId, setMonzoId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("monzo"),
  );
  const [callbackError, setCallbackError] = useState(() =>
    new URLSearchParams(window.location.search).has("monzoError"),
  );
  const bank = data.bankConnections.find((item) => item.id === monzoId);
  const trading = data.connections.find((item) => item.id === tradingId);
  const closeMonzo = () => {
    setMonzoId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("monzo");
    url.searchParams.delete("monzoError");
    window.history.replaceState(null, "", url);
  };
  const rows = [
    ...data.connections.flatMap(tradingRows),
    ...bankRows(data.bankConnections, data.accounts),
    ...manualRows(data.accounts, data.snapshots, showArchived),
  ];
  // Tiles keep the order the table was dragged into.
  const order = data.preferences.find((item) => item.id === "connections")?.preferences.rowOrder;
  const ranks = new Map((order ?? []).map((id, index) => [id, index]));
  const tiles = [...rows].sort(
    (a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity),
  );
  const active = rows.filter((row) => !row.manual?.archived).length;
  const archived = data.accounts.filter((account) => account.archived).length;
  const openRow = (row: ConnectionRow) => {
    if (row.manual) onEditManual(row.manual);
    else if (row.trading) setTradingId(row.trading.id);
    else if (row.bankId) setMonzoId(row.bankId);
  };
  return (
    <>
      <Box component="section" aria-label="Your accounts" sx={sectionRule}>
        <SectionTitle
          title="Your accounts"
          detail={`${active} active${archived ? ` · ${archived} archived` : ""}`}
        >
          <Stack
            direction="row"
            useFlexGap
            sx={{ alignItems: "center", flexWrap: "wrap", gap: "8px 12px" }}
          >
            {archived > 0 && (
              <Button size="small" onClick={() => setShowArchived((value) => !value)}>
                {showArchived ? "Hide archived" : "Show archived"}
              </Button>
            )}
            <ToggleButtonGroup
              size="small"
              exclusive
              value={view}
              aria-label="Show accounts as"
              onChange={(_, next: typeof view | null) => {
                if (!next) return;
                setView(next);
                localStorage.setItem(viewKey, next);
              }}
            >
              <ToggleButton value="tiles">Tiles</ToggleButton>
              <ToggleButton value="table">Table</ToggleButton>
            </ToggleButtonGroup>
            <Button
              id="connect-account-button"
              variant="outlined"
              startIcon={<Icon name="plus" size={15} width={2.2} />}
              aria-haspopup="menu"
              aria-controls={connectAnchor ? "connect-account-menu" : undefined}
              aria-expanded={!!connectAnchor}
              onClick={(event) => setConnectAnchor(event.currentTarget)}
            >
              Add account
            </Button>
          </Stack>
        </SectionTitle>
        {callbackError && (
          <Alert
            severity="error"
            onClose={() => {
              setCallbackError(false);
              closeMonzo();
            }}
            sx={{ mb: 2 }}
          >
            Monzo connection could not be completed. Check your confidential client and redirect
            URI, then connect again.
          </Alert>
        )}
        {saving.status}
        {view === "tiles" ? (
          <Box component="ul" aria-label="Tracked accounts" sx={tileGrid}>
            {tiles.map((row) => (
              <AccountTile
                key={row.id}
                row={row}
                snapshots={data.snapshots}
                currentMonth={data.currentMonth}
                disabled={saving.disabled}
                onOpen={() => openRow(row)}
                onMenu={(anchor) => setRowMenu({ anchor, row })}
              />
            ))}
            <AddAccountTile onClick={setConnectAnchor} />
          </Box>
        ) : (
          <DataTable
            id="connections"
            label="Tracked accounts"
            data={data}
            rows={rows}
            rowId={(row) => row.id}
            reorder
            disabled={saving.disabled}
            columns={[
              {
                id: "name",
                label: "Account",
                value: (row) => row.name,
                render: (row) => (
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                      <Typography sx={{ fontSize: 14 }}>{row.name}</Typography>
                      {row.warning && (
                        <Tooltip title={row.warning}>
                          <IconButton
                            size="small"
                            aria-label={`Warning: ${row.warning}`}
                            sx={{ p: 0.25, color: "warning.main" }}
                          >
                            <Icon name="warning" size={16} />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Stack>
                    {row.detail && (
                      <Typography
                        color="text.secondary"
                        sx={{ fontSize: 12, maxWidth: 280, whiteSpace: "normal" }}
                      >
                        {row.detail}
                      </Typography>
                    )}
                  </Box>
                ),
              },
              { id: "provider", label: "Provider", groupable: true, value: (row) => row.provider },
              { id: "type", label: "Type", groupable: true, value: (row) => row.type },
              {
                id: "value",
                mobile: "value",
                label: "Value",
                align: "right",
                value: (row) => row.total,
                aggregate: (items) => {
                  const balances = items.filter((row) => row.type !== "Connection");
                  return balances.length ? moneyGroupTotal(balances, (row) => row.total) : "—";
                },
                render: (row) => (row.total === null ? "—" : formatGbp(row.total)),
              },
              {
                id: "valued",
                mobile: "hidden",
                label: "Last updated",
                value: (row) => row.fetchedAt,
                render: (row) =>
                  row.fetchedAt
                    ? new Date(row.fetchedAt).toLocaleString("en-GB", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—",
              },
              {
                id: "history",
                label: "Cash history",
                value: (row) =>
                  row.trading
                    ? (row.trading.history.error ??
                      (row.trading.history.completedAt ? "Up to date" : "Reading…"))
                    : "—",
                render: (row) => (
                  <Typography
                    sx={{ fontSize: 12, maxWidth: 240, whiteSpace: "normal" }}
                    color={row.trading?.history.error ? "warning.main" : "text.secondary"}
                  >
                    {row.trading
                      ? (row.trading.history.error ??
                        (row.trading.history.completedAt ? "Up to date" : "Reading…"))
                      : "—"}
                  </Typography>
                ),
              },
              {
                id: "status",
                label: "Status",
                groupable: true,
                value: (row) => {
                  if (row.manual?.archived) return "Archived";
                  if (row.manual?.automation) return "Unsynced";
                  if (row.trading?.disconnected) return "Disconnected";
                  const status = data.bankConnections.find(
                    (connection) => connection.id === row.bankId,
                  )?.status;
                  if (status === "reconnect") return "Reconnect";
                  if (status === "awaiting-approval") return "Awaiting approval";
                  return "Active";
                },
              },
              {
                id: "actions",
                label: "Actions",
                sortable: false,
                align: "right",
                value: () => "",
                render: (row) => (
                  <IconButton
                    size="small"
                    disabled={saving.disabled}
                    aria-label={`Actions for ${row.name}${row.detail ? ` (${row.detail})` : ""}`}
                    aria-haspopup="menu"
                    aria-controls={
                      rowMenu?.row.id === row.id ? "connection-actions-menu" : undefined
                    }
                    aria-expanded={rowMenu?.row.id === row.id}
                    onClick={(event) => setRowMenu({ anchor: event.currentTarget, row })}
                  >
                    <SvgIcon fontSize="small">
                      <circle cx="5" cy="12" r="2" />
                      <circle cx="12" cy="12" r="2" />
                      <circle cx="19" cy="12" r="2" />
                    </SvgIcon>
                  </IconButton>
                ),
              },
            ]}
          />
        )}
      </Box>
      <Menu
        id="connect-account-menu"
        anchorEl={connectAnchor}
        open={!!connectAnchor}
        onClose={() => setConnectAnchor(null)}
        slotProps={{ list: { "aria-labelledby": "connect-account-button" } }}
      >
        <MenuItem
          onClick={() => {
            setConnectAnchor(null);
            onAddManual();
          }}
        >
          Add manual account
        </MenuItem>
        <MenuItem
          onClick={() => {
            setConnectAnchor(null);
            setMonzoConnect("");
          }}
        >
          Connect Monzo
        </MenuItem>
        <MenuItem
          onClick={() => {
            setConnectAnchor(null);
            setEnduteConnect(true);
          }}
        >
          Connect Endute Connect
        </MenuItem>
        <MenuItem
          onClick={() => {
            setConnectAnchor(null);
            setOpen(true);
          }}
        >
          Connect Trading 212
        </MenuItem>
      </Menu>
      <Menu
        id="connection-actions-menu"
        anchorEl={rowMenu?.anchor ?? null}
        open={!!rowMenu}
        onClose={() => setRowMenu(null)}
      >
        {rowMenu?.row.manual
          ? [
              <MenuItem
                key="edit"
                onClick={() => {
                  if (rowMenu.row.manual) onEditManual(rowMenu.row.manual);
                  setRowMenu(null);
                }}
              >
                Edit account
              </MenuItem>,
              <MenuItem
                key="archive"
                onClick={() => {
                  const account = rowMenu.row.manual;
                  setRowMenu(null);
                  if (account)
                    void saving
                      .save(() =>
                        api.accounts.save.mutate({
                          ...account,
                          archived: !account.archived,
                          expectedVersion: account.version,
                        }),
                      )
                      .catch(() => {});
                }}
              >
                {rowMenu.row.manual.archived ? "Restore account" : "Archive account"}
              </MenuItem>,
            ]
          : [
              rowMenu?.row.synced && (
                <MenuItem
                  key="rename"
                  onClick={() => {
                    setRenaming(rowMenu.row.synced ?? null);
                    setRowMenu(null);
                  }}
                >
                  Rename account
                </MenuItem>
              ),
              <MenuItem
                key="manage"
                onClick={() => {
                  if (rowMenu?.row.trading) setTradingId(rowMenu.row.trading.id);
                  else if (rowMenu?.row.bankId) setMonzoId(rowMenu.row.bankId);
                  setRowMenu(null);
                }}
              >
                {`Manage ${rowMenu?.row.provider ?? "connection"}`}
              </MenuItem>,
            ]}
      </Menu>
      {monzoConnect !== null && (
        <ConnectMonzoDialog
          {...(monzoConnect ? { connectionId: monzoConnect } : {})}
          onClose={() => setMonzoConnect(null)}
        />
      )}
      {bank && monzoConnect === null && !enduteConnect && (
        <ManageBankDialog
          key={bank.id}
          connection={bank}
          data={data}
          onClose={closeMonzo}
          onReconnect={() => {
            closeMonzo();
            if (bank.provider === "endute") setEnduteConnect(true);
            else setMonzoConnect(bank.id);
          }}
        />
      )}
      {trading && (
        <ManageTradingDialog
          key={trading.id}
          connection={trading}
          onClose={() => setTradingId(null)}
        />
      )}
      {enduteConnect && (
        <ConnectEnduteDialog
          expectedVersion={
            data.bankConnections.find((connection) => connection.provider === "endute")?.version ??
            0
          }
          onClose={() => setEnduteConnect(false)}
          onConnected={() => {
            setEnduteConnect(false);
            setMonzoId("endute");
          }}
        />
      )}
      {open && <ConnectTradingDialog onClose={() => setOpen(false)} />}
      {renaming && <RenameAccountDialog account={renaming} onClose={() => setRenaming(null)} />}
    </>
  );
}
