import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  InputAdornment,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { formatGbp } from "@wealth/domain";
import type {
  BudgetBehaviour,
  BudgetHold,
  BudgetMove,
  BudgetPlan,
  CategoryBudget,
  CategoryBudgets,
  Pence,
} from "@wealth/domain";
import { moneyInput, readMoney, SignToggle } from "../../components/Fields";
import { Icon } from "../../components/Icon";
import { useNow } from "../../lib/useNow";
import type { LedgerEntry } from "../analysis/ledgerModel";
import {
  behaviourLabels,
  earlierList,
  envelopeView,
  historyView,
  holdsFor,
  monthName,
  monthView,
  moverOffer,
  movesFor,
  nowView,
  potReset,
  spentList,
  type moveEffect,
  type MoverChoice,
  type MoverView,
  usualPlaces,
} from "./liveBudgetModel";
import { Mover } from "./Mover";
import { PaymentMover, PaymentNotice, pill } from "./PaymentMover";
import { Dot, toneColour } from "./parts";
import { linesFor, linkView, type Category } from "./sortingModel";
import type { Payments } from "./usePayments";

export interface DetailActions {
  readonly saving: boolean;
  // The first month the loaded transactions cover, when a pot started before it.
  readonly incompleteBefore: (row: CategoryBudget) => string | null;
  readonly onBehaviour: (row: CategoryBudget, behaviour: BudgetBehaviour) => void;
  readonly onCarriedIn: (row: CategoryBudget, value: Pence) => void;
  // Brings a pot back to nothing, and takes that back.
  readonly onResetPot: (row: CategoryBudget) => void;
  readonly onUndoResetPot: (row: CategoryBudget) => void;
  // Saving a move or a hold calls `done` once the page shows it.
  readonly onMove: (move: BudgetMove, done: () => void) => void;
  readonly onUndoMove: (move: BudgetMove) => void;
  readonly onHold: (hold: BudgetHold, done: () => void) => void;
  readonly onUndoHold: (hold: BudgetHold) => void;
  // Moving payments between categories, and the categories they can go to.
  readonly payments: Payments;
  readonly categories: readonly Category[];
  // Changes one of the plan's lines behind an envelope.
  readonly onAmount: (lineId: string, amount: Pence) => void;
  // Links a transaction category to an envelope, or to none.
  readonly linking: boolean;
  readonly onLink: (categoryId: string, envelope: string | null) => void;
}
// The money mover for the envelope on show: open while it has a `view`.
export interface Moving {
  readonly view: MoverView | null;
  readonly effect: ReturnType<typeof moveEffect>;
  readonly open: () => void;
  readonly choose: (choice: MoverChoice) => void;
  readonly close: () => void;
  readonly confirm: () => void;
}

function CarriedInField({
  label,
  carried,
  disabled,
  onCommit,
}: {
  readonly label: string;
  readonly carried: Pence;
  readonly disabled: boolean;
  readonly onCommit: (value: Pence) => void;
}) {
  const [draft, setDraft] = useState(() => moneyInput(carried));
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    try {
      const value = readMoney(draft, label);
      setError(null);
      if (value !== carried) onCommit(value);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Enter an amount.");
    }
  };
  return (
    <TextField
      label={label}
      value={draft}
      disabled={disabled}
      size="small"
      error={!!error}
      helperText={error ?? "Changing this restarts the pot from this month."}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SignToggle value={draft} onChange={setDraft} label={label} />£
            </InputAdornment>
          ),
        },
        htmlInput: { inputMode: "decimal" },
      }}
      sx={{ mt: 1 }}
    />
  );
}

const heading = { fontSize: 12.5, color: "text.secondary" } as const;
const line = { borderTop: 1, borderColor: "divider" } as const;
const choice = {
  minHeight: 56,
  px: 1.75,
  py: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 1.5,
  textAlign: "left",
  borderRadius: "14px",
  border: 1,
  borderColor: "var(--app-line-strong)",
  bgcolor: "var(--app-inset)",
  "&:hover": { borderColor: "primary.main" },
  "&.Mui-disabled": { opacity: 0.5 },
} as const;

