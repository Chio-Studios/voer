import { useEffect, useState } from 'react';
import type { DayPlan } from '../../shared/day.ts';
import { api, errorText } from '../lib/api.ts';
import { dayText } from '../lib/format.ts';
import { Markdown } from '../lib/markdown.tsx';
import { openUrl } from '../lib/tasks.ts';
import { Part } from '../overview/Part.tsx';
import { Quiet } from '../widgets/Widget.tsx';
import { t } from '../../texts/index.ts';

/** The section “Tomorrow” from the last review, on the next day it is the plan for today. */
export function PlanPart() {
    const [plan, setPlan] = useState<DayPlan | null>(null);
    const [error, setError] = useState('');
    useEffect(() => {
        void api.request('dayPlan').then(setPlan, (reason: unknown) => setError(errorText(reason)));
    }, []);
    if (error) return <Part title={t.overview.planForToday} className="day-plan"><Quiet>{error}</Quiet></Part>;
    if (!plan) return null;
    return (
        <Part title={plan.isForToday ? t.overview.planForToday : t.overview.planForTomorrow} fact={t.overview.fromTheReviewOf(dayText(plan.from))} className="day-plan">
            <Markdown source={plan.text} onLink={openUrl} />
        </Part>
    );
}
