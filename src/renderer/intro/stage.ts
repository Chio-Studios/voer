import type { IntroCard, Staged } from './finds.ts';

/** What the map lends the intro: its cards and where they stand for now. */
export interface MapStage {
    cards: () => IntroCard[];
    /** `undefined` gives the cards back to the map. */
    place: (places: Map<string, Staged> | undefined) => void;
}

let stage: MapStage | undefined;

export function lendStage(own: MapStage): () => void {
    stage = own;
    return () => {
        stage = undefined;
    };
}

export const mapStage = () => stage;