// Something done to this envelope for the period, with the way to take it back.
function Undoable({
  text,
  quiet,
  disabled,
  onUndo,
}: {
  readonly text: string;
  readonly quiet?: boolean;
  readonly disabled: boolean;
  readonly onUndo: () => void;
}) {
  return (
    <Box
      sx={{
        px: 1.5,
        py: 1.1,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 1.5,
        borderRadius: "12px",
        border: 1,
        borderColor: quiet
          ? "var(--app-line-strong)"
          : "color-mix(in srgb, var(--app-accent) 30%, transparent)",
        bgcolor: quiet ? "var(--app-inset)" : "var(--app-accent-soft)",
      }}
    >
      <Typography sx={{ fontSize: 12.5, textWrap: "pretty" }}>{text}</Typography>
      <Button
        size="small"
        variant="outlined"
        disabled={disabled}
        onClick={onUndo}
        sx={{ flexShrink: 0 }}
      >
        Undo
      </Button>
    </Box>
  );
}

// One of the plan's monthly amounts, saved when the field is left.
function AmountField({
  label,
  amount,
  disabled,
  onCommit,
}: {
  readonly label: string;
  readonly amount: Pence;
  readonly disabled: boolean;
  readonly onCommit: (value: Pence) => void;
}) {
  const [draft, setDraft] = useState(() => moneyInput(amount));
  const [error, setError] = useState<string | null>(null);
  // What was last sent to be saved, so leaving the field after Enter does not save it twice.
  const sent = useRef(amount);
  const commit = () => {
    try {
      const value = readMoney(draft, label);
      if (value < 0) throw new Error(`${label}: enter an amount of £0 or more.`);
      setError(null);
      if (value === sent.current) return;
      sent.current = value;
      onCommit(value);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Enter an amount.");
    }
  };
  return (
    <TextField
      label={label}
      value={draft}
      disabled={disabled}
      size="small"
      error={!!error}
      {...(error ? { helperText: error } : {})}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      slotProps={{
        input: { startAdornment: <InputAdornment position="start">£</InputAdornment> },
        htmlInput: { inputMode: "decimal" },
      }}
    />
  );
}

// Payments that counted towards an envelope. Each opens to be moved somewhere else.
function PaymentList({
  title,
  aside,
  list,
  empty,
  open,
  onOpen,
  onAll,
  mover,
}: {
  readonly title: string;
  readonly aside?: string;
  readonly list: {
    readonly items: readonly { key: string; when: string; what: string; amount: string }[];
    readonly more: number;
  };
  readonly empty?: string;
  readonly open: string | null;
  readonly onOpen: (key: string | null) => void;
  readonly onAll: () => void;
  readonly mover: (key: string) => ReactNode;
}) {
  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1.5, pb: 0.75 }}>
        <Typography sx={heading}>{title}</Typography>
        {aside && <Typography sx={heading}>{aside}</Typography>}
      </Box>
      {list.items.map((item) => (
        <Box key={item.key} sx={line}>
          <ButtonBase
            aria-expanded={open === item.key}
            onClick={() => onOpen(open === item.key ? null : item.key)}
            sx={{
              width: "100%",
              minHeight: 44,
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 1.5,
              py: 1.1,
              textAlign: "left",
            }}
          >
            <Typography noWrap sx={{ minWidth: 0 }}>
              <Box component="span" sx={{ color: "text.secondary", mr: 1.25 }}>
                {item.when}
              </Box>
              {item.what}
            </Typography>
            <Typography sx={{ whiteSpace: "nowrap" }}>{item.amount}</Typography>
          </ButtonBase>
          {open === item.key && mover(item.key)}
        </Box>
      ))}
      {list.more > 0 ? (
        <ButtonBase
          onClick={onAll}
          sx={{
            ...line,
            width: "100%",
            minHeight: 44,
            justifyContent: "flex-start",
            fontSize: 13,
            fontWeight: 600,
            color: "primary.main",
          }}
        >
          Show {list.more} earlier
        </ButtonBase>
      ) : (
        !list.items.length &&
        empty && (
          <Typography color="text.secondary" sx={{ ...line, py: 1.1 }}>
            {empty}
          </Typography>
        )
      )}
    </Box>
  );
}

