import { useUpdate } from '../lib/useLive.ts';
import { Button } from '../ui/Button.tsx';
import { updateLabel } from './update-label.ts';
import { openSettings } from './open.ts';
import { t } from '../../texts/index.ts';

/** In the top bar as long as there is something to do or to know about a new version. A click only shows it, nothing starts from here. */
export function UpdateHint() {
    const update = useUpdate();
    if (!update) return null;
    const { release } = update;
    const label = updateLabel(update);
    if (!label) return null;
    return (
        <div className="bar-set">
            <Button icon="download" title={release ? t.settings.versionIsThere(release.version) : label} onClick={() => openSettings('version')}>
                {label}
            </Button>
        </div>
    );
}
