import { Box, ButtonBase, Typography } from "@mui/material";
import { formatMonth, hasManualBalance } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import type { AppData } from "../../lib/data";

const shortDate = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });

// Says whether this month still needs recording, and opens the update screen either way.
export function UpdatePrompt({
  data,
  onRecord,
}: {
  readonly data: AppData;
  readonly onRecord: () => void;
}) {
  const latest = data.snapshots.at(-1);
  if (!latest) return null;
  const month = formatMonth(data.currentMonth).split(" ")[0];
  const recorded = latest.month === data.currentMonth;
  const toCheck = data.accounts.filter(
    (account) => !account.archived && hasManualBalance(account),
  ).length;
  const updated = shortDate(latest.capturedAt ?? latest.updatedAt);
  const detail = recorded
    ? `Last updated ${updated} · update again`
    : [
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
        mt: 2,
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 1.75,
        textAlign: "left",
        px: { xs: 2, sm: 2.5 },
        py: 1.75,
        borderRadius: "20px",
        border: 1,
        borderColor: recorded ? "divider" : "var(--app-accent)",
        bgcolor: recorded ? "var(--app-surface)" : "var(--app-accent-soft)",
        transition: "background-color .15s",
        "&:hover": { bgcolor: recorded ? "var(--app-raised)" : "var(--app-accent-soft)" },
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
          bgcolor: recorded ? "var(--app-pos-soft)" : "var(--app-accent)",
          color: recorded ? "success.main" : "var(--app-on-accent)",
        }}
      >
        <Icon name={recorded ? "check" : "edit"} size={20} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 600 }}>
          {recorded ? `${month} balances recorded` : `Update ${month} balances`}
        </Typography>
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
