import { homedir } from 'node:os';
import { readBlocks, type BlockResult, type EvdinaData, type StatusPage, type Weather, type WidgetEntry } from '../../shared/widgets.ts';
import { loginEvdina, readEvdina, evdinaAddress } from './evdina.ts';
import { findPictures } from './pictures.ts';
import { pick, readRemoteJson, webAddress } from './remote.ts';
import { readStatus } from './status-page.ts';
import { readWeather } from './weather.ts';
import { t } from '../../texts/index.ts';

const ROWS = 30;

interface SecretStore {
    get(key: string, origin: string): Promise<string>;
    set(key: string, origin: string, value: string): Promise<void>;
}

const words = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
export const blockSecret = (widgetId: string, blockId: string) => `${widgetId}/${blockId}`;

/** Gets what a widget shows. The interface only names the id, the details come from the settings. */
export class WidgetSources {
    private readonly widgets: () => WidgetEntry[];
    private readonly secrets: SecretStore;

    constructor(widgets: () => WidgetEntry[], secrets: SecretStore) {
        this.widgets = widgets;
        this.secrets = secrets;
    }

    private config(id: string, kind: WidgetEntry['kind']): Record<string, unknown> {
        const entry = this.widgets().find((widget) => widget.id === id && widget.kind === kind);
        if (!entry) throw new Error(t.computer.thisWidgetNoLongerExists);
        return entry.config;
    }

    status(id: string): Promise<StatusPage> {
        return readStatus(words(this.config(id, 'status').url));
    }

    weather(id: string): Promise<Weather> {
        return readWeather(words(this.config(id, 'weather').place));
    }

    pictures(id: string): string[] {
        const { paths } = this.config(id, 'pictures');
        return findPictures(Array.isArray(paths) ? paths.map(words) : []);
    }

    async evdina(id: string): Promise<EvdinaData> {
        const url = words(this.config(id, 'evdina').url);
        return readEvdina(url, await this.secrets.get(id, evdinaAddress(url)));
    }

    async loginEvdina(id: string, open: (url: string) => Promise<void>): Promise<void> {
        const url = words(this.config(id, 'evdina').url);
        await this.secrets.set(id, evdinaAddress(url), await loginEvdina(url, open));
    }

    /** Blocks with the same address and the same key share one request. */
    async blocks(id: string): Promise<BlockResult[]> {
        const answers = new Map<string, Promise<unknown>>();
        const load = (url: string, token: string) => {
            const key = `${url} ${token}`;
            const answer = answers.get(key) ?? readRemoteJson(url, { token });
            answers.set(key, answer);
            return answer;
        };
        const results = readBlocks(this.config(id, 'custom').blocks).map(async (block): Promise<BlockResult | undefined> => {
            if (block.type !== 'value' && block.type !== 'bar' && block.type !== 'list') return undefined;
            try {
                const found = pick(await load(block.url, await this.secrets.get(blockSecret(id, block.id), webAddress(block.url).origin)), block.path);
                if (block.type === 'list') {
                    if (!Array.isArray(found)) throw new Error(t.computer.thereIsNoList);
                    return { id: block.id, rows: found.slice(0, ROWS).map((entry) => words(block.field ? pick(entry, block.field) : entry) || JSON.stringify(entry).slice(0, 120)) };
                }
                if (Array.isArray(found)) return { id: block.id, value: found.length };
                if (typeof found !== 'string' && typeof found !== 'number' && typeof found !== 'boolean') throw new Error(t.computer.thereIsNoValue);
                return { id: block.id, value: typeof found === 'boolean' ? (found ? t.computer.yes : t.computer.no) : found };
            } catch (error) {
                return { id: block.id, error: error instanceof Error ? error.message : String(error) };
            }
        });
        return (await Promise.all(results)).filter((result) => result !== undefined);
    }

    async saveBlockSecret(widgetId: string, blockId: string, value: string): Promise<void> {
        const block = readBlocks(this.config(widgetId, 'custom').blocks).find((entry) => entry.id === blockId);
        if (!block || !('url' in block)) throw new Error(t.computer.thisBlockNoLongerExists);
        await this.secrets.set(blockSecret(widgetId, blockId), webAddress(block.url).origin, value);
    }

    command(widgetId: string, blockId: string, projects: string[]): { key: string; command: string; cwd: string } {
        const block = readBlocks(this.config(widgetId, 'custom').blocks).find((entry) => entry.id === blockId);
        if (block?.type !== 'command' || !block.command.trim()) throw new Error(t.computer.thereIsNoCommandHere);
        return { key: blockSecret(widgetId, blockId), command: block.command, cwd: projects.includes(block.project) ? block.project : homedir() };
    }
}
