import { dirname, isAbsolute, sep } from 'node:path';
import { platform } from '../platform/index.ts';

import { type Fields, isFields } from '../lib/fields.ts';
import { WaitReader, type Waits } from './wait-reader.ts';
import type { SessionWork } from '../claude/session-work.ts';
import type { ChatMessage, SessionDetail, ShotRef, Step, StepDetail, ToolMix, WorkerReport } from '../../shared/types.ts';

export interface RawSummary {
    id: string;
    title: string;
    cwd: string;
    /** Folders that were worked in, the latest first. */
    dirs: string[];
    startedAt: number;
    updatedAt: number;
    toolCount: number;
    messageCount: number;
    mix: ToolMix;
    topTools: [string, number][];
    usage: Record<string, number>;
    lastText: string;
    lastStep: string;
    /** A question is open. */
    asking: boolean;
    /** Claude has finished speaking; neither a tool nor a new message came afterwards. */
    isAnswered: boolean;
    /** For a worker: its session and whether that has signed it off. */
    lead?: string;
    task?: string;
    finished?: boolean;
    /** Id or name of the helpers this session has stopped, and when. */
    stopped?: Record<string, number>;
    /** What it is or was waiting for. */
    waits: Waits;
    /** Commands whose result Claude is currently waiting for. */
    foreground: string[];
    previous?: string;
}

export interface LineRange {
    offset: number;
    length: number;
}

const MAX_DIRS = 12;
const MAX_MESSAGES = 300;
const MAX_TEXT = 12_000;
const MAX_LAST_TEXT = 600;
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const COMMAND_TOOLS = new Set(['Bash', 'Agent', 'Task']);
const REMOVES = /\b(rm|mv|unlink|rmtree|rmSync|remove|git)\b/;
/** Ratio of the prices to each other; enough to compare sessions. */
const WEIGHTS = { input_tokens: 1, cache_creation_input_tokens: 1.25, cache_read_input_tokens: 0.1, output_tokens: 5 };
const MODEL_SHARE: [RegExp, number][] = [
    [/haiku/, 0.2],
    [/sonnet/, 0.6],
];
const PORT = /(?:localhost|127\.0\.0\.1):(\d{4,5})\b/g;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);
const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim();

export function parseLine(line: string): Fields | undefined {
    try {
        const value: unknown = JSON.parse(line);
        return isFields(value) ? value : undefined;
    } catch {
        return undefined;
    }
}

export function toolName(name: string): string {
    return name.startsWith('mcp__') ? (name.split('__').at(-1) ?? name) : name;
}

const KINDS = [/^(Read|Grep|Glob|LS|LSP|NotebookRead|ToolSearch|get_\w+|read_\w+|list_\w+)$/, /^(Edit|MultiEdit|Write|NotebookEdit)$/, /^(Bash|BashOutput|KillShell|Monitor)$/, /^(browser_batch|navigate|computer|javascript_tool|find|form_input|tabs_\w+|gif_creator|upload_image|WebSearch|WebFetch)$/];

/** Place of a tool in the mix; whatever belongs to none of the first four groups is teamwork or a service. */
export function toolKind(tool: string): number {
    const kind = KINDS.findIndex((names) => names.test(tool));
    return kind === -1 ? KINDS.length : kind;
}

/** What a tool is doing right now, in one line. */
export function toolLabel(input: Fields): string {
    const path = text(input.file_path) || text(input.notebook_path);
    const choice = text(input.description) || text(input.query) || text(input.pattern) || text(input.url) || (path && path.split(sep).slice(-2).join('/')) || text(input.skill) || text(input.command) || text(input.prompt);
    const question = list(input.questions)[0];
    return oneLine(choice || (question ? text(question.question) : '')).slice(0, 180);
}

/** The text of a message without the hints meant only for Claude. */
export function visibleText(value: string): string {
    return value
        .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
        .replace(/<\/?pasted_content[^>]*>/g, '')
        .trim();
}

const TEAM_MESSAGE = /<teammate-message[^>]*>([\s\S]*?)<\/teammate-message>/g;
const LEAD_NAMES = new Set(['team-lead', 'main']);

/** What the lead writes to its worker, without the wrapper. Technical messages such as signing off are dropped. */
function fromLead(value: string): string {
    const parts = [...value.matchAll(TEAM_MESSAGE)].map((match) => (match[1] ?? '').trim());
    return parts.length === 0 ? value : parts.filter((part) => !part.startsWith('{"type"')).join('\n\n');
}

const isImage = (block: Fields) => block.type === 'image';

