import { Box, ButtonBase } from "@mui/material";
import type { ReactNode } from "react";
import { Icon } from "../../components/Icon";
import type { AmountKey } from "../../lib/amountEntry";

const key = {
  display: "grid",
  placeItems: "center",
  borderRadius: "16px",
  bgcolor: "var(--app-key)",
  boxShadow: "inset 0 0 0 1px var(--app-line)",
  fontSize: 24,
  fontWeight: 500,
  touchAction: "manipulation",
  userSelect: "none",
  "&:active": { bgcolor: "var(--app-line-strong)" },
  "&.Mui-disabled": { opacity: 0.35 },
} as const;
const quiet = {
  ...key,
  bgcolor: "transparent",
  color: "text.secondary",
  fontSize: 19,
  fontWeight: 650,
} as const;

/** A money keypad with a sign key, because phone number pads cannot type a minus. */
export function Keypad({
  onKey,
  onSign,
  onNext,
  nextLabel,
  negative,
  signed,
}: {
  readonly onKey: (key: AmountKey) => void;
  readonly onSign: () => void;
  readonly onNext: () => void;
  readonly nextLabel: string;
  readonly negative: boolean;
  readonly signed: boolean;
}) {
  const digit = (value: AmountKey): ReactNode => (
    <ButtonBase key={value} sx={key} onClick={() => onKey(value)}>
      {value}
    </ButtonBase>
  );
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(3, 1fr) 1.08fr",
        gridAutoRows: 56,
        gap: 1,
        "@media (max-height: 700px)": { gridAutoRows: 48, gap: 0.75 },
      }}
    >
      {(["1", "2", "3"] as const).map(digit)}
      <ButtonBase sx={quiet} aria-label="Delete" onClick={() => onKey("back")}>
        <Icon name="erase" size={24} />
      </ButtonBase>
      {(["4", "5", "6"] as const).map(digit)}
      <ButtonBase
        sx={{
          ...quiet,
          ...(negative
            ? {
                bgcolor: "var(--app-neg-soft)",
                color: "error.main",
                boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent)",
              }
            : {}),
        }}
        aria-label="Switch between positive and negative"
        aria-pressed={negative}
        disabled={!signed}
        onClick={onSign}
      >
        +/−
      </ButtonBase>
      {(["7", "8", "9"] as const).map(digit)}
      <ButtonBase
        onClick={onNext}
        sx={{
          ...key,
          gridRow: "span 2",
          alignContent: "center",
          gap: 0.75,
          bgcolor: "primary.main",
          boxShadow: "none",
          color: "primary.contrastText",
          fontSize: 16,
          fontWeight: 650,
          "&:active": { filter: "brightness(0.92)" },
        }}
      >
        {nextLabel}
        <Icon name={nextLabel === "Next" ? "next" : "check"} size={22} width={2} />
      </ButtonBase>
      {([".", "0", "00"] as const).map(digit)}
    </Box>
  );
}
