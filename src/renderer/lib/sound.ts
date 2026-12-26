import { getOptions } from '../map/options.ts';
import { HeliosAudioEngine, type Cue, type SoundPack } from '../vendor/helios-audio.js';

export const PACKS: [SoundPack, string][] = [
    ['flight', 'Flight'],
    ['monolith', 'Monolith'],
    ['aether', 'Aether'],
];

/** From here on a card shows more at each step, the zoom audibly clicks into place. */
const LAYERS = [1.15, 1.65, 2.25, 3.05];
const DETENT = 0.068;

/** All sounds of the app. */
export class Sounds extends HeliosAudioEngine {
    /** When something was last heard that a person has triggered. */
    heardAt = -Infinity;

    override ensureReady(isFromPerson = false): boolean {
        const isReady = super.ensureReady(isFromPerson);
        if (isReady && isFromPerson) this.heardAt = performance.now();
        return isReady;
    }

    play(cue: Cue, scale = 1): void {
        if (this.ensureReady(true)) this.synth.triggerCue(this.pack, cue, { scale, ...(cue === 'zoomIn' ? { step: 6 } : cue === 'zoomOut' ? { step: 3 } : {}) });
    }
}

export const sounds = new Sounds({ defaultPack: getOptions().pack });
sounds.setVolume(getOptions().volume / 100);
sounds.synth.setSpace(getOptions().space / 100);
sounds.synth.setSubBoost(getOptions().bass);

let lastZoom = 1;
const layerOf = (zoom: number) => LAYERS.filter((limit) => zoom >= limit).length;

export function zoomSound(zoom: number): void {
    const hasCrossed = layerOf(zoom) !== layerOf(lastZoom);
    if (!hasCrossed && Math.abs(Math.log(zoom / lastZoom)) < DETENT) return;
    sounds.playZoomDetent(zoom >= lastZoom ? 1 : -1, zoom, hasCrossed);
    lastZoom = zoom;
}

/** Where the sound comes from: left on the map means left in the ear. */
export function panFor(x: number, width: number): number {
    return width > 0 ? Math.max(-0.78, Math.min(0.78, ((x / width) * 2 - 1) * 0.72)) : 0;
}
