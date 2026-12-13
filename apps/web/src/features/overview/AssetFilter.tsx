import { Checkbox, FormControl, ListItemText, MenuItem, Select } from "@mui/material";
import { allAssets, assetOptions, selectedAssets } from "./assetSelection";
import type { AssetKind } from "./assetSelection";

export function AssetFilter({
  value,
  onChange,
}: {
  readonly value: AssetKind[];
  readonly onChange: (value: AssetKind[]) => void;
}) {
  return (
    <FormControl
      size="small"
      sx={{ minWidth: { xs: 0, sm: 148 }, flex: { xs: "1 1 110px", sm: "none" } }}
    >
      <Select
        multiple
        inputProps={{ "aria-label": "Net-worth assets" }}
        // Sized to sit beside the range buttons on a phone without clipping its label.
        sx={{ "& .MuiSelect-select": { fontSize: 14, pl: 1.5 } }}
        value={value}
        onChange={(event) => {
          const next =
            typeof event.target.value === "string"
              ? event.target.value.split(",")
              : event.target.value;
          const valid = allAssets.filter((asset) => next.includes(asset));
          if (valid.length) onChange(valid);
        }}
        renderValue={(selected) =>
          selected.length === allAssets.length
            ? "All assets"
            : selectedAssets(selected)
                .map((asset) => asset.label)
                .join(", ")
        }
      >
        {assetOptions.map((asset) => (
          <MenuItem
            key={asset.key}
            value={asset.key}
            disabled={value.length === 1 && value.includes(asset.key)}
          >
            <Checkbox checked={value.includes(asset.key)} size="small" />
            <ListItemText primary={asset.label} />
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
