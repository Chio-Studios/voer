import { useId, useState, type ReactNode } from 'react';

/** A row: what it is about on the left, the control on the right. */
/** `isWide` puts the control below the title, for everything that needs the whole width. */
export function Field({ title, note, isWide = false, children }: { title: string; note?: ReactNode; isWide?: boolean; children?: ReactNode }) {
    return (
        <div className={isWide ? 'field field-wide' : 'field'}>
            <div>
                <b>{title}</b>
                {note && <p>{note}</p>}
            </div>
            {children && <div className="field-control">{children}</div>}
        </div>
    );
}

/** `children` stand before the switch, for example a button to try it. */
export function Switch({ title, note, isOn, onChange, children }: { title: string; note?: ReactNode; isOn: boolean; onChange: (isOn: boolean) => void; children?: ReactNode }) {
    const id = useId();
    return (
        <div className="field">
            <label htmlFor={id}>
                <b>{title}</b>
                {note && <p>{note}</p>}
            </label>
            <div className="field-control">
                {children}
                <input id={id} type="checkbox" role="switch" className="switch" checked={isOn} onChange={(event) => onChange(event.target.checked)} />
            </div>
        </div>
    );
}

/** Saves on leaving and with Enter, not with every letter. */
export function TextField({ title, note, value, placeholder, onSave }: { title: string; note?: ReactNode; value: string; placeholder?: string; onSave: (value: string) => void }) {
    const id = useId();
    const [text, setText] = useState(value);
    const save = () => text !== value && onSave(text);
    return (
        <div className="field field-wide">
            <label htmlFor={id}>
                <b>{title}</b>
                {note && <p>{note}</p>}
            </label>
            <input id={id} value={text} placeholder={placeholder} spellCheck={false} onChange={(event) => setText(event.target.value)} onBlur={save} onKeyDown={(event) => event.key === 'Enter' && save()} />
        </div>
    );
}

/** Several lines, saved on leaving. */
export function LongTextField({ title, note, value, rows = 12, onSave }: { title: string; note?: ReactNode; value: string; rows?: number; onSave: (value: string) => void }) {
    const id = useId();
    const [text, setText] = useState(value);
    return (
        <div className="field field-wide">
            <label htmlFor={id}>
                <b>{title}</b>
                {note && <p>{note}</p>}
            </label>
            <textarea id={id} rows={rows} value={text} onChange={(event) => setText(event.target.value)} onBlur={() => text !== value && onSave(text)} />
        </div>
    );
}
