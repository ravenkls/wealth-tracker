import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { formatGbp, formatMonth, pence, sumMoney } from "@wealth/domain";
import type { ManualAccountKind, Month, Pence } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/Icon";
import {
  amountValue,
  groupDigits,
  isNegative,
  pressKey,
  settleAmount,
  toggleSign,
  unsigned,
} from "../../lib/amountEntry";
import type { AmountKey } from "../../lib/amountEntry";
import { Keypad } from "./Keypad";

export interface BalanceRow {
  readonly id: string;
  readonly name: string;
  readonly kind: ManualAccountKind;
  readonly previous?: { value: Pence; month: Month } | undefined;
}
export interface FixedRow {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly value: Pence | null;
}
export interface ExtraField {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly icon: IconName;
  readonly value: string;
  readonly onChange: (value: string) => void;
}

const groups: readonly [ManualAccountKind, string][] = [
  ["cash", "Cash"],
  ["savings", "Cash savings"],
  ["debt", "Debts"],
  ["investment", "Investments"],
  ["pension", "Pensions"],
];
const shortMonth = (value: Month) => formatMonth(value).slice(0, 3);
const money = (value: Pence) => formatGbp(value).replace("-", "−");
const signedMoney = (value: Pence) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatGbp(pence(Math.abs(value)))}`;

function Change({ value, since }: { readonly value: Pence; readonly since?: string }) {
  return (
    <Box
      component="span"
      sx={{ color: value > 0 ? "success.main" : value < 0 ? "error.main" : "text.secondary" }}
    >
      {value === 0 ? "No change" : signedMoney(value)}
      {since ? ` since ${since}` : ""}
    </Box>
  );
}

function Status({
  done,
  active,
  icon,
}: {
  readonly done?: boolean;
  readonly active?: boolean;
  readonly icon?: IconName;
}) {
  return (
    <Box
      aria-hidden
      sx={{
        display: "grid",
        placeItems: "center",
        width: 22,
        height: 22,
        borderRadius: "50%",
        flexShrink: 0,
        ...(icon
          ? { bgcolor: "action.selected", color: "text.secondary" }
          : done
            ? { bgcolor: "success.main", color: "background.default" }
            : {
                border: "1.5px solid",
                borderColor: active ? "primary.main" : "var(--app-line-strong)",
                boxShadow: active ? "0 0 0 3px var(--app-accent-soft)" : "none",
              }),
      }}
    >
      {icon ? (
        <Icon name={icon} size={12} width={2.2} />
      ) : (
        done && <Icon name="check" size={13} width={2.8} />
      )}
    </Box>
  );
}

function Card({ children }: { readonly children: ReactNode }) {
  return (
    <Box
      sx={{
        borderRadius: "20px",
        bgcolor: "background.paper",
        border: 1,
        borderColor: "divider",
        overflow: "hidden",
        "& > * + *": { borderTop: 1, borderColor: "divider" },
      }}
    >
      {children}
    </Box>
  );
}

function Group({
  title,
  aside,
  children,
}: {
  readonly title: string;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Box component="section" aria-label={title} sx={{ mt: 2.75 }}>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          gap: 2,
          px: 0.75,
          pb: 1,
          fontSize: 13,
          fontWeight: 600,
          color: "text.secondary",
        }}
      >
        <Typography component="h3" sx={{ font: "inherit" }}>
          {title}
        </Typography>
        {aside && (
          <Box component="span" sx={{ color: "text.disabled", fontWeight: 500 }}>
            {aside}
          </Box>
        )}
      </Box>
      <Card>{children}</Card>
    </Box>
  );
}

const row = {
  display: "flex",
  alignItems: "center",
  gap: 1.5,
  width: "100%",
  minHeight: 64,
  px: 1.75,
  py: 1.25,
  textAlign: "left",
} as const;

function RowText({ title, detail }: { readonly title: string; readonly detail?: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gap: 0.4, flex: 1, minWidth: 0 }}>
      <Typography
        component="span"
        sx={{ fontSize: 15.5, fontWeight: 550, lineHeight: 1.25, overflowWrap: "anywhere" }}
      >
        {title}
      </Typography>
      {detail && (
        <Typography component="span" sx={{ fontSize: 13, color: "text.secondary" }}>
          {detail}
        </Typography>
      )}
    </Box>
  );
}

/** An inline amount field for people with a hardware keyboard, where a minus can be typed. */
function AmountInput({
  label,
  value,
  onChange,
  onDone,
  disabled,
  blank,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onDone: () => void;
  readonly disabled: boolean;
  readonly blank: "zero" | "empty";
}) {
  const [touched, setTouched] = useState(false);
  const invalid = touched && amountValue(value) === null && !(blank === "empty" && !value.trim());
  return (
    <TextField
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={() => {
        setTouched(true);
        onChange(settleAmount(value, blank));
        onDone();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const fields = [
          ...document.querySelectorAll<HTMLInputElement>("[data-amount-input] input"),
        ];
        const next = fields[fields.indexOf(event.target as HTMLInputElement) + 1];
        if (next) next.focus();
        else (event.target as HTMLInputElement).blur();
      }}
      disabled={disabled}
      size="small"
      error={invalid}
      data-amount-input
      slotProps={{
        htmlInput: { "aria-label": label, inputMode: "decimal" },
        input: { startAdornment: <InputAdornment position="start">£</InputAdornment> },
      }}
      sx={{
        width: 168,
        flexShrink: 0,
        "& input": {
          textAlign: "right",
          fontSize: 15,
          fontWeight: 600,
          color: isNegative(value) ? "error.main" : "text.primary",
        },
      }}
    />
  );
}

export function UpdateBalances({
  title,
  subtitle,
  rows: accounts,
  balances,
  onBalance,
  fixed,
  extras,
  notice,
  notes,
  onNotes,
  baseTotal,
  previousTotal,
  error,
  saving,
  submitLabel,
  onSubmit,
  onClose,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly rows: readonly BalanceRow[];
  readonly balances: Readonly<Record<string, string>>;
  readonly onBalance: (id: string, value: string) => void;
  readonly fixed: {
    readonly title: string;
    readonly note: string;
    readonly rows: readonly FixedRow[];
  } | null;
  readonly extras: {
    readonly title: string;
    readonly fields: readonly ExtraField[];
  } | null;
  readonly notice?: ReactNode;
  readonly notes: string;
  readonly onNotes: (value: string) => void;
  readonly baseTotal: Pence;
  readonly previousTotal: { value: Pence; month: Month } | null;
  readonly error: string;
  readonly saving: boolean;
  readonly submitLabel: string;
  readonly onSubmit: () => void;
  readonly onClose: () => void;
}) {
  const theme = useTheme();
  // Entry moves through accounts in the order they are listed, group by group.
  const rows = groups.flatMap(([kind]) => accounts.filter((item) => item.kind === kind));
  const small = useMediaQuery(theme.breakpoints.down("sm"));
  const touch = useMediaQuery("(pointer: coarse)");
  const keypad = small || touch;
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);
  const [edited, setEdited] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [notesOpen, setNotesOpen] = useState(!!notes);
  const body = useRef<HTMLDivElement>(null);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  const focusNotes = useRef(false);
  useEffect(() => {
    if (notesOpen && focusNotes.current) notesInput.current?.focus();
  }, [notesOpen]);

  const extraFields = extras?.fields ?? [];
  const activeRow = rows.find((item) => item.id === active);
  const activeExtra = extraFields.find((item) => item.id === active);
  const activeValue = activeRow ? (balances[activeRow.id] ?? "") : (activeExtra?.value ?? "");
  const setActiveValue = (value: string) => {
    setEdited(true);
    if (activeRow) onBalance(activeRow.id, value);
    else activeExtra?.onChange(value);
  };
  const done = rows.filter((item) => checked[item.id]).length;

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() =>
      body.current
        ?.querySelector(`[data-entry="${CSS.escape(active)}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [active]);
  useEffect(() => {
    if (error) body.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [error]);

  /** Tidies the entry being left and ticks it off if it was changed or confirmed. */
  function leave(confirmed: boolean) {
    if (activeRow) {
      onBalance(activeRow.id, settleAmount(activeValue));
      if (confirmed || !fresh) setChecked((current) => ({ ...current, [activeRow.id]: true }));
    } else if (activeExtra) activeExtra.onChange(settleAmount(activeValue, "empty"));
  }
  function open(id: string | null) {
    if (saving) return;
    leave(false);
    setActive(id);
    setFresh(true);
  }
  function next() {
    leave(true);
    setFresh(true);
    if (!activeRow) return setActive(null);
    const index = rows.indexOf(activeRow);
    const rest = [...rows.slice(index + 1), ...rows.slice(0, index)];
    setActive(rest.find((item) => !checked[item.id])?.id ?? null);
  }
  function press(key: AmountKey) {
    const digits = pressKey(unsigned(activeValue), key, fresh);
    setActiveValue(`${isNegative(activeValue) ? "-" : ""}${digits}`);
    setFresh(false);
  }
  function sign() {
    if (activeRow) setActiveValue(toggleSign(activeValue));
  }
  // A hardware keyboard drives the keypad too, so the sheet works on a laptop or tablet.
  const keys = useRef({ press, sign, next });
  useEffect(() => {
    keys.current = { press, sign, next };
  });
  useEffect(() => {
    if (!active || !keypad) return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea") || event.metaKey || event.ctrlKey || event.altKey)
        return;
      if (/^\d$/.test(event.key)) keys.current.press(event.key as AmountKey);
      else if (event.key === "." || event.key === ",") keys.current.press(".");
      else if (event.key === "Backspace") keys.current.press("back");
      else if (event.key === "-") keys.current.sign();
      else if (event.key === "Enter") keys.current.next();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, keypad]);

  const entered = rows.map((item) => amountValue(balances[item.id] ?? ""));
  const total = entered.every((value) => value !== null)
    ? sumMoney([baseTotal, ...(entered as Pence[])])
    : null;
  const pending = rows.length - done;
  const remaining = rows.filter((item) => !checked[item.id] && item.id !== active).length;
  function close() {
    if (saving) return;
    if (active) return open(null);
    if (edited) setConfirmDiscard(true);
    else onClose();
  }
  function submit() {
    leave(false);
    setActive(null);
    onSubmit();
  }

  function entry(
    id: string,
    label: string,
    detail: ReactNode,
    value: string,
    onChange: (value: string) => void,
    options: { icon?: IconName; blank: "zero" | "empty" },
  ) {
    const amount = amountValue(value);
    const isActive = active === id;
    const status = options.icon ? (
      <Status icon={options.icon} />
    ) : (
      <Status done={!!checked[id]} active={isActive} />
    );
    if (!keypad)
      return (
        <Box key={id} sx={row} data-entry={id}>
          {status}
          <RowText title={label} detail={detail} />
          <AmountInput
            label={label}
            value={value}
            blank={options.blank}
            disabled={saving}
            onChange={(next) => {
              setEdited(true);
              onChange(next);
            }}
            onDone={() => {
              if (!options.icon) setChecked((current) => ({ ...current, [id]: true }));
            }}
          />
        </Box>
      );
    return (
      <ButtonBase
        key={id}
        data-entry={id}
        onClick={() => open(id)}
        aria-label={`${label}, ${amount === null ? "not set" : money(amount)}. Edit`}
        sx={{ ...row, ...(isActive ? { bgcolor: "var(--app-accent-soft)" } : {}) }}
      >
        {status}
        <RowText title={label} detail={detail} />
        <Typography
          component="span"
          sx={{
            fontSize: 16.5,
            fontWeight: 600,
            whiteSpace: "nowrap",
            color:
              amount === null
                ? "text.disabled"
                : amount < 0
                  ? "error.main"
                  : options.icon || checked[id] || isActive
                    ? "text.primary"
                    : "text.secondary",
          }}
        >
          {amount === null ? "—" : money(amount)}
        </Typography>
        {options.icon && (
          <Box sx={{ display: "flex", color: "text.disabled", ml: -0.75 }}>
            <Icon name="chevron" size={16} />
          </Box>
        )}
      </ButtonBase>
    );
  }

  const activeAmount = amountValue(activeValue);
  const sheetOpen = keypad && !!(activeRow || activeExtra);
  return (
    <Dialog
      open
      fullScreen={small}
      fullWidth
      maxWidth="sm"
      onClose={close}
      aria-labelledby="update-balances-title"
      slotProps={{
        paper: {
          sx: {
            bgcolor: "background.default",
            ...(small ? {} : { height: "min(860px, calc(100% - 64px))" }),
          },
        },
      }}
    >
      <Box
        component="header"
        sx={{ flexShrink: 0, px: 1.5, pt: "max(8px, env(safe-area-inset-top))" }}
      >
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "44px 1fr 44px",
            alignItems: "center",
            minHeight: 52,
          }}
        >
          <IconButton aria-label="Close" onClick={close} disabled={saving}>
            <Icon name="close" size={20} width={1.8} />
          </IconButton>
          <Box sx={{ textAlign: "center", minWidth: 0 }}>
            <Typography
              component="h2"
              id="update-balances-title"
              sx={{ fontSize: 17, fontWeight: 650, letterSpacing: "-.2px" }}
            >
              {title}
            </Typography>
            <Typography noWrap sx={{ mt: 0.25, fontSize: 12.5, color: "text.secondary" }}>
              {subtitle}
            </Typography>
          </Box>
          <Typography
            aria-label={`${done} of ${rows.length} accounts checked`}
            sx={{
              fontSize: 13,
              fontWeight: 600,
              color: "text.secondary",
              textAlign: "right",
              pr: 0.75,
            }}
          >
            {rows.length ? `${done}/${rows.length}` : ""}
          </Typography>
        </Box>
        <Box
          aria-hidden
          sx={{
            height: 3,
            mt: 1.25,
            mx: 0.5,
            borderRadius: 2,
            bgcolor: "divider",
            overflow: "hidden",
          }}
        >
          <Box
            sx={{
              height: "100%",
              width: `${rows.length ? (done / rows.length) * 100 : 0}%`,
              borderRadius: 2,
              bgcolor: "success.main",
              transition: "width .25s",
            }}
          />
        </Box>
      </Box>
      <Box ref={body} sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: 2, pb: 3 }}>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {groups.map(([kind, label]) => {
          const members = rows.filter((item) => item.kind === kind);
          if (!members.length) return null;
          const values = members.map((item) => amountValue(balances[item.id] ?? ""));
          return (
            <Group
              key={kind}
              title={label}
              aside={
                values.every((value) => value !== null) ? money(sumMoney(values as Pence[])) : ""
              }
            >
              {members.map((item) => {
                const amount = amountValue(balances[item.id] ?? "");
                const detail = !item.previous ? (
                  "Not recorded before"
                ) : checked[item.id] && amount !== null ? (
                  <Change
                    value={pence(amount - item.previous.value)}
                    since={shortMonth(item.previous.month)}
                  />
                ) : (
                  `${shortMonth(item.previous.month)} ${money(item.previous.value)}`
                );
                return entry(
                  item.id,
                  item.name,
                  detail,
                  balances[item.id] ?? "",
                  (value) => onBalance(item.id, value),
                  { blank: "zero" },
                );
              })}
            </Group>
          );
        })}
        {!rows.length && (
          <Typography sx={{ mt: 3, px: 0.75, fontSize: 14, color: "text.secondary" }}>
            No manually tracked accounts.
          </Typography>
        )}
        {fixed && fixed.rows.length > 0 && (
          <>
            <Group title={fixed.title}>
              {fixed.rows.map((item) => (
                <Box key={item.id} sx={row}>
                  <Status icon="refresh" />
                  <RowText title={item.name} detail={item.detail} />
                  <Typography
                    component="span"
                    sx={{
                      fontSize: 16.5,
                      fontWeight: 500,
                      color: "text.disabled",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {item.value === null ? "—" : money(item.value)}
                  </Typography>
                </Box>
              ))}
            </Group>
            <Typography sx={{ px: 0.75, pt: 1.25, fontSize: 13, color: "text.disabled" }}>
              {fixed.note}
            </Typography>
          </>
        )}
        <Group title={extras?.title ?? "This month"}>
          {extraFields.map((field) =>
            entry(field.id, field.label, field.detail, field.value, field.onChange, {
              icon: field.icon,
              blank: "empty",
            }),
          )}
          {notesOpen ? (
            <Box sx={{ p: 1.75 }}>
              <TextField
                label="Notes"
                multiline
                minRows={2}
                fullWidth
                inputRef={notesInput}
                value={notes}
                disabled={saving}
                onChange={(event) => {
                  setEdited(true);
                  onNotes(event.target.value);
                }}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
              />
            </Box>
          ) : (
            <ButtonBase
              sx={row}
              onClick={() => {
                open(null);
                focusNotes.current = true;
                setNotesOpen(true);
              }}
            >
              <Status icon="note" />
              <RowText title="Add a note" />
              <Box sx={{ display: "flex", color: "text.disabled" }}>
                <Icon name="chevron" size={16} />
              </Box>
            </ButtonBase>
          )}
        </Group>
        {notice && <Box sx={{ mt: 2 }}>{notice}</Box>}
      </Box>
      {sheetOpen ? (
        <Box
          component="section"
          aria-label={`Enter ${activeRow?.name ?? activeExtra?.label}`}
          sx={{
            flexShrink: 0,
            px: 1.75,
            pt: 1.25,
            pb: "calc(18px + env(safe-area-inset-bottom))",
            borderRadius: "24px 24px 0 0",
            bgcolor: "background.paper",
            borderTop: 1,
            borderColor: "var(--app-line-strong)",
            boxShadow:
              theme.palette.mode === "dark" ? "0 -18px 50px #0007" : "0 -18px 50px #17201c26",
            "@media (max-height: 700px)": {
              pt: 0.75,
              pb: "calc(10px + env(safe-area-inset-bottom))",
            },
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, pl: 0.75 }}>
            <Box sx={{ display: "grid", gap: 0.25, flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                {activeRow
                  ? `${groups.find(([kind]) => kind === activeRow.kind)![1]} · ${rows.indexOf(activeRow) + 1} of ${rows.length}`
                  : extras?.title}
              </Typography>
              <Typography noWrap sx={{ fontSize: 17, fontWeight: 650 }}>
                {activeRow?.name ?? activeExtra?.label}
              </Typography>
            </Box>
            <IconButton aria-label="Hide keypad" onClick={() => open(null)}>
              <Icon name="down" size={22} width={1.8} />
            </IconButton>
          </Box>
          <Box
            aria-live="polite"
            sx={{
              display: "flex",
              alignItems: "baseline",
              justifyContent: "center",
              mt: 1,
              fontSize: 40,
              lineHeight: 1.15,
              fontWeight: 700,
              letterSpacing: "-1.2px",
              whiteSpace: "nowrap",
              color: isNegative(activeValue) ? "error.main" : "text.primary",
              "@media (max-height: 700px)": { mt: 0, fontSize: 34 },
            }}
          >
            <Box
              component="span"
              sx={{
                mr: "3px",
                fontWeight: 500,
                color: isNegative(activeValue) ? "error.main" : "text.secondary",
              }}
            >
              {isNegative(activeValue) ? "−£" : "£"}
            </Box>
            <Box
              component="span"
              sx={
                fresh
                  ? {
                      borderRadius: "6px",
                      bgcolor: "color-mix(in srgb, var(--app-accent) 32%, transparent)",
                      boxShadow: "0 0 0 3px color-mix(in srgb, var(--app-accent) 32%, transparent)",
                    }
                  : {}
              }
            >
              {groupDigits(unsigned(activeValue))}
            </Box>
            <Box
              component="span"
              aria-hidden
              sx={{
                alignSelf: "center",
                width: "2.5px",
                height: "0.9em",
                ml: "3px",
                borderRadius: "2px",
                bgcolor: "primary.main",
                visibility: fresh ? "hidden" : "visible",
              }}
            />
          </Box>
          <Typography
            sx={{
              display: "flex",
              justifyContent: "center",
              gap: 1,
              mt: 0.75,
              minHeight: 20,
              fontSize: 14,
              color: "text.secondary",
            }}
          >
            {activeRow?.previous ? (
              <>
                <span>
                  {shortMonth(activeRow.previous.month)} {money(activeRow.previous.value)}
                </span>
                {activeAmount !== null && (
                  <>
                    <Box component="span" sx={{ color: "text.disabled" }}>
                      ·
                    </Box>
                    <Change value={pence(activeAmount - activeRow.previous.value)} />
                  </>
                )}
              </>
            ) : (
              (activeExtra?.detail ?? "Not recorded before")
            )}
          </Typography>
          <Typography
            sx={{
              mt: 0.5,
              mb: 1.5,
              minHeight: 18,
              fontSize: 13,
              color: "text.disabled",
              textAlign: "center",
              "@media (max-height: 700px)": { mb: 1 },
            }}
          >
            {fresh ? "Type the new amount, or tap Next to keep it" : ""}
          </Typography>
          <Keypad
            negative={isNegative(activeValue)}
            signed={!!activeRow}
            nextLabel={activeRow && remaining ? "Next" : "Done"}
            onKey={press}
            onSign={sign}
            onNext={next}
          />
        </Box>
      ) : (
        <Box
          component="footer"
          sx={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            gap: 1.75,
            px: 2,
            pt: 1.5,
            pb: "calc(14px + env(safe-area-inset-bottom))",
            bgcolor: "background.paper",
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <Box sx={{ display: "grid", flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 12, color: "text.secondary" }}>Net worth</Typography>
            <Typography sx={{ fontSize: 19, fontWeight: 700, letterSpacing: "-.4px" }}>
              {total === null ? "—" : money(total)}
            </Typography>
            <Typography noWrap sx={{ fontSize: 12, color: "text.secondary" }}>
              {total === null ? (
                "Check the highlighted amounts"
              ) : pending ? (
                `${pending} not checked yet`
              ) : previousTotal ? (
                <Change
                  value={pence(total - previousTotal.value)}
                  since={shortMonth(previousTotal.month)}
                />
              ) : (
                "Your first snapshot"
              )}
            </Typography>
          </Box>
          <Button
            variant="contained"
            onClick={submit}
            loading={saving}
            sx={{
              minHeight: 52,
              px: 2.5,
              borderRadius: "16px",
              fontSize: 16,
              whiteSpace: "nowrap",
            }}
          >
            {submitLabel}
          </Button>
        </Box>
      )}
      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Discard your changes?</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary">
            The balances you entered have not been saved.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDiscard(false)}>Keep editing</Button>
          <Button variant="contained" color="error" onClick={onClose}>
            Discard
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}
