import { ButtonBase, InputAdornment, TextField } from "@mui/material";
import { parseGbp } from "@wealth/domain";
import type { Pence } from "@wealth/domain";
import { cleanAmount, isNegative, toggleSign } from "../lib/amountEntry";

/**
 * Switches an amount between positive and negative. Phone number pads have no minus key, so
 * touch devices get this button; with a hardware keyboard the minus key does the same job.
 */
export function SignToggle({
  value,
  onChange,
  label,
  always = false,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;
  readonly always?: boolean;
}) {
  const negative = isNegative(value);
  return (
    <ButtonBase
      aria-label={`Make ${label} ${negative ? "positive" : "negative"}`}
      aria-pressed={negative}
      // Keeps the field focused so the on-screen keyboard stays open.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onChange(toggleSign(value))}
      sx={{
        display: always ? "inline-grid" : "none",
        "@media (pointer: coarse)": { display: "inline-grid" },
        placeItems: "center",
        flexShrink: 0,
        minWidth: 38,
        height: 30,
        mr: 1,
        px: 0.5,
        borderRadius: "8px",
        bgcolor: negative ? "var(--app-neg-soft)" : "var(--app-raised)",
        boxShadow: negative
          ? "inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent)"
          : "inset 0 0 0 1px var(--app-line-strong)",
        color: negative ? "error.main" : "text.secondary",
        fontSize: 13,
        fontWeight: 650,
        lineHeight: 1,
      }}
    >
      +/−
    </ButtonBase>
  );
}

export function MoneyField({
  label,
  value,
  onChange,
  required = false,
  helperText,
  allowNegative = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly required?: boolean;
  readonly helperText?: string;
  readonly allowNegative?: boolean;
}) {
  return (
    <TextField
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required={required}
      size="small"
      fullWidth
      {...(helperText ? { helperText } : {})}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              {allowNegative && <SignToggle value={value} onChange={onChange} label={label} />}£
            </InputAdornment>
          ),
        },
        htmlInput: { inputMode: "decimal" },
      }}
    />
  );
}
export function moneyInput(value: number | null | undefined) {
  return value === null || value === undefined ? "" : (value / 100).toFixed(2);
}
export function readMoney(value: string, label: string): Pence {
  try {
    return parseGbp(cleanAmount(value));
  } catch {
    throw new Error(`${label}: enter an amount with up to two decimal places.`);
  }
}
export function nullableMoney(value: string, label: string): Pence | null {
  return value.trim() === "" ? null : readMoney(value, label);
}
