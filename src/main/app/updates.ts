import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { AppRole, Release, UpdateState } from '../../shared/desk.ts';
import { APP_NAME } from '../../shared/product.ts';
import type { AppInfo } from './bundle.ts';
import { Downloads, type FoundRelease } from './downloads.ts';
import { BEGUN, readOutcome, SWAP_ARGUMENT, type SwapPlan } from './swap.ts';
import { Commands } from '../widgets/commands.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { run } from '../lib/run.ts';
import { isFields } from '../lib/fields.ts';
import { platform } from '../platform/index.ts';
import { t } from '../../texts/index.ts';

const BUILD = 'pnpm typecheck && pnpm test && pnpm app';
const KEY = 'build';
const MOST_COMMITS = 30;
/** A test version should start nothing, play nothing and not be reachable from a phone. */
const QUIET = { masterAutostart: false, masterRemote: false, sound: false, detached: [], isSetUp: true, updateCheck: false };
const LOOK_EVERY = 3600_000;
const ASK_EVERY = 24 * 3600_000;
const FIRST_LOOK = 20_000;
const READ_EVERY = 60_000;
/** The very first start of a new app is slow, macOS and virus scanners look at it. */
const BEGINS_WITHIN = 90_000;
/** macOS runs an app from a place of its own that nobody can write to, as long as it has not been moved from the downloads. */
const BORROWED = /\/AppTranslocation\/|^\/Volumes\//;

interface UpdateOptions {
    app: AppInfo;
    role: AppRole;
    version: string;
    /** Data folder of the running app. */
    data: string;
    sessions: string;
    /** May the app ask GitHub by itself? */
    mayAsk: () => boolean;
    onChange: (state: UpdateState) => void;
    /** A newer version was found, said once per version. */
    onRelease?: (release: Release) => void;
    downloads?: Downloads;
    /** How long the new version may take until it begins with the swap. */
    beginsWithin?: number;
}

const publicPart = ({ version, notes, url }: Release): Release => ({ version, notes, url });

/** Gets the new version, from the source folder or from GitHub, and swaps it in on request. */
/** The search of macOS skips folders with this ending, otherwise the app would show up twice. */
export const DOWNLOADED = 'updates.noindex';

export class Updates {
    private readonly options: UpdateOptions;
    private readonly commands: Commands;
    private readonly downloads: Downloads;
    private state: UpdateState;
    private test: ChildProcess | undefined;
    private change: ChildProcess | undefined;
    private found: FoundRelease | undefined;
    private loading: AbortController | undefined;
    /** The new app, checked and ready. */
    private ready = '';
    private isCancelled = false;
    private announced = '';
    private timers: ReturnType<typeof setInterval>[] = [];

    constructor(options: UpdateOptions) {
        this.options = options;
        this.downloads = options.downloads ?? new Downloads({ version: options.version, folder: join(options.data, DOWNLOADED), isOnlyLooking: options.app.source !== '' });
        const last = readOutcome(options.data);
        this.state = { role: options.role, version: options.version, source: options.app.source, place: options.app.bundle, sourceVersion: '', commits: [], changed: 0, phase: 'idle', output: '', checkedAt: 0, progress: 0, ...(options.app.isSourceGone ? { isSourceGone: true } : {}), ...(last ? { last } : {}) };
        this.recall();
        this.commands = new Commands(([build]) => {
            if (!build) return;
            if (build.state === 'running') return this.set({ output: build.output });
            if (this.state.phase !== 'building') return;
            if (build.state === 'ok') this.ready = this.release;
            this.set({ output: build.output, phase: build.state === 'ok' ? 'built' : build.state === 'stopped' ? 'idle' : 'failed' });
            if (build.state === 'ok') this.openTest();
        });
    }

    private get memory(): string {
        return join(this.options.data, 'update-check.json');
    }

    /** Once a day means once a day, however often the app starts. What was found then is still there. */
    private recall(): void {
        const saved = readJson(this.memory);
        if (this.options.role !== 'app' || !isFields(saved)) return;
        if (typeof saved.checkedAt === 'number' && saved.checkedAt <= Date.now()) this.state.checkedAt = saved.checkedAt;
        this.found = this.downloads.recall(saved.answer);
        if (this.found) this.state.release = publicPart(this.found);
        this.announced = this.found?.version ?? '';
    }

