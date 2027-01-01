export interface RecategoriseEstimate {
  readonly model: string;
  readonly configured: boolean;
  readonly transactions: number;
  readonly remembered: number;
  readonly kept: number;
  readonly more: boolean;
  // US dollars, or null when the model's price is not known.
  readonly cost: { readonly low: number; readonly high: number } | null;
}
const dollars = (value: number) => `$${value.toFixed(2)}`;
const transactions = (value: number, more = false) =>
  `${value.toLocaleString("en-GB")}${more ? "+" : ""} transaction${value === 1 && !more ? "" : "s"}`;

// What a full recategorise would do and roughly cost, a line at a time.
export function recategoriseCostLines(estimate: RecategoriseEstimate) {
  if (!estimate.configured) return ["Automatic categorisation is unavailable, so nothing is sent."];
  const { cost } = estimate;
  const price = !cost
    ? `The price of ${estimate.model} is not known here, so there is no estimate.`
    : cost.high < 0.01
      ? "That should cost less than $0.01."
      : dollars(cost.low) === dollars(cost.high)
        ? `That should cost about ${dollars(cost.high)}.`
        : `That should cost roughly ${dollars(Math.max(cost.low, 0.01))} to ${dollars(cost.high)}.`;
  return [
    estimate.transactions
      ? `${transactions(estimate.transactions, estimate.more)} would be sent to Gemini (${estimate.model}). ${price}`
      : "Nothing would be sent to Gemini.",
    estimate.remembered
      ? `${transactions(estimate.remembered)} would follow choices you have already made for the same merchant, and cost nothing.`
      : null,
    estimate.kept
      ? `${transactions(estimate.kept)} categorised by hand would stay as they are.`
      : null,
    estimate.more
      ? "Your history goes back further than was counted, so the real figures are higher."
      : null,
  ].filter((line): line is string => !!line);
}
