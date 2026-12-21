import { hasTransactionFeed, useAppData } from "../lib/data";
import {
  Avatar,
  Box,
  Button,
  ButtonBase,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
} from "@mui/material";
import { Link, useLocation } from "react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useAppearance } from "./AppearanceProvider";
import { usePensions } from "./PensionProvider";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/Icon";
import { AccessTokensDialog } from "../features/access/AccessTokensDialog";

const navigation = [
  ["overview", "Overview"],
  ["accounts", "Accounts"],
  ["budget", "Budget"],
  ["history", "History"],
  ["analysis", "Analysis"],
] as const;
type Destination = (typeof navigation)[number][0];
const needsBankFeed = (icon: string) => icon === "analysis";
const path = (icon: Destination) => (icon === "overview" ? "/" : `/${icon}`);
// The tab bar has room for three destinations; the rest sit behind "More".
const tabs: readonly Destination[] = ["overview", "accounts", "budget"];
const tabBarHeight = 64;

interface AppShellProps {
  readonly children: ReactNode;
  readonly preview: boolean;
  readonly onRecord: () => void;
  readonly user?: { name: string; email: string };
  readonly onLogout?: () => void;
}

// The page you are on is said with weight and a dot, not a filled pill.
const currentMark = {
  position: "relative",
  "&.Mui-selected": { bgcolor: "transparent", color: "text.primary" },
  "&.Mui-selected:hover": { bgcolor: "action.hover" },
  "&.Mui-selected .MuiListItemIcon-root": { color: "primary.main" },
  "&.Mui-selected .MuiListItemText-primary": { fontWeight: 650 },
  "&.Mui-selected::before": {
    content: '""',
    position: "absolute",
    left: 0,
    top: "50%",
    width: 4,
    height: 4,
    mt: "-2px",
    borderRadius: "2px",
    bgcolor: "primary.main",
  },
} as const;

function Logo({ size = 24 }: { readonly size?: number }) {
  return (
    <Box
      aria-hidden
      sx={{ display: "flex", alignItems: "end", gap: "3px", height: size, flexShrink: 0 }}
    >
      {[0.45, 0.75, 1].map((scale) => (
        <Box
          key={scale}
          sx={{
            width: size / 4.8,
            height: size * scale,
            bgcolor: "primary.main",
            borderRadius: "2px",
          }}
        />
      ))}
    </Box>
  );
}

function Tab({
  icon,
  label,
  to,
  active,
  disabled,
  onClick,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly to?: string;
  readonly active: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
}) {
  return (
    <ButtonBase
      {...(to ? { component: Link, to } : {})}
      disabled={!!disabled}
      {...(onClick ? { onClick } : {})}
      aria-current={active && to ? "page" : undefined}
      sx={{
        display: "grid",
        justifyItems: "center",
        alignContent: "center",
        gap: 0.5,
        height: tabBarHeight,
        borderRadius: 2,
        color: active ? "primary.main" : "text.secondary",
        fontSize: 11,
        fontWeight: 600,
        "&.Mui-disabled": { opacity: 0.4 },
      }}
    >
      <Icon name={icon} size={22} width={active ? 2 : 1.7} />
      {label}
    </ButtonBase>
  );
}

// The app-wide pensions choice, always within reach beside the other account settings.
function PensionsItem({ iconSize, tall }: { readonly iconSize?: number; readonly tall?: boolean }) {
  // The sidebar has room for one word beside the switch; the drawer can say it in full.
  const label = tall ? "Include pensions" : "Pensions";
  const pensions = usePensions();
  return (
    <ListItemButton
      role="switch"
      aria-checked={pensions.include}
      aria-label="Include pensions"
      disabled={!pensions.ready}
      onClick={() => pensions.set(!pensions.include)}
      sx={tall ? { minHeight: 52 } : {}}
    >
      <ListItemIcon sx={tall ? { minWidth: 38 } : {}}>
        <Icon name="hourglass" {...(iconSize ? { size: iconSize } : {})} />
      </ListItemIcon>
      <ListItemText primary={label} />
      <Box
        aria-hidden
        sx={{
          position: "relative",
          width: 30,
          height: 18,
          borderRadius: 9,
          flexShrink: 0,
          bgcolor: pensions.include ? "primary.main" : "var(--app-line-strong)",
          transition: "background-color .2s",
        }}
      >
        <Box
          sx={{
            position: "absolute",
            top: 3,
            left: pensions.include ? 15 : 3,
            width: 12,
            height: 12,
            borderRadius: "50%",
            bgcolor: pensions.include ? "primary.contrastText" : "text.primary",
            transition: "left .2s",
          }}
        />
      </Box>
    </ListItemButton>
  );
}

