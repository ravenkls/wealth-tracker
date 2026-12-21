import { createTheme } from "@mui/material/styles";
export type ThemeMode = "dark" | "light";

// Chart series colours in their fixed order. Each mode has its own steps, checked for
// colour-blind separation against that mode's card surface.
const series = {
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
};
// A second step of each hue, used only where a name always sits beside the colour.
const seriesAlternate = {
  dark: ["#7fb5f5", "#f29a6b", "#4fcdb4", "#e6b450", "#ee8fb6", "#5fcf70", "#c0b5f7", "#f49c9c"],
  light: ["#1559a8", "#b54a12", "#00806a", "#a87300", "#b8457a", "#006111", "#48309f", "#b02a2c"],
};

function createAppTheme(mode: ThemeMode) {
  const dark = mode === "dark";
  const background = dark ? "#050607" : "#f4f3ef";
  const surface = dark ? "#121416" : "#ffffff";
  const raised = dark ? "#1a1d20" : "#ffffff";
  const key = dark ? "#1f2326" : "#ffffff";
  const inset = dark ? "#0a0b0c" : "#f4f3ef";
  const text = dark ? "#f6f7f9" : "#17201c";
  const secondary = dark ? "#959ca8" : "#5d665f";
  const faint = dark ? "#666d78" : "#8b938d";
  const divider = dark ? "#1f2226" : "#e7e5de";
  const border = dark ? "#353a40" : "#cdcac0";
  const primary = dark ? "#7be3c0" : "#0f6b4f";
  const onPrimary = dark ? "#04231a" : "#ffffff";
  const positive = dark ? "#7be3a4" : "#0f6b4f";
  const negative = dark ? "#ff9d97" : "#b8433b";
  const warning = dark ? "#f0c36d" : "#8a5a00";
  const selectedFill = dark ? "#ffffff14" : "#17201c12";
  const soft = (colour: string, amount: number) =>
    `color-mix(in srgb, ${colour} ${amount}%, transparent)`;
  const seriesVariables = Object.fromEntries([
    ...series[mode].map((colour, index) => [`--series-${index + 1}`, colour]),
    ...seriesAlternate[mode].map((colour, index) => [`--series-${index + 9}`, colour]),
  ]);
  return createTheme({
    palette: {
      mode,
      primary: { main: primary, contrastText: onPrimary },
      background: { default: background, paper: surface },
      text: { primary: text, secondary, disabled: faint },
      divider,
      success: { main: positive },
      warning: { main: warning },
      error: { main: negative },
      info: { main: dark ? "#8fc2f7" : "#1f62ad" },
      action: { hover: dark ? "#ffffff0d" : "#17201c0a", selected: selectedFill },
    },
    typography: {
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Inter, system-ui, sans-serif',
      fontSize: 14,
      body1: { fontSize: 14, lineHeight: 1.4 },
      button: { textTransform: "none", fontWeight: 650 },
      h6: { fontSize: 18, fontWeight: 650, letterSpacing: "-.3px" },
    },
    shape: { borderRadius: 12 },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            fontVariantNumeric: "tabular-nums",
            WebkitFontSmoothing: "antialiased",
            WebkitTapHighlightColor: "transparent",
          },
          html: {
            scrollbarGutter: "stable",
            "--app-bg": background,
            "--app-surface": surface,
            "--app-raised": raised,
            "--app-key": key,
            // The sidebar is part of the page, not a panel beside it.
            "--app-sidebar": background,
            // What a chart or table is drawn on: the page, until a panel says otherwise.
            "--paper-bg": background,
            "--app-inset": inset,
            "--app-line": divider,
            "--app-line-strong": border,
            "--app-faint": faint,
            "--app-accent": primary,
            "--app-on-accent": onPrimary,
            "--app-accent-soft": soft(primary, dark ? 12 : 8),
            "--app-pos-soft": soft(positive, dark ? 11 : 8),
            "--app-neg-soft": soft(negative, dark ? 12 : 7),
            "--chart-surface": surface,
            "--chart-text": text,
            "--chart-muted": secondary,
            "--chart-grid": dark ? "#272b30" : divider,
            "--chart-border": border,
            "--chart-hover": dark ? "#ffffff08" : "#17201c08",
            "--chart-total": text,
            // Two neutrals: "everything else" recedes further than "uncategorised".
            "--series-other": dark ? "#4a5059" : "#c6c9c3",
            "--series-none": dark ? "#868d99" : "#8f958f",
            ...seriesVariables,
          },
          "*": {
            scrollbarWidth: "thin",
            scrollbarColor: dark ? "#3d4249 transparent" : "#c3c0b6 transparent",
          },
          "a:focus-visible, [tabindex]:focus-visible": {
            outline: `2px solid ${primary}`,
            outlineOffset: 3,
          },
          "button:focus-visible": { outline: `2px solid ${primary}`, outlineOffset: 3 },
          "::selection": { backgroundColor: soft(primary, 35) },
          "@media (prefers-reduced-motion: reduce)": {
            "*,*::before,*::after": {
              animationDuration: "0.01ms !important",
              transitionDuration: "0.01ms !important",
            },
          },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 999,
            minHeight: 40,
            paddingInline: 18,
            "@media (pointer: coarse)": { minHeight: 44 },
          },
          sizeSmall: { minHeight: 34, "@media (pointer: coarse)": { minHeight: 38 } },
          outlined: { borderColor: border },
        },
        variants: [
          {
            props: { variant: "outlined", color: "primary" },
            style: { color: text, "&:hover": { borderColor: primary } },
          },
        ],
      },
      // The colour prop no longer reads palette paths, so the ones the app uses are mapped here.
      MuiTypography: {
        variants: [
          { props: { color: "text.primary" }, style: { color: text } },
          { props: { color: "text.secondary" }, style: { color: secondary } },
          { props: { color: "success.main" }, style: { color: positive } },
          { props: { color: "warning.main" }, style: { color: warning } },
          { props: { color: "error.main" }, style: { color: negative } },
        ],
      },
      MuiIconButton: { styleOverrides: { root: { color: secondary } } },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: "none", "--paper-bg": surface },
          outlined: {
            borderColor: divider,
            borderRadius: 20,
            // An outlined panel inside another is a sub-section, not a second card.
            "& .MuiPaper-outlined": {
              borderRadius: 14,
              backgroundColor: inset,
              "--paper-bg": inset,
            },
          },
          elevation: { border: `1px solid ${border}` },
        },
      },
      MuiMenu: { styleOverrides: { paper: { borderRadius: 14 }, list: { padding: 6 } } },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            borderRadius: 9,
            minHeight: 40,
            fontSize: 14,
            "@media (pointer: coarse)": { minHeight: 46 },
          },
        },
      },
      MuiPopover: { styleOverrides: { paper: { borderRadius: 14 } } },
      MuiAutocomplete: {
        styleOverrides: {
          paper: { borderRadius: 14 },
          option: { borderRadius: 9, marginInline: 6 },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            backgroundColor: dark ? "#2a2e33" : "#17201c",
            color: dark ? text : "#ffffff",
            fontSize: 12,
            borderRadius: 9,
            padding: "7px 10px",
          },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            borderRadius: 12,
            padding: "10px 14px",
            marginBottom: 4,
            color: secondary,
            "&.Mui-selected": { backgroundColor: soft(primary, dark ? 12 : 9), color: primary },
            "&.Mui-selected:hover": { backgroundColor: soft(primary, dark ? 17 : 13) },
            "&.Mui-disabled": { opacity: 0.45 },
          },
        },
      },
      MuiListItemIcon: { styleOverrides: { root: { minWidth: 32, color: "inherit" } } },
      MuiListItemText: { styleOverrides: { primary: { fontSize: 14, fontWeight: 550 } } },
      MuiToggleButtonGroup: {
        styleOverrides: {
          // A row of quiet words; only the chosen one has a ground under it.
          root: { backgroundColor: "transparent", padding: 0, border: 0, borderRadius: 10, gap: 2 },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            border: 0,
            borderRadius: "9px !important",
            padding: "5px 13px",
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.8,
            color: secondary,
            "&.Mui-selected": { backgroundColor: selectedFill, color: text },
            "&.Mui-selected:hover": { backgroundColor: selectedFill },
            "@media (pointer: coarse)": { minHeight: 36 },
          },
        },
      },
      MuiTabs: {
        styleOverrides: {
          // Underlined words over a hairline, rather than a bar of buttons.
          root: { minHeight: 44, boxShadow: `inset 0 -1px 0 ${divider}` },
          indicator: { height: 2, borderRadius: 2 },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: "none",
            minHeight: 44,
            minWidth: 0,
            fontSize: 14,
            fontWeight: 600,
            color: secondary,
            "&.Mui-selected": { color: text },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 99, fontWeight: 550, fontSize: 13 },
          outlined: { borderColor: border },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: { padding: "14px 0", borderColor: divider },
          head: { fontSize: 12, color: secondary, fontWeight: 500, padding: "0 0 13px" },
          body: { fontSize: 13.5 },
        },
      },
      MuiLinearProgress: {
        styleOverrides: {
          root: { height: 8, borderRadius: 4, backgroundColor: dark ? "#23272b" : "#e9e7e0" },
          bar: { borderRadius: 4 },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            border: `1px solid ${border}`,
            borderRadius: 24,
            boxShadow: dark ? "0 30px 100px #000a" : "0 30px 100px #17201c33",
            "& > form": {
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              overflow: "hidden",
            },
            "@media (max-width: 599px)": {
              margin: 12,
              width: "calc(100% - 24px)",
              maxHeight: "calc(100% - 24px)",
            },
          },
          paperFullScreen: {
            border: 0,
            borderRadius: 0,
            "@media (max-width: 599px)": { margin: 0, width: "100%", maxHeight: "100%" },
          },
          container: { backdropFilter: "blur(3px)" },
        },
      },
      MuiDrawer: { styleOverrides: { paper: { border: 0, borderRadius: 0 } } },
      MuiDialogTitle: {
        styleOverrides: {
          root: {
            padding: "24px 24px 14px",
            flexShrink: 0,
            fontSize: 19,
            fontWeight: 650,
            letterSpacing: "-.3px",
            "@media (max-width: 599px)": { padding: "20px 18px 12px" },
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: {
          root: {
            padding: "8px 24px 24px",
            "@media (max-width: 599px)": { padding: "8px 18px 20px" },
          },
        },
      },
      MuiDialogActions: {
        styleOverrides: {
          root: {
            padding: "14px 24px",
            borderTop: `1px solid ${divider}`,
            flexShrink: 0,
            gap: 8,
            "@media (max-width: 599px)": {
              padding: "12px 18px",
              "& > .MuiButton-root": { flex: 1 },
            },
          },
        },
      },
      MuiFormHelperText: { styleOverrides: { root: { marginLeft: 0, lineHeight: 1.5 } } },
      MuiInputBase: {
        styleOverrides: {
          // iOS zooms the page when a focused field's text is smaller than 16px.
          root: { fontSize: 14, "@media (pointer: coarse)": { fontSize: 16 } },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: { backgroundColor: inset, borderRadius: 12 },
          notchedOutline: { borderColor: border },
        },
      },
      MuiInputLabel: {
        styleOverrides: { root: { fontSize: 14, "@media (pointer: coarse)": { fontSize: 16 } } },
      },
      MuiAlert: {
        styleOverrides: {
          root: { fontSize: 13, lineHeight: 1.6, borderRadius: 14 },
        },
        variants: [
          {
            props: { variant: "standard", severity: "info" },
            style: {
              backgroundColor: soft(primary, dark ? 10 : 7),
              color: text,
              "& .MuiAlert-icon": { color: primary },
            },
          },
          {
            props: { variant: "standard", severity: "success" },
            style: { backgroundColor: soft(positive, dark ? 10 : 7), color: text },
          },
          {
            props: { variant: "standard", severity: "warning" },
            style: { backgroundColor: soft(warning, dark ? 11 : 9), color: text },
          },
          {
            props: { variant: "standard", severity: "error" },
            style: { backgroundColor: soft(negative, dark ? 12 : 8), color: text },
          },
        ],
      },
      MuiSkeleton: { styleOverrides: { root: { borderRadius: 8 } } },
      MuiCheckbox: { styleOverrides: { root: { color: border } } },
      MuiSwitch: {
        styleOverrides: { track: { backgroundColor: dark ? "#4a5058" : "#b9b6ac", opacity: 1 } },
      },
    },
  });
}

export const themes = { dark: createAppTheme("dark"), light: createAppTheme("light") };
