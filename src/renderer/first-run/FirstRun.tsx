import { PRODUCT } from '../../shared/product.ts';
import { useState, type FunctionComponent } from 'react';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { AutostartSwitch, PrivacyFacts, RemoteSwitch } from '../settings/Privacy.tsx';
import { Checks, FolderFields, PersonFields } from '../settings/Setup.tsx';
import { LanguageField } from '../settings/LanguageField.tsx';
import { Notice } from '../views/Notice.tsx';
import { useAppearance } from '../workspace/useAppearance.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

interface Step {
    title: string;
    lead: string;
    content: FunctionComponent;
}

function PrivacyStep() {
    return (
        <>
            <LanguageField />
            <PrivacyFacts />
        </>
    );
}

function MasterStep() {
    return (
        <>
            <AutostartSwitch />
            <RemoteSwitch />
        </>
    );
}

const STEPS: Step[] = [
    { get title() { return t.settings.privacy; }, get lead() { return t.settings.theAppIsNotRunning; }, content: PrivacyStep },
    { get title() { return t.settings.folders; }, get lead() { return t.settings.whereYourProjectsAndNotes; }, content: FolderFields },
    { get title() { return t.settings.youAndYourEditor; }, get lead() { return t.settings.youCanLeaveBoth; }, content: PersonFields },
    { get title() { return t.settings.programs; }, get lead() { return t.settings.onlyClaudeCodeAndGit; }, content: Checks },
    { get title() { return t.settings.master; }, get lead() { return t.settings.theOneSessionWithout; }, content: MasterStep },
];

export function FirstRun() {
    const [index, setIndex] = useState(0);
    const [isStarting, setStarting] = useState(false);
    useAppearance();
    const step = STEPS[index];
    if (!step) return null;
    const isLast = index === STEPS.length - 1;
    const finish = async () => {
        setStarting(true);
        await attempt(() => api.request('finishSetup'));
        setStarting(false);
    };
    const Content = step.content;
    return (
        <main className="first-run">
            <div className="first-run-drag" />
            <section className="settings first-run-card" aria-label={t.settings.setup}>
                <nav aria-label={t.settings.steps}>
                    <h2>{t.settings.setUpProduct(PRODUCT)}</h2>
                    {STEPS.map(({ title }, place) => (
                        <Button key={title} aria-current={place === index || undefined} onClick={() => setIndex(place)}>
                            {title}
                        </Button>
                    ))}
                </nav>
                <div className="settings-content">
                    <header>
                        <h3>{step.title}</h3>
                    </header>
                    <div key={step.title} className="settings-page scroll">
                        <p className="lead">{step.lead}</p>
                        <Content />
                    </div>
                    <footer>
                        <small>{t.settings.youCanChangeAll}</small>
                        {index > 0 && (
                            <Button icon="back" onClick={() => setIndex(index - 1)}>
                                {t.settings.back}
                            </Button>
                        )}
                        <Button icon={isLast ? 'play' : 'forward'} variant="primary" disabled={isStarting} onClick={() => (isLast ? void finish() : setIndex(index + 1))}>
                            {isLast ? t.settings.startProduct(PRODUCT) : t.settings.next}
                        </Button>
                    </footer>
                </div>
            </section>
            <Notice />
        </main>
    );
}
