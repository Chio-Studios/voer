import { lastPart } from '../../shared/paths.ts';
import { useEffect, useState } from 'react';
import { attempt, showView } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { docTarget } from '../lib/doc-link.ts';
import { useEditorName } from '../lib/editor.ts';
import { shortPath } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { Markdown } from '../lib/markdown.tsx';
import { notice, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { BackButton } from '../panels/BackButton.tsx';
import { Empty, Panel } from '../panels/Panel.tsx';
import { ViewTools } from '../panels/ViewTools.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** A Markdown file from a project to read. Its id is its path. */
export function DocView({ path, isBeside = false }: { path: string; isBeside?: boolean }) {
    const editor = useEditorName();
    const home = useStore((state) => state.data.home);
    const [content, setContent] = useState<string>();
    const [error, setError] = useState('');
    const name = lastPart(path);

    useEffect(() => {
        let isCurrent = true;
        api.request('doc', path).then(
            (text) => isCurrent && setContent(text),
            (reason) => isCurrent && setError(errorText(reason)),
        );
        return () => {
            isCurrent = false;
        };
    }, [path]);

    const follow = (target: string) => {
        if (/^https?:/.test(target)) return openUrl(target);
        if (/\.md(#|$)/i.test(target)) return showView({ kind: 'doc', id: docTarget(path, target) });
        notice(t.panels.cantBeOpenedHere(target));
    };

    return (
        <div className="view doc-view">
            <Panel
                title={name}
                heading={
                    <>
                        <BackButton isBeside={isBeside} />
                        <h2>{name}</h2>
                    </>
                }
                fact={shortPath(path, home)}
                tools={
                    <>
                        <Button icon="edit" onClick={() => void attempt(() => api.request('openInEditor', path))}>{editor}</Button>
                        <ViewTools isBeside={isBeside} />
                    </>
                }
            >
                <div className="scroll reading">
                    {error && <Empty>{error}</Empty>}
                    {content === undefined && !error && <Loading rows={6} />}
                    {content !== undefined && <Markdown source={content} onLink={follow} />}
                </div>
            </Panel>
        </div>
    );
}
