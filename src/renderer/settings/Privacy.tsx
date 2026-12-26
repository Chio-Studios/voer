import type { Settings } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Switch } from '../ui/Field.tsx';
import { GOES_OUT, STAYS_HERE, type PrivacyFact } from './privacy-facts.ts';
import { t } from '../../texts/index.ts';

const save = (patch: Partial<Settings>) => void attempt(() => api.request('saveSettings', patch));

function Facts({ title, facts }: { title: string; facts: PrivacyFact[] }) {
    return (
        <section className="facts">
            <h4>{title}</h4>
            <dl>
                {facts.map((fact) => (
                    <div key={fact.title}>
                        <dt>{fact.title}</dt>
                        <dd>{fact.text}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

export function RemoteSwitch() {
    const isOn = useStore((state) => state.data.settings.masterRemote);
    return <Switch title={t.settings.remoteControl} note={t.settings.makesTheMasterReachableThrough} isOn={isOn} onChange={(masterRemote) => save({ masterRemote })} />;
}

export function AutostartSwitch() {
    const isOn = useStore((state) => state.data.settings.masterAutostart);
    return <Switch title={t.settings.startTheMaster} note={t.settings.aClaudeSessionThenRuns} isOn={isOn} onChange={(masterAutostart) => save({ masterAutostart })} />;
}

export function PrivacyFacts() {
    return (
        <>
            <Facts title={t.settings.staysOnThisMac} facts={STAYS_HERE} />
            <Facts title={t.settings.goesOnline} facts={GOES_OUT} />
        </>
    );
}

export function Privacy() {
    return (
        <>
            <PrivacyFacts />
            <RemoteSwitch />
        </>
    );
}
