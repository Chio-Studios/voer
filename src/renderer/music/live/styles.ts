import type { Note, Score, Voice } from './score.ts';
import type { Studio } from './Studio.ts';
import { chiptune } from './styles/chiptune.ts';
import { lofi } from './styles/lofi.ts';
import { rock } from './styles/rock.ts';
import { synthwave } from './styles/synthwave.ts';

export type StyleId = 'lofi' | 'rock' | 'synthwave' | 'chiptune';
export type Instruments = Partial<Record<Voice, (at: number, note: Note) => void>>;

export interface Style {
    id: StyleId;
    name: string;
    score: Score;
    /** Evens out that styles turn out differently loud. */
    level: number;
    /** Upper limit of the highs in hertz, and how much each level adds. */
    brightness: [number, number];
    instruments: (studio: Studio) => Instruments;
}

export const STYLES: Style[] = [lofi, rock, synthwave, chiptune];
