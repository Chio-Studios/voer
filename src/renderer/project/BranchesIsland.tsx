import { useState } from 'react';
import type { ProjectBranch } from '../../shared/project.ts';
import { when } from '../lib/format.ts';
import { Island } from '../panels/Island.tsx';
import { Button } from '../ui/Button.tsx';
import { branchGroups, isUnsaved } from './facts.ts';
import { t } from '../../texts/index.ts';

const FEW = 4;
const TEXT: Record<ProjectBranch['state'], string> = { get local() { return t.project.onlyOnThisMac2; }, get ahead() { return t.project.notPushed2; }, get gone() { return t.project.deletedOnGithub2; }, get safe() { return t.project.saved2; } };

interface BranchToolsProps {
    hasOpen: boolean;
    isAll: boolean;
    canFold: boolean;
    onPush: () => void;
    onFold: () => void;
}

function BranchTools({ hasOpen, isAll, canFold, onPush, onFold }: BranchToolsProps) {
    return (
        <>
            {hasOpen && <Button icon="upload" onClick={onPush}>{t.project.saveToGithub}</Button>}
            {canFold && <Button icon={isAll ? 'up' : 'down'} onClick={onFold}>{isAll ? t.project.showFewer : t.project.showAll}</Button>}
        </>
    );
}

export function BranchesIsland({ branches, onPush }: { branches: ProjectBranch[]; onPush: () => void }) {
    const [isAll, setAll] = useState(false);
    const groups = branchGroups(branches);
    const open = branches.filter(isUnsaved);
    const shown = isAll ? branches : open.slice(0, FEW);
    const fact = [groups.local > 0 && t.project.onlyOnThisMac(groups.local), groups.ahead > 0 && t.project.notPushed(groups.ahead), groups.gone > 0 && t.project.deletedOnGithub(groups.gone), groups.safe > 0 && t.project.saved(groups.safe)].filter(Boolean).join(', ');
    return (
        <Island title={t.project.branches} fact={fact} tools={<BranchTools hasOpen={open.length > 0} isAll={isAll} canFold={branches.length > shown.length || isAll} onPush={onPush} onFold={() => setAll(!isAll)} />}>
            <ul className="island-rows">
                {shown.map((branch) => (
                    <li key={branch.name}>
                        <i className="dot" data-tone={isUnsaved(branch) ? 'open' : branch.state === 'safe' ? 'done' : undefined} />
                        <code>{branch.name}</code>
                        <small>
                            {branch.state === 'ahead' && branch.ahead > 0 ? `${branch.ahead} ` : ''}
                            {TEXT[branch.state]}, {when(branch.lastCommitAt)}
                        </small>
                    </li>
                ))}
            </ul>
            {!isAll && open.length === 0 && <p className="quiet">{t.project.everythingIsSaved}</p>}
        </Island>
    );
}
