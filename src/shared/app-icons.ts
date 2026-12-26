/** The icons to choose from, drawn in assets/icons. The first one is in the package and stands in the Dock while the app is closed. */
export const APP_ICONS = ['mask', 'guardian', 'beam'] as const;
export type AppIcon = (typeof APP_ICONS)[number];

export const isAppIcon = (value: unknown): value is AppIcon => APP_ICONS.some((icon) => icon === value);
