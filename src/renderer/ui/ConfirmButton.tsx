import { useEffect, useState } from 'react';
import { Button } from './Button.tsx';
import { IconButton } from './IconButton.tsx';
import type { IconName } from './Icon.tsx';
import { t } from '../../texts/index.ts';

/** Asks once in the same place, after three seconds the question is gone again. `question` replaces “Really?” if there is more to know. */
export function ConfirmButton({ label, question, icon, isBusy = false, isIconOnly = false, onConfirm }: { label: string; question?: string; icon?: IconName; isBusy?: boolean; isIconOnly?: boolean; onConfirm: () => void }) {
    const [isSure, setSure] = useState(false);
    useEffect(() => {
        if (!isSure) return;
        const timer = setTimeout(() => setSure(false), 3000);
        return () => clearTimeout(timer);
    }, [isSure]);
    const press = () => {
        if (isSure) onConfirm();
        setSure(!isSure);
    };
    if (isIconOnly && icon && !isSure) return <IconButton icon={icon} label={label} disabled={isBusy} onClick={press} />;
    return (
        <Button icon={icon} variant="more" disabled={isBusy} onClick={press}>
            {isBusy ? t.lib.oneMoment : isSure ? (question ?? t.lib.really) : label}
        </Button>
    );
}
