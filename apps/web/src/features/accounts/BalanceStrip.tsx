import { Box, Link as MuiLink, Tooltip, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { colors, tint } from "../../components/charts/chartData";
import { ChartEmpty, chartMoney } from "../../components/charts/ChartFrame";
import { BigMoney } from "../../components/open";
import { formatPounds } from "../../lib/money";
import { formatDate } from "../analysis/highlights";
import { balanceComposition, foldRows } from "./balanceComposition";
import type { BalanceAsset, BalanceRow } from "./balanceComposition";
import type { CommittedSpending } from "./committedSpending";

const labels: Record<BalanceAsset, string> = {
  cash: "Cash",
  investments: "Investments",
  pensions: "Pensions",
};
const groupGap = 5;
const hatch = (line: string, spacing: number) =>
  `repeating-linear-gradient(135deg, ${line} 0 1.5px, transparent 1.5px ${spacing}px)`;
// Cash that is owed stays in place but is hollowed out: dimmed towards the card, with fine lines.
const owedFill = `${hatch(tint(colors.cash, 0.5), 7)}, color-mix(in srgb, var(--paper-bg) 76%, transparent)`;
const dots = (dot: string, spacing: number) =>
  `radial-gradient(circle at ${spacing / 2}px ${spacing / 2}px, ${dot} ${spacing / 5}px, transparent ${spacing / 4}px) 0 0 / ${spacing}px ${spacing}px`;
// Cash already committed is dimmed less than cash owed, and dotted rather than lined, so the two
// read apart even where they are only a few pixels wide.
const committedFill = `${dots("color-mix(in srgb, var(--paper-bg) 80%, transparent)", 6)}, color-mix(in srgb, var(--paper-bg) 42%, transparent)`;
// A bracket narrower than this is a smudge, so it is left out and the shading speaks for itself.
const bracketMin = 12;
const easing = {
  transition: "flex-grow .45s ease, margin-left .45s ease",
  "@media (prefers-reduced-motion: reduce)": { transition: "none" },
};
const percent = (share: number) =>
  share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`;

function Stat({
  label,
  value,
  color,
}: {
  readonly label: string;
  readonly value: string;
  readonly color?: string;
}) {
  return (
    <Box>
      <Typography color="text.secondary" sx={{ fontSize: 12 }}>
        {label}
      </Typography>
      <Typography
        sx={{ fontSize: 16, fontWeight: 600, whiteSpace: "nowrap", ...(color ? { color } : {}) }}
      >
        {value}
      </Typography>
    </Box>
  );
}

// One term of the cash sum. Its sign travels with it, so a wrapped row still reads as a sum.
function Term({
  sign,
  label,
  value,
  color,
}: {
  readonly sign?: "−" | "=";
  readonly label: string;
  readonly value: string;
  readonly color?: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "flex-end", gap: 1.5 }}>
      {sign && (
        <Typography component="span" color="text.secondary" sx={{ fontSize: 16, lineHeight: 1.4 }}>
          {sign}
        </Typography>
      )}
      <Stat label={label} value={value} {...(color ? { color } : {})} />
    </Box>
  );
}

function Swatch({
  color,
  carved,
}: {
  readonly color: string;
  /** Cash that is not free to spend: lined where it is owed, dotted where it is committed. */
  readonly carved?: "owed" | "committed";
}) {
  return (
    <Box
      aria-hidden
      sx={{
        width: carved ? 12 : 10,
        height: 10,
        borderRadius: "3px",
        flexShrink: 0,
        ...(carved
          ? {
              background:
                carved === "owed"
                  ? `${hatch(tint(color, 0.75), 4)}, color-mix(in srgb, ${color} 22%, var(--paper-bg))`
                  : `${dots("var(--paper-bg)", 4)}, color-mix(in srgb, ${color} 60%, var(--paper-bg))`,
              boxShadow: `inset 0 0 0 1px ${tint(color, 0.55)}`,
            }
          : { bgcolor: color }),
      }}
    />
  );
}

// The line under a carved-out stretch of cash. It sizes its own container, so the mark can drop
// away by itself when the stretch is too narrow to bracket.
function Bracket({
  right,
  width,
  color,
}: {
  readonly right: number | string;
  readonly width: string;
  readonly color: string;
}) {
  return (
    <Box
      sx={{ position: "absolute", top: 0, right, width, height: 5, containerType: "inline-size" }}
    >
      <Box
        sx={{
          display: "none",
          [`@container (min-width: ${bracketMin}px)`]: { display: "block" },
          height: "100%",
          border: "1.5px solid",
          borderTop: 0,
          borderColor: color,
          borderRadius: "0 0 4px 4px",
          opacity: 0.8,
        }}
      />
    </Box>
  );
}

const line = { display: "flex", justifyContent: "space-between", gap: 1.5, fontSize: 13 };
const list = {
  listStyle: "none",
  m: 0,
  p: 0,
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  rowGap: 0.5,
};

// A heading with its total, whatever is listed under it, and an optional closing figure.
function Section({
  swatch,
  title,
  share,
  total,
  footer,
  children,
}: {
  readonly swatch: ReactNode;
  readonly title: string;
  readonly share?: string;
  readonly total: string;
  readonly footer?: { readonly label: string; readonly value: string; readonly color?: string };
  readonly children: ReactNode;
}) {
  return (
    <Box component="section" aria-label={title} sx={{ minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: 13, fontWeight: 600 }}>
        {swatch}
        <Typography component="h3" noWrap sx={{ fontSize: "inherit", fontWeight: "inherit" }}>
          {title}
        </Typography>
        {share && (
          <Box component="span" sx={{ color: "text.secondary", fontWeight: 500 }}>
            {share}
          </Box>
        )}
      </Box>
      <Typography
        sx={{
          fontSize: 26,
          fontWeight: 600,
          letterSpacing: "-.7px",
          lineHeight: 1.2,
          mt: 0.75,
          mb: 1.25,
          whiteSpace: "nowrap",
        }}
      >
        {total}
      </Typography>
      {children}
      {footer && (
        <Box
          sx={{ ...line, fontWeight: 600, mt: 1.25, pt: 1, borderTop: 1, borderColor: "divider" }}
        >
          <span>{footer.label}</span>
          <Box
            component="span"
            sx={{ whiteSpace: "nowrap", ...(footer.color ? { color: footer.color } : {}) }}
          >
            {footer.value}
          </Box>
        </Box>
      )}
    </Box>
  );
}

// The rows past the fold, as one closing row whose tooltip lists what it holds.
function Folded({
  label,
  rows,
}: {
  readonly label: string;
  readonly rows: readonly { readonly id: string; readonly name: string; readonly value: number }[];
}) {
  return (
    <Tooltip
      arrow
      title={
        <Box sx={{ display: "grid", rowGap: 0.25 }}>
          {rows.map((row) => (
            <Box key={row.id}>
              {row.name} · {chartMoney(row.value)}
            </Box>
          ))}
        </Box>
      }
    >
      <Box component="li" tabIndex={0} sx={{ ...line, borderRadius: 1 }}>
        <Typography color="text.secondary" sx={{ fontSize: "inherit" }}>
          {rows.length} {label}
        </Typography>
        <Box component="span" sx={{ whiteSpace: "nowrap" }}>
          {chartMoney(rows.reduce((sum, row) => sum + row.value, 0))}
        </Box>
      </Box>
    </Tooltip>
  );
}

// Each account of one kind with its exact balance.
function Accounts({ rows }: { readonly rows: readonly BalanceRow[] }) {
  const { shown, folded } = foldRows(rows, 8);
  return (
    <Box component="ul" sx={list}>
      {shown.map((row) => (
        <Box component="li" key={row.id} sx={line}>
          <Typography
            noWrap
            title={row.name}
            sx={{ fontSize: "inherit", opacity: 0.82, minWidth: 0 }}
          >
            {row.name}
          </Typography>
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {chartMoney(row.value)}
          </Box>
        </Box>
      ))}
      {folded.length > 0 && <Folded label="smaller" rows={folded} />}
    </Box>
  );
}

// Each regular payment expected in what is left of the month, soonest first, with its day.
function Payments({ committed }: { readonly committed: CommittedSpending }) {
  const { shown, folded } = foldRows(
    committed.rows.map((row) => ({
      ...row,
      id: row.key,
      name: `${formatDate(row.date)} · ${row.merchant}`,
      value: row.amount,
    })),
    8,
  );
  const count = committed.rows.length;
  return (
    <>
      <Typography color="text.secondary" sx={{ fontSize: 12, mb: 1.25 }}>
        {count} regular {count === 1 ? "payment" : "payments"} expected from today to{" "}
        {formatDate(committed.until)}
      </Typography>
      <Box component="ul" sx={{ ...list, rowGap: 0.75 }}>
        {shown.map((row) => (
          <Box component="li" key={row.id} sx={{ ...line, alignItems: "baseline" }}>
            <Box
              component="span"
              sx={{
                width: 48,
                flexShrink: 0,
                whiteSpace: "nowrap",
                color: "text.secondary",
              }}
            >
              {formatDate(row.date)}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: 1 }}>
              <Typography
                noWrap
                title={row.merchant}
                sx={{ fontSize: "inherit", opacity: 0.82, minWidth: 0 }}
              >
                {row.merchant}
              </Typography>
            </Box>
            <Box component="span" sx={{ whiteSpace: "nowrap" }}>
              {chartMoney(row.amount)}
            </Box>
          </Box>
        ))}
        {folded.length > 0 && <Folded label="later" rows={folded} />}
      </Box>
    </>
  );
}

/**
 * Everything held as one bar, a slice per account, with what is owed hollowed out of the cash it
 * will be paid from and what is committed for the rest of the month beside it. With `subtract`
 * both are taken off instead: cash is drawn as the one slice that is left, and the totals and
 * shares are of what remains. The lists underneath carry every exact figure, so the bar is
 * decoration to a screen reader.
 */
export function BalanceStrip({
  rows,
  includePensions,
  committed,
  subtract,
  empty,
  action,
}: {
  readonly rows: readonly BalanceRow[];
  readonly includePensions: boolean;
  /** Regular payments still to leave this month, once they are known. */
  readonly committed?: CommittedSpending | null;
  /** Take what is owed and committed off the cash, rather than marking it on the cash. */
  readonly subtract?: boolean;
  readonly empty: string;
  /** The switches that change these figures, set beside the headline. */
  readonly action?: ReactNode;
}) {
  const figures = balanceComposition(rows, includePensions, committed?.total ?? 0);
  // Nothing left to pay is nothing to subtract, so the card reads as it does without the option.
  const spoken = committed && committed.total > 0 ? committed : null;
  // Taking nothing off is the same picture as marking nothing.
  const off = !!subtract && figures.owed + figures.committed > 0;
  const freeCash = Math.max(figures.freeCash, 0);
  // What the bar and every share of it add up to.
  const total = off ? figures.freeHeld : figures.held;
  // Pensions keep their place on the bar when excluded, at no width, so the rest eases into the room.
  const bar = balanceComposition(rows, true).groups.map((group) => {
    const reduced = off && group.asset === "cash";
    return {
      ...group,
      // No one account pays a debt or a bill, so what is left of cash is a single slice.
      rows: reduced
        ? [{ id: "free-cash", name: "Free cash", value: freeCash, asset: group.asset }]
        : group.rows,
      grow: group.asset === "pensions" && !includePensions ? 0 : reduced ? freeCash : group.total,
    };
  });
  if (!rows.some((row) => row.value !== 0))
    return (
      <>
        {action && <Box sx={{ display: "flex", justifyContent: "flex-end" }}>{action}</Box>}
        <ChartEmpty>{empty}</ChartEmpty>
      </>
    );
  const { groups, debts } = figures;
  const group = (asset: BalanceAsset) => groups.find((item) => item.asset === asset);
  const cash = group("cash"),
    investments = group("investments"),
    pensions = group("pensions");
  // What cash comes to once everything carved out of it has gone.
  const left = spoken ? figures.freeCash : figures.cashAfterDebts;
  const signed = (value: number, format: (pence: number) => string) =>
    value < 0 ? `− ${format(-value)}` : format(value);
  const section = (item: NonNullable<typeof cash>) => {
    const reduced = off && item.asset === "cash";
    const portion = total > 0 ? (reduced ? freeCash : item.total) / total : 0;
    return (
      <Section
        swatch={<Swatch color={colors[item.asset]} />}
        title={reduced ? (spoken ? "Free cash" : "Cash after debts") : labels[item.asset]}
        {...(groups.length > 1 ? { share: percent(portion) } : {})}
        total={reduced ? signed(left, formatPounds) : formatPounds(item.total)}
      >
        <Accounts rows={item.rows} />
        {reduced && (
          // The accounts above hold more than the heading says; these are what came off.
          <Box component="ul" sx={{ ...list, mt: 1, pt: 1, borderTop: 1, borderColor: "divider" }}>
            {[
              { label: "Owed", value: figures.owed },
              { label: "Committed", value: figures.committed },
            ]
              .filter((row) => row.value > 0)
              .map((row) => (
                <Box component="li" key={row.label} sx={{ ...line, color: "text.secondary" }}>
                  <span>{row.label}</span>
                  <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                    − {chartMoney(row.value)}
                  </Box>
                </Box>
              ))}
          </Box>
        )}
      </Section>
    );
  };
  const share = (part: number) => `${(part / figures.cash) * 100}%`;
  const excluded = !includePensions && figures.hiddenPensions !== 0;
  const notes = [
    excluded ? `Pensions of ${formatPounds(figures.hiddenPensions)} are left out.` : "",
    figures.empty
      ? `${figures.empty} empty ${figures.empty === 1 ? "account is" : "accounts are"} not shown.`
      : "",
  ].filter(Boolean);
  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "flex-end",
          flexWrap: "wrap",
          columnGap: 3.5,
          rowGap: 1.5,
        }}
      >
        <Box sx={{ display: "grid", gap: 1.25 }}>
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            {figures.owed > 0 ? "Net worth" : "Held"}
            {off && spoken ? " after committed spending" : ""}
            {excluded ? ", excluding pensions" : ""}
            {" · to scale"}
          </Typography>
          <BigMoney value={chartMoney(off ? figures.netAfterCommitted : figures.net)} size={64} />
        </Box>
        {(figures.owed > 0 || spoken) && (
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              columnGap: 1.5,
              rowGap: 1,
              pb: 0.75,
            }}
          >
            {/* A sum that starts from cash, in exact pence so it always adds up. What is held
                in investments and pensions takes no part in it. */}
            <Term label="Cash" value={chartMoney(figures.cash)} />
            {figures.owed > 0 && <Term sign="−" label="Owed" value={chartMoney(figures.owed)} />}
            {spoken && <Term sign="−" label="Committed" value={chartMoney(figures.committed)} />}
            <Term
              sign="="
              label={spoken ? "Free cash" : "Cash after debts"}
              value={signed(left, chartMoney)}
              {...(left < 0 ? { color: "error.main" } : spoken ? { color: "primary.main" } : {})}
            />
          </Box>
        )}
        {action && <Box sx={{ ml: "auto", pb: 0.25 }}>{action}</Box>}
      </Box>
      {total > 0 && (
        <Box aria-hidden sx={{ mt: 3 }}>
          <Box
            sx={{
              display: "flex",
              gap: `${groupGap}px`,
              height: { xs: 36, sm: 44 },
              borderRadius: "12px",
              overflow: "hidden",
            }}
          >
            {bar.map((item) => (
              <Box
                key={item.asset}
                sx={{
                  flexGrow: item.grow,
                  flexBasis: 0,
                  minWidth: 0,
                  ml: item.grow ? 0 : `-${groupGap}px`,
                  position: "relative",
                  display: "flex",
                  gap: "2px",
                  ...easing,
                }}
              >
                {item.rows.map((row) => (
                  <Tooltip
                    key={row.id}
                    arrow
                    title={`${row.name} · ${chartMoney(row.value)} · ${percent(row.value / total)} of ${off ? "what is left" : "what you hold"}`}
                  >
                    <Box
                      sx={{
                        flexGrow: row.value,
                        flexBasis: 0,
                        minWidth: item.grow ? 3 : 0,
                        borderRadius: "2px",
                        bgcolor: colors[item.asset],
                      }}
                    />
                  </Tooltip>
                ))}
                {!off && item.asset === "cash" && figures.committedCovered > 0 && (
                  <Tooltip
                    arrow
                    title={`Committed · ${chartMoney(figures.committed)} · ${percent(figures.committedCovered / figures.cash)} of your cash`}
                  >
                    <Box
                      sx={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        right: share(figures.covered),
                        width: share(figures.committedCovered),
                        background: committedFill,
                      }}
                    />
                  </Tooltip>
                )}
                {!off && item.asset === "cash" && figures.covered > 0 && (
                  <Tooltip
                    arrow
                    title={`Owed · ${chartMoney(figures.owed)} · ${percent(figures.covered / figures.cash)} of your cash`}
                  >
                    <Box
                      sx={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        right: 0,
                        width: share(figures.covered),
                        background: owedFill,
                      }}
                    />
                  </Tooltip>
                )}
              </Box>
            ))}
          </Box>
          {!off && figures.covered + figures.committedCovered > 0 && (
            // The same widths again, so each bracket sits exactly under the cash it marks.
            <Box sx={{ display: "flex", gap: `${groupGap}px`, height: 7, mt: "6px" }}>
              {bar.map((item) => (
                <Box
                  key={item.asset}
                  sx={{
                    flexGrow: item.grow,
                    flexBasis: 0,
                    minWidth: 0,
                    ml: item.grow ? 0 : `-${groupGap}px`,
                    position: "relative",
                    ...easing,
                  }}
                >
                  {item.asset === "cash" && figures.committedCovered > 0 && (
                    <Bracket
                      // A sliver of room keeps the two brackets from running into one line.
                      right={figures.covered > 0 ? `calc(${share(figures.covered)} + 3px)` : 0}
                      width={
                        figures.covered > 0
                          ? `calc(${share(figures.committedCovered)} - 3px)`
                          : share(figures.committedCovered)
                      }
                      color="warning.main"
                    />
                  )}
                  {item.asset === "cash" && figures.covered > 0 && (
                    <Bracket right={0} width={share(figures.covered)} color="error.main" />
                  )}
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )}
      {(figures.owed > 0 || spoken) && (
        <Typography color="text.secondary" sx={{ fontSize: 12, mt: 0.75 }}>
          {figures.owed > 0 && (
            <Box component="span" sx={{ color: "error.main" }}>
              {chartMoney(figures.owed)} owed
            </Box>
          )}
          {figures.owed > 0 && spoken && " · "}
          {spoken && (
            <>
              <Box component="span" sx={{ color: "warning.main" }}>
                {chartMoney(figures.committed)} committed
              </Box>
              {` by ${formatDate(spoken.until)}`}
            </>
          )}
          {/* The sum above says what is left; this only speaks up when nothing is. */}
          {left < 0
            ? figures.cash > 0
              ? ` · ${chartMoney(-left)} more than the cash you hold`
              : " · with no cash held against it"
            : off
              ? ", taken off your cash"
              : spoken
                ? ""
                : " against your cash"}
        </Typography>
      )}
      {/* Newspaper columns: the sections pack into as many as fit, balanced in height. */}
      <Box
        sx={{
          columnWidth: 240,
          columnGap: 7,
          columnRule: "1px solid var(--app-line)",
          mt: 3.5,
          mb: -3,
          // Padding, not margin: a margin is dropped where a column breaks.
          "& > *": { breakInside: "avoid", pb: 3 },
        }}
      >
        {cash && section(cash)}
        {debts.length > 0 && (
          <Section
            swatch={<Swatch color={colors.cash} carved="owed" />}
            title={cash ? "Owed against cash" : "Owed"}
            total={`− ${formatPounds(figures.owed)}`}
            {...(cash
              ? { footer: { label: "Cash after debts", value: chartMoney(figures.cashAfterDebts) } }
              : {})}
          >
            <Accounts rows={debts} />
          </Section>
        )}
        {spoken && (
          <Box>
            <Section
              swatch={<Swatch color={colors.cash} carved="committed" />}
              title="Committed this month"
              total={`− ${formatPounds(figures.committed)}`}
              footer={{
                label: "Free cash",
                value: chartMoney(figures.freeCash),
                ...(figures.freeCash >= 0 ? { color: "primary.main" } : {}),
              }}
            >
              <Payments committed={spoken} />
            </Section>
            <Typography sx={{ fontSize: 12, mt: 1.5, textAlign: "right" }}>
              <MuiLink component={Link} to="/analysis?tab=recurring" color="primary">
                Regular payments
              </MuiLink>
            </Typography>
          </Box>
        )}
        {investments && section(investments)}
        {pensions && section(pensions)}
      </Box>
      {notes.length > 0 && (
        <Typography color="text.secondary" sx={{ fontSize: 12, mt: 4 }}>
          {notes.join(" ")}
        </Typography>
      )}
    </Box>
  );
}
