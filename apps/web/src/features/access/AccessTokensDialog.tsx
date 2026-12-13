import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/data";

const day = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    timeZone: "Europe/London",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function Copyable({ label, value }: { readonly label: string; readonly value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
      <TextField
        label={label}
        value={value}
        size="small"
        fullWidth
        onFocus={(event) => event.target.select()}
        slotProps={{ htmlInput: { readOnly: true, style: { fontFamily: "monospace" } } }}
      />
      <Button
        variant="outlined"
        sx={{ flexShrink: 0 }}
        onClick={() =>
          void navigator.clipboard.writeText(value).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </Stack>
  );
}

export function AccessTokensDialog({ onClose }: { readonly onClose: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState("Claude");
  const [scope, setScope] = useState<"read" | "write">("read");
  const tokens = useQuery({ queryKey: ["accessTokens"], queryFn: () => api.tokens.list.query() });
  const reload = () => client.invalidateQueries({ queryKey: ["accessTokens"] });
  const create = useMutation({
    mutationFn: () => api.tokens.create.mutate({ name, scope }),
    onSuccess: reload,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.tokens.revoke.mutate({ id }),
    onSettled: reload,
  });
  const error = tokens.error ?? create.error ?? revoke.error;
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>Connect an assistant</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{errorMessage(error)}</Alert>}
          <Typography color="text.secondary">
            Let Claude or another MCP client read your tracker, and optionally change it. Add a
            custom connector with this address, and send the token as the{" "}
            <Box component="code">Authorization</Box> header in the form{" "}
            <Box component="code">Bearer &lt;token&gt;</Box>.
          </Typography>
          <Copyable label="Connector address" value={`${window.location.origin}/mcp`} />
          {create.data && (
            <Alert severity="success" icon={false}>
              <Stack spacing={1.5}>
                <Typography sx={{ fontSize: 14 }}>
                  Copy this token now. It is shown once and cannot be recovered.
                </Typography>
                <Copyable label="Authorization header" value={`Bearer ${create.data.token}`} />
              </Stack>
            </Alert>
          )}
          <Box>
            <Typography sx={{ fontWeight: 600, mb: 1 }}>Active tokens</Typography>
            {tokens.isPending ? (
              <CircularProgress size={20} aria-label="Loading tokens" />
            ) : !tokens.data?.length ? (
              <Typography color="text.secondary" sx={{ fontSize: 14 }}>
                No tokens yet.
              </Typography>
            ) : (
              <Stack spacing={1}>
                {tokens.data.map((token) => (
                  <Stack
                    key={token.id}
                    direction="row"
                    spacing={1.5}
                    sx={{ alignItems: "center", minHeight: 44 }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: 14, fontWeight: 550 }}>
                        {token.name}
                      </Typography>
                      <Typography color="text.secondary" sx={{ fontSize: 12 }}>
                        Created {day(token.createdAt)} ·{" "}
                        {token.lastUsedAt ? `last used ${day(token.lastUsedAt)}` : "never used"}
                      </Typography>
                    </Box>
                    <Chip
                      size="small"
                      label={token.scope === "write" ? "Read and write" : "Read only"}
                      color={token.scope === "write" ? "warning" : "default"}
                      variant="outlined"
                    />
                    <Button
                      color="error"
                      size="small"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(token.id)}
                      aria-label={`Revoke ${token.name}`}
                    >
                      Revoke
                    </Button>
                  </Stack>
                ))}
              </Stack>
            )}
          </Box>
          <Box
            component="form"
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <Typography sx={{ fontWeight: 600, mb: 1.5 }}>New token</Typography>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                label="Name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                size="small"
                sx={{ flex: 1 }}
                slotProps={{ htmlInput: { maxLength: 60 } }}
              />
              <TextField
                select
                label="Access"
                value={scope}
                onChange={(event) => setScope(event.target.value === "write" ? "write" : "read")}
                size="small"
                sx={{ minWidth: 170 }}
              >
                <MenuItem value="read">Read only</MenuItem>
                <MenuItem value="write">Read and write</MenuItem>
              </TextField>
              <Button type="submit" variant="contained" loading={create.isPending}>
                Create
              </Button>
            </Stack>
            <Typography color="text.secondary" sx={{ fontSize: 13, mt: 1.5 }}>
              Tokens do not expire. A read and write token can change anything you can in the app,
              including disconnecting a bank, except connecting a bank or investment account and
              managing tokens. Revoke a token to cut off access at once.
            </Typography>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