// What an envelope is made of: the plan's amounts behind it and the categories that count
// towards it.
function SetUp({
  all,
  row,
  plan,
  actions,
}: {
  readonly all: CategoryBudgets;
  readonly row: CategoryBudget;
  readonly plan: Pick<BudgetPlan, "expenses">;
  readonly actions: DetailActions;
}) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const lines = linesFor(plan, row);
  const links = linkView(all, actions.categories, row);
  return (
    <>
      <Box sx={{ display: "grid", gap: 1.5 }}>
        <Typography sx={heading}>
          {lines.length > 1
            ? `${formatGbp(row.budget)} a month across ${lines.length} lines of your plan`
            : "Monthly amount"}
        </Typography>
        {lines.map((item) => (
          <AmountField
            key={`${item.id}:${item.amount}`}
            label={lines.length > 1 ? item.name : `${row.name} a month`}
            amount={item.amount}
            disabled={actions.saving}
            onCommit={(value) => actions.onAmount(item.id, value)}
          />
        ))}
        <Typography
          component={Link}
          to="/budget/plan"
          sx={{ fontSize: 12.5, fontWeight: 600, color: "primary.main", textDecoration: "none" }}
        >
          Add or remove lines in the budget plan
        </Typography>
      </Box>
      <Box sx={{ ...line, pt: 2, display: "grid", gap: 1.25 }}>
        <Typography sx={heading}>Counts payments categorised as</Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
          {links.linked.map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              disabled={actions.linking}
              onDelete={() => actions.onLink(category.id, null)}
            />
          ))}
          {links.available.length > 0 && (
            <ButtonBase
              disabled={actions.linking}
              aria-haspopup="menu"
              onClick={(event) => setMenu(event.currentTarget)}
              sx={{ ...pill, minHeight: 32, px: 1.5 }}
            >
              <Icon name="plus" size={14} />
              Add a category
            </ButtonBase>
          )}
        </Box>
        {!links.linked.length && (
          <Typography color="text.secondary" sx={{ fontSize: 12.5, textWrap: "pretty" }}>
            Nothing counts against {row.name} until a category is linked to it.
          </Typography>
        )}
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
          {links.available.map((category) => (
            <MenuItem
              key={category.id}
              onClick={() => {
                setMenu(null);
                actions.onLink(category.id, row.name);
              }}
            >
              <ListItemText primary={category.name} secondary={category.note} />
            </MenuItem>
          ))}
        </Menu>
      </Box>
    </>
  );
}

