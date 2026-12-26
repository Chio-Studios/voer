/** Sound module from “Continuous UI” by Chuanqi Sun (MIT), only its types removed, see LICENSES.md. */
export type SoundPack = 'flight' | 'monolith' | 'aether';

export const SOUND_PACK_ORDER: SoundPack[];

export type Cue = 'hover' | 'click' | 'open' | 'close' | 'zoomIn' | 'zoomOut' | 'navForward' | 'navBack' | 'navSwitch' | 'drag' | 'hero';

type Sounding = { id: string } | null;

export class HeliosAudioEngine {
    constructor(options?: { defaultPack?: SoundPack; onStateChange?: () => void });
    readonly ctx: AudioContext | null;
    readonly synth: { readonly limiter: DynamicsCompressorNode | null; triggerCue(pack: SoundPack, cue: Cue, options?: { pan?: number; step?: number; engaged?: boolean; scale?: number }): void; setSpace(share: number): void; setSubBoost(decibels: number): void };
    enabled: boolean;
    pack: SoundPack;
    ensureReady(fromUserGesture?: boolean): boolean;
    setPack(name: SoundPack, playPreview?: boolean): void;
    setEnabled(on: boolean): void;
    setVolume(volume: number): void;
    getVuLevels(): number[];
    playPackPreview(): void;
    playFocusLock(node: Sounding, pan?: number, isAuto?: boolean): void;
    playElectricSurge(node: Sounding, outCount?: number, inCount?: number, pan?: number, isAuto?: boolean): void;
    playCapacitiveArrival(node: Sounding, pan?: number, isAuto?: boolean): void;
    playZoomDetent(direction: number, zoom?: number, layerCrossed?: boolean): void;
    playDragPickup(node: Sounding, pan?: number): void;
    playDragMove(speed: number, pan?: number): void;
    playDragDrop(node: Sounding, pan?: number): void;
    playLayoutMorph(): void;
    playSunburstRecenter(node: Sounding, pan?: number): void;
    playBasisSwitch(index: number): void;
    playThemeTransfer(): void;
    playUiTick(): void;
    playReset(): void;
    playPanelDock(isEntering: boolean): void;
    playSoundCheck(): void;
}
