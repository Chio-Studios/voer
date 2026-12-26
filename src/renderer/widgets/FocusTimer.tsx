import { useEffect } from 'react';
import { attempt } from '../lib/actions.ts';
import type { WidgetEntry } from '../../shared/widgets.ts';
import { api } from '../lib/api.ts';
import { count } from '../lib/format.ts';
import { sounds } from '../lib/sound.ts';
import { getState, notice, useStore } from '../lib/store.ts';
import { music } from '../music/MusicPlayer.ts';
import { useNow } from './Clock.tsx';
import { numberOf, textOf, useEntry } from './entry.ts';
import { advance, freshTimer, getTimer, isFocusing, lengthOf, remaining, setTimer, useTimer, type TimerPlan } from './focus-timer.ts';
import { titleOf } from './kinds.ts';
import { Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const planOf = ({ config }: WidgetEntry): TimerPlan => ({ focus: numberOf(config, 'focus', 25), pause: numberOf(config, 'pause', 5) });
const face = (ms: number) => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;

/** The timer only turns off music that it turned on itself. */
let ownStation = '';

function playFor(entry: WidgetEntry): void {
    const url = textOf(entry.config, 'station');
    const station = getState().data.settings.stations.find((known) => known.url === url);
    if (!station || music.state.isPlaying) return;
    ownStation = url;
    music.playStation(station);
}

function quiet(): void {
    if (ownStation && music.state.source === 'radio' && music.state.station === ownStation && music.state.isPlaying) music.toggle();
    ownStation = '';
}

/** Keeps counting and speaks up even if the widget is not visible. */
export function TimerClock() {
    const entry = useStore((state) => state.data.settings.widgets.find((widget) => widget.kind === 'timer'));
    const timer = useTimer();
    const now = useNow(1000);
    useEffect(() => {
        if (!entry || !timer) return;
        const next = advance(timer, planOf(entry), Date.now());
        if (next === timer) return;
        setTimer(next);
        sounds.playSoundCheck();
        const text = next.phase === 'pause' ? t.widgets.doneMinutesBreak(planOf(entry).pause) : t.widgets.theBreakIsOver;
        notice(text);
        // As long as the macOS focus is on, the notification would stay silent.
        void api.request('focusTime', false).catch(() => undefined).then(() => api.request('notifyUser', t.widgets.focusTimer, text));
        if (next.phase === 'pause') quiet();
    }, [entry, timer, now]);
    const isFocusTime = entry?.config.macFocus === true && isFocusing(timer, now);
    const isLoaded = useStore((state) => state.data.home !== '');
    // Before the first state the widget is still missing, which would look like a cancellation.
    useEffect(() => {
        if (isLoaded) void attempt(() => api.request('focusTime', isFocusTime));
    }, [isLoaded, isFocusTime]);
    if (!entry || !timer?.endsAt) return null;
    return (
        <span className="timer-line" data-phase={timer.phase} title={t.widgets.focusTimer}>
            {timer.phase === 'focus' ? t.widgets.focus : t.widgets.break} {face(remaining(timer, now))}
        </span>
    );
}

export function FocusTimer() {
    const entry = useEntry();
    const plan = planOf(entry);
    const saved = useTimer();
    const now = useNow(1000);
    const timer = saved ?? freshTimer(plan, now);
    const isRunning = timer.endsAt > 0;
    // Before the first start changed minutes apply at once.
    const isUntouched = !isRunning && timer.phase === 'focus' && timer.left % 60_000 === 0;
    const left = isUntouched ? lengthOf(plan, 'focus') : remaining(timer, now);
    const total = lengthOf(plan, timer.phase);
    const start = () => {
        setTimer({ ...timer, endsAt: Date.now() + left });
        if (timer.phase === 'focus') playFor(entry);
    };
    const pause = () => {
        setTimer({ ...timer, endsAt: 0, left: remaining(timer, Date.now()) });
        quiet();
    };
    const reset = () => {
        quiet();
        setTimer({ ...freshTimer(plan, Date.now()), rounds: getTimer()?.rounds ?? 0 });
    };
    const rounds = timer.day === new Date(now).toLocaleDateString('sv') ? timer.rounds : 0;
    return (
        <Widget title={titleOf(entry)} fact={face(left)} tools={<em>{t.widgets.today} {count(rounds, t.widgets.round, t.widgets.rounds)}</em>}>
            <div className="big-show timer" data-phase={timer.phase}>
                <svg viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="45" />
                    <circle className="left" cx="50" cy="50" r="45" pathLength="1" strokeDasharray={`${Math.min(1, left / total)} 1`} />
                </svg>
                <strong className="big-text">{face(left)}</strong>
                <span>{timer.phase === 'focus' ? t.widgets.focus : t.widgets.break}</span>
                <div className="actions">
                    <Button icon={isRunning ? 'pause' : 'play'} variant="primary" onClick={isRunning ? pause : start}>
                        {isRunning ? t.widgets.pause : t.widgets.start2}
                    </Button>
                    <Button icon="reload" onClick={reset}>
                        {t.widgets.reset}
                    </Button>
                </div>
            </div>
        </Widget>
    );
}
