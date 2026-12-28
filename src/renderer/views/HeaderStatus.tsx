import { useEffect } from 'react';
import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { MusicMenu } from '../music/MusicMenu.tsx';
import { DevicesHints } from '../settings/DevicesHint.tsx';
import { openSettings } from '../settings/open.ts';
import { rememberLoad } from '../system/history.ts';
import { SystemMenu } from '../system/SystemMenu.tsx';
import { TimerClock } from '../widgets/FocusTimer.tsx';
import { Clock } from './Clock.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** Music, computer and clock as the last group of the top bar, so that no space is lost at the bottom. */
export function HeaderStatus() {
    const system = useStore((state) => state.data.system);
    // The history should also grow while the widget is not visible.
    useEffect(() => void (system && rememberLoad(system)), [system]);
    const problems = useStore((state) => state.data.problems.length);
    return (
        <div className="bar-set header-status">
            {problems > 0 && (
                <Button className="problem-line" onClick={() => openSettings('health')}>
                    {count(problems, t.panels.problem, t.panels.problems)}
                </Button>
            )}
            <DevicesHints />
            <TimerClock />
            <MusicMenu />
            {system && <SystemMenu system={system} />}
            <Clock />
        </div>
    );
}
