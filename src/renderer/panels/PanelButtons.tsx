import { createContext, useContext } from 'react';
import type { DetachableKind, PanelKind, Settings } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import type { IconName } from '../ui/Icon.tsx';
import { Toggles } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

export const PANEL_NAMES: Record<PanelKind, string> = { get steps() { return t.panels.steps; }, get diff() { return t.panels.diff; }, get preview() { return t.panels.preview; } };
const ICONS = { steps: 'steps', diff: 'diff', preview: 'preview' } as const satisfies Record<PanelKind, IconName>;
const KINDS: PanelKind[] = ['steps', 'diff', 'preview'];
const save = (patch: Partial<Settings>) => void api.request('saveSettings', patch);
const canDetach = (kind: PanelKind): kind is DetachableKind => kind !== 'steps';
/** This window is itself a detached part. */
export const OWN_KIND = KINDS.filter(canDetach).find((kind) => location.hash === `#${kind}`);

/** If there is only room for one of the two: what is in front and how to switch. */
export interface SharedSide {
    current: DetachableKind | undefined;
    /** Bring the other one to the front, the same again hides the side. */
    pick: (kind: DetachableKind) => void;
}

/** For the parts that share a column. If missing, each has a place of its own. */
export const SharedSideContext = createContext<SharedSide | undefined>(undefined);

/** At the top right of every part: move it into its own window, plug it back in or hide it. */
export function PanelButtons({ kind }: { kind: PanelKind }) {
    const { panels, detached } = useStore((state) => state.data.settings);
    const shared = useContext(SharedSideContext);
    if (OWN_KIND === kind) {
        return (
            <Button icon="attach" className="panel-button" onClick={() => save({ detached: detached.filter((entry) => entry !== kind) })}>
                {t.panels.backToTheMainWindow}
            </Button>
        );
    }
    return (
        <>
            {canDetach(kind) && (
                <Button icon="detach" className="panel-icon" title={t.panels.intoItsOwnWindow} aria-label={t.panels.ownWindow} onClick={() => save({ detached: [...detached, kind] })}></Button>
            )}
            <CloseButton className="panel-icon" title={t.panels.hideYouGetItBack} aria-label={t.panels.hide} onClick={() => (shared && canDetach(kind) ? shared.pick(kind) : save({ panels: { ...panels, [kind]: false } }))} />
        </>
    );
}

/** In the bar at the bottom: which of the `kinds` are visible. If diff and preview share the space, this is where to switch between them. */
export function PanelToggles({ shared, kinds }: { shared: SharedSide | undefined; kinds?: PanelKind[] | undefined }) {
    const { panels, detached } = useStore((state) => state.data.settings);
    // Whoever names the parts always shows them inside, the detached windows only follow this computer.
    const isOut = (kind: PanelKind) => !kinds && canDetach(kind) && detached.includes(kind);
    const isShown = (kind: PanelKind) => (shared && canDetach(kind) ? shared.current === kind : panels[kind]);
    const option = (kind: PanelKind) => ({ key: kind, icon: ICONS[kind], label: isOut(kind) ? `${PANEL_NAMES[kind]} ↗` : PANEL_NAMES[kind], isOn: isOut(kind) || isShown(kind), title: isOut(kind) ? t.panels.inItsOwnWindowClick : isShown(kind) ? t.panels.hide : t.panels.show });
    const toggle = (kind: PanelKind) => {
        if (isOut(kind)) save({ detached: detached.filter((entry) => entry !== kind) });
        else if (shared && canDetach(kind)) shared.pick(kind);
        else save({ panels: { ...panels, [kind]: !panels[kind] } });
    };
    if (!shared) return <Toggles label={t.panels.partsOfTheWindow} options={(kinds ?? KINDS).map(option)} onToggle={toggle} />;
    return (
        <>
            <Toggles label={t.panels.partsOfTheWindow} options={[option('steps')]} onToggle={toggle} />
            <Toggles label={t.panels.shownOnTheRight} options={(kinds ?? KINDS).filter(canDetach).map(option)} onToggle={toggle} />
        </>
    );
}
