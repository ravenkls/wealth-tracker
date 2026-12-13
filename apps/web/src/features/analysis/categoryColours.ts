import { tint, uncategorisedColor } from "../../components/charts/chartData";
const colours = Array.from({ length: 16 }, (_, index) => `var(--series-${index + 1})`);
// Colours follow the user's category order so the first sixteen never collide.
const assigned = new Map<string, string>();
export function assignCategoryColours(ids: readonly string[]) {
  assigned.clear();
  ids.forEach((id, index) => assigned.set(id, colours[index % colours.length]!));
}
export function categoryColour(id: string | null | undefined) {
  if (!id || id === "uncategorised") return uncategorisedColor;
  const known = assigned.get(id);
  if (known) return known;
  let hash = 0;
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return colours[hash % colours.length]!;
}
export function categoryPillStyles(id: string | null | undefined) {
  const colour = categoryColour(id);
  return {
    bgcolor: tint(colour, 0.14),
    borderColor: tint(colour, 0.4),
    color: "text.primary",
    maxWidth: "100%",
    height: 30,
    "&:hover": { bgcolor: tint(colour, 0.24) },
  };
}
