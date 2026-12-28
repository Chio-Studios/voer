import type { WithheldFile } from '../../shared/shares.ts';
import { t } from '../../texts/index.ts';

const SHOWN = 30;

/** What does not go along, with the reason. Another device does not tell the names of what is private there. */
export function WithheldList({ files }: { files: WithheldFile[] }) {
    if (files.length === 0) return null;
    const named = files.filter(({ path }) => path !== '');
    const unnamed = Map.groupBy(files.filter(({ path }) => path === ''), ({ reason }) => reason);
    return (
        <details className="withheld">
            <summary>{t.shares.held(files.length)}</summary>
            <ul>
                {[...unnamed].map(([reason, entries]) => (
                    <li key={reason}>
                        {t.shares.fileCount(entries.length)} <small>{t.shares.reasons[reason]}</small>
                    </li>
                ))}
                {named.slice(0, SHOWN).map(({ path, reason }) => (
                    <li key={path}>
                        <code>{path}</code> <small>{t.shares.reasons[reason]}</small>
                    </li>
                ))}
                {named.length > SHOWN && <li>{t.shares.more(named.length - SHOWN)}</li>}
            </ul>
        </details>
    );
}
