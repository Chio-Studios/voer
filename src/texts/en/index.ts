import type { de } from '../de/index.ts';
import { app } from './app.ts';
import { computer } from './computer.ts';
import { devices } from './devices.ts';
import { format } from './format.ts';
import { git } from './git.ts';
import { lib } from './lib.ts';
import { map } from './map.ts';
import { overview } from './overview.ts';
import { panels } from './panels.ts';
import { project } from './project.ts';
import { sessions } from './sessions.ts';
import { settings } from './settings.ts';
import { shares } from './shares.ts';
import { watches } from './watches.ts';
import { widgets } from './widgets.ts';

export const en: typeof de = { app, computer, devices, format, git, lib, map, overview, panels, project, sessions, settings, shares, watches, widgets };
