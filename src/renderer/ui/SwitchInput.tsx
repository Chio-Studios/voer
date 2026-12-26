interface SwitchInputProps {
    id?: string;
    isOn: boolean;
    onChange: (isOn: boolean) => void;
}

export function SwitchInput({ id, isOn, onChange }: SwitchInputProps) {
    return <input id={id} type="checkbox" role="switch" className="switch" checked={isOn} onChange={(event) => onChange(event.target.checked)} />;
}
