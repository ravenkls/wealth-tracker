import type { ReactNode } from "react";
import { Box, Button, Skeleton, Stack, Tooltip, Typography } from "@mui/material";
import { divided } from "../../components/open";
import { useTheme } from "@mui/material/styles";

export function Sparkline({
  values,
  colour,
  width = 96,
  height = 28,
}: {
  readonly values: readonly (number | null)[];
  readonly colour?: string;
  readonly width?: number;
  readonly height?: number;
}) {
  const theme = useTheme();
  const known = values.filter((value): value is number => value !== null);
  if (known.length < 2) return <Box sx={{ width, height }} />;
  const max = Math.max(...known),
    min = Math.min(0, ...known);
  const x = (index: number) => (index / (values.length - 1)) * (width - 4) + 2;
  const y = (value: number) => height - 3 - ((value - min) / (max - min || 1)) * (height - 6);
  const points = values.flatMap((value, index) =>
    value === null ? [] : [`${x(index).toFixed(1)},${y(value).toFixed(1)}`],
  );
  const lastIndex = values.findLastIndex((value) => value !== null);
  const stroke = colour ?? theme.palette.primary.main;
  return (
    <svg width={width} height={height} aria-hidden style={{ display: "block", flexShrink: 0 }}>
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={x(lastIndex)} cy={y(values[lastIndex]!)} r={2.75} fill={stroke} />
    </svg>
  );
}

// Arrow + signed percentage so direction never relies on colour alone.
export function Delta({
  value,
  higherIsBetter = false,
  suffix,
}: {
  readonly value: number | null;
  readonly higherIsBetter?: boolean;
  readonly suffix?: string;
}) {
  if (value === null || !Number.isFinite(value))
    return (
      <Typography component="span" sx={{ fontSize: 12, color: "text.secondary" }}>
        No comparison yet
      </Typography>
    );
  const flat = Math.abs(value) < 0.02;
  const good = flat ? null : value > 0 === higherIsBetter;
  return (
    <Typography
      component="span"
      sx={{
        fontSize: 12,
        fontWeight: 600,
        color: good === null ? "text.secondary" : good ? "success.main" : "error.main",
        whiteSpace: "nowrap",
      }}
    >
      {flat ? "→" : value > 0 ? "▲" : "▼"} {Math.abs(Math.round(value * 100))}%
      {suffix && (
        <Typography component="span" sx={{ fontSize: 12, color: "text.secondary", ml: 0.5 }}>
          {suffix}
        </Typography>
      )}
    </Typography>
  );
}

export function StatTile({
  label,
  explanation,
  value,
  footer,
  trend,
  colour,
  loading,
}: {
  readonly label: string;
  readonly explanation: string;
  readonly value: string;
  readonly footer?: ReactNode;
  readonly trend?: readonly (number | null)[];
  readonly colour?: string;
  readonly loading?: boolean;
}) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Tooltip title={explanation}>
        <Typography sx={{ fontSize: 13, color: "text.secondary", width: "fit-content" }}>
          {label}
        </Typography>
      </Tooltip>
      {loading ? (
        <Skeleton width="75%" height={35} />
      ) : (
        <Stack
          direction="row"
          sx={{
            alignItems: "end",
            justifyContent: "space-between",
            columnGap: 1,
            rowGap: 0.5,
            // A sparkline that will not fit beside the figure drops below it.
            flexWrap: "wrap",
          }}
        >
          <Typography
            sx={{
              mt: 0.75,
              fontSize: { xs: 22, sm: 28 },
              fontWeight: 600,
              letterSpacing: "-.8px",
              color: colour ?? "text.primary",
              whiteSpace: "nowrap",
            }}
          >
            {value}
          </Typography>
          {trend && <Sparkline values={trend} width={72} height={26} />}
        </Stack>
      )}
      {footer && <Box sx={{ mt: 0.5, minHeight: 18 }}>{footer}</Box>}
    </Box>
  );
}

