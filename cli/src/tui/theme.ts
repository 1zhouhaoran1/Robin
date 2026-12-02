export const palette = {
  paper: "#F3EEE5",
  ink: "#292521",
  muted: "#665B50",
  rule: "#A99D8E",
  selection: "#E6DDD0",
  accent: "#894214",
  inkTrace: "#BD9476",
  chest: "#B95821",
  feathers: "#807463",
  positive: "#40563C",
  problem: "#8C3D33",
} as const;

export const selectTheme = {
  backgroundColor: palette.paper,
  focusedBackgroundColor: palette.paper,
  textColor: palette.ink,
  focusedTextColor: palette.ink,
  selectedBackgroundColor: palette.selection,
  selectedTextColor: palette.accent,
  descriptionColor: palette.muted,
  selectedDescriptionColor: palette.ink,
} as const;

export const inputTheme = {
  backgroundColor: palette.paper,
  focusedBackgroundColor: palette.selection,
  textColor: palette.ink,
  focusedTextColor: palette.ink,
  placeholderColor: palette.muted,
  cursorColor: palette.accent,
} as const;
