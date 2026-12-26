import type { SessionState } from '../../../shared/types.ts';
import { getState, subscribe } from '../../lib/store.ts';
import { LiveEngine } from './LiveEngine.ts';
import { busyIn, energyOf, moodText, motifsBetween } from './mood.ts';
import type { Style } from './styles.ts';

const LOOK = 1000;
const WHEEL_EVERY = 400;

/** Music that arises from the work in Vör. Of any input only the fact that there was one counts, never which. */
export class LiveMusic {
    private readonly onMood: (text: string) => void;
    private context: AudioContext | undefined;
    private engine: LiveEngine | undefined;
    private style: Style | undefined;
    private stopWatching: (() => void) | undefined;
    private resting: ReturnType<typeof setTimeout> | undefined;
    private inputAt = 0;
    private wheelAt = 0;
    private states = new Map<string, SessionState>();

    constructor(onMood: (text: string) => void) {
        this.onMood = onMood;
    }

    async start(style: Style, volume: number): Promise<void> {
        clearTimeout(this.resting);
        this.context ??= new AudioContext();
        if (style !== this.style) this.change(style);
        await this.context.resume();
        this.watch();
        this.engine?.start(volume);
    }

    private change(style: Style): void {
        const old = this.engine;
        if (old) setTimeout(() => old.dispose(), old.stop());
        this.style = style;
        this.engine = new LiveEngine(this.context!, style, Date.now());
    }

    /** After that the computation rests too, otherwise it keeps costing power. */
    stop(): void {
        this.stopWatching?.();
        this.stopWatching = undefined;
        if (!this.engine) return;
        this.resting = setTimeout(() => void this.context?.suspend(), this.engine.stop());
    }

    /** Another variation at once instead of in about a minute. */
    skip(): void {
        this.engine?.skip();
    }

    setVolume(volume: number): void {
        if (this.stopWatching) this.engine?.setVolume(volume);
    }

    private watch(): void {
        this.stopWatching?.();
        this.states = this.readStates();
        const stop = new AbortController();
        const options = { signal: stop.signal, capture: true, passive: true };
        const touch = () => {
            this.inputAt = Date.now();
            this.engine?.touch();
        };
        addEventListener('keydown', (event) => !event.repeat && touch(), options);
        addEventListener('pointerdown', touch, options);
        addEventListener('wheel', () => {
            if (Date.now() - this.wheelAt < WHEEL_EVERY) return;
            this.wheelAt = Date.now();
            touch();
        }, options);
        const leave = subscribe(() => this.follow());
        const timer = setInterval(() => this.follow(), LOOK);
        this.stopWatching = () => {
            stop.abort();
            leave();
            clearInterval(timer);
        };
        this.follow();
    }

    private readStates(): Map<string, SessionState> {
        return new Map(getState().data.sessions.map((session) => [session.id, session.state]));
    }

    private follow(): void {
        const { sessions } = getState().data;
        const busy = busyIn(sessions);
        const energy = energyOf(busy, Date.now() - this.inputAt);
        this.engine?.setEnergy(energy);
        this.onMood([this.engine?.variant, moodText(busy, energy)].filter(Boolean).join(', '));
        const [first] = motifsBetween(this.states, sessions);
        if (first) this.engine?.play(first);
        this.states = this.readStates();
    }
}
