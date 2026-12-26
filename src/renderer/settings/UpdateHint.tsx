import { useUpdate } from '../lib/useLive.ts';
import { Button } from '../ui/Button.tsx';
import { openSettings } from './open.ts';
import { t } from '../../texts/index.ts';

/** In the top bar as long as there is something to do or to know about a new version. */
export function UpdateHint() {
    const update = useUpdate();
    if (!update) return null;
    const { phase, release, last } = update;
    const label = last ? (last.isDone ? t.settings.whatIsNew : t.settings.updateFailed) : phase === 'waiting' ? t.settings.waitsForSessions : phase === 'downloading' ? t.settings.percent(Math.round(update.progress * 100)) : release || phase === 'built' ? t.settings.newVersion : '';
    if (!label) return null;
    return (
        <div className="bar-set">
            <Button icon="download" title={release ? t.settings.versionIsThere(release.version) : label} onClick={() => openSettings('version')}>
                {label}
            </Button>
        </div>
    );
}
