import type { ReactNode } from "react";
import { Box, ButtonBase, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import { Link } from "react-router";
import { Icon } from "./Icon";

// The open layout: content sits straight on the page. Sections are set apart by space and one
// hairline, and blocks that share a row by a hairline between them. Only things you can pick
// up or open (an envelope, an account) get a surface of their own.

// The space and line above a section that follows another.
export const sectionRule = {
  mt: { xs: 4.5, md: 6.5 },
  pt: { xs: 3, md: 3.75 },
  borderTop: 1,
  borderColor: "divider",
} as const;

const line = { content: '""', position: "absolute", pointerEvents: "none" } as const;
const rules = (columns: number, gapX: number, gapY: number) => ({
  [`& > *:not(:nth-of-type(${columns}n+1))::before`]: {
    ...line,
    top: 0,
    bottom: 0,
    left: -gapX / 2,
    borderLeft: "1px solid",
    borderColor: "divider",
  },
  [`& > *:nth-of-type(n+${columns + 1})::after`]: {
    ...line,
    left: 0,
    right: 0,
    top: -gapY / 2,
    borderTop: "1px solid",
    borderColor: "divider",
  },
});

export interface Step {
  // The width, in pixels, from which this many columns fit.
  readonly from: number;
  readonly columns: number;
  // Column sizes when they are not all equal.
  readonly template?: string;
}

// A grid whose cells are divided by hairlines instead of each sitting in a card. Below the
// first step everything stacks. Cells must all be the same kind of element, and must not clip their overflow.
export function divided(
  steps: readonly Step[],
  {
    container = false,
    gapX = 56,
    gapY = 56,
  }: { readonly container?: boolean; readonly gapX?: number; readonly gapY?: number } = {},
) {
  const query = (from: number | null, to: number | null) =>
    `@${container ? "container" : "media"} ${[
      from === null ? "" : `(min-width: ${from}px)`,
      to === null ? "" : `(max-width: ${to - 0.05}px)`,
    ]
      .filter(Boolean)
      .join(" and ")}`;
  return {
    display: "grid",
    columnGap: `${gapX}px`,
    rowGap: `${gapY}px`,
    gridTemplateColumns: "minmax(0,1fr)",
    "& > *": { position: "relative", minWidth: 0 },
    ...(steps.length
      ? { [query(null, steps[0]!.from)]: rules(1, gapX, gapY) }
      : rules(1, gapX, gapY)),
    ...Object.fromEntries(
      steps.map((step, index) => [
        query(step.from, steps[index + 1]?.from ?? null),
        {
          gridTemplateColumns: step.template ?? `repeat(${step.columns},minmax(0,1fr))`,
          ...rules(step.columns, gapX, gapY),
        },
      ]),
    ),
  };
}

// A link out of a section to the page that has the rest of it.
export function OpenLink({
  to,
  children,
  accent = false,
}: {
  readonly to: string;
  readonly children: ReactNode;
  readonly accent?: boolean;
}) {
  return (
    <ButtonBase
      component={Link}
      to={to}
      sx={{
        gap: 0.4,
        flexShrink: 0,
        borderRadius: 1,
        fontSize: accent ? 13 : 12.5,
        fontWeight: 600,
        color: accent ? "primary.main" : "text.secondary",
        whiteSpace: "nowrap",
        "&:hover": { color: "text.primary" },
      }}
    >
      {children}
      <Icon name="chevron" size={13} width={2} />
    </ButtonBase>
  );
}

// The heading of a section of the page: its name, a quiet note beside it, and what it offers.
export function SectionTitle({
  title,
  detail,
  children,
  size = 20,
  level = "h2",
  sx,
}: {
  readonly title: string;
  readonly detail?: ReactNode;
  // Controls or a link, set to the right.
  readonly children?: ReactNode;
  readonly size?: 17 | 20;
  readonly level?: "h2" | "h3";
  readonly sx?: SxProps<Theme>;
}) {
  return (
    <Box
      sx={[
        {
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px 16px",
          mb: size === 20 ? 2.75 : 2,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          gap: "2px 12px",
          minWidth: 0,
        }}
      >
        <Typography
          component={level}
          sx={{ fontSize: size, fontWeight: 650, letterSpacing: size === 20 ? "-.4px" : "-.3px" }}
        >
          {title}
        </Typography>
        {detail && (
          <Typography component="div" color="text.secondary" sx={{ fontSize: 13 }}>
            {detail}
          </Typography>
        )}
      </Box>
      {children}
    </Box>
  );
}

// A headline figure set straight on the page, with the pence stepped back.
export function BigMoney({
  value,
  size = 64,
  colour,
}: {
  // A formatted amount such as "£1,234.56".
  readonly value: string;
  readonly size?: number;
  readonly colour?: string;
}) {
  const point = value.lastIndexOf(".");
  const pounds = point < 0 ? value : value.slice(0, point);
  const small = { xs: Math.round(size * 0.66), sm: size };
  return (
    <Typography
      sx={{
        fontSize: small,
        fontWeight: 600,
        letterSpacing: "-.045em",
        lineHeight: 1,
        whiteSpace: "nowrap",
        fontVariantNumeric: "tabular-nums",
        color: colour ?? "text.primary",
      }}
    >
      {pounds}
      {point >= 0 && (
        <Box
          component="span"
          sx={{
            fontSize: "0.42em",
            fontWeight: 500,
            letterSpacing: "-.02em",
            color: colour ?? "text.secondary",
          }}
        >
          {value.slice(point)}
        </Box>
      )}
    </Typography>
  );
}
