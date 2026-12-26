import { PreviewPanel } from '../panels/PreviewPanel.tsx';
import type { OpenTerminal } from '../../shared/types.ts';
import { useWorkspace } from '../workspace/useWorkspace.ts';

const NO_PORTS: number[] = [];

export function MasterPreview({ terminal, onClose }: { terminal: OpenTerminal; onClose: () => void }) {
    const { repos, home, sessionId, pages, send } = useWorkspace({ kind: 'terminal', id: terminal.id });
    return (
        <div className="master-preview">
            <PreviewPanel terminalId={terminal.id} repos={repos} home={home} sessionId={sessionId} ports={NO_PORTS} pages={pages} onClose={onClose} {...send} />
        </div>
    );
}