function resultImages(block: Fields): Fields[] {
    return list(block.content).filter(isImage);
}

/** Reads a transcript line by line. The same instance later only reads what is new. */
export class TranscriptParser {
    readonly steps: Step[] = [];
    readonly shots: ShotRef[] = [];
    readonly messages: ChatMessage[] = [];
    private readonly edited = new Set<string>();
    private readonly removals: string[] = [];
    readonly ranges = new Map<string, { use: LineRange; result?: LineRange }>();
    private readonly byId = new Map<string, Step>();
    private readonly usage: Record<string, number> = {};
    private counted = { id: '', weight: 0 };
    /** New messages for search, until someone collects them. */
    private texts: string[] = [];
    private readonly started = new Set<string>();
    private readonly pending: { blocks: Fields[]; range: LineRange }[] = [];
    private readonly openAsks = new Set<string>();
    private readonly openStops = new Map<string, string>();
    private readonly stopped: Record<string, number> = {};
    private readonly waiting = new WaitReader();
    private previous = '';
    private readonly dirs = new Map<string, number>();
    private readonly ports = new Map<number, number>();
    private tick = 0;
    private title = '';
    private prompt = '';
    private cwd = '';
    private startedAt = 0;
    private updatedAt = 0;
    private messageCount = 0;
    private readonly mix: ToolMix = [0, 0, 0, 0, 0];
    private readonly tools = new Map<string, number>();
    private toolCount = 0;
    private lastText = '';
    private lastStep = '';
    /** For a worker: its first task, what it last said and what it has sent to the lead since. */
    private brief = '';
    private lastWords = '';
    private sent = '';
    private isAnswered = false;
    readonly id: string;
    private readonly detailed: boolean;
    /** In a worker's transcript every line is marked as a sidechain. */
    private readonly isWorker: boolean;

    constructor(id: string, detailed: boolean, isWorker = false) {
        this.isWorker = isWorker;
        this.id = id;
        this.detailed = detailed;
    }

    feed(line: string, range: LineRange): void {
        const entry = parseLine(line);
        if (!entry || (entry.isSidechain === true && !this.isWorker)) return;
        this.tick++;
        this.waiting.read(entry);
        if (entry.type === 'ai-title') this.title = text(entry.aiTitle) || this.title;
        if (entry.type === 'custom-title') this.title = text(entry.customTitle) || this.title;
        if (entry.type === 'derived-from') this.previous = text(list(entry.sessions).find((session) => session.via === 'clear')?.id);
        if (entry.type === 'last-prompt') this.prompt = text(entry.lastPrompt) || this.prompt;
        if (this.readRequest(entry, range) || (entry.type !== 'user' && entry.type !== 'assistant')) return;

        const at = Date.parse(text(entry.timestamp)) || this.updatedAt;
        this.startedAt ||= at;
        this.updatedAt = Math.max(this.updatedAt, at);
        if (text(entry.cwd)) this.visit(platform.files.native(text(entry.cwd)));

        const message = isFields(entry.message) ? entry.message : {};
        if (entry.type === 'assistant') this.countUsage(message, at);
        if (entry.type === 'assistant') this.readAssistant(list(message.content), at, range);
        else this.readUser(message.content, at, range, entry.isMeta === true, text(entry.uuid));
    }

    /**
     * Claude Code writes tools twice: immediately at the start and with every request, and as an ordinary line.
     * After a long conversation was compacted, the ordinary one often comes much later. Whatever is there first counts.
     */
    private readRequest(entry: Fields, range: LineRange): boolean {
        const at = Date.parse(text(entry.timestamp)) || this.updatedAt;
        if (entry.type === 'call-started') {
            this.updatedAt = Math.max(this.updatedAt, at);
            this.startStep({ id: entry.toolUseId, name: entry.name, input: entry.input }, at, range);
            return true;
        }
        if (entry.type === 'api-request-blob') {
            if (isFields(entry.message)) this.pending.push({ blocks: list(entry.message.content), range });
            return true;
        }
        if (entry.type !== 'api-request') return false;
        // The results carry no time, only the request they leave with does.
        for (const { blocks, range: place } of this.pending.splice(0)) {
            for (const block of blocks) if (block.type === 'tool_result') this.finishStep(block, at, place);
        }
        return true;
    }

