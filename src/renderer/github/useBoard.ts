import { useEffect, useState } from 'react';
import type { BoardColumn, BoardItem, BoardPlace } from '../../shared/github.ts';
import { attempt } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { notice } from '../lib/store.ts';
import { placedIn } from './groups.ts';
import { t } from '../../texts/index.ts';

/** A roadmap with its columns, and how to move something there. */
export function useBoard(id: string) {
    const [columns, setColumns] = useState<BoardColumn[]>();
    const [error, setError] = useState('');
    const [round, setRound] = useState(0);
    useEffect(() => {
        let isCurrent = true;
        api.request('board', id).then(
            (next) => isCurrent && setColumns(next),
            (reason) => isCurrent && setError(errorText(reason)),
        );
        return () => {
            isCurrent = false;
        };
    }, [id]);
    const move = async (item: BoardItem, to: BoardColumn) => {
        const isDone = await attempt(() => api.request('setBoardStatus', { board: id, item: item.id, option: to.option }).then(() => true));
        if (!isDone) return;
        setColumns((current) => current && placedIn(current, item.id, to.option));
        setRound((current) => current + 1);
        notice(t.project.isNowIn(item.title, to.name));
    };
    /** The details changed the status themselves, here it only has to be shown. */
    const follow = ({ board, item, option }: BoardPlace) => {
        if (board === id) setColumns((current) => current && placedIn(current, item, option));
    };
    return { columns, error, round, move, follow };
}
