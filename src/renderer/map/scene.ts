import type { Body, Lens } from './attention.ts';
import type { Card } from './card.ts';
import type { Graph, MapNode } from './graph.ts';
import type { Arrangement, Rect } from './layouts.ts';
import type { Staged } from '../intro/finds.ts';
import type { MapCamera } from './MapCamera.ts';
import type { Mover } from './moves.ts';
import type { MapOptions } from './options.ts';

export interface MapSurfaces {
    box: HTMLElement;
    cards: HTMLElement;
    labels: HTMLElement;
    pills: HTMLElement;
    back: HTMLCanvasElement;
    front: HTMLCanvasElement;
}

export interface Hooks {
    onOpen: (node: MapNode) => void;
    onFocus: (node: MapNode | undefined) => void;
    onZoom: (zoom: number) => void;
    /** Click on a heading with a menu, with the spot below it. */
    onHeading: (x: number, y: number) => void;
    /** Everything open on GitHub, or the details of one entry. */
    onGitHub: (task?: string) => void;
    onHub: (id: string) => void;
    /** Right-click on a card. */
    onMenu: (node: MapNode, x: number, y: number) => void;
    /** The dragged widget now lies on another's place, without arguments the dragging is over. */
    /** What was set for a session goes over to the one that follows it in its window. */
    onPass: (options: Pick<MapOptions, 'moved' | 'hub'>) => void;
    onSwap: (moved?: string, over?: string) => void;
    onMove: (id: string, place: { x: number; y: number; isPlace: true }) => void;
    /** The window in front of the map is far enough away to leave it. */
    onLeave: () => void;
    /** Where and how large the window is while zooming; `undefined` if it fills the area. */
    onStage: (stage: Stage | undefined) => void;
}

export interface Stage {
    /** 0 to 1, share of the full size. */
    share: number;
    /** Center of the card that belongs to it. */
    x: number;
    y: number;
    isMoving: boolean;
    /** Rests and is large enough to work in it. */
    isLive: boolean;
    /** Without it the size alone decides. */
    opacity?: number;
    /** It does not come from a card that is zoomed in, so it moves in a straight line. */
    isAlone?: boolean;
}

export interface Item extends Body, Mover {
    node: MapNode;
    card: Card;
    /** Current place in the world; moves to the new target when rearranging. */
    world: Rect;
    parent?: string;
    row: number;
    score: number;
    /** Share of the space that the unfolded table row gets. */
    mass: number;
    isShown: boolean;
}

export interface Label {
    x: number;
    y: number;
    element: HTMLElement;
}

/** Everything that belongs to one frame of the map. */
export interface Scene {
    items: Map<string, Item>;
    labels: Label[];
    graph: Graph;
    options: MapOptions;
    arrangement: Arrangement;
    camera: MapCamera;
    lens: Lens;
    focused: string | undefined;
    focusedAt: number;
    /** The intro moves the cards, not the map. */
    staged?: Map<string, Staged> | undefined;
}

const OPEN_FOLDER = 430;
/** How much taller the table row in view becomes. */
export const ROW_BLOOM = 236;

/** Large enough for the folder to show its notes. */
export const isWide = (item: Item) => item.base.w > OPEN_FOLDER;
export const isOpenFolder = (item: Item) => item.node.kind === 'folder' && isWide(item);
export const centerOf = ({ x, y, w, h }: Rect) => ({ x: x + w / 2, y: y + h / 2 });