    private get release(): string {
        return join(this.options.app.source, `release.noindex/${APP_NAME}.app`);
    }

    /** Only the installed app without a source folder loads its versions from GitHub. One that was built here only says that there is a newer one. */
    private get isFromGitHub(): boolean {
        return this.options.role === 'app' && !this.options.app.source;
    }

    private set(part: Partial<UpdateState>): void {
        this.state = { ...this.state, ...part };
        this.options.onChange(this.state);
    }

    /** GitHub once a day, and only if the person has not switched it off. The source folder is on this computer and gets a look every minute. */
    watch(): void {
        if (this.options.role !== 'app' || this.timers.length > 0) return;
        const look = () => {
            if (this.options.mayAsk() && Date.now() - this.state.checkedAt > ASK_EVERY) void this.look().catch(() => undefined);
        };
        this.timers = [setInterval(look, LOOK_EVERY), setTimeout(look, FIRST_LOOK), ...(this.options.app.source ? [setInterval(() => void this.readCommits(), READ_EVERY)] : [])];
        for (const timer of this.timers) timer.unref();
    }

    async look(): Promise<void> {
        if (this.options.role !== 'app') throw new Error(t.app.updatesOnlyInTheInstalledApp);
        const found = await this.downloads.find();
        if (this.state.phase === 'idle' || this.state.phase === 'failed') this.found = found;
        const { release: _before, ...state } = this.state;
        this.state = { ...state, checkedAt: Date.now(), ...(this.found ? { release: publicPart(this.found) } : {}) };
        writeJson(this.memory, { checkedAt: this.state.checkedAt, answer: this.downloads.answer });
        this.options.onChange(this.state);
        if (!this.found || this.announced === this.found.version) return;
        this.announced = this.found.version;
        this.options.onRelease?.(publicPart(this.found));
    }

    async download(): Promise<void> {
        if (!this.found || !this.isFromGitHub) throw new Error(t.app.noNewVersionHasBeen);
        if (!['idle', 'failed'].includes(this.state.phase)) throw new Error(t.app.anUpdateIsAlreadyRunning);
        this.checkPlace();
        const loading = new AbortController();
        this.loading = loading;
        this.set({ phase: 'downloading', progress: 0, output: '' });
        let shown = 0;
        const show = (progress: number) => {
            if (progress - shown < 0.01 && progress < 1) return;
            shown = progress;
            this.set({ progress });
        };
        try {
            this.ready = await this.downloads.load(this.found, show, loading.signal);
            this.set({ phase: 'built', progress: 1 });
        } catch (error) {
            const isStopped = loading.signal.aborted;
            this.set({ phase: isStopped ? 'idle' : 'failed', progress: 0, output: isStopped ? '' : error instanceof Error ? error.message : String(error) });
        } finally {
            this.loading = undefined;
        }
    }

    stopDownload(): void {
        this.loading?.abort();
    }

    private async readCommits(): Promise<void> {
        const [{ commits, changed, sourceVersion }, now] = [this.state, await this.read()];
        if (now.changed !== changed || now.sourceVersion !== sourceVersion || now.commits.join('\n') !== commits.join('\n')) this.options.onChange(now);
    }

    async read(): Promise<UpdateState> {
        const { source, commit } = this.options.app;
        if (!source) return this.state;
        const isKnown = /^[0-9a-f]{7,40}$/.test(commit);
        const [log, status] = await Promise.all([
            isKnown ? run('git', ['log', '--format=%s', `-${MOST_COMMITS}`, `${commit}..HEAD`], { cwd: source }).catch(() => '') : '',
            run('git', ['status', '--porcelain'], { cwd: source }).catch(() => ''),
        ]);
        const lines = (text: string) => text.split('\n').filter(Boolean);
        const about = readJson(join(source, 'package.json'));
        this.state = { ...this.state, commits: lines(log), changed: lines(status).length, sourceVersion: isFields(about) && typeof about.version === 'string' ? about.version : '' };
        return this.state;
    }

    build(): void {
        if (this.options.role === 'test' || !this.options.app.source) throw new Error(t.app.buildingOnlyWorks);
        if (this.state.phase === 'building' || this.state.phase === 'waiting') throw new Error(t.app.anUpdateIsAlreadyRunning);
        this.closeTest();
        this.set({ phase: 'building', output: '' });
        this.commands.start(KEY, BUILD, this.options.app.source);
    }

