import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PushProject, PushRule } from '../../shared/push.ts';
import { attempt } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { getState } from '../lib/store.ts';
import { canPush, firstChoice, keyOf } from './plan.ts';
import { t } from '../../texts/index.ts';

const AT_ONCE = 3;

/** `waiting` and `running` only while pushing; otherwise the result, empty means saved. */
export type PushProgress = { state: 'waiting' | 'running' } | { state: 'done'; error: string };

export function usePush(only: string) {
    const [plan, setPlan] = useState<PushProject[]>();
    const [chosen, setChosen] = useState<Set<string>>(new Set());
    const [progress, setProgress] = useState<Map<string, PushProgress>>(new Map());
    const [isBusy, setBusy] = useState(false);

    const load = useCallback(async (isFirst: boolean) => {
        const next = await attempt(() => api.request('pushPlan'));
        if (!next) return setPlan((known) => known ?? []);
        setPlan(next);
        const easy = firstChoice(next);
        setChosen((known) => (isFirst ? easy : new Set([...known].filter((key) => next.some((project) => project.branches.some((branch) => keyOf(project.path, branch.name) === key && canPush(project, branch)))))));
    }, []);
    useEffect(() => void load(true), [load]);

    const shown = useMemo(() => (only ? plan?.filter((project) => project.path === only) : plan), [plan, only]);
    const picked = useMemo(
        () => (shown ?? []).flatMap((project) => {
            const branches = project.branches.filter((branch) => canPush(project, branch) && chosen.has(keyOf(project.path, branch.name)));
            return branches.length > 0 ? [{ project, branches }] : [];
        }),
        [shown, chosen],
    );

    const choose = (keys: string[], isOn: boolean) => setChosen((known) => new Set(isOn ? [...known, ...keys] : [...known].filter((key) => !keys.includes(key))));

    const push = async (isLiveAccepted: boolean) => {
        setBusy(true);
        const mark = (entries: [string, PushProgress][]) => setProgress((known) => new Map([...known, ...entries]));
        mark(picked.flatMap(({ project, branches }) => branches.map((branch): [string, PushProgress] => [keyOf(project.path, branch.name), { state: 'waiting' }])));
        const queue = [...picked];
        const work = async () => {
            for (let next = queue.shift(); next; next = queue.shift()) {
                const { project, branches } = next;
                const all = (value: (name: string) => PushProgress) => mark(branches.map((branch) => [keyOf(project.path, branch.name), value(branch.name)]));
                all(() => ({ state: 'running' }));
                try {
                    const results = await api.request('pushBranches', project.path, branches.map(({ name, head }) => ({ branch: name, head, isLiveAccepted })));
                    all((name) => ({ state: 'done', error: results.find((result) => result.branch === name)?.error ?? t.project.noAnswer }));
                } catch (error) {
                    all(() => ({ state: 'done', error: errorText(error) }));
                }
            }
        };
        await Promise.all(Array.from({ length: AT_ONCE }, work));
        setChosen(new Set());
        setBusy(false);
    };

    const setRule = async (key: string, rule: PushRule | undefined) => {
        const { [key]: _old, ...others } = getState().data.settings.pushRules;
        await attempt(() => api.request('saveSettings', { pushRules: rule ? { ...others, [key]: rule } : others }));
        await load(false);
    };

    return { shown, chosen, picked, progress, isBusy, choose, push, setRule };
}
