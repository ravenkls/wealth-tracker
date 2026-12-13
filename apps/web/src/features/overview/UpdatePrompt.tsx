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
        mb: 2.5,
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 1.75,
        textAlign: "left",
        px: { xs: 2, sm: 2.5 },
        py: 1.75,
        borderRadius: "20px",
        border: 1,
        borderColor: "var(--app-accent)",
        bgcolor: "var(--app-accent-soft)",
        "&:focus-visible": { outline: "2px solid var(--app-accent)", outlineOffset: 2 },
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 40,
          height: 40,
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          bgcolor: "var(--app-accent)",
          color: "var(--app-on-accent)",
        }}
      >
        <Icon name="edit" size={20} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Update {month} balances</Typography>
        <Typography color="text.secondary" sx={{ fontSize: 12.5, mt: 0.25 }}>
          {detail}
        </Typography>
      </Box>
      <Box aria-hidden sx={{ color: "text.secondary", display: "grid", flexShrink: 0 }}>
        <Icon name="chevron" size={18} />
      </Box>
    </ButtonBase>
  );
}
