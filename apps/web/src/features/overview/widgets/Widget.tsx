import type { ReactNode } from "react";
import { Box, ButtonBase, Paper, Skeleton, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import { Link } from "react-router";
import { Icon } from "../../../components/Icon";

// A grid that sizes its columns from the room it has, not the viewport: the sidebar and the
// insight column both change how wide the page content really is.
export function WidgetGrid({
  children,
  columns,
  at = { medium: 560, wide: 1080 },
}: {
  readonly children: ReactNode;
  // Column counts once the grid is at least `medium` and `wide` pixels across.
  readonly columns: { readonly medium: number; readonly wide: number };
  readonly at?: { readonly medium: number; readonly wide: number };
}) {
  return (
    <Box sx={{ containerType: "inline-size", mb: 2.5 }}>
      <Box
        sx={{
          display: "grid",
          gap: 2.5,
          gridTemplateColumns: "minmax(0,1fr)",
          [`@container (min-width: ${at.medium}px)`]: {
            gridTemplateColumns: `repeat(${columns.medium},minmax(0,1fr))`,
          },
          [`@container (min-width: ${at.wide}px)`]: {
            gridTemplateColumns: `repeat(${columns.wide},minmax(0,1fr))`,
          },
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

// A vertical list whose rows may shrink, so long names truncate instead of widening the card.
export const stack = (gap: number) =>
  ({ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap }) as const;

export function SectionHeading({
  title,
  detail,
  to,
  action,
}: {
  readonly title: string;
  readonly detail?: string;
  readonly to?: string;
  readonly action?: string;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 2,
        mt: 4,
        mb: 1.5,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.25, minWidth: 0 }}>
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600, whiteSpace: "nowrap" }}>
          {title}
        </Typography>
        {detail && (
          <Typography noWrap color="text.secondary" sx={{ fontSize: 12.5 }}>
            {detail}
          </Typography>
        )}
      </Box>
      {to && action && <OpenLink to={to}>{action}</OpenLink>}
    </Box>
  );
}

export function OpenLink({ to, children }: { readonly to: string; readonly children: ReactNode }) {
  return (
    <ButtonBase
      component={Link}
      to={to}
      sx={{
        gap: 0.25,
        flexShrink: 0,
        borderRadius: 1,
        fontSize: 12.5,
        fontWeight: 600,
        color: "text.secondary",
        whiteSpace: "nowrap",
        "&:hover": { color: "text.primary" },
      }}
    >
      {children}
      <Icon name="chevron" size={13} width={2} />
    </ButtonBase>
  );
}

export function Widget({
  title,
  to,
  action,
  children,
  sx,
}: {
  readonly title: string;
  // Where the fuller version of this widget lives, and what to call it.
  readonly to?: string;
  readonly action?: string;
  readonly children: ReactNode;
  readonly sx?: SxProps<Theme>;
}) {
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label={title}
      sx={[
        { p: { xs: 2, sm: 2.5 }, minWidth: 0, display: "flex", flexDirection: "column" },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
          mb: 1.25,
          minHeight: 20,
        }}
      >
        <Typography
          component="h3"
          noWrap
          color="text.secondary"
          sx={{ fontSize: 13, fontWeight: 600 }}
        >
          {title}
        </Typography>
        {to && action && <OpenLink to={to}>{action}</OpenLink>}
      </Box>
      {children}
    </Paper>
  );
}

// The one number a widget leads with, and the words that say what it is.
export function Figure({
  value,
  unit,
  colour,
}: {
  readonly value: string;
  readonly unit?: string;
  readonly colour?: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 1 }}>
      <Typography
        sx={{
          fontSize: 28,
          lineHeight: 1.15,
          fontWeight: 650,
          letterSpacing: "-.8px",
          whiteSpace: "nowrap",
          color: colour ?? "text.primary",
        }}
      >
        {value}
      </Typography>
      {unit && (
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          {unit}
        </Typography>
      )}
    </Box>
  );
}

export function Caption({
  children,
  sx,
}: {
  readonly children: ReactNode;
  readonly sx?: SxProps<Theme>;
}) {
  return (
    <Typography
      color="text.secondary"
      sx={[{ fontSize: 12.5, lineHeight: 1.45 }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      {children}
    </Typography>
  );
}

// Read aloud but not drawn: the words behind a purely visual mark.
export const screenReaderOnly = {
  position: "absolute",
  width: "1px",
  height: "1px",
  m: "-1px",
  p: 0,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

// A filled track with an optional tick, for "how far along" against "where you'd expect to be".
export function Meter({
  value,
  marker,
  colour = "primary.main",
  label,
}: {
  readonly value: number;
  readonly marker?: number | null;
  readonly colour?: string;
  readonly label: string;
}) {
  const share = (amount: number) => `${Math.max(0, Math.min(1, amount)) * 100}%`;
  return (
    <Box sx={{ position: "relative" }}>
      <Box
        aria-hidden
        sx={{ position: "relative", height: 6, borderRadius: 3, bgcolor: "action.hover" }}
      >
        <Box sx={{ height: "100%", width: share(value), borderRadius: 3, bgcolor: colour }} />
        {marker != null && marker > 0 && (
          <Box
            sx={{
              position: "absolute",
              top: -3,
              bottom: -3,
              left: `calc(${share(marker)} - 1px)`,
              width: 2,
              borderRadius: 1,
              bgcolor: "text.primary",
              opacity: 0.55,
            }}
          />
        )}
      </Box>
      <Box component="span" sx={screenReaderOnly}>
        {label}
      </Box>
    </Box>
  );
}

// Arrow and words carry the direction; colour only reinforces it.
export function Change({
  value,
  text,
  goodWhenUp = true,
}: {
  readonly value: number;
  readonly text: string;
  readonly goodWhenUp?: boolean;
}) {
  const flat = value === 0;
  const good = value > 0 === goodWhenUp;
  return (
    <Typography
      component="span"
      sx={{
        fontSize: 12.5,
        fontWeight: 600,
        whiteSpace: "nowrap",
        fontVariantNumeric: "tabular-nums",
        color: flat ? "text.secondary" : good ? "success.main" : "error.main",
      }}
    >
      {flat ? "→" : value > 0 ? "▲" : "▼"} {text}
    </Typography>
  );
}

export function WidgetSkeleton({
  title,
  rows = 3,
}: {
  readonly title: string;
  readonly rows?: number;
}) {
  return (
    <Widget title={title}>
      <Box aria-busy aria-label={`Loading ${title.toLowerCase()}`}>
        <Skeleton width="55%" height={38} />
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} height={22} width={`${90 - index * 12}%`} />
        ))}
      </Box>
    </Widget>
  );
}
