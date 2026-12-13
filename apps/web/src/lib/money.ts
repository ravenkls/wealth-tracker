import { formatGbp } from "@wealth/domain";
import type { Pence } from "@wealth/domain";
export function formatSignedGbp(value: Pence) {
  return `${value > 0 ? "+" : ""}${formatGbp(value)}`;
}
const wholePounds = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});
// Whole pounds for at-a-glance figures; exact pence stay on the pages behind them.
export function formatPounds(value: number) {
  const rounded = Math.round(value / 100);
  return wholePounds.format(rounded === 0 ? 0 : rounded);
}
export function formatSignedPounds(value: number) {
  return `${Math.round(value / 100) > 0 ? "+" : ""}${formatPounds(value)}`;
}
