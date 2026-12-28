import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Settings } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';
import { throttle } from '../lib/throttle.ts';
import type { Devices } from '../devices/Devices.ts';
import { ClaudeShares } from './ClaudeShares.ts';
import type { ShareParts } from './handlers.ts';
import { RemoteFiles } from './RemoteFiles.ts';
import { Rules } from './Rules.ts';
import { FREE_A_DAY, SharedFiles } from './SharedFiles.ts';
import { ShareDesk } from './ShareDesk.ts';
import { ShareStore } from './ShareStore.ts';
import { TransferLog } from './TransferLog.ts';
import { Tray } from './Tray.ts';

const CLEANED = 6 * 3_600_000;
/** Many files in one go are one piece of news. */
const NEWS_WAITS = 1500;
const SHOWN_EVERY = 300;

interface SharesOptions {
    data: string;
    devices: Devices;
    settings: () => Settings;
    onChange: (waiting: number) => void;
    onNews: (heading: string, words: string) => void;
    claude?: string;
    freeADay?: typeof FREE_A_DAY;
}

/** Everything about files between the devices, put together. */
export function createShares({ data, devices, settings, onChange, onNews, claude = join(homedir(), '.claude'), freeADay = FREE_A_DAY }: SharesOptions): ShareParts & { claude: ClaudeShares } {
    const news = new Map<string, { count: number; timer: ReturnType<typeof setTimeout> }>();
    const tell = (deviceName: string, isWaiting: boolean) => {
        const key = `${isWaiting} ${deviceName}`;
        const known = news.get(key);
        clearTimeout(known?.timer);
        const count = (known?.count ?? 0) + 1;
        const timer = setTimeout(() => {
            news.delete(key);
            onNews(isWaiting ? t.shares.arrived(deviceName) : t.shares.writtenBy(deviceName), t.shares.fileCount(count));
        }, NEWS_WAITS);
        timer.unref();
        news.set(key, { count, timer });
    };
    const changed = throttle(() => onChange(tray.items.length), SHOWN_EVERY);
    const store = new ShareStore(data, () => settings().hiddenFolders);
    const log = new TransferLog(data, changed);
    const tray: Tray = new Tray(data, changed);
    const rules = new Rules(() => ({ claude, workspace: settings().workspace, knowledgeRoots: settings().knowledgeRoots, hidden: settings().hiddenFolders }));
    const remote = new RemoteFiles(devices);
    new SharedFiles(devices, { store, rules, tray, log, data, freeADay, onWaiting: (name) => tell(name, true), onWritten: (name) => tell(name, false) });
    const desk = new ShareDesk({ devices, store, rules, tray, log, remote });
    setInterval(() => log.clean(), CLEANED).unref();
    changed();
    return { store, desk, remote, onChange: changed, claude: new ClaudeShares({ devices, store, rules, tray, remote, desk, log, places: settings }) };
}
