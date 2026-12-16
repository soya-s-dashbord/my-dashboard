export * from './supabase/functions/_shared/model.js';
import { japan, record } from './supabase/functions/_shared/model.js';

export function taskFromWish(wish) {
    if (wish?.type !== 'wish') throw Error('やりたいことが見つかりません。');
    const { id, created, updated, title, body, cat } = wish;
    return { ...record('task'), id, created, updated, title, body, cat };
}

// Both local and Google events already use Japan wall time, to the minute.
export function agendaStates(events, clock = japan()) {
    const minutes = value => Date.parse(value + ':00+09:00') / 60000;
    const current = minutes(clock);
    const next = events.filter(e => !e.allDay && e.start > clock)
        .reduce((first, e) => !first || e.start < first ? e.start : first, '');
    return events.map(e => {
        if (e.allDay) return { kind: 'all-day' };
        const start = minutes(e.start), end = minutes(e.end);
        if (end <= current) return { kind: 'ended' };
        if (start <= current) return { kind: 'ongoing', left: end - current,
            progress: 100 * (current - start) / (end - start) };
        if (e.start === next) return { kind: 'next', left: start - current };
        return { kind: 'later' };
    });
}
