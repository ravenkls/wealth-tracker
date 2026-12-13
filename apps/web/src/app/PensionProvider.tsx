import { createContext, useContext, useState, type ReactNode } from "react";
import { Alert, Snackbar } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { includesPensions, pensionSetting } from "@wealth/domain";
import { api } from "../lib/api";
import { useAppData, type AppData } from "../lib/data";

interface PensionSetting {
  /** Whether pensions count towards totals and charts across the app. */
  readonly include: boolean;
  /** False until the saved choice has loaded, so a control can wait rather than flicker. */
  readonly ready: boolean;
  readonly set: (include: boolean) => void;
}
// Outside the provider (a test, a storybook) pensions simply count.
const PensionContext = createContext<PensionSetting>({ include: true, ready: false, set() {} });

// One choice for the whole app. It is stored with the account, so it follows you between devices.
export function PensionProvider({
  enabled,
  children,
}: {
  // Off for the signed-out sample, where the choice lives only in this tab.
  readonly enabled: boolean;
  readonly children: ReactNode;
}) {
  const client = useQueryClient();
  const wealth = useAppData(enabled);
  const [sample, setSample] = useState(true);
  // A shared scope runs saves in order, so the last choice is the one stored.
  const save = useMutation({
    scope: { id: "overview-settings" },
    mutationFn: (include: boolean) => api.overview.save.mutate(pensionSetting(include)),
    onSuccess: (overview) =>
      client.setQueryData<AppData>(["wealth"], (previous) => previous && { ...previous, overview }),
  });
  const include = !enabled
    ? sample
    : save.isPending
      ? save.variables
      : includesPensions(wealth.data?.overview);
  return (
    <PensionContext
      value={{
        include,
        ready: !enabled || !!wealth.data,
        set: (next) => (enabled ? save.mutate(next) : setSample(next)),
      }}
    >
      {children}
      <Snackbar
        open={save.isError}
        autoHideDuration={8000}
        onClose={() => save.reset()}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert severity="warning" onClose={() => save.reset()}>
          Your pensions setting couldn’t be saved, so it has been put back.
        </Alert>
      </Snackbar>
    </PensionContext>
  );
}

export function usePensions() {
  return useContext(PensionContext);
}
