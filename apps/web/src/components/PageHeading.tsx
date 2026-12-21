import { Box, IconButton, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon } from "./Icon";
export function PageHeading({
  title,
  back,
  children,
}: {
  readonly title: string;
  /** The page this one sits under, for pages reached from another rather than the menu. */
  readonly back?: { readonly to: string; readonly label: string } | undefined;
  readonly children?: ReactNode;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 2,
        flexWrap: "wrap",
        minHeight: 44,
        mb: { xs: 3.5, md: 5 },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
        {back && (
          <IconButton component={Link} to={back.to} aria-label={back.label} sx={{ ml: -1 }}>
            <Icon name="back" size={20} width={2} />
          </IconButton>
        )}
        <Typography component="h1" sx={{ fontSize: 26, fontWeight: 650, letterSpacing: "-.7px" }}>
          {title}
        </Typography>
      </Box>
      {children}
    </Box>
  );
}
