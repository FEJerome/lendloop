export const categories = ["DIY & repair", "Garden", "Kitchen", "Outdoor"] as const;
export type ToolCategory = (typeof categories)[number];

export const conditionLabels = {
  new: "New",
  like_new: "Like new",
  good: "Good",
  well_used: "Well used",
} as const;

export type ToolCondition = keyof typeof conditionLabels;
