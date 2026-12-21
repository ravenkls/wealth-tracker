import { FormControlLabel, Switch } from "@mui/material";

// A labelled switch, for a choice that changes the figures beside it.
export function SwitchPill({
  label,
  checked,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <FormControlLabel
      labelPlacement="start"
      label={label}
      control={
        <Switch
          size="small"
          checked={checked}
          disabled={!!disabled}
          onChange={(_, next) => onChange(next)}
        />
      }
      slotProps={{ typography: { sx: { fontSize: 13, fontWeight: 550, whiteSpace: "nowrap" } } }}
      sx={{
        m: 0,
        gap: 0.5,
        minHeight: 40,
        flexShrink: 0,
        color: checked ? "text.primary" : "text.secondary",
      }}
    />
  );
}