export function AppShell({ children, preview, onRecord, user, onLogout }: AppShellProps) {
  const location = useLocation();
  const wealth = useAppData(!preview && !!user);
  const analysisEnabled = !preview && !!wealth.data && hasTransactionFeed(wealth.data);
  const appearance = useAppearance();
  const [moreOpen, setMoreOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const disabled = (icon: Destination) =>
    (preview && icon !== "overview") || (needsBankFeed(icon) && !analysisEnabled);
  // The budget plan sits under Budget, so it keeps Budget lit.
  const selected = (icon: Destination) =>
    location.pathname === path(icon) || location.pathname.startsWith(`${path(icon)}/`);
  const nextMode = appearance.mode === "dark" ? "light" : "dark";
  const name = user?.name ?? (import.meta.env.DEV && preview ? "Jamie Davis" : "Not signed in");
  const initials = user
    ? user.name.slice(0, 2).toUpperCase()
    : import.meta.env.DEV && preview
      ? "JD"
      : "–";
  const overflow = navigation.filter(([icon]) => !tabs.includes(icon));
  return (
    <>
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: "none", md: "block" },
          width: 232,
          "& .MuiDrawer-paper": {
            width: 232,
            boxSizing: "border-box",
            // No edge and no panel colour: the menu is part of the page.
            backgroundColor: "var(--app-sidebar)",
            pl: 2.5,
            pr: 1.5,
            py: 4,
          },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 1.5, height: 28 }}>
          <Logo />
          <Typography sx={{ fontWeight: 700, fontSize: 22, letterSpacing: "-.8px" }}>
            Wealth.
          </Typography>
        </Box>
        <Button
          variant="contained"
          onClick={onRecord}
          startIcon={<Icon name="plus" size={18} width={2.2} />}
          sx={{ mt: 4, minHeight: 46, borderRadius: "14px", fontSize: 14 }}
        >
          Update balances
        </Button>
        <List component="nav" aria-label="Main navigation" sx={{ mt: 3, p: 0 }}>
          {navigation.map(([icon, label]) => (
            <ListItemButton
              key={icon}
              component={Link}
              to={path(icon)}
              selected={selected(icon)}
              disabled={disabled(icon)}
              aria-current={selected(icon) ? "page" : undefined}
              sx={currentMark}
              title={
                needsBankFeed(icon) && !analysisEnabled ? `Connect a bank to use ${label}` : label
              }
            >
              <ListItemIcon>
                <Icon name={icon} />
              </ListItemIcon>
              <ListItemText primary={label} />
            </ListItemButton>
          ))}
        </List>
        <Box sx={{ mt: "auto", pt: 3 }}>
          {user && !preview && (
            <ListItemButton onClick={() => setAccessOpen(true)}>
              <ListItemIcon>
                <Icon name="key" />
              </ListItemIcon>
              <ListItemText primary="Connect assistant" />
            </ListItemButton>
          )}
          {user && !preview && <PensionsItem />}
          {user && (
            <ListItemButton
              onClick={appearance.toggle}
              disabled={!appearance.ready || appearance.saving}
              aria-label={`Switch to ${nextMode} mode`}
            >
              <ListItemIcon>
                <Icon name={appearance.mode === "dark" ? "sun" : "moon"} />
              </ListItemIcon>
              <ListItemText primary={appearance.mode === "dark" ? "Light mode" : "Dark mode"} />
            </ListItemButton>
          )}
        </Box>
        <Box
          sx={{
            mt: 1,
            pt: 2.5,
            px: 1,
            borderTop: 1,
            borderColor: "divider",
            display: "flex",
            alignItems: "center",
            gap: 1.5,
          }}
        >
          <Avatar
            sx={{
              width: 36,
              height: 36,
              flexShrink: 0,
              fontSize: 12,
              fontWeight: 650,
              bgcolor: "var(--app-raised)",
              border: 1,
              borderColor: "divider",
              color: "text.secondary",
            }}
          >
            {initials}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: 13, fontWeight: 550 }}>
              {name}
            </Typography>
            <Typography component="div" color="text.secondary" sx={{ fontSize: 12 }}>
              {user ? (
                <Button
                  onClick={onLogout}
                  size="small"
                  sx={{ p: 0, minWidth: 0, minHeight: 20, fontSize: 12, fontWeight: 550 }}
                >
                  Sign out
                </Button>
              ) : import.meta.env.DEV && preview ? (
                "Sample account"
              ) : (
                "Google sign-in"
              )}
            </Typography>
          </Box>
        </Box>
      </Drawer>
      <Box component="main" sx={{ ml: { md: "232px" } }}>
        <Box
          sx={{
            mx: "auto",
            maxWidth: 1440,
            px: { xs: 2, sm: 3, lg: 4, xl: 6 },
            pt: { xs: 2.5, md: 4 },
            pb: {
              xs: `calc(${tabBarHeight + 40}px + env(safe-area-inset-bottom))`,
              md: 9,
            },
          }}
        >
          {children}
        </Box>
      </Box>
      <Box
        component="nav"
        aria-label="Main navigation"
        sx={{
          display: { xs: "grid", md: "none" },
          gridTemplateColumns: "repeat(5, 1fr)",
          position: "fixed",
          inset: "auto 0 0",
          zIndex: "appBar",
          px: 1,
          pb: "env(safe-area-inset-bottom)",
          bgcolor: "color-mix(in srgb, var(--app-bg) 92%, transparent)",
          backdropFilter: "blur(18px)",
          borderTop: 1,
          borderColor: "divider",
        }}
      >
        {tabs.slice(0, 2).map((icon) => (
          <Tab
            key={icon}
            icon={icon}
            label={navigation.find(([id]) => id === icon)![1]}
            to={path(icon)}
            active={selected(icon)}
            disabled={disabled(icon)}
          />
        ))}
        <ButtonBase
          onClick={onRecord}
          aria-label="Update balances"
          sx={{
            display: "grid",
            justifyItems: "center",
            alignContent: "center",
            gap: 0.5,
            height: tabBarHeight,
            borderRadius: 2,
            color: "text.primary",
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              width: 46,
              height: 46,
              mt: "-22px",
              borderRadius: "50%",
              bgcolor: "primary.main",
              color: "primary.contrastText",
              boxShadow:
                "0 0 0 5px var(--app-bg), 0 8px 22px color-mix(in srgb, var(--app-accent) 32%, transparent)",
            }}
          >
            <Icon name="plus" size={22} width={2.4} />
          </Box>
          Update
        </ButtonBase>
        {tabs.slice(2).map((icon) => (
          <Tab
            key={icon}
            icon={icon}
            label={navigation.find(([id]) => id === icon)![1]}
            to={path(icon)}
            active={selected(icon)}
            disabled={disabled(icon)}
          />
        ))}
        <Tab
          icon="dots"
          label="More"
          active={moreOpen || overflow.some(([icon]) => selected(icon))}
          onClick={() => setMoreOpen(true)}
        />
      </Box>
      <Drawer
        anchor="bottom"
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        sx={{ display: { md: "none" } }}
        slotProps={{
          paper: {
            sx: {
              borderRadius: "24px 24px 0 0",
              borderTop: 1,
              borderColor: "var(--app-line-strong)",
              px: 1.5,
              pt: 1,
              pb: "calc(12px + env(safe-area-inset-bottom))",
            },
          },
        }}
      >
        <Box
          aria-hidden
          sx={{
            width: 36,
            height: 4,
            mx: "auto",
            mb: 1.5,
            borderRadius: 2,
            bgcolor: "var(--app-line-strong)",
          }}
        />
        <List component="nav" aria-label="More pages" sx={{ p: 0 }}>
          {overflow.map(([icon, label]) => (
            <ListItemButton
              key={icon}
              component={Link}
              to={path(icon)}
              selected={selected(icon)}
              disabled={disabled(icon)}
              onClick={() => setMoreOpen(false)}
              sx={{ minHeight: 52 }}
            >
              <ListItemIcon sx={{ minWidth: 38 }}>
                <Icon name={icon} size={21} />
              </ListItemIcon>
              <ListItemText
                primary={label}
                secondary={
                  needsBankFeed(icon) && !analysisEnabled
                    ? "Connect a bank in Accounts to use this"
                    : ""
                }
              />
              <Icon name="chevron" size={16} />
            </ListItemButton>
          ))}
          {user && !preview && (
            <ListItemButton
              onClick={() => {
                setMoreOpen(false);
                setAccessOpen(true);
              }}
              sx={{ minHeight: 52 }}
            >
              <ListItemIcon sx={{ minWidth: 38 }}>
                <Icon name="key" size={21} />
              </ListItemIcon>
              <ListItemText primary="Connect assistant" />
            </ListItemButton>
          )}
          {user && !preview && <PensionsItem iconSize={21} tall />}
          {user && (
            <ListItemButton
              onClick={appearance.toggle}
              disabled={!appearance.ready || appearance.saving}
              sx={{ minHeight: 52 }}
            >
              <ListItemIcon sx={{ minWidth: 38 }}>
                <Icon name={appearance.mode === "dark" ? "sun" : "moon"} size={21} />
              </ListItemIcon>
              <ListItemText primary={`Switch to ${nextMode} mode`} />
            </ListItemButton>
          )}
        </List>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            mt: 1,
            pt: 2,
            px: 1.5,
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <Avatar
            sx={{
              width: 40,
              height: 40,
              fontSize: 13,
              fontWeight: 650,
              bgcolor: "var(--app-raised)",
              border: 1,
              borderColor: "divider",
              color: "text.secondary",
            }}
          >
            {initials}
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: 15, fontWeight: 600 }}>
              {name}
            </Typography>
            {user && (
              <Typography noWrap color="text.secondary" sx={{ fontSize: 13 }}>
                {user.email}
              </Typography>
            )}
          </Box>
          {user && (
            <Button variant="outlined" onClick={onLogout} sx={{ flexShrink: 0 }}>
              Sign out
            </Button>
          )}
        </Box>
      </Drawer>
      {accessOpen && <AccessTokensDialog onClose={() => setAccessOpen(false)} />}
    </>
  );
}
