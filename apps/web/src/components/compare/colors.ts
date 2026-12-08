/** One validated categorical slot per compared character, in fixed order. */
export const CHAR_COLORS = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
] as const;

export const charColor = (index: number): string => CHAR_COLORS[index % CHAR_COLORS.length] as string;
