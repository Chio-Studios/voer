import { useStore } from '../lib/store.ts';
import { Select } from '../ui/Select.tsx';
import { byAlphabet } from '../../shared/words.ts';

export function ProjectSelect({ label, value, empty, onChange }: { label: string; value: string; empty: string; onChange: (path: string) => void }) {
    const projects = useStore((state) => state.data.projects);
    const options = projects.map(({ path, name }) => ({ value: path, label: name })).sort((a, b) => byAlphabet(a.label, b.label));
    return (
        <Select aria-label={label} value={value} empty={empty} options={options} onChange={onChange} />
    );
}
