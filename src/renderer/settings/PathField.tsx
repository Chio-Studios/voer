import type { ComponentProps } from 'react';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { TextField } from '../ui/Field.tsx';

/** For every path in the settings: type it, or pick the folder with the dialog of the system. */
export function PathField(props: Omit<ComponentProps<typeof TextField>, 'onChoose'>) {
    return <TextField {...props} onChoose={async (current) => (await attempt(() => api.request('chooseFolder', current))) ?? undefined} />;
}
