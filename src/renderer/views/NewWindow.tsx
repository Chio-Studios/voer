import { useMemo, useState } from 'react';
import type { OpenTerminal, Project } from '../../shared/types.ts';
import { showView, start, startBeside, startRemote } from '../lib/actions.ts';
import { useDevices } from '../lib/useLive.ts';
import { api } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Picker, type PickerItem } from './Picker.tsx';
import { Button } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

export function NewWindow() {
    const { projects, sessions, terminals, home, settings } = useStore((state) => state.data);
    const devices = useDevices()?.devices;
    const [kind, setKind] = useState<OpenTerminal['kind']>('claude');
    const items = useMemo((): PickerItem[] => {
        const recent = new Map<string, number>();
        for (const session of sessions) for (const repo of session.repos) recent.set(repo, Math.max(recent.get(repo) ?? 0, session.updatedAt));
        const { workspace } = settings;
        const first: PickerItem = { key: 'workspace', group: t.panels.startFolder, title: t.panels.withoutAFixedProject, note: shortPath(workspace, home), search: t.panels.workspaceWithoutAFixedProject(workspace), choose: () => void start(kind) };
        const others = projects.filter((project) => project.path !== workspace);
        const openIn = (path: string) => {
            const terminal = kind === 'claude' ? terminals.find((entry) => entry.kind === 'claude' && entry.role !== 'master' && (entry.project ?? entry.cwd) === path) : undefined;
            return terminal && { terminal, title: sessions.find((session) => session.id === terminal.sessionId)?.title ?? terminal.title };
        };
        const itemsFor = ({ path, name }: Project): PickerItem[] => {
            const base = { group: t.panels.projects, search: `${name} ${path}` };
            const fresh = { ...base, key: path, title: name, note: shortPath(path, home), choose: () => void start(kind, path) };
            const open = openIn(path);
            if (!open) return [fresh];
            return [
                { ...base, key: t.panels.open3(path), title: name, note: t.panels.opens(open.title), choose: () => showView({ kind: 'terminal', id: open.terminal.id }) },
                { ...base, key: t.panels.beside2(path), title: t.panels.ownWorktree(name), note: t.panels.newSessionWithItsOwn, choose: () => void startBeside(path) },
                { ...fresh, title: t.panels.secondSession(name), note: t.panels.worksInTheSameFolder },
            ];
        };
        const elsewhere = (devices ?? []).filter((device) => device.state === 'connected' && (device.facts?.mayWork || device.facts?.mayOperate)).flatMap((device) => (device.facts?.projects ?? []).map((project): PickerItem => ({ key: `${device.id}/${project.path}`, group: t.devices.newOn(device.name), title: project.name, note: project.path, search: `${project.name} ${project.path} ${device.name}`, choose: () => void startRemote(device.id, project.path) })));
        return [first, ...others.sort((a, b) => (recent.get(b.path) ?? 0) - (recent.get(a.path) ?? 0)).flatMap(itemsFor), ...(kind === 'claude' ? elsewhere : [])];
    }, [projects, sessions, terminals, home, settings, kind, devices]);
    const other = async () => {
        const folder = await api.request('chooseFolder');
        if (folder) await start('shell', folder);
    };
    return (
        <Picker
            label={t.panels.newWindow}
            placeholder={kind === 'claude' ? t.panels.whichProjectShouldClaudeWork : t.panels.inWhichFolderShould}
            items={items}
            footer={
                <footer>
                    <Choice
                        value={kind}
                        options={[
                            ['claude', t.panels.claudeCode],
                            ['shell', t.panels.terminal],
                        ]}
                        onChange={setKind}
                    />
                    {kind === 'shell' && (
                        <Button icon="folder" onClick={() => void other()}>
                            {t.panels.otherFolder}
                        </Button>
                    )}
                </footer>
            }
        />
    );
}
