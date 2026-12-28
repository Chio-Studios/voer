import type { MouseEvent, ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import type { IconName } from '../ui/Icon.tsx';
import { tint } from './parts.tsx';

interface ListRowProps {
    id: string;
    icon: IconName;
    color: string;
    title: string;
    hint?: string;
    /** Stands behind the title: label, reason, age. */
    facts?: ReactNode;
    /** Only visible with the mouse or the keyboard on the row. */
    actions?: ReactNode;
    /** Whether it has details that open. */
    hasDetails?: boolean;
    isSelected?: boolean;
    isDone?: boolean;
    onPress: (event: MouseEvent<HTMLElement>) => void;
    onMenu: (event: MouseEvent<HTMLElement>) => void;
}

/** One line of a list in the drawer. */
export function ListRow({ id, icon, color, title, hint, facts, actions, hasDetails = false, isSelected = false, isDone = false, onPress, onMenu }: ListRowProps) {
    return (
        <li
            className="gh-row"
            data-selected={isSelected || undefined}
            data-done={isDone || undefined}
            style={tint(color)}
            onContextMenu={(event) => {
                event.preventDefault();
                onMenu(event);
            }}
        >
            <Button icon={icon} className="gh-row-main" data-row={id} data-task={hasDetails ? '' : undefined} aria-expanded={hasDetails ? isSelected : undefined} aria-haspopup={hasDetails ? undefined : 'menu'} title={hint} onClick={onPress}>
                <span className="gh-row-title">{title}</span>
                {facts}
            </Button>
            {actions && <span className="gh-row-actions">{actions}</span>}
        </li>
    );
}