    /** An answer spans several lines with the same numbers, it is counted once. */
    private countUsage(message: Fields, at: number): void {
        const { usage } = message;
        const id = text(message.id);
        if (!isFields(usage) || !id || !at) return;
        const share = MODEL_SHARE.find(([name]) => name.test(text(message.model)))?.[1] ?? 1;
        const weight = Object.entries(WEIGHTS).reduce((sum, [key, factor]) => sum + (Number(usage[key]) || 0) * factor, 0) * share;
        const day = new Date(at).toLocaleDateString('sv');
        this.usage[day] = Math.round((this.usage[day] ?? 0) + weight - (this.counted.id === id ? this.counted.weight : 0));
        this.counted = { id, weight };
    }

    takeTexts(): string[] {
        const { texts } = this;
        this.texts = [];
        return texts;
    }

    summary(): RawSummary {
        const dirs = [...this.dirs].sort((a, b) => b[1] - a[1]).map(([dir]) => dir);
        return {
            id: this.id,
            title: this.title || oneLine(this.prompt).slice(0, 70),
            cwd: this.cwd,
            dirs: dirs.slice(0, MAX_DIRS),
            startedAt: this.startedAt,
            updatedAt: this.updatedAt,
            toolCount: this.toolCount,
            messageCount: this.messageCount,
            mix: [...this.mix],
            topTools: [...this.tools].sort((a, b) => b[1] - a[1]).slice(0, 4),
            usage: { ...this.usage },
            lastText: this.sent.slice(0, MAX_LAST_TEXT) || this.lastText,
            lastStep: this.lastStep,
            asking: this.openAsks.size > 0,
            isAnswered: this.isAnswered,
            waits: this.waiting.waits(),
            foreground: this.waiting.foreground,
            ...(this.previous ? { previous: this.previous } : {}),
            ...(Object.keys(this.stopped).length > 0 ? { stopped: { ...this.stopped } } : {}),
        };
    }

    detail(): SessionDetail {
        const ports = [...this.ports].sort((a, b) => b[1] - a[1]).map(([port]) => port);
        return { id: this.id, steps: this.steps, shots: this.shots, messages: this.messages.slice(-MAX_MESSAGES), ports };
    }

    /** A worker often reports by message to the lead and afterwards only says “done”. */
    report(): WorkerReport {
        return { brief: this.brief, report: this.sent || this.lastWords };
    }

    work(): SessionWork {
        const commandTimes = this.steps.filter((step) => COMMAND_TOOLS.has(step.tool)).map((step): [number, number] => [step.at, step.state === 'running' ? Date.now() : step.at + (step.durationMs ?? 0)]);
        return { startedAt: this.startedAt, edited: [...this.edited], commandTimes, removals: this.removals };
    }

    private visit(dir: string): void {
        if (!this.cwd) this.cwd = dir;
        this.dirs.set(dir, this.tick);
    }

    private readAssistant(blocks: Fields[], at: number, range: LineRange): void {
        for (const block of blocks) {
            const words = block.type === 'text' ? text(block.text).trim() : '';
            if (words) {
                this.isAnswered = true;
                this.lastText = words.slice(0, MAX_LAST_TEXT);
                if (this.isWorker) this.lastWords = words.slice(0, MAX_TEXT);
                this.say({ at, from: 'claude', text: words });
            }
            if (block.type === 'tool_use') this.startStep(block, at, range);
        }
    }

    private startStep(block: Fields, at: number, range: LineRange): void {
        const id = text(block.id);
        if (!id || this.started.has(id)) return;
        this.started.add(id);
        this.isAnswered = false;
        const input = isFields(block.input) ? block.input : {};
        const tool = toolName(text(block.name));
        const label = toolLabel(input);
        this.toolCount++;
        const kind = toolKind(tool);
        this.mix[kind] = (this.mix[kind] ?? 0) + 1;
        this.tools.set(tool, (this.tools.get(tool) ?? 0) + 1);
        this.lastStep = label || tool;
        if (ASKING_TOOLS.has(tool)) this.openAsks.add(id);
        if (this.isWorker && tool === 'SendMessage' && LEAD_NAMES.has(text(input.to))) this.reportToLead(text(input.message).trim(), at);

        if (tool === 'TaskStop' && text(input.task_id)) this.openStops.set(id, text(input.task_id));
        this.waiting.start(tool, id, input, at);

        const path = platform.files.native(text(input.file_path));
        if (isAbsolute(path)) this.dirs.set(dirname(path), this.tick);
        if (!this.detailed) return;

        const changed = path || platform.files.native(text(input.notebook_path));
        if (kind === 1 && changed) this.edited.add(changed);
        if (REMOVES.test(text(input.command))) this.removals.push(text(input.command));
        for (const match of `${text(input.command)} ${text(input.url)} ${JSON.stringify(input.actions ?? '')}`.matchAll(PORT)) this.ports.set(Number(match[1]), this.tick);
        const step: Step = { id, at, tool, label, state: 'running', images: 0 };
        this.steps.push(step);
        this.byId.set(id, step);
        this.ranges.set(id, { use: range });
    }

