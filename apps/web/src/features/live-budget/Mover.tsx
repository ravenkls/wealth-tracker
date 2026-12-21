import { useEffect, useRef, type KeyboardEvent } from "react";
import { Box, Button, ButtonBase, Typography } from "@mui/material";
import { Icon } from "../../components/Icon";
import { screenReaderOnly } from "../overview/widgets/Widget";
import type { MoverChoice, MoverView, Tone, moveEffect } from "./liveBudgetModel";
import { Dot, toneColour } from "./parts";

// The same tones, where plain text should stand out rather than recede.
const strong: Record<Tone, string> = { ...toneColour, neutral: "text.primary" };
const THUMB = 22;
const label = { fontSize: 12.5, color: "text.secondary" } as const;
const option = (selected: boolean) =>
  ({
    minWidth: 0,
    textAlign: "left",
    borderRadius: "12px",
    border: 1,
    borderColor: selected ? "text.secondary" : "var(--app-line-strong)",
    bgcolor: selected ? "action.selected" : "background.paper",
    "&:hover": { borderColor: selected ? "text.secondary" : "primary.main" },
    "&.Mui-disabled": { opacity: 0.5 },
  }) as const;
const group = { m: 0, p: 0, border: 0, minWidth: 0 } as const;
const stepper = {
  width: 40,
  height: 40,
  flexShrink: 0,
  borderRadius: "12px",
  border: 1,
  borderColor: "var(--app-line-strong)",
  bgcolor: "background.paper",
  "&:hover": { borderColor: "primary.main" },
  "&.Mui-disabled": { opacity: 0.4 },
} as const;
const thumb = {
  width: THUMB,
  height: THUMB,
  borderRadius: "50%",
  border: 0,
  bgcolor: "text.primary",
  boxShadow: "0 1px 5px rgb(0 0 0 / .45)",
} as const;