// One envelope up close: what came out of it, how earlier weeks went, and how it behaves when
// the period ends. While money is being moved into it, the mover takes the rest of the panel.
export function BudgetDetail({
  all,
  row,
  plan,
  entries,
  today,
  actions,
  moving,
}: {
  readonly all: CategoryBudgets;
  readonly row: CategoryBudget;
  readonly plan: Pick<BudgetPlan, "liveBudgetMoves" | "liveBudgetHolds" | "expenses">;
  readonly entries: readonly LedgerEntry[];
  readonly today: string;
  readonly actions: DetailActions;
  readonly moving: Moving;
}) {
  const now = useNow(60000);
  const [tab, setTab] = useState<"spending" | "setup">("spending");
  // The payment opened to be moved, and whether the lists run all the way back.
  const [open, setOpen] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const byKey = useMemo(() => new Map(entries.map((entry) => [entry.key, entry])), [entries]);
  const paymentMover = (key: string) => {
    const entry = byKey.get(key);
    return (
      entry && (
        <PaymentMover
          entry={entry}
          all={all}
          from={row}
          categories={actions.categories}
          payments={actions.payments}
        />
      )
    );
  };
  const view = envelopeView(all, row);
  const everyday = row.behaviour === "reset";
  const month = monthView(all, row);
  const offer = moverOffer(all, row);
  const held = holdsFor(plan, all, row);
  const moved = movesFor(plan, all, row);
  const spent = spentList(entries, all, row, today, whole ? Infinity : 6);
  const earlier = earlierList(entries, all, row, whole ? Infinity : 8);
  const usual = usualPlaces(entries, all, row, today);
  const reset = potReset(all, row);
  const history = historyView(all, row);
  const incompleteBefore = actions.incompleteBefore(row);
  return (
    <Box sx={{ display: "grid", gap: 2.5, minWidth: 0 }}>
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
          <Dot row={row} size={12} />
          <Typography
            component="h2"
            noWrap
            sx={{ fontSize: 19, fontWeight: 650, letterSpacing: "-.3px" }}
          >
            {row.name}
          </Typography>
        </Box>
        <Typography
          sx={{
            mt: 1.25,
            fontSize: 34,
            fontWeight: 600,
            letterSpacing: "-1px",
            lineHeight: 1.2,
            color: view.over ? "error.main" : "text.primary",
          }}
        >
          {view.amount}
          {view.suffix && (
            <Box component="span" sx={{ fontSize: 15, fontWeight: 500, letterSpacing: 0, ml: 0.9 }}>
              {view.suffix}
            </Box>
          )}
        </Typography>
        <Typography color="text.secondary" sx={{ fontSize: 13, textWrap: "pretty" }}>
          {view.caption}
          {everyday && !view.over && ` ${nowView(all, row, now).status}.`}
        </Typography>
        {usual && (
          <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: 13, textWrap: "pretty" }}>
            {usual}
          </Typography>
        )}
      </Box>

      {month && (
        <Box sx={{ display: "grid", gap: 1.1 }}>
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: "2px 12px",
            }}
          >
            <Typography sx={heading}>{month.title}</Typography>
            <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: toneColour[month.tone] }}>
              {month.status}
            </Typography>
          </Box>
          <Box
            aria-hidden
            sx={{
              position: "relative",
              height: 8,
              borderRadius: "4px",
              bgcolor: "action.selected",
              color: toneColour[month.tone],
            }}
          >
            <Box
              sx={{
                position: "absolute",
                inset: "0 auto 0 0",
                width: `${month.spent * 100}%`,
                borderRadius: "4px",
                bgcolor: "currentColor",
              }}
            />
            <Box
              sx={{
                position: "absolute",
                top: -4,
                bottom: -4,
                left: `${month.pace * 100}%`,
                width: 2,
                borderRadius: "1px",
                bgcolor: "text.primary",
              }}
            />
          </Box>
          <Box
            sx={{
              ...heading,
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: "2px 12px",
            }}
          >
            <span>{month.spentText}</span>
            <span>{month.paceText}</span>
          </Box>
        </Box>
      )}

      {moving.view ? (
        <Mover
          title={offer?.title ?? `Move money into ${row.name}`}
          view={moving.view}
          effect={moving.effect}
          saving={actions.saving}
          onChoice={moving.choose}
          onClose={moving.close}
          onConfirm={moving.confirm}
        />
      ) : (
        <>
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={tab}
            onChange={(_, next: typeof tab | null) => next && setTab(next)}
            aria-label={`${row.name}: spending or set up`}
          >
            <ToggleButton value="spending" sx={{ fontSize: 13, minHeight: 40 }}>
              Spending
            </ToggleButton>
            <ToggleButton value="setup" sx={{ fontSize: 13, minHeight: 40 }}>
              Set up
            </ToggleButton>
          </ToggleButtonGroup>
          {tab === "spending" ? (
            <>
              <PaymentNotice payments={actions.payments} />
              {held.map(({ hold, text }, index) => (
                <Undoable
                  key={index}
                  quiet
                  text={text}
                  disabled={actions.saving}
                  onUndo={() => actions.onUndoHold(hold)}
                />
              ))}

              {moved.map(({ move, text }, index) => (
                <Undoable
                  key={index}
                  text={text}
                  disabled={actions.saving}
                  onUndo={() => actions.onUndoMove(move)}
                />
              ))}

              {reset.done && (
                <Undoable
                  text={reset.done}
                  disabled={actions.saving}
                  onUndo={() => actions.onUndoResetPot(row)}
                />
              )}

              {reset.offer && (
                <ButtonBase
                  disabled={actions.saving}
                  onClick={() => actions.onResetPot(row)}
                  sx={choice}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600 }}>{reset.offer.title}</Typography>
                    <Typography color="text.secondary" sx={{ fontSize: 12.5, textWrap: "pretty" }}>
                      {reset.offer.reason}
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexShrink: 0, color: "text.secondary" }}>
                    <Icon name="refresh" size={16} />
                  </Box>
                </ButtonBase>
              )}

              {offer && (
                <ButtonBase disabled={actions.saving} onClick={moving.open} sx={choice}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600 }}>{offer.title}</Typography>
                    <Typography color="text.secondary" sx={{ fontSize: 12.5, textWrap: "pretty" }}>
                      {offer.reason}
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexShrink: 0, color: "text.secondary" }}>
                    <Icon name="chevron" size={16} />
                  </Box>
                </ButtonBase>
              )}

              {!view.linked ? (
                <Alert severity="info">
                  No transaction category is linked to {row.name} yet, so nothing counts against it.
                  Link one under Set up.
                </Alert>
              ) : (
                <PaymentList
                  title={spent.title}
                  {...(spent.items.length ? { aside: "Tap one to move it" } : {})}
                  list={spent}
                  empty="Nothing spent yet."
                  open={open}
                  onOpen={setOpen}
                  onAll={() => setWhole(true)}
                  mover={paymentMover}
                />
              )}

              {earlier && (
                <PaymentList
                  title={earlier.title}
                  aside={earlier.total}
                  list={earlier}
                  open={open}
                  onOpen={setOpen}
                  onAll={() => setWhole(true)}
                  mover={paymentMover}
                />
              )}

              {everyday && history.cells.length > 0 && (
                <Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1.5, pb: 1 }}>
                    <Typography sx={heading}>{history.title}</Typography>
                    <Typography sx={heading}>{history.kept}</Typography>
                  </Box>
                  <Box
                    component="ul"
                    sx={{ m: 0, p: 0, listStyle: "none", display: "flex", gap: 0.75 }}
                  >
                    {history.cells.map((cell) => (
                      <Tooltip key={cell.key} title={cell.label}>
                        <Box
                          component="li"
                          aria-label={cell.label}
                          sx={{
                            flex: 1,
                            minWidth: 0,
                            height: 28,
                            borderRadius: "7px",
                            display: "grid",
                            placeItems: "center",
                            fontSize: 11,
                            fontWeight: 700,
                            color: cell.kept ? "primary.main" : "error.main",
                            bgcolor: cell.kept ? "var(--app-accent-soft)" : "var(--app-neg-soft)",
                          }}
                        >
                          {cell.kept ? <Icon name="check" size={14} width={2.4} /> : "over"}
                        </Box>
                      </Tooltip>
                    ))}
                  </Box>
                </Box>
              )}
            </>
          ) : (
            <>
              <SetUp all={all} row={row} plan={plan} actions={actions} />
              {(row.behaviour === "roll" || row.moved !== 0 || row.given + row.held > 0) && (
                <Box>
                  <Typography sx={{ ...heading, pb: 0.75 }}>How this adds up</Typography>
                  <Box component="dl" sx={{ m: 0 }}>
                    {view.terms.map((term) => (
                      <Box
                        key={term.label}
                        sx={{
                          ...line,
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 2,
                          py: 0.9,
                          fontWeight: term.total ? 600 : 400,
                        }}
                      >
                        <Box
                          component="dt"
                          sx={{ color: term.total ? "text.primary" : "text.secondary" }}
                        >
                          {term.label}
                        </Box>
                        <Box component="dd" sx={{ m: 0, whiteSpace: "nowrap" }}>
                          {term.value}
                        </Box>
                      </Box>
                    ))}
                  </Box>
                </Box>
              )}

              <Box sx={{ ...line, pt: 2, display: "grid", gap: 1.5 }}>
                <Typography sx={heading}>How this budget behaves</Typography>
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  value={row.behaviour}
                  disabled={actions.saving}
                  onChange={(_, next: BudgetBehaviour | null) =>
                    next && actions.onBehaviour(row, next)
                  }
                  aria-label={`How ${row.name} behaves`}
                >
                  {(Object.keys(behaviourLabels) as BudgetBehaviour[]).map((behaviour) => (
                    <ToggleButton
                      key={behaviour}
                      value={behaviour}
                      sx={{ px: 0.5, fontSize: 12.5, minHeight: 36, whiteSpace: "nowrap" }}
                    >
                      {behaviourLabels[behaviour]}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
                <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.25 }}>
                  <Box sx={{ display: "flex", flexShrink: 0, mt: "1px", color: "primary.main" }}>
                    <Icon name="refresh" size={15} />
                  </Box>
                  <Typography
                    color="text.secondary"
                    sx={{ fontSize: 12.5, lineHeight: 1.5, textWrap: "pretty" }}
                  >
                    {view.explain}
                  </Typography>
                </Box>
                {row.behaviour === "roll" && (
                  <CarriedInField
                    key={row.carried}
                    label={`Carried in at the start of ${monthName(all.month)}`}
                    carried={row.carried}
                    disabled={actions.saving}
                    onCommit={(value) => actions.onCarriedIn(row, value)}
                  />
                )}
                {row.behaviour === "roll" && incompleteBefore && (
                  <Alert severity="warning">
                    This pot started before {monthName(incompleteBefore)}, the earliest month loaded
                    here, so older spending is missing from it. Set what it carried in to bring it
                    up to date.
                  </Alert>
                )}
              </Box>
            </>
          )}
        </>
      )}
    </Box>
  );
}
