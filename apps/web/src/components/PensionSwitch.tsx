import { FormControlLabel, Switch } from "@mui/material";
import { usePensions } from "../app/PensionProvider";

// The app-wide choice of whether pensions count, offered wherever a total depends on it.
export function PensionSwitch() {
  const pensions = usePensions();
  return (
    <FormControlLabel
      labelPlacement="start"
      label="Include pensions"
      control={
        <Switch
          size="small"
          checked={pensions.include}
          disabled={!pensions.ready}
          onChange={(_, checked) => pensions.set(checked)}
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
