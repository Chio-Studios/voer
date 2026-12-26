import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { AppIcon } from '../../shared/app-icons.ts';

const FOLDER = join(import.meta.dirname, '../icons');
let shown: AppIcon = 'mask';

/** Only lasts while the app runs, macOS shows the icon of the package afterwards. Changing that one would break the signature. */
export function showDockIcon(icon: AppIcon): void {
    const path = join(FOLDER, `${icon}.png`);
    if (icon === shown || !app.dock || !existsSync(path)) return;
    app.dock.setIcon(path);
    shown = icon;
}
