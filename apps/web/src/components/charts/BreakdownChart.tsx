import {
  Box,
  ButtonBase,
  Stack,
  Tooltip as HoverTip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { AmountPoint } from "./chartData";
import { palette, colors, otherColor } from "./chartData";
import { ChartEmpty, chartMoney, tooltipStyle } from "./ChartFrame";
export function BreakdownChart({
  points,
  currency = "GBP",
  kind = "bars",
  empty = "No amounts to show yet.",
  onSelect,
  groups,
}: {
  readonly points: AmountPoint[];
  readonly currency?: string;
  readonly kind?: "bars" | "donut";
  readonly empty?: string;
  readonly onSelect?: (id: string) => void;
  // Names for the two halves of a bar list holding both positive and negative amounts, such as
  // "Held" and "Owed". Negative amounts then get their own section, written without a minus.
  readonly groups?: { readonly positive: string; readonly negative: string };
}) {
  const narrow = useMediaQuery("(max-width: 599px)");
  const rows = points.map((point, index) => ({
    ...point,
    color: point.value < 0 ? colors.negative : (point.color ?? palette[index % palette.length]!),
  }));
  if (!rows.length || rows.every((row) => row.value === 0)) return <ChartEmpty>{empty}</ChartEmpty>;
  const positive = rows.filter((row) => row.value > 0),
    total = positive.reduce((sum, row) => sum + row.value, 0);
  if (kind === "donut" && rows.every((row) => row.value >= 0))
    return (
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "minmax(160px,0.9fr) minmax(0,1.1fr)" },
          alignItems: "center",
          gap: 2,
        }}
      >
        <Box sx={{ height: { xs: 200, sm: 240 }, minWidth: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart accessibilityLayer>
              <Pie
                data={positive}
                dataKey="value"
                nameKey="name"
                innerRadius="58%"
                outerRadius="86%"
                stroke="var(--chart-surface)"
                strokeWidth={3}
                isAnimationActive={false}
              >
                {positive.map((row) => (
                  <Cell key={row.id} fill={row.color} />
                ))}
              </Pie>
              <Tooltip
                formatter={(value) => chartMoney(Number(value), currency)}
                contentStyle={tooltipStyle}
                itemStyle={{ color: "var(--chart-text)" }}
              />
            </PieChart>
          </ResponsiveContainer>
        </Box>
        <Stack spacing={1.25} sx={{ maxHeight: { sm: 280 }, overflowY: "auto", pr: 1, py: 0.5 }}>
          {positive.map((row) => {
            const selectable = !!onSelect && !row.inert;
            return (
              <Box
                key={row.id}
                {...(selectable ? { component: ButtonBase, onClick: () => onSelect(row.id) } : {})}
                sx={{
                  borderLeft: "3px solid",
                  borderColor: row.color,
                  pl: 1.5,
                  py: 0.25,
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  borderRadius: 0,
                  ...(selectable
                    ? { "&:hover p:first-of-type": { textDecoration: "underline" } }
                    : {}),
                }}
              >
                <Stack direction="row" sx={{ gap: 1.5, alignItems: "baseline" }}>
                  <Typography noWrap title={row.name} sx={{ fontSize: 13, flex: 1, minWidth: 0 }}>
                    {row.name}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
                    {chartMoney(row.value, currency)}
                  </Typography>
                  <Typography
                    color="text.secondary"
                    sx={{ fontSize: 12, width: 44, textAlign: "right", flexShrink: 0 }}
                  >
                    {((row.value / total) * 100).toFixed(0)}%
                  </Typography>
                </Stack>
              </Box>
            );
          })}
        </Stack>
      </Box>
    );
  return (
    <BarList
      rows={rows}
      currency={currency}
      limit={narrow ? 8 : 12}
      onSelect={onSelect}
      groups={groups}
    />
  );
}

type BarRow = AmountPoint & { color: string; folded?: readonly AmountPoint[] };
const SIGNED_MINUS = "\u2212";

