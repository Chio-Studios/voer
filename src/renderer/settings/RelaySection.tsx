import { builtInRelay } from '../../shared/relay.ts';
import type { Settings } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { LongTextField, Switch } from '../ui/Field.tsx';
import { t } from '../../texts/index.ts';

const save = (patch: Partial<Settings>) => void attempt(() => api.request('saveSettings', patch));

export function RelaySection() {
    const { relayText, relayAuto } = useStore((state) => state.data.settings);
    return (
        <>
            <p className="lead">{t.settings.handoffIsAtTheBottom}</p>
            <Switch title={t.settings.withoutAsking} note={t.settings.clearsAndCarries} isOn={relayAuto} onChange={(isOn) => save({ relayAuto: isOn })} />
            <LongTextField key={relayText} title={t.settings.instructionsForClaude} note={t.settings.theAppItselfAdds} value={relayText || builtInRelay()} onSave={(text) => save({ relayText: text.trim() === builtInRelay() ? '' : text })} />
            {relayText && (
                <Button icon="reload" onClick={() => save({ relayText: '' })}>
                    {t.settings.restoreBuiltInText}
                </Button>
            )}
        </>
    );
}
