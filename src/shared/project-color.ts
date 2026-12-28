/** The colors a project can be given. The values are in tokens.css. */
export const PROJECT_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink'] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export const isProjectColor = (value: unknown): value is ProjectColor => PROJECT_COLORS.some((color) => color === value);
