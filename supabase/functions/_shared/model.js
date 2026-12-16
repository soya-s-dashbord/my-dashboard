export const groups = { wish: 'やりたいこと', task: 'タスク', event: '予定', memo: 'メモ', shop: '買い物', inbox: 'インボックス' };
export const priorities = ['未設定', '高', '中', '低'];
export const cycles = ['なし', '毎日', '毎週', '毎月'];
export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
const tokyoFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function japan(date = new Date()) {
    return tokyoFormatter.format(date).replace(' ', 'T');
}
export const today = () => japan().slice(0, 10);
export const dayOf = d => new Date(d.slice(0, 10) + 'T12:00:00Z');
export const isoDay = d => d.toISOString().slice(0, 10);
export function shift(d, days) {
    const x = dayOf(d);
    x.setUTCDate(x.getUTCDate() + days);
    return isoDay(x);
}
export function month(d, n, anchor = 1) {
    const x = dayOf(d);
    x.setUTCDate(1);
    x.setUTCMonth(x.getUTCMonth() + n);
    const last = dayOf(isoDay(x));
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    x.setUTCDate(Math.min(anchor, last.getUTCDate()));
    return isoDay(x);
}
export const stamp = () => ({ id: uid(), created: now(), updated: now() });
export function putItem(s, r, expected, source = '', sourceVersion = '') {
    const index = s.items.findIndex(x => x.id === r.id);
    if ((s.items[index]?.updated || '') !== expected)
        throw Error('別の画面で更新されました。入力内容を控えてから開き直してください。');
    if (source) {
        const origin = s.items.find(x => x.id === source);
        if (origin?.type !== 'inbox' || origin.organized || origin.updated !== sourceVersion)
            throw Error('元の項目が更新されました。インボックスから開き直してください。');
        origin.organized = true;
        origin.updated = now();
    }
    if (index < 0)
        s.items.push(r);
    else
        s.items[index] = r;
}
export function removeCategory(s, id) {
    s.categories = s.categories.filter(c => c.id !== id);
    for (const r of s.items)
        if (r.cat === id) {
            r.cat = '';
            r.updated = now();
        }
}
export const fresh = () => ({ version: 1, categories: ['研究', '就活', '生活', '趣味', '買い物', '個人開発', 'その他'].map((name, i) => ({ ...stamp(), name, color: ['#9b99fa', '#79adf5', '#7dccae', '#e8a0c5', '#e7bd70', '#79c5d0', '#aab1c3'][i] })), items: [] });
export function bucket(t, d = today(), clock = japan()) {
    if (!t.due)
        return '期限なし';
    const date = t.due.slice(0, 10);
    if (date < d || (date === d && t.due.length > 10 && t.due < clock))
        return '期限切れ';
    if (date === d)
        return '今日';
    return date <= shift(d, 7) ? '近日中' : '以降';
}
export function occurs(e, d) {
    const end = !e.allDay && e.end.endsWith('T00:00') && e.end > e.start ? shift(e.end,-1) : e.end.slice(0,10);
    return e.start.slice(0, 10) <= d && end >= d;
}
export function toggleTask(s, t) {
    if (t.done) {
        t.done = '';
        return;
    }
    t.done = now();
    if (!t.due || !t.repeat || t.repeat === 'なし' || s.items.some(x => x.parent === t.id) || t.generated)
        return;
    const anchor = t.anchor || Number(t.due.slice(8, 10));
    const day = t.repeat === '毎月' ? month(t.due, 1, anchor) : shift(t.due, t.repeat === '毎週' ? 7 : 1);
    const child = { ...t, ...stamp(), due: day + t.due.slice(10), done: '', anchor, parent: t.id, generated: false };
    s.items.push(child);
    t.generated = true;
}
const str = v => typeof v === 'string';
const time = v => str(v) && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
export function validDate(v) {
    if (!str(v) || !/^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/.test(v))
        return false;
    const d = dayOf(v);
    return Number.isFinite(+d) && isoDay(d) === v.slice(0, 10);
}
export function validate(s) {
    const bad = () => {
        throw Error('バックアップの形式または項目の値が正しくありません。');
    };
    if (s?.version !== 1 || !Array.isArray(s.items) || !Array.isArray(s.categories))
        bad();
    if (s.settings !== undefined && (!s.settings || typeof s.settings !== 'object' || Array.isArray(s.settings)
        || Object.keys(s.settings).some(k => !['theme','calendars'].includes(k))
        || !['dark','light',undefined].includes(s.settings.theme)
        || (s.settings.calendars !== undefined && (!Array.isArray(s.settings.calendars)
            || !s.settings.calendars.every(id => str(id) && id.length && id.length <= 1024))))) bad();
    const ids = new Set();
    for (const r of [...s.categories, ...s.items]) {
        if (!r || !str(r.id) || !r.id || ids.has(r.id) || !time(r.created) || !time(r.updated) || Object.hasOwn(r,'google'))
            bad();
        ids.add(r.id);
    }
    for (const c of s.categories)
        if (!str(c.name) || !c.name.trim() || !/^#[a-f\d]{6}$/i.test(c.color))
            bad();
    for (const r of s.items) {
        if (!str(r.type) || !Object.hasOwn(groups, r.type) || !str(r.title) || !r.title.trim() || !str(r.body) || !str(r.cat) || (r.cat && !s.categories.some(c => c.id === r.cat)))
            bad();
        if (r.type === 'task' && ((r.due !== '' && !validDate(r.due)) || !priorities.includes(r.priority) || !cycles.includes(r.repeat) || (r.done !== '' && !time(r.done)) || (r.repeat !== 'なし' && !r.due) || (r.anchor !== undefined && (!Number.isInteger(r.anchor) || r.anchor < 1 || r.anchor > 31)) || (r.generated !== undefined && typeof r.generated !== 'boolean') || (r.parent !== undefined && !str(r.parent))))
            bad();
        if (r.type === 'event' && (!validDate(r.start) || !validDate(r.end) || r.start > r.end || typeof r.allDay !== 'boolean' || r.start.length !== (r.allDay ? 10 : 16) || r.end.length !== r.start.length || !str(r.place)))
            bad();
        if (r.type === 'wish' && r.done !== '' && !time(r.done))
            bad();
        if (r.type === 'memo' && (!str(r.tags) || typeof r.pin !== 'boolean'))
            bad();
        if (r.type === 'inbox' && typeof r.organized !== 'boolean')
            bad();
        if (r.type === 'shop' && (!priorities.includes(r.priority) || typeof r.bought !== 'boolean' || !str(r.url) || (r.url && !/^https?:\/\//i.test(r.url)) || [r.price, r.actual].some(n => n !== '' && (!Number.isFinite(n) || n < 0))))
            bad();
    }
    return s;
}
export function record(type, title = '') {
    return { ...stamp(), type, title, body: '', cat: '', ...({ wish: { done: '' }, inbox: { organized: false }, task: { due: '', priority: '未設定', repeat: 'なし', done: '' }, memo: { tags: '', pin: false }, event: { start: today(), end: today(), allDay: true, place: '' }, shop: { priority: '未設定', price: '', actual: '', url: '', bought: false } }[type]) };
}
