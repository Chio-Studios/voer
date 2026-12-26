import { PRODUCT } from '../../shared/product.ts';
import type { Station } from '../../shared/types.ts';
import { notice } from '../lib/store.ts';
import { LiveMusic } from './live/LiveMusic.ts';
import { STYLES, type Style } from './live/styles.ts';
import { t } from '../../texts/index.ts';

const LAST = 'music-station';
/** Generated music is stored like a station, only with an address of its own. */
export const addressOf = ({ id }: Style) => `workspace:${id}`;
const VOLUME = 'music-volume';

export interface MusicState {
    /** `live` is the music created in the app. */
    source: 'none' | 'radio' | 'live';
    title: string;
    artist: string;
    isPlaying: boolean;
    isLoading: boolean;
    /** Address of the chosen station. */
    station: string;
    /** 0 to 1, applies to radio and generated music. */
    volume: number;
}

/** Plays regardless of what is visible. Only one source is ever playing. */
class MusicPlayer {
    state: MusicState = { source: 'none', title: '', artist: '', isPlaying: false, isLoading: false, station: '', volume: Number(localStorage.getItem(VOLUME) ?? 0.6) };
    private readonly audio = new Audio();
    private readonly listeners = new Set<() => void>();
    private readonly live = new LiveMusic((mood) => this.state.source === 'live' && this.state.isPlaying && this.update({ artist: mood }));

    constructor() {
        this.audio.preload = 'none';
        this.audio.volume = this.state.volume;
        this.audio.addEventListener('playing', () => this.update({ isPlaying: true, isLoading: false }));
        this.audio.addEventListener('waiting', () => this.update({ isLoading: true }));
        this.audio.addEventListener('pause', () => this.state.source === 'radio' && this.update({ isPlaying: false, isLoading: false }));
        this.audio.addEventListener('error', () => {
            if (this.state.source !== 'radio' || !this.audio.src) return;
            this.update({ isPlaying: false, isLoading: false });
            notice(t.overview.cantBePlayedRightNow2(this.state.title));
        });
    }

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    playStation = ({ name, url }: Station): void => {
        const style = STYLES.find((entry) => addressOf(entry) === url);
        if (style) return this.playLive(style);
        if (this.state.source === 'radio' && this.state.station === url && this.state.isPlaying) return this.stopRadio();
        this.live.stop();
        localStorage.setItem(LAST, JSON.stringify({ name, url }));
        this.update({ source: 'radio', title: name, artist: '', station: url, isLoading: true, isPlaying: false });
        // A live stream keeps running while it is paused; reconnected it is live again.
        this.audio.src = url;
        void this.audio.play().catch(() => undefined);
        navigator.mediaSession.metadata = new MediaMetadata({ title: name, artist: t.overview.radio });
    };

    playLive = (style: Style): void => {
        const own: Station = { name: style.name, url: addressOf(style) };
        if (this.state.source === 'live' && this.state.station === own.url && this.state.isPlaying) return this.stopLive();
        if (this.state.source === 'radio') this.stopRadio();
        localStorage.setItem(LAST, JSON.stringify(own));
        this.update({ source: 'live', title: own.name, artist: '', station: own.url, isLoading: false, isPlaying: true });
        navigator.mediaSession.metadata = new MediaMetadata({ title: own.name, artist: PRODUCT });
        void this.live.start(style, this.state.volume).catch(() => {
            this.stopLive();
            notice(t.overview.cantBePlayedRightNow(own.name));
        });
    };

    toggle = (): void => {
        const { source, isPlaying, isLoading, station, title } = this.state;
        if (source === 'live') this.playStation({ name: title, url: station });
        else if (source === 'radio' && (isPlaying || isLoading)) this.stopRadio();
        else if (station) this.playStation({ name: title, url: station });
        else {
            const saved = localStorage.getItem(LAST);
            if (saved) this.playStation(JSON.parse(saved) as Station);
            else if (STYLES[0]) this.playLive(STYLES[0]);
        }
    };

    /** Another variation, a station has none. */
    next = (): void => {
        if (this.state.source === 'live') this.live.skip();
    };

    setVolume = (volume: number): void => {
        this.audio.volume = volume;
        this.live.setVolume(volume);
        localStorage.setItem(VOLUME, String(volume));
        this.update({ volume });
    };

    private stopLive(): void {
        this.live.stop();
        this.update({ isPlaying: false, artist: '' });
    }

    private stopRadio(): void {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
        this.update({ isPlaying: false, isLoading: false });
    }

    private update(patch: Partial<MusicState>): void {
        const next = { ...this.state, ...patch };
        if (JSON.stringify(next) === JSON.stringify(this.state)) return;
        this.state = next;
        for (const listener of this.listeners) listener();
    }
}

export const music = new MusicPlayer();
