import { TESTED, versionFit } from '../../shared/claude-version.ts';
import type { Problem } from '../../shared/problems.ts';
import { attempt, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { clock, when } from '../lib/format.ts';
import { notice, setState, useStore } from '../lib/store.ts';
import { openSettings } from './open.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

function ProblemFixes({ problem }: { problem: Problem }) {
    const { id, fix } = problem;
    if (!fix) return null;
    if (fix.kind === 'setup')
        return (
            <Button variant="primary" onClick={() => openSettings('setup')}>
                {fix.label}
            </Button>
        );
    if (fix.kind === 'retry')
        return (
            <Button variant="primary" onClick={() => void attempt(() => api.request('refreshGitHub'))}>
                {fix.label}
            </Button>
        );
    if (fix.kind === 'trust') return <ConfirmButton icon="check" label={fix.label} onConfirm={() => void attempt(() => api.request('trustRepo', fix.key))} />;
    const run = async () => {
        const terminal = await attempt(() => api.request('fixProblem', id));
        if (!terminal) return;
        setState({ overlay: null });
        showView({ kind: 'terminal', id: terminal.id });
    };
    return (
        <>
            <Button variant="primary" title={fix.command} onClick={() => void run()}>
                {fix.label}
            </Button>
            <Button icon="copy" onClick={() => void navigator.clipboard.writeText(fix.command).then(() => notice(t.settings.commandCopied))}>
                {t.settings.copyCommand}
            </Button>
        </>
    );
}

export function ProblemList() {
    const { problems, claudeVersion, github, buildsAt } = useStore((state) => state.data);
    return (
        <div className="problems">
            {problems.length === 0 && (
                <p className="problems-fine">
                    <i className="dot" /> {t.settings.everythingIsRunning}
                </p>
            )}
            <ul>
                {problems.map((problem) => (
                    <li key={problem.id}>
                        <b>{problem.title}</b>
                        <small>{t.settings.since} {when(problem.since)}</small>
                        <p>{problem.text}</p>
                        <div className="chips">
                            <ProblemFixes problem={problem} />
                        </div>
                        {problem.detail && (
                            <details open={problem.fix?.kind === 'trust'}>
                                <summary>{t.settings.originalMessage}</summary>
                                <pre>{problem.detail}</pre>
                            </details>
                        )}
                    </li>
                ))}
            </ul>
            {claudeVersion && <p className="problems-times">{versionFit(claudeVersion) === 'ok' ? t.settings.claudeTested(claudeVersion) : t.settings.claudeNewer(claudeVersion, TESTED.newest)}</p>}
            <p className="problems-times">{[github.updatedAt > 0 && `GitHub ${clock(github.updatedAt)}`, buildsAt > 0 && t.settings.builds(clock(buildsAt))].filter(Boolean).join(', ') || t.settings.nothingLoadedYet}</p>
        </div>
    );
}