    private reportToLead(words: string, at: number): void {
        if (!words) return;
        this.sent = words.slice(0, MAX_TEXT);
        this.say({ at, from: 'claude', text: words });
    }

    private readUser(content: unknown, at: number, range: LineRange, isMeta: boolean, uuid: string): void {
        const blocks = list(content);
        for (const block of blocks) if (block.type === 'tool_result') this.finishStep(block, at, range);
        if (isMeta) return;
        if (this.detailed && blocks.some(isImage)) {
            this.ranges.set(uuid, { use: range, result: range });
            blocks.filter(isImage).forEach((_image, index) => this.shots.push({ stepId: uuid, from: 'user', index, at, label: '' }));
        }
        const shown = visibleText(typeof content === 'string' ? content : blocks.map((block) => (block.type === 'text' ? text(block.text) : '')).join('\n'));
        const words = this.isWorker ? fromLead(shown) : shown;
        if (!words || words.startsWith('<') || words.startsWith('[Request interrupted')) return;
        this.isAnswered = false;
        this.sent = '';
        if (this.isWorker) this.brief ||= words.slice(0, MAX_TEXT);
        this.messageCount++;
        this.say({ at, from: 'user', text: words });
    }

    private finishStep(block: Fields, at: number, range: LineRange): void {
        const id = text(block.tool_use_id);
        this.openAsks.delete(id);
        this.waiting.finish(id, typeof block.content === 'string' ? block.content : list(block.content).map((part) => text(part.text)).join(' '), block.is_error === true, at);
        const stopped = this.openStops.get(id);
        if (stopped && block.is_error !== true) {
            this.stopped[stopped] = at;
            this.waiting.stop(stopped, at);
        }
        this.openStops.delete(id);
        const step = this.byId.get(id);
        const place = this.ranges.get(id);
        if (!step || !place || step.state !== 'running') return;
        place.result = range;
        step.state = block.is_error === true ? 'error' : 'ok';
        step.durationMs = Math.max(0, at - step.at);
        step.images = resultImages(block).length;
        for (let index = 0; index < step.images; index++) this.shots.push({ stepId: id, from: 'claude', index, at, label: step.label || step.tool });
    }

    private say(message: ChatMessage): void {
        if (!this.detailed) {
            this.texts.push(message.text.slice(0, MAX_TEXT));
            return;
        }
        this.messages.push({ ...message, text: message.text.slice(0, MAX_TEXT) });
        if (this.messages.length > MAX_MESSAGES * 2) this.messages.splice(0, MAX_MESSAGES);
    }
}

const MAX_DETAIL = 20_000;

function blockOf(line: string, matches: (block: Fields) => boolean): Fields | undefined {
    const entry = parseLine(line);
    return isFields(entry?.message) ? list(entry.message.content).find(matches) : undefined;
}

export function readStepDetail(stepId: string, useLine: string, resultLine: string | undefined): StepDetail {
    const entry = parseLine(useLine);
    const use = entry?.toolUseId === stepId ? entry : blockOf(useLine, (block) => block.id === stepId);
    const input = isFields(use?.input) ? use.input : {};
    const result = resultLine ? blockOf(resultLine, (block) => block.tool_use_id === stepId) : undefined;
    const output = typeof result?.content === 'string' ? result.content : list(result?.content).map((part) => text(part.text)).filter(Boolean).join('\n');
    return { input: (text(input.command) || JSON.stringify(input, null, 2)).slice(0, MAX_DETAIL), output: output.slice(0, MAX_DETAIL) };
}

/** The image as a data URL, empty if there is none. */
export function readShot(stepId: string, index: number, resultLine: string): string {
    const entry = parseLine(resultLine);
    const blocks = isFields(entry?.message) ? list(entry.message.content) : [];
    const result = blocks.find((block) => block.tool_use_id === stepId);
    const images = result ? resultImages(result) : entry?.uuid === stepId ? blocks.filter(isImage) : [];
    const source = images[index]?.source;
    if (!isFields(source) || source.type !== 'base64' || !/^image\/(png|jpeg|webp|gif)$/.test(text(source.media_type))) return '';
    return `data:${text(source.media_type)};base64,${text(source.data)}`;
}