// Moving money into an envelope: pick where it comes from, drag for how much, and read what
// that does to both envelopes before anything is saved.
export function Mover({
  title,
  view,
  effect,
  saving,
  onChoice,
  onClose,
  onConfirm,
}: {
  readonly title: string;
  readonly view: MoverView;
  readonly effect: ReturnType<typeof moveEffect>;
  readonly saving: boolean;
  readonly onChoice: (choice: MoverChoice) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  const amount = (value: number) => onChoice({ from: view.from, amount: value });
  // Opening it brings the button that makes the move into view, on a window too short to
  // show the whole panel.
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    foot.current?.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, []);
  // Arrow keys step past the amounts a drag catches on, rather than sticking to them.
  const keys = (event: KeyboardEvent) => {
    const to = {
      ArrowRight: view.more,
      ArrowUp: view.more,
      ArrowLeft: view.less,
      ArrowDown: view.less,
      Home: 0,
      End: view.max,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    amount(to);
  };
  const unfilled = view.max > 0 ? (1 - view.amount / view.max) * 100 : 100;
  // The track sits inside the thumb's travel, so a share of it lines up with the thumb's centre.
  const track = (filled: boolean) => (
    <Box
      aria-hidden
      sx={{
        position: "absolute",
        inset: `10px ${THUMB / 2}px auto`,
        height: 8,
        display: "flex",
        gap: "2px",
        opacity: filled ? 1 : 0.28,
        clipPath: filled ? `inset(0 ${unfilled}% 0 0)` : "none",
      }}
    >
      {view.zones.map((zone) => (
        <Box
          key={zone.tone}
          sx={{ flex: zone.size, minWidth: 0, borderRadius: "4px", bgcolor: toneColour[zone.tone] }}
        />
      ))}
    </Box>
  );
  return (
    <Box component="section" aria-label={title} sx={{ display: "grid", gap: 2, minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h3" sx={{ fontSize: 14.5, fontWeight: 600 }}>
            {title}
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 12.5, textWrap: "pretty" }}>
            {view.note}
          </Typography>
        </Box>
        <ButtonBase
          aria-label="Close"
          onClick={onClose}
          sx={{
            width: 32,
            height: 32,
            mt: -0.5,
            mr: -0.75,
            flexShrink: 0,
            borderRadius: "9px",
            color: "text.secondary",
            "&:hover": { color: "text.primary" },
          }}
        >
          <Icon name="close" size={16} />
        </ButtonBase>
      </Box>

      <Box component="fieldset" sx={group}>
        <Typography component="legend" sx={{ ...label, p: 0, mb: 1 }}>
          Take it from
        </Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1 }}>
          {view.sources.map((source) => (
            <ButtonBase
              key={source.name}
              aria-pressed={source.selected}
              disabled={saving}
              onClick={() => onChoice({ from: source.name, amount: null })}
              sx={{
                ...option(source.selected),
                minHeight: 50,
                px: 1.5,
                py: 0.75,
                display: "flex",
                justifyContent: "flex-start",
                gap: 1.25,
              }}
            >
              <Dot row={source} size={9} />
              <Box sx={{ minWidth: 0 }}>
                <Typography noWrap sx={{ fontWeight: 550 }}>
                  {source.label}
                </Typography>
                <Typography noWrap color="text.secondary" sx={{ fontSize: 12 }}>
                  {source.note}
                </Typography>
              </Box>
            </ButtonBase>
          ))}
        </Box>
      </Box>

      <Box sx={{ display: "grid", gap: 0.75 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <ButtonBase
            aria-label={`Less: ${view.amountText} down to the next step`}
            disabled={saving || view.amount <= 0}
            onClick={() => amount(view.less)}
            sx={stepper}
          >
            <Icon name="minus" size={16} width={2} />
          </ButtonBase>
          <Box component="output" aria-live="polite" sx={{ minWidth: 0, textAlign: "center" }}>
            <Typography
              noWrap
              sx={{ fontSize: 34, fontWeight: 600, letterSpacing: "-1px", lineHeight: 1.15 }}
            >
              {view.amountText}
            </Typography>
            <Typography noWrap color="text.secondary" sx={{ fontSize: 12.5 }}>
              {view.amountNote}
            </Typography>
          </Box>
          <ButtonBase
            aria-label={`More: ${view.amountText} up to the next step`}
            disabled={saving || view.amount >= view.max}
            onClick={() => amount(view.more)}
            sx={stepper}
          >
            <Icon name="plus" size={16} width={2} />
          </ButtonBase>
        </Box>
        <Box sx={{ position: "relative", height: 28, mt: 0.5 }}>
          {track(false)}
          {track(true)}
          <Box
            component="input"
            type="range"
            min={0}
            max={view.max}
            step={1}
            value={view.amount}
            disabled={saving}
            aria-label={view.label}
            aria-valuetext={view.amountText}
            onChange={(event) => amount(view.snap(Number(event.target.value)))}
            onKeyDown={keys}
            sx={(theme) => ({
              appearance: "none",
              position: "absolute",
              inset: 0,
              width: "100%",
              height: 28,
              m: 0,
              bgcolor: "transparent",
              cursor: "pointer",
              touchAction: "pan-y",
              "&:disabled": { cursor: "default", opacity: 0.6 },
              "&::-webkit-slider-runnable-track": { height: 28, background: "transparent" },
              "&::-moz-range-track": { height: 28, background: "transparent" },
              "&::-webkit-slider-thumb": { ...thumb, appearance: "none", mt: "3px" },
              "&::-moz-range-thumb": thumb,
              "&:focus-visible": { outline: "none" },
              "&:focus-visible::-webkit-slider-thumb": {
                boxShadow: `0 0 0 3px ${theme.palette.primary.main}`,
              },
              "&:focus-visible::-moz-range-thumb": {
                boxShadow: `0 0 0 3px ${theme.palette.primary.main}`,
              },
            })}
          />
        </Box>
        <Box sx={{ ...label, display: "flex", justifyContent: "space-between", fontSize: 12 }}>
          <span>£0</span>
          <span>{view.maxText}</span>
        </Box>
      </Box>

      <Box
        component="fieldset"
        aria-label="Quick amounts"
        sx={{ ...group, display: "flex", flexWrap: "wrap", gap: 1 }}
      >
        {view.marks.map((mark) => (
          <ButtonBase
            key={mark.label}
            aria-pressed={mark.selected}
            disabled={saving}
            onClick={() => amount(mark.at)}
            sx={{
              ...option(mark.selected),
              flex: "1 1 auto",
              minHeight: 50,
              px: 1.25,
              py: 0.75,
              display: "grid",
              justifyContent: "start",
              justifyItems: "start",
              alignContent: "center",
              gap: 0.25,
            }}
          >
            <Typography noWrap color="text.secondary" sx={{ maxWidth: "100%", fontSize: 11.5 }}>
              {mark.label}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Box
                aria-hidden
                sx={{ width: 8, height: 8, borderRadius: "2px", bgcolor: toneColour[mark.tone] }}
              />
              <Typography noWrap sx={{ fontSize: 13, fontWeight: 600 }}>
                {mark.amount}
              </Typography>
            </Box>
          </ButtonBase>
        ))}
      </Box>

      <Box sx={{ display: "grid", gap: 1 }}>
        <Typography sx={label}>What changes</Typography>
        {effect.map((block) => (
          <Box
            key={block.name}
            sx={{
              px: 1.5,
              py: 1.25,
              display: "grid",
              gap: 0.75,
              borderRadius: "12px",
              border: 1,
              borderColor: "divider",
              bgcolor: "var(--app-inset)",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.1, minWidth: 0 }}>
              <Dot row={block} size={9} />
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontWeight: 600 }}>
                {block.name}
              </Typography>
              <Typography noWrap sx={{ ...label, flexShrink: 0 }}>
                {block.tag}
              </Typography>
            </Box>
            {block.lines.map((line) => (
              <Box
                key={line.label}
                sx={{
                  display: "grid",
                  gridTemplateColumns: "68px minmax(0, 1fr) 14px minmax(0, 1fr)",
                  alignItems: "baseline",
                  columnGap: 0.75,
                  fontSize: 12.5,
                  color: "text.secondary",
                }}
              >
                <span>{line.label}</span>
                <span>{line.before}</span>
                <Box component="span" aria-hidden sx={{ opacity: 0.6 }}>
                  →
                </Box>
                <Box component="span" sx={{ fontWeight: 600, color: strong[line.tone] }}>
                  <Box component="span" sx={screenReaderOnly}>
                    then{" "}
                  </Box>
                  {line.after}
                </Box>
              </Box>
            ))}
          </Box>
        ))}
      </Box>

      {/* Stays in reach at the foot of the panel however long the rest is. */}
      <Box
        ref={foot}
        sx={{
          position: "sticky",
          bottom: 0,
          zIndex: 1,
          display: "grid",
          gap: 1.5,
          py: 1.5,
          mb: -1.5,
          borderTop: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
        }}
      >
        <Typography
          component="output"
          sx={{
            display: "flex",
            alignItems: "baseline",
            gap: 1.1,
            fontSize: 13,
            textWrap: "pretty",
          }}
        >
          <Box
            component="span"
            aria-hidden
            sx={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              flexShrink: 0,
              bgcolor: toneColour[view.verdict.tone],
            }}
          />
          {view.verdict.text}
        </Typography>

        <Box sx={{ display: "flex", gap: 1.25 }}>
          <Button
            variant="contained"
            size="large"
            disabled={saving || !view.draft}
            onClick={onConfirm}
            sx={{ flex: 1, whiteSpace: "nowrap" }}
          >
            {view.confirm}
          </Button>
          <Button variant="outlined" size="large" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
