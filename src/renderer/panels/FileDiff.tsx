import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { DiffFile, DiffScope } from '../../shared/types.ts';
import { isPicture, isSvg, type Unshown } from '../../shared/diff-image.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useElsewhere, useWorkSource } from '../lib/work-source.ts';
import { useEditorName } from '../lib/editor.ts';
import { highlight, splitAt, type Token } from '../lib/syntax.ts';
import { parsePatch, type DiffLine, type ReviewComment } from '../lib/diff.ts';
import { ImageDiff } from './ImageDiff.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const LARGE = 1500;
const GENERATED = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|Podfile\.lock|composer\.lock)$|\.(min\.js|map|snap)$/;
const STATUS = { get added() { return t.panels.new; }, get untracked() { return t.panels.new; }, modified: '', get deleted() { return t.panels.deleted; }, get renamed() { return t.panels.renamed; } };

interface FileDiffProps {
    repo: string;
    scope: DiffScope;
    sessionId?: string | undefined;
    file: DiffFile;
    isSeen: boolean;
    onSeen: () => void;
    comments: ReviewComment[];
    onComment: (comment: ReviewComment) => void;
    onRemove: (id: string) => void;
}

function usePatch({ repo, scope, sessionId, file }: Pick<FileDiffProps, 'repo' | 'scope' | 'sessionId' | 'file'>, isWanted: boolean): DiffLine[] | undefined {
    const [lines, setLines] = useState<DiffLine[]>();
    const source = useWorkSource();
    useEffect(() => {
        if (!isWanted || file.binary) return;
        let isCurrent = true;
        void attempt(() => source.patch(repo, scope, file.path, sessionId)).then((patch) => {
            if (isCurrent && patch !== undefined) setLines(parsePatch(patch));
        });
        return () => {
            isCurrent = false;
        };
        // After every comparison `file` is only a new object if something in the diff has changed.
    }, [source, repo, scope, sessionId, file, isWanted]);
    return lines;
}

function Code({ line, tokens }: { line: DiffLine; tokens: Token[] }) {
    return splitAt(tokens, line.mark ?? [0, 0]).map(({ kind, text, isChanged }, index) => {
        const className = kind === 'plain' ? undefined : `code-${kind}`;
        return isChanged ? (
            <mark key={index} className={className}>
                {text}
            </mark>
        ) : (
            <span key={index} className={className}>
                {text}
            </span>
        );
    });
}

function CommentForm({ onSubmit, onCancel }: { onSubmit: (text: string) => void; onCancel: () => void }) {
    const [text, setText] = useState('');
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (text.trim()) onSubmit(text.trim());
    };
    return (
        <form className="comment" onSubmit={submit}>
            <textarea autoFocus rows={2} value={text} aria-label={t.panels.comment2} placeholder={t.panels.commentForClaude} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => (event.key === 'Escape' ? onCancel() : event.key === 'Enter' && !event.shiftKey && submit(event))} />
            <Button icon="check" type="submit" variant="primary">
                {t.panels.keep}
            </Button>
        </form>
    );
}

export function FileDiff({ repo, scope, sessionId, file, isSeen, onSeen, comments, onComment, onRemove }: FileDiffProps) {
    const box = useRef<HTMLElement>(null);
    const isQuiet = file.added + file.removed > LARGE || GENERATED.test(file.path);
    const [isOpen, setOpen] = useState(!isQuiet);
    const [isNear, setNear] = useState(false);
    const [commenting, setCommenting] = useState<number>();
    // Something else under the name of a picture is shown like every other file.
    const [noPicture, setNoPicture] = useState<Unshown>();
    const hasPicture = isPicture(file.path) && !noPicture;
    const hasText = !file.binary && (noPicture !== undefined || !isPicture(file.path) || (isSvg(file.path) && file.status !== 'renamed'));
    const lines = usePatch({ repo, scope, sessionId, file }, isNear && isOpen && !isSeen && hasText);
    // The next version may be a picture again.
    useEffect(() => setNoPicture(undefined), [file.mark]);
    const tokens = useMemo(() => lines && highlight(lines, file.path), [lines, file.path]);
    useEffect(() => {
        if (!box.current) return;
        const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: '1200px 0px' });
        observer.observe(box.current);
        return () => observer.disconnect();
    }, []);
    const editor = useEditorName();
    const isHere = useElsewhere() === undefined;
    const isShown = isOpen && !isSeen;
    return (
        <article ref={box} className="file" data-path={file.path}>
            <header>
                <Button aria-expanded={isShown} onClick={() => (isSeen ? onSeen() : setOpen(!isOpen))}>
                    {file.path}
                </Button>
                {STATUS[file.status] && <em>{STATUS[file.status]}</em>}
                {isHere && (
                    <Button icon="edit" title={t.panels.openIn(editor)} onClick={() => void attempt(() => api.request('openInEditor', `${repo}/${file.path}`, lines?.find((line) => line.kind === 'add')?.newLine))}>
                        {t.panels.open}
                    </Button>
                )}
                <label>
                    <input type="checkbox" checked={isSeen} onChange={onSeen} /> {t.panels.viewed2}
                </label>
            </header>
            {isShown && hasPicture && <ImageDiff repo={repo} scope={scope} sessionId={sessionId} file={file} onNone={setNoPicture} />}
            {file.binary && !hasPicture && <p className="hint">{noPicture ? t.panels.noPicture[noPicture] : t.panels.notTextSo}</p>}
            {isShown && hasText && !lines && <p className="hint" style={{ height: Math.min((file.added + file.removed) * 19 + 40, 600) }} />}
            {isShown &&
                hasText &&
                lines?.map((line, index) => {
                    const number = line.newLine ?? line.oldLine ?? 0;
                    return (
                        <div key={index}>
                            <div className={`line ${line.kind}`} data-line={number} role={line.kind === 'hunk' ? undefined : 'button'} onClick={() => line.kind !== 'hunk' && !getSelection()?.toString() && setCommenting(index)}>
                                <i>{line.oldLine}</i>
                                <i>{line.newLine}</i>
                                <code>
                                    <Code line={line} tokens={tokens?.[index] ?? []} />
                                </code>
                            </div>
                            {comments
                                .filter((comment) => comment.id.endsWith(`:${index}`))
                                .map((comment) => (
                                    <div key={comment.id} className="comment">
                                        <span>{comment.text}</span>
                                        <Button icon="trash" onClick={() => onRemove(comment.id)}>
                                            {t.panels.remove}
                                        </Button>
                                    </div>
                                ))}
                            {commenting === index && (
                                <CommentForm
                                    onCancel={() => setCommenting(undefined)}
                                    onSubmit={(text) => {
                                        onComment({ id: `${file.path}:${Date.now()}:${index}`, path: file.path, line: number, code: line.text, text });
                                        setCommenting(undefined);
                                    }}
                                />
                            )}
                        </div>
                    );
                })}
        </article>
    );
}
