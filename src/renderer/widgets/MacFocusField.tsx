import { useEffect, useState } from 'react';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { Button } from '../ui/Button.tsx';
import { SwitchInput } from '../ui/SwitchInput.tsx';
import { t } from '../../texts/index.ts';

const LOOK_AGAIN = 3000;

/** The switch for the macOS focus, including the one step it needs. */
export function MacFocusField({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
    const [isReady, setReady] = useState<boolean>();
    useEffect(() => {
        if (!isOn || isReady) return;
        const look = () => void api.request('hasFocusShortcut').then(setReady, () => setReady(false));
        look();
        const timer = setInterval(look, LOOK_AGAIN);
        return () => clearInterval(timer);
    }, [isOn, isReady]);
    return (
        <div className="form-paths">
            <label className="form-switch">
                <SwitchInput isOn={isOn} onChange={onChange} />
                {label}
            </label>
            {isOn && isReady === false && (
                <>
                    <small>{t.widgets.macosOnlyLetsAShortcut}</small>
                    <Button icon="forward" variant="primary" onClick={() => void attempt(() => api.request('addFocusShortcut'))}>
                        {t.widgets.openShortcut}
                    </Button>
                </>
            )}
            {isOn && isReady && <small>{t.widgets.doNotDisturbGoes}</small>}
        </div>
    );
}