    stopBuild(): void {
        this.commands.stop(KEY);
    }

    openTest(): void {
        if (this.test) return;
        if (!['built', 'testing'].includes(this.state.phase) || !existsSync(this.ready)) throw new Error(t.app.noNewVersionHasBeen);
        const { data } = this.options;
        const folder = join(data, 'test-version');
        rmSync(folder, { recursive: true, force: true });
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        const settings = readJson(join(data, 'settings.json'));
        writeJson(join(folder, 'settings.json'), { ...(isFields(settings) ? settings : {}), ...QUIET });
        if (existsSync(join(data, 'status'))) cpSync(join(data, 'status'), join(folder, 'status'), { recursive: true });
        const child = spawn(platform.app.executableOf(this.ready), ['--mute-audio'], { env: { ...process.env, VOER_DATA: folder, VOER_TEST: '1' }, stdio: 'ignore' });
        this.test = child;
        const end = () => {
            if (this.test !== child) return;
            this.test = undefined;
            if (this.state.phase === 'testing') this.set({ phase: 'built' });
        };
        child.on('error', end);
        child.on('exit', end);
        this.set({ phase: 'testing' });
    }

    private closeTest(): void {
        const child = this.test;
        this.test = undefined;
        child?.kill('SIGTERM');
    }

    discard(): void {
        if (this.state.phase === 'waiting') throw new Error(t.app.theSwitchIsAlreadyWaiting);
        this.closeTest();
        if (this.isFromGitHub) rmSync(join(this.options.data, DOWNLOADED), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        this.ready = '';
        this.set({ phase: 'idle', output: '', progress: 0 });
    }

    private checkPlace(): void {
        if (BORROWED.test(this.options.app.bundle)) throw new Error(t.app.moveToApplicationsFirst);
    }

    /** The swap keeps running outside the app, because it quits the app. `isNow` does not wait for working sessions. */
    apply(isNow = false): void {
        const { app, data, role, sessions } = this.options;
        if (role !== 'app' || app.bundle === this.ready) throw new Error(t.app.applyingOnlyWorks);
        if (!['built', 'testing', ...(isNow ? ['waiting'] : [])].includes(this.state.phase) || !existsSync(this.ready)) throw new Error(t.app.noNewVersionHasBeen);
        this.checkPlace();
        this.closeTest();
        const before = this.change;
        this.change = undefined;
        before?.kill('SIGTERM');
        const plan: SwapPlan = { pid: process.pid, target: app.bundle, next: this.ready, data, sessions, env: process.env.VOER_DATA ?? '', isNow, ...(this.isFromGitHub && this.found ? { release: publicPart(this.found) } : {}) };
        const begun = join(data, BEGUN);
        rmSync(begun, { force: true });
        const order = join(data, 'switch/plan.json');
        writeJson(order, plan);
        const child = spawn(platform.app.executableOf(this.ready), [`${SWAP_ARGUMENT}${order}`], { detached: true, stdio: 'ignore', cwd: join(data, 'switch') });
        this.change = child;
        const end = (code: unknown) => {
            if (this.change !== child) return;
            this.change = undefined;
            this.set({ phase: 'built', output: this.isCancelled || code === 0 ? '' : t.app.swapDidNotHappen });
        };
        child.on('error', end);
        child.on('exit', end);
        child.unref();
        // So broken that it cannot even do that, it would otherwise be waited for without end. Nothing has happened to this app yet.
        setTimeout(() => this.change === child && !existsSync(begun) && child.kill('SIGKILL'), this.options.beginsWithin ?? BEGINS_WITHIN).unref();
        this.isCancelled = false;
        this.set({ phase: 'waiting', output: '' });
    }

    cancelApply(): void {
        this.isCancelled = true;
        this.change?.kill('SIGTERM');
    }

    /** The person has seen how the last swap ended. */
    forgetLast(): void {
        const { last: _seen, ...state } = this.state;
        this.state = state;
        this.options.onChange(this.state);
    }

    stop(): void {
        for (const timer of this.timers) clearInterval(timer);
        this.stopDownload();
        this.closeTest();
        this.commands.stopAll();
    }
}
