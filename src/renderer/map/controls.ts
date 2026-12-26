import { sounds } from '../lib/sound.ts';
import { getOptions, setOptions, sortsFor, type MapOptions } from './options.ts';

export function toggle(patch: Partial<MapOptions>): void {
    sounds.playUiTick();
    setOptions(patch);
}

export function pickSort(sort: MapOptions['sort']): void {
    const options = getOptions();
    sounds.playBasisSwitch(sortsFor(options).findIndex(([key]) => key === sort) - 1);
    setOptions({ sort });
}

export function pickPack(pack: MapOptions['pack']): void {
    sounds.setPack(pack, true);
    setOptions({ pack });
}
