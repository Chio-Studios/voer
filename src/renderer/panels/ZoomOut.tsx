import { keys } from '../lib/keys.ts';
import { stepOut } from '../lib/actions.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** The visible way from a window back to its surroundings on the map. */
export function ZoomOut() {
    return (
        <Button icon="zoomOut" className="zoom-out" title={t.panels.zoomOutAlsoWithTwo} onClick={stepOut}>
            {t.panels.zoomOut} <kbd>{keys('⌘−')}</kbd>
        </Button>
    );
}
