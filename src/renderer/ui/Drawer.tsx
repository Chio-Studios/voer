import { useState, type ComponentProps } from 'react';
import { isPinned, setPinned, type Drawer, type Side } from '../lib/drawers.ts';
import { Toggles, type Toggle } from './Choice.tsx';
import { t } from '../../texts/index.ts';

export function usePin(drawer: Drawer) {
    const [isOn, setOn] = useState(() => isPinned(drawer));
    const toggle = () => {
        setPinned(drawer, !isOn);
        setOn(!isOn);
    };
    return [isOn, toggle] as const;
}

/** The inner edge of a drawer. */
export function DrawerHandle({ label, ...handle }: { label: string } & Pick<ComponentProps<'div'>, 'onPointerDown' | 'onKeyDown' | 'onDoubleClick'>) {
    return <div className="drawer-handle" role="separator" aria-orientation="vertical" aria-label={label} title={t.overview.dragToChangeTheWidth} tabIndex={0} {...handle} />;
}

interface DrawerToolsProps {
    side: Side;
    isPinned: boolean;
    onSide: () => void;
    onPin: () => void;
    /** Stands before the two. */
    extra?: Omit<Toggle<string>, 'key'> & { onToggle: () => void };
}

/** Left or right, on top or fixed beside. */
export function DrawerTools({ side, isPinned: isOn, onSide, onPin, extra }: DrawerToolsProps) {
    const isRight = side === 'right';
    const run: Record<string, (() => void) | undefined> = { extra: extra?.onToggle, side: onSide, pin: onPin };
    return (
        <Toggles
            options={[
                ...(extra ? [{ ...extra, key: 'extra' }] : []),
                { key: 'side', label: t.overview.onTheRight, icon: 'sideRight', isIconOnly: true, isOn: isRight, title: isRight ? t.overview.thenOnTheLeft : t.overview.thenOnTheRight },
                { key: 'pin', label: isOn ? t.overview.unpin : t.overview.pin, icon: 'pin', isIconOnly: true, isOn, title: isOn ? t.overview.thenLiesOnTop : t.overview.fixedBesideInstead },
            ]}
            onToggle={(key) => run[key]?.()}
        />
    );
}