// The headline figures of a tab, in a row ruled into columns rather than boxed.
export function StatRow({
  children,
  columns,
}: {
  readonly children: ReactNode;
  // How many figures fit across a medium and a wide page; a phone always takes two.
  readonly columns: { readonly md: number; readonly xl?: number };
}) {
  return (
    <Box
      sx={divided(
        [
          { from: 0, columns: 2 },
          { from: 900, columns: columns.md },
          ...(columns.xl ? [{ from: 1536, columns: columns.xl }] : []),
        ],
        { gapX: 48, gapY: 44 },
      )}
    >
      {children}
    </Box>
  );
}

// The blocks of a tab, one under another with a hairline between them.
export const stackedBlocks = {
  "& > * + *": {
    mt: { xs: 4.5, md: 6 },
    pt: { xs: 3.5, md: 5 },
    borderTop: 1,
    borderColor: "divider",
  },
} as const;

// A part of an analysis tab, set straight on the page.
export function Section({
  title,
  subtitle,
  action,
  children,
  fill = false,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
  // Kept for callers whose content used to run to the edges of a card.
  readonly flush?: boolean;
  readonly fill?: boolean;
}) {
  return (
    <Box
      component="section"
      aria-label={title}
      sx={{ minWidth: 0, ...(fill ? { display: "flex", flexDirection: "column" } : {}) }}
    >
      <Stack
        direction="row"
        useFlexGap
        sx={{
          mb: 2,
          gap: 1.5,
          justifyContent: "space-between",
          alignItems: "start",
          flexWrap: "wrap",
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 17, fontWeight: 650, letterSpacing: "-.3px" }}>
            {title}
          </Typography>
          {subtitle && (
            <Typography color="text.secondary" sx={{ fontSize: 13, mt: 0.5 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        {action}
      </Stack>
      <Box sx={fill ? { flex: 1, minHeight: 0, position: "relative" } : {}}>{children}</Box>
    </Box>
  );
}

// Parts of a tab side by side once there is room, with a hairline between them.
export const grid = (columns: { md?: string; lg?: string }) => ({
  ...divided(
    [
      ...(columns.md ? [{ from: 900, columns: count(columns.md), template: columns.md }] : []),
      ...(columns.lg ? [{ from: 1200, columns: count(columns.lg), template: columns.lg }] : []),
    ],
    { gapX: 56, gapY: 64 },
  ),
});
// How many columns a grid template lays out.
const count = (template: string) => {
  const repeated = /^repeat\((\d+),/.exec(template);
  return repeated ? Number(repeated[1]) : template.split(/\s+(?![^(]*\))/).length;
};

export function Muted({ children }: { readonly children: ReactNode }) {
  return (
    <Typography color="text.secondary" sx={{ fontSize: 13 }}>
      {children}
    </Typography>
  );
}

export function MerchantLink({
  name,
  onClick,
}: {
  readonly name: string;
  readonly onClick: () => void;
}) {
  return (
    <Button
      variant="text"
      onClick={onClick}
      sx={{
        minHeight: 0,
        p: 0,
        fontSize: 13,
        fontWeight: 500,
        color: "text.primary",
        justifyContent: "flex-start",
        maxWidth: "100%",
        textAlign: "left",
        "&:hover": { bgcolor: "transparent", textDecoration: "underline" },
      }}
    >
      <Box
        component="span"
        sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {name}
      </Box>
    </Button>
  );
}

export function ShareBar({ value, colour }: { readonly value: number; readonly colour: string }) {
  return (
    <Box aria-hidden sx={{ height: 4, bgcolor: "action.hover", borderRadius: 1 }}>
      <Box
        sx={{
          height: "100%",
          width: `${Math.max(0, Math.min(1, value)) * 100}%`,
          bgcolor: colour,
          borderRadius: 1,
        }}
      />
    </Box>
  );
}
