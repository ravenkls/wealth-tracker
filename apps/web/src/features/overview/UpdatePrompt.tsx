import { Box, ButtonBase, Typography } from "@mui/material";
import { formatMonth, hasManualBalance } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import type { AppData } from "../../lib/data";

// Shown while this month still needs recording; opens the update screen.
export function UpdatePrompt({
  data,
  onRecord,
}: {
  readonly data: AppData;
  readonly onRecord: () => void;
}) {
  const latest = data.snapshots.at(-1);
  if (!latest || latest.month === data.currentMonth) return null;
  const month = formatMonth(data.currentMonth).split(" ")[0];
  const toCheck = data.accounts.filter(
    (account) => !account.archived && hasManualBalance(account),
  ).length;
  const detail = [
    toCheck
      ? `${toCheck} ${toCheck === 1 ? "balance" : "balances"} to check`
      : "Synced balances are fetched for you",
    `last recorded ${
      latest.month.slice(0, 4) === data.currentMonth.slice(0, 4)
        ? formatMonth(latest.month).split(" ")[0]
        : formatMonth(latest.month)
    }`,
  ].join(" · ");
  return (
    <ButtonBase
      onClick={onRecord}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.25,
        textAlign: "left",
        minHeight: 44,
        maxWidth: "100%",
        width: { xs: "100%", sm: "auto" },
        pl: 2,
        pr: 1.25,
        py: 0.75,
        borderRadius: "22px",
        border: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        fontSize: 13.5,
        transition: "border-color .15s",
        "&:hover": { borderColor: "var(--app-accent)" },
        "&:focus-visible": { outline: "2px solid var(--app-accent)", outlineOffset: 2 },
      }}
    >
      <Box aria-hidden sx={{ color: "primary.main", display: "grid", flexShrink: 0 }}>
        <Icon name="edit" size={16} width={1.8} />
      </Box>
      <Typography component="span" sx={{ flex: 1, minWidth: 0, fontSize: 13.5 }}>
        <Box component="span" sx={{ fontWeight: 600 }}>
          Update {month} balances
        </Box>
        <Box component="span" sx={{ color: "text.secondary" }}>
          {" · "}
          {detail}
        </Box>
      </Typography>
      <Box aria-hidden sx={{ color: "text.secondary", display: "grid", flexShrink: 0 }}>
        <Icon name="chevron" size={16} />
      </Box>
    </ButtonBase>
  );
}
