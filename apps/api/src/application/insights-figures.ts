export interface QuotedFigure {
  // As written, for telling the model which one is unsupported.
  text: string;
  kind: "money" | "percent";
  value: number;
  // The size of the last digit shown: 1 for "£1,234", 0.1 for "12.5%", 100 for "£1.2k".
  step: number;
}
const scales: Record<string, number> = { k: 1e3, m: 1e6, bn: 1e9 };
// Digits with optional thousands separators and decimals, without swallowing a following comma.
const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const decimals = (digits: string) => digits.split(".")[1]?.length ?? 0;

// The pound amounts and percentages a piece of text states.
export function quotedFigures(text: string): QuotedFigure[] {
  const figures: QuotedFigure[] = [];
  for (const match of text.matchAll(new RegExp(`£\\s?(${number})(?:\\s?(k|m|bn)\\b)?`, "gi"))) {
    const digits = match[1]!.replaceAll(",", "");
    const scale = scales[match[2]?.toLowerCase() ?? ""] ?? 1;
    figures.push({
      text: match[0],
      kind: "money",
      value: Number(digits) * scale,
      step: scale / 10 ** decimals(digits),
    });
  }
  for (const match of text.matchAll(new RegExp(`(${number})\\s?(?:%|per ?cent\\b)`, "gi"))) {
    const digits = match[1]!.replaceAll(",", "");
    figures.push({
      text: match[0],
      kind: "percent",
      value: Number(digits),
      step: 1 / 10 ** decimals(digits),
    });
  }
  return figures;
}

// Every number the model has been shown: query results and the facts it was given.
export class Evidence {
  private readonly values = new Set<number>();
  add(value: unknown): void {
    if (typeof value === "number") {
      if (Number.isFinite(value)) this.values.add(Math.abs(value));
    } else if (Array.isArray(value)) for (const item of value) this.add(item);
    else if (value && typeof value === "object")
      for (const item of Object.values(value)) this.add(item);
  }
  // A figure is supported when some number shown to the model rounds or truncates to it. Money is
  // held in pence but a query may already have converted it; a share may be a fraction or a
  // percentage.
  supports(figure: QuotedFigure) {
    const scales = figure.kind === "money" ? [0.01, 1] : [1, 100];
    for (const value of this.values)
      for (const scale of scales)
        if (Math.abs(value * scale - figure.value) < figure.step * (1 + 1e-9)) return true;
    return false;
  }
  unsupported(text: string) {
    return quotedFigures(text)
      .filter((figure) => !this.supports(figure))
      .map((figure) => figure.text);
  }
}
