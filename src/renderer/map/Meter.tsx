import { sounds } from '../lib/sound.ts';

const MARKS = 46;

/** Slider made of fine strokes, below it lies a normal input for mouse and keyboard. */
export function Meter({ label, text, value, min, max, step, isOff = false, isSilent = false, onChange }: { label: string; text: string; value: number; min: number; max: number; step: number; isOff?: boolean; isSilent?: boolean; onChange: (value: number) => void }) {
    const share = Math.min(1, Math.max(0, (value - min) / (max - min)));
    return (
        <label className="meter" data-off={isOff || undefined}>
            <span>
                {label}
                <b>{text}</b>
            </span>
            <span className="meter-bar">
                {Array.from({ length: MARKS }, (_, mark) => (
                    <i key={mark} data-on={mark / (MARKS - 1) <= share || undefined} />
                ))}
                <input type="range" disabled={isOff} aria-label={label} min={min} max={max} step={step} value={value} onChange={(event) => {
                    if (!isSilent) sounds.playUiTick();
                    onChange(Number(event.target.value));
                }} />
            </span>
        </label>
    );
}
