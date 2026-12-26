import type { PreviewUse } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

export function PreviewUseLine({ use: { terminalId, isActing, marks, scheme } }: { use: PreviewUse }) {
    return (
        <div className="preview-use" role="status">
            {isActing && <span>{t.panels.claudeIsUsingThePreview}</span>}
            {marks > 0 && (
                <Button className="panel-button" title={t.panels.removeClaudesMarks} onClick={() => void attempt(() => api.request('clearPreviewMarks', terminalId))}>
                    {t.panels.marks(marks)} ×
                </Button>
            )}
            {scheme !== 'system' && (
                <Button className="panel-button" title={t.panels.changedByClaudeBack} onClick={() => void attempt(() => api.request('resetPreviewScheme', terminalId))}>
                    {scheme === 'dark' ? t.panels.dark : t.panels.light} ×
                </Button>
            )}
        </div>
    );
}
