import { FormControlLabel, Switch } from "@mui/material";

// A labelled switch in a pill, for a choice that changes the figures beside it.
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
        gap: 0.75,
        pl: 1.5,
        pr: 0.75,
        minHeight: 40,
        border: 1,
        borderColor: "divider",
        borderRadius: 999,
        flexShrink: 0,
      }}
    />
  );
}