// A ranked list with a thin bar under each label. Every value is written out, so a long tail of
// small amounts stays readable, and nothing is spent on an axis or a label gutter.
function BarList({
  rows,
  currency,
  limit,
  onSelect,
  groups,
}: {
  readonly rows: readonly BarRow[];
  readonly currency: string;
  readonly limit: number;
  readonly onSelect: ((id: string) => void) | undefined;
  readonly groups: { readonly positive: string; readonly negative: string } | undefined;
}) {
  // Whatever doesn't fit is added up into one last row instead of hiding behind a button.
  const fit = (list: readonly BarRow[], room: number, id: string): BarRow[] => {
    if (list.length <= room) return [...list];
    const rest = list.slice(room - 1);
    return [
      ...list.slice(0, room - 1),
      {
        id,
        // Debts and balances cancel out when added, so say that the figure is a net one.
        name: `${rest.length} smaller${
          rest.some((row) => row.value < 0) && rest.some((row) => row.value > 0) ? ", net" : ""
        }`,
        value: rest.reduce((sum, row) => sum + row.value, 0),
        color: otherColor,
        inert: true,
        folded: rest,
      },
    ];
  };
  const negative = rows.filter((row) => row.value < 0);
  // A bar can't point both ways without wasting half the width on the smaller side, so amounts
  // owed get a section of their own on the same scale.
  const split = !!groups && negative.length > 0 && negative.length < rows.length;
  const owedRoom = Math.min(negative.length, 4);
  const sections = split
    ? [
        {
          label: groups.positive,
          rows: fit(
            rows.filter((row) => row.value >= 0),
            limit - owedRoom,
            "__rest",
          ),
        },
        { label: groups.negative, rows: fit(negative, owedRoom, "__owed") },
      ]
    : [{ label: null, rows: fit(rows, limit, "__rest") }];
  const largest = Math.max(
    ...sections.flatMap((section) => section.rows.map((row) => Math.abs(row.value))),
  );
  const signed = negative.length > 0;
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  // Under its own heading an amount owed reads as a plain figure.
  const money = (value: number) =>
    value < 0 && !split
      ? `${SIGNED_MINUS}${chartMoney(-value, currency)}`
      : chartMoney(Math.abs(value), currency);
  return (
    <Box sx={{ containerType: "inline-size" }}>
      {sections.map((section) => (
        <Box key={section.label ?? "all"} sx={{ "& + &": { mt: 1 } }}>
          {section.label && (
            <Stack
              direction="row"
              sx={{ justifyContent: "space-between", alignItems: "baseline", gap: 1.5, mb: 1.25 }}
            >
              <Typography
                component="h3"
                color="text.secondary"
                sx={{
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: ".06em",
                  textTransform: "uppercase",
                }}
              >
                {section.label}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: 12, fontWeight: 600 }}>
                {money(section.rows.reduce((sum, row) => sum + row.value, 0))}
              </Typography>
            </Stack>
          )}
          <Box
            component="ul"
            sx={{
              listStyle: "none",
              m: 0,
              p: 0,
              columnGap: 4,
              "@container (min-width: 640px)": { columnCount: 2 },
            }}
          >
            {section.rows.map((row) => {
              const selectable = !!onSelect && !row.inert;
              return (
                <Box component="li" key={row.id} sx={{ breakInside: "avoid", pb: 1.25 }}>
                  <HoverTip
                    placement="top"
                    title={
                      row.folded ? (
                        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
                          {row.folded.map((item) => (
                            <li key={item.id}>
                              {item.name}: {money(item.value)}
                            </li>
                          ))}
                        </Box>
                      ) : signed || total <= 0 ? (
                        `${row.name}: ${money(row.value)}`
                      ) : (
                        `${row.name}: ${money(row.value)}, ${((row.value / total) * 100).toFixed(1)}% of the total`
                      )
                    }
                  >
                    <Box
                      {...(selectable
                        ? { component: ButtonBase, onClick: () => onSelect(row.id) }
                        : { tabIndex: 0 })}
                      sx={{
                        display: "block",
                        width: "100%",
                        textAlign: "left",
                        borderRadius: 1,
                        outlineOffset: 3,
                        "&:hover .bar-track": { bgcolor: "var(--chart-hover)" },
                        ...(selectable
                          ? { "&:hover p:first-of-type": { textDecoration: "underline" } }
                          : {}),
                      }}
                    >
                      <Stack direction="row" sx={{ gap: 1.5, alignItems: "baseline", mb: 0.6 }}>
                        <Typography noWrap sx={{ fontSize: 13, flex: 1, minWidth: 0 }}>
                          {row.name}
                        </Typography>
                        <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
                          {money(row.value)}
                        </Typography>
                      </Stack>
                      <Box
                        aria-hidden
                        className="bar-track"
                        sx={{ height: 6, borderRadius: 3, bgcolor: "action.hover" }}
                      >
                        <Box
                          sx={{
                            height: "100%",
                            // A sliver stays visible so a small amount never reads as nothing.
                            width: `max(${(Math.abs(row.value) / (largest || 1)) * 100}%, 3px)`,
                            borderRadius: 3,
                            bgcolor: row.color,
                            visibility: row.value ? "visible" : "hidden",
                          }}
                        />
                      </Box>
                    </Box>
                  </HoverTip>
                </Box>
              );
            })}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
