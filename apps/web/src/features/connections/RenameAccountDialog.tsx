import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import { accountKindLabels, holdsCash } from "@wealth/domain";
import type { ManualAccount } from "@wealth/domain";
import { api } from "../../lib/api";
import { errorMessage, useRefresh } from "../../lib/data";

export function RenameAccountDialog({
  account,
  onClose,
}: {
  readonly account: ManualAccount;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState(account.name);
  // A synced account's balance and whether it is owed come from the bank; this choice is yours.
  const [kind, setKind] = useState(holdsCash(account.kind) ? account.kind : null);
  const refresh = useRefresh();
  const rename = useMutation({
    mutationFn: () =>
      api.accounts.rename.mutate({
        id: account.id,
        name,
        ...(kind ? { kind } : {}),
        expectedVersion: account.version,
      }),
    onSuccess: () => {
      void refresh();
      onClose();
    },
  });
  return (
    <Dialog open onClose={rename.isPending ? undefined : onClose} fullWidth maxWidth="xs">
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault();
          rename.mutate();
        }}
      >
        <DialogTitle>Edit account</DialogTitle>
        <DialogContent>
          <Stack spacing={3} sx={{ pt: 1 }}>
            {rename.isError && <Alert severity="error">{errorMessage(rename.error)}</Alert>}
            <TextField
              label="Display name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              helperText="Refreshes keep this name instead of the provider's."
              size="small"
              fullWidth
              slotProps={{ htmlInput: { maxLength: 100 } }}
            />
            {kind && (
              <TextField
                select
                label="Type"
                value={kind}
                onChange={(event) => setKind(event.target.value as typeof kind)}
                helperText="Cash savings still count as cash in your net worth, and are shown apart from everyday cash."
                size="small"
                fullWidth
              >
                {(["cash", "savings"] as const).map((value) => (
                  <MenuItem key={value} value={value}>
                    {accountKindLabels[value]}
                  </MenuItem>
                ))}
              </TextField>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={rename.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" loading={rename.isPending}>
            Save account
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
