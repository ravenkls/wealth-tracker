import { Box, Tooltip, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { colors, tint } from "../../components/charts/chartData";
import { ChartEmpty, chartMoney } from "../../components/charts/ChartFrame";
import { formatPounds } from "../../lib/money";
import { balanceComposition, foldRows } from "./balanceComposition";
import type { BalanceAsset, BalanceRow } from "./balanceComposition";

const labels: Record<BalanceAsset, string> = {
  cash: "Cash",
  investments: "Investments",
  pensions: "Pensions",
};
const groupGap = 5;
const hatch = (line: string, spacing: number) =>
  `repeating-linear-gradient(135deg, ${line} 0 1.5px, transparent 1.5px ${spacing}px)`;
// Cash that is owed stays in place but is hollowed out: dimmed towards the card, with fine lines.
const owedFill = `${hatch(tint(colors.cash, 0.5), 7)}, color-mix(in srgb, var(--chart-surface) 76%, transparent)`;
const easing = {
  transition: "flex-grow .45s ease, margin-left .45s ease",
  "@media (prefers-reduced-motion: reduce)": { transition: "none" },
};
const percent = (share: number) =>
  share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`;

function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <Box>
      <Typography color="text.secondary" sx={{ fontSize: 12 }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: 16, fontWeight: 600, whiteSpace: "nowrap" }}>{value}</Typography>
    </Box>
  );
}

function Swatch({ color, owed }: { readonly color: string; readonly owed?: boolean }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: owed ? 12 : 10,
        height: 10,
        borderRadius: "3px",
        flexShrink: 0,
        ...(owed
          ? {
              background: `${hatch(tint(color, 0.75), 4)}, color-mix(in srgb, ${color} 22%, var(--chart-surface))`,
              boxShadow: `inset 0 0 0 1px ${tint(color, 0.55)}`,
            }
          : { bgcolor: color }),
      }}
    />
  );
}

// One kind of account: its total, then each account with its exact balance.
function Section({
  swatch,
  title,
  share,
  total,
  rows,
  footer,
}: {
  readonly swatch: ReactNode;
  readonly title: string;
  readonly share?: string;
  readonly total: string;
  readonly rows: readonly BalanceRow[];
  readonly footer?: { readonly label: string; readonly value: string };
}) {
  const { shown, folded } = foldRows(rows, 8);
  const line = { display: "flex", justifyContent: "space-between", gap: 1.5, fontSize: 13 };
  return (
    <Box component="section" aria-label={title} sx={{ minWidth: 0 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          pb: 1,
          mb: 1.25,
          borderBottom: 1,
          borderColor: "divider",
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        {swatch}
        <Typography
          component="h3"
          noWrap
          sx={{ flex: 1, fontSize: "inherit", fontWeight: "inherit" }}
        >
          {title}
        </Typography>
        {share && (
          <Box component="span" sx={{ color: "text.secondary", fontWeight: 500 }}>
            {share}
          </Box>
        )}
        <Box component="span" sx={{ whiteSpace: "nowrap" }}>
          {total}
        </Box>
      </Box>
      <Box
        component="ul"
        sx={{
          listStyle: "none",
          m: 0,
          p: 0,
          display: "grid",
          gridTemplateColumns: "minmax(0,1fr)",
          rowGap: 0.5,
        }}
      >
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
        {folded.length > 0 && (
          <Tooltip
            arrow
            title={
              <Box sx={{ display: "grid", rowGap: 0.25 }}>
                {folded.map((row) => (
                  <Box key={row.id}>
                    {row.name} · {chartMoney(row.value)}
                  </Box>
                ))}
              </Box>
            }
          >
            <Box component="li" tabIndex={0} sx={{ ...line, borderRadius: 1 }}>
              <Typography color="text.secondary" sx={{ fontSize: "inherit" }}>
                {folded.length} smaller
              </Typography>
              <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                {chartMoney(folded.reduce((sum, row) => sum + row.value, 0))}
              </Box>
            </Box>
          </Tooltip>
        )}
      </Box>
      {footer && (
        <Box
          sx={{ ...line, fontWeight: 600, mt: 1.25, pt: 1, borderTop: 1, borderColor: "divider" }}
        >
          <span>{footer.label}</span>
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {footer.value}
          </Box>
        </Box>
      )}
    </Box>
  );
}

/**
 * Everything held as one bar, a slice per account, with what is owed hollowed out of the cash it
 * will be paid from. The lists underneath carry every exact figure, so the bar is decoration to a
 * screen reader.
 */
export function BalanceStrip({
  rows,
  includePensions,
  empty,
}: {
  readonly rows: readonly BalanceRow[];
  readonly includePensions: boolean;
  readonly empty: string;
}) {
  const figures = balanceComposition(rows, includePensions);
  // Pensions keep their place on the bar when excluded, at no width, so the rest eases into the room.
  const bar = balanceComposition(rows, true).groups.map((group) => ({
    ...group,
    grow: group.asset === "pensions" && !includePensions ? 0 : group.total,
  }));
  if (!rows.some((row) => row.value !== 0)) return <ChartEmpty>{empty}</ChartEmpty>;
  const { groups, debts } = figures;
  const group = (asset: BalanceAsset) => groups.find((item) => item.asset === asset);
  const cash = group("cash"),
    investments = group("investments"),
    pensions = group("pensions");
  const section = (item: NonNullable<typeof cash>) => (
    <Section
      swatch={<Swatch color={colors[item.asset]} />}
      title={labels[item.asset]}
      {...(groups.length > 1 ? { share: percent(item.share) } : {})}
      total={formatPounds(item.total)}
      rows={item.rows}
    />
  );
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
        <Box>
          <Typography color="text.secondary" sx={{ fontSize: 12 }}>
            {figures.owed > 0 ? "Net" : "Held"}
            {excluded ? ", excluding pensions" : ""}
          </Typography>
          <Typography
            sx={{
              fontSize: { xs: 30, sm: 36 },
              lineHeight: 1.12,
              fontWeight: 600,
              letterSpacing: "-.8px",
            }}
          >
            {formatPounds(figures.net)}
          </Typography>
        </Box>
        {figures.owed > 0 && (
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              columnGap: 3.5,
              rowGap: 1,
              pb: 0.5,
              pl: { sm: 3.5 },
              borderLeft: { sm: 1 },
              borderColor: { sm: "divider" },
            }}
          >
            <Stat label="Held" value={formatPounds(figures.held)} />
            <Stat label="Owed" value={`− ${formatPounds(figures.owed)}`} />
            <Stat label="Cash after debts" value={formatPounds(figures.cashAfterDebts)} />
          </Box>
        )}
      </Box>
      {figures.held > 0 && (
        <Box aria-hidden sx={{ mt: 3 }}>
          <Box
            sx={{
              display: "flex",
              gap: `${groupGap}px`,
              height: { xs: 36, sm: 44 },
              borderRadius: "10px",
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
                    title={`${row.name} · ${chartMoney(row.value)} · ${percent(row.value / figures.held)} of what you hold`}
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
                {item.asset === "cash" && figures.covered > 0 && (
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
                        width: `${(figures.covered / figures.cash) * 100}%`,
                        background: owedFill,
                      }}
                    />
                  </Tooltip>
                )}
              </Box>
            ))}
          </Box>
          {figures.covered > 0 && (
            // The same widths again, so the bracket sits exactly under the hollowed-out cash.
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
                  {item.asset === "cash" && (
                    <Box
                      sx={{
                        position: "absolute",
                        top: 0,
                        right: 0,
                        width: `${(figures.covered / figures.cash) * 100}%`,
                        height: 5,
                        border: "1.5px solid",
                        borderTop: 0,
                        borderColor: "error.main",
                        borderRadius: "0 0 4px 4px",
                        opacity: 0.8,
                      }}
                    />
                  )}
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )}
      {figures.owed > 0 && (
        <Typography color="text.secondary" sx={{ fontSize: 12, mt: 0.75 }}>
          <Box component="span" sx={{ color: "error.main" }}>
            {formatPounds(figures.owed)} owed
          </Box>
          {figures.shortfall > 0
            ? figures.cash > 0
              ? ` · ${formatPounds(figures.shortfall)} more than the cash you hold`
              : " · with no cash held against it"
            : ` · leaves ${formatPounds(figures.cashAfterDebts)} of cash that is yours`}
        </Typography>
      )}
      {/* Newspaper columns: the sections pack into as many as fit, balanced in height. */}
      <Box
        sx={{
          columnWidth: 240,
          columnGap: 4,
          mt: 3,
          mb: -3,
          // Padding, not margin: a margin is dropped where a column breaks.
          "& > *": { breakInside: "avoid", pb: 3 },
        }}
      >
        {cash && section(cash)}
        {debts.length > 0 && (
          <Section
            swatch={<Swatch color={colors.cash} owed />}
            title={cash ? "Owed against cash" : "Owed"}
            total={`− ${formatPounds(figures.owed)}`}
            rows={debts}
            {...(cash
              ? { footer: { label: "Cash after debts", value: chartMoney(figures.cashAfterDebts) } }
              : {})}
          />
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
