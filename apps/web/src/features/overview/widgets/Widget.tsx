import type { ReactNode } from "react";
import { Box, Skeleton, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import { divided, OpenLink, SectionTitle, sectionRule } from "../../../components/open";

// A row of widgets divided by hairlines. It sizes its columns from the room it has, not the
// viewport: the sidebar and the insight column both change how wide the content really is.
export function WidgetGrid({
  children,
  columns,
  at = { medium: 560, wide: 1080 },
  sx,
}: {
  readonly children: ReactNode;
  // Column counts once the grid is at least `medium` and `wide` pixels across.
  readonly columns: { readonly medium: number; readonly wide: number };
  readonly at?: { readonly medium: number; readonly wide: number };
  readonly sx?: SxProps<Theme>;
}) {
  return (
    <Box sx={[{ containerType: "inline-size" }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <Box
        sx={divided(
          [
            { from: at.medium, columns: columns.medium },
            { from: at.wide, columns: columns.wide },
          ],
          { container: true, gapX: 56, gapY: 60 },
        )}
      >
        {children}
      </Box>
    </Box>
  );
}

// A vertical list whose rows may shrink, so long names truncate instead of widening the card.
export const stack = (gap: number) =>
  ({ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap }) as const;

// The start of a part of the Overview, ruled off from the part above it.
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
    <SectionTitle title={title} detail={detail} sx={sectionRule}>
      {to && action && (
        <OpenLink to={to} accent>
          {action}
        </OpenLink>
      )}
    </SectionTitle>
  );
}

export function Widget({
  title,
  to,
  action,
  children,
  prominent = false,
  sx,
}: {
  readonly title: string;
  // Where the fuller version of this widget lives, and what to call it.
  readonly to?: string;
  readonly action?: string;
  readonly children: ReactNode;
  // A widget that is a section of the page in its own right, not one of a row of glances.
  readonly prominent?: boolean;
  readonly sx?: SxProps<Theme>;
}) {
  return (
    <Box
      component="section"
      aria-label={title}
      sx={[
        { minWidth: 0, display: "flex", flexDirection: "column" },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
          mb: prominent ? 1.25 : 1.25,
          minHeight: 20,
        }}
      >
        {prominent ? (
          <Typography
            component="h2"
            noWrap
            sx={{ fontSize: 17, fontWeight: 650, letterSpacing: "-.3px" }}
          >
            {title}
          </Typography>
        ) : (
          <Typography
            component="h3"
            noWrap
            color="text.secondary"
            sx={{ fontSize: 13, fontWeight: 600 }}
          >
            {title}
          </Typography>
        )}
        {to && action && (
          <OpenLink to={to} accent={prominent}>
            {action}
          </OpenLink>
        )}
      </Box>
      {children}
    </Box>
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
