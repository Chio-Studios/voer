import { useEffect } from 'react';
import type { View } from '../../shared/types.ts';
import { useStore } from '../lib/store.ts';
import { viewName } from '../lib/view-name.ts';
import { useWorkspace } from './useWorkspace.ts';

/** Names the window after what is open in it, so that it can be found in the Dock and Mission Control. */
export function useWindowTitle(own: string, view: View | null): string {
    const { session, terminal } = useWorkspace(view);
    const place = useStore(({ data }) => (view ? viewName(view, data) : ''));
    const name = session?.title ?? terminal?.title ?? place;
    useEffect(() => {
        document.title = name ? `${own}: ${name}` : own;
    }, [own, name]);
    return name;
}
