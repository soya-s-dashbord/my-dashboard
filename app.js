import { agendaStates, taskFromWish, groups, priorities, cycles, now, japan, today, dayOf, shift, month, bucket, occurs, toggleTask, validate, record, stamp, putItem, removeCategory } from './model.js';
import { vault } from './session.js';
import { integrations } from './integrations.js';
import {takeRecovery, requestReset, resetOwner} from './cloud.js';
import { transact, listen, storagePrefix } from './storage.js';
import { esc, icon, btn, ib, opt } from './view.js';
const $ = s => document.querySelector(s), main = $('#main'), dialog = $('#dialog');
let recovery=takeRecovery(location,globalThis.history);
const names = { home: 'ホーム', inbox: 'インボックス', task: 'タスク', event: 'カレンダー', category: 'カテゴリ', settings: '設定' };
const sub = { inbox: '思いついたことを、ここから整理。', task: 'やることと期限をまとめて確認。', event: '予定とタスクの期限を確認。', category: 'カテゴリごとに関連する情報を確認。', settings: '表示とローカルデータの管理。' };
let state, route = 'home', selected = '', filter = '', query = '', catFilter = '', prioFilter = '', sort = '期限順', mode = '週', focus = today(), captured = '', edit = null, openBase = '', conversion = '', saving = false, timer, theme = 'dark';
try {
    theme = localStorage.getItem(storagePrefix+'theme') || 'dark';
}
catch { }
const cloud = integrations({
    state:()=>state,
    day:()=>route==='event'?focus:today(),
    notice:toast,
    redraw:()=>{
        if(!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName) || dialog.open) render();
    },
    reload:async()=>{state=await transact();},
    modal:(title,html)=>show(dialogHead(title)+html+'<div id="error" role="alert"></div>'),
    download,
    preference:async(key,value)=>save(s=>{s.settings={...s.settings,[key]:value};})
});
function download(data,label='my-dashboard'){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=label+'-'+today()+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
}
const items = t => state.items.filter(x => x.type === t).concat(t==='event'?cloud.events:[]);
const item = id => state.items.find(x => x.id === id) || cloud.events.find(x=>x.id===id);
const cat = id => state.categories.find(x => x.id === id);
const when = (d, opts) => new Intl.DateTimeFormat('ja-JP', { timeZone: 'UTC', ...opts }).format(dayOf(d));
const short = d => when(d, { month: 'numeric', day: 'numeric', weekday: 'short' });
const yen = n => new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' }).format(n);
const tokyoTime = s => japan(new Date(s)).replace('T', ' ');
function toast(msg) {
    $('#toast').textContent = msg;
    $('#toast').classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => $('#toast').classList.remove('show'), 3200);
}
function fail(e) {
    const msg = e?.message || '操作に失敗しました。';
    if (dialog.open && $('#error'))
        $('#error').textContent = msg;
    else
        toast(msg);
}
async function save(f) {
    state = await transact(f);
    cloud.changed();
    render();
}
function nav(key) {
    return `<button data-act="nav:${key}" class="nav ${route === key ? 'active' : ''}">${icon(key)}<span>${names[key]}</span>${key === 'inbox' ? `<small>${items('inbox').filter(x => !x.organized).length}</small>` : ''}</button>`;
}
function frame() {
    theme=state.settings?.theme||theme;
    document.documentElement.dataset.theme = theme;
    $('#side').innerHTML = `<div class="brand"><img src="./icon.svg" alt="">My Dashboard</div><div class="navlabel">ワークスペース</div>${Object.keys(names).filter(key=>key!=='settings').map(nav).join('')}<div class="sidefoot">${nav('settings')}<button class="local" data-act="nav:settings"><i></i>${esc(cloud.label)}</button></div>`;
    $('#top').innerHTML = `<div class="crumb">${icon('home', 15)} <span>マイワークスペース</span> <b>/</b> ${names[route]}</div><div class="topright"><span class="datechip">${icon('event', 15)} ${esc(short(today()))}</span>${ib('テーマ切り替え', 'theme', theme === 'dark' ? 'sun' : 'moon')}</div>`;
    $('#bottom').innerHTML = ['home', 'inbox', 'task', 'event'].map(nav).join('') + btn('その他', 'menu', 'nav', 'menu');
}
function heading(title, desc, action = '') {
    return `<div class="heading"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${action}</div>`;
}
function panel(title, sym, content, act = '', label = 'すべて見る') {
    return `<section class="card"><div class="panelhead"><h2><span class="panelicon">${icon(sym)}</span>${title}</h2>${act ? btn(label, act, 'link', 'arrow') : ''}</div>${content}</section>`;
}
const empty = (message) => `<div class="empty">${esc(message)}</div>`;
function tag(id) {
    let c = cat(id);
    return c ? `<span class="tag"><i style="background:${c.color}"></i>${esc(c.name)}</span>` : '';
}
function rowDetail(r, late) {
    switch (r.type) {
        case 'task':
            return r.due ? (late ? '期限切れ ' : '期限 ') + r.due.replace('T', ' ') : '期限なし';
        case 'event': {
            const sameDay = r.start.slice(0, 10) === r.end.slice(0, 10);
            const end = sameDay ? r.end.slice(11) : r.end.replace('T', ' ');
            return (r.allDay ? '終日 · ' : '') + r.start.replace('T', ' ') + (end ? ' ～ ' + end : '');
        }
        case 'shop':
            if (r.bought && r.actual !== '')
                return '購入価格 ' + yen(r.actual);
            return r.price !== '' ? '予定価格 ' + yen(r.price) : '価格未定';
        default:
            return tokyoTime(r.created);
    }
}
function priorityBadge(priority) {
    if (!priority || priority === '未設定') return '';
    return `<span class="priority" data-priority="${esc(priority)}" aria-label="優先度 ${esc(priority)}">${esc(priority)}</span>`;
}
function duration(minutes) {
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return (h ? h + '時間' : '') + (m ? m + '分' : '');
}
function agendaRows(events) {
    const states = agendaStates(events);
    return events.map((e, i) => row(e, states[i])).join('') || empty('今日の予定はありません');
}
function agendaDetail(status) {
    if (status?.kind === 'ongoing')
        return `<span class="agenda-status"><b>進行中</b>残り${duration(status.left)}</span>
            <progress aria-label="予定の経過" max="100" value="${status.progress}"></progress>`;
    if (status?.kind === 'next')
        return `<span class="agenda-status"><b>次の予定</b>開始まで${duration(status.left)}</span>`;
    return '';
}
function row(r, status) {
    const late=r.type==='task' && !r.done && bucket(r)==='期限切れ';
    if (r.type === 'wish') {
        return `<div class="row wish-row">
            <button class="tick ${r.done?'on':''}" data-act="toggle:${esc(r.id)}" aria-label="${r.done?'未達成に戻す':'達成済みにする'}">${r.done?icon('check',14):''}</button>
            <button class="rowtext" data-act="edit:${esc(r.id)}">
                <span class="rowtitle"><strong>${esc(r.title)}</strong>${tag(r.cat)}</span>
                ${r.body?`<small>${esc(r.body)}</small>`:''}
                ${r.done?`<small>達成 ${esc(tokyoTime(r.done))}</small>`:''}
            </button>${!r.done?btn('タスクに変換','promote:'+r.id,'link'):''}
        </div>`;
    }
    const task = r.type === 'task';
    const detail = (r.google ? 'Google · ' : '') + rowDetail(r, late);
    const category = tag(r.cat);
    const metadata = task
        ? `<span class="task-meta"><small>${esc(detail)}</small>${priorityBadge(r.priority)}</span>`
        : `<small>${esc(detail)}${r.type === 'inbox' && r.organized ? ' · 整理済み' : ''}</small>`;
    const control = task || r.type === 'shop'
        ? `<button class="tick ${r.done || r.bought ? 'on' : ''}" data-act="toggle:${esc(r.id)}" aria-label="状態を切り替え">${r.done || r.bought ? icon('check', 14) : ''}</button>`
        : `<span class="rowicon" style="color:${cat(r.cat)?.color || 'var(--accent)'}">${icon(r.type)}</span>`;
    const organize = r.type === 'inbox' && !r.organized
        ? btn('整理', 'organize:' + r.id, 'subbtn') + ib('すぐにタスクに変換','fast:'+r.id,'task') : '';
    return `<div class="row ${late?'overdue':status?.kind || ''}">${control}
        <button class="rowtext" data-act="edit:${esc(r.id)}">
            <span class="rowtitle"><strong>${esc(r.title)}</strong>${task ? category : ''}</span>
            ${metadata}${agendaDetail(status)}
            ${task && r.done ? `<small>完了 ${esc(tokyoTime(r.done))}</small>` : ''}
        </button>${task ? '' : category}${organize}</div>`;
}
function rows(rs, msg = '該当する項目はありません') {
    return rs.length ? rs.map(r => row(r)).join('') : empty(msg);
}
function home() {
    const d = today(), active = items('task').filter(x => !x.done), events = items('event').sort((a, b) => a.start.localeCompare(b.start)), agenda = events.filter(e => occurs(e, d)), later = events.filter(e => e.start.slice(0, 10) > d), unread = items('inbox').filter(x => !x.organized).length;
    const overdueCount = active.filter(t=>bucket(t)==='期限切れ').length;
    const overdueStyle = overdueCount ? 'late' : 'pill';
    const todo = active.filter(t => ['期限切れ', '今日'].includes(bucket(t))).sort((a, b) => a.due.localeCompare(b.due));
    const weekStart = shift(d, -((dayOf(d).getUTCDay() + 6) % 7));
    const week = Array.from({ length: 7 }, (_, i) => {
        const v = shift(weekStart, i);
        return `<button data-act="day:${v}" class="weekday ${v === d ? 'current' : ''}"><small>${'月火水木金土日'[i]}</small><strong>${Number(v.slice(8))}</strong><i class="${events.some(e => occurs(e, v)) || active.some(t => t.due.startsWith(v)) ? 'marked' : ''}"></i></button>`;
    }).join('');
    const categoryList = state.categories.map(c => `<button class="catlink" data-act="cat:${esc(c.id)}"><i style="background:${c.color}"></i>${esc(c.name)}${icon('next', 13)}</button>`).join('');
    return `<div class="homehead"><div class="glance">${btn('予定 '+agenda.length+' 件','day:'+d,'pill','event')}${btn('今日 '+active.filter(t=>bucket(t)==='今日').length+' 件','tasks:今日','pill','task')}${btn('期限切れ '+overdueCount+' 件','tasks:期限切れ',overdueStyle)}</div><div class="eyebrow"><i></i> ${when(d, { year: 'numeric', month: 'long' })}</div><h1>今日のダッシュボード</h1><p>${when(d, { month: 'long', day: 'numeric', weekday: 'long' })}の予定とタスク</p></div><div class="overview"><div class="weekintro"><span>${icon('event', 16)} 今週</span><strong>${weekStart.slice(5).replace('-', '/')} – ${shift(weekStart, 6).slice(5).replace('-', '/')}</strong></div><div class="week">${week}</div></div>
<form id="quick" class="quick-entry">
    <label for="quicktext">${icon('inbox',18)} クイック入力</label>
    <textarea id="quicktext" rows="1" placeholder="内容を入力…" required>${esc(captured)}</textarea>
    <button class="primary">${icon('send',16)} 保存</button>
    ${btn('未整理 ' + unread + ' 件', 'nav:inbox', 'pill', 'inbox')}
</form>
<div class="grid">${panel('今日の予定', 'event', `<div id="agenda" data-date="${d}">${agendaRows(agenda)}</div>` + btn('予定を追加', 'new:event', 'addline', 'plus'), 'day:' + d, '日別表示')}${panel('今日のタスク', 'task', `<div class="counts">${btn('期限切れ ' + overdueCount, 'tasks:期限切れ', overdueStyle)}${btn('今日 ' + active.filter(t => bucket(t) === '今日').length, 'tasks:今日', 'pill')}${btn('期限なし ' + active.filter(t => !t.due).length, 'tasks:期限なし', 'pill')}</div>` + rows(todo, '今日が期限のタスクはありません') + btn('タスクを追加', 'new:task', 'addline', 'plus'), 'nav:task')}${panel('直近の予定', 'clock', rows(later.slice(0, 4), '明日以降の予定はありません'), 'nav:event', 'カレンダー')}${panel('カテゴリ', 'category', `<div class="catgrid">${categoryList}</div>`, 'nav:category', '管理')}</div>`;
}
let shopQuery = '', shopCategory = '';
function shoppingResults() {
    const all = items('shop');
    const total = all.filter(x => !x.bought).reduce((sum, x) => sum + Number(x.price), 0);
    const matches = all.filter(x => (!shopCategory || x.cat === shopCategory) &&
        [x.title, x.body, x.tags, cat(x.cat)?.name].join(' ').toLowerCase().includes(shopQuery.toLowerCase()))
        .sort((a, b) => b.updated.localeCompare(a.updated));
    const pending = matches.filter(x => !x.bought), bought = matches.filter(x => x.bought);
    return `<p class="shop-total">未購入の予定価格合計 <strong>${yen(total)}</strong></p>
        <div id="pending-shop">${rows(pending, shopQuery || shopCategory ? '該当する商品はありません' : '未購入の商品はありません')}</div>
        <details id="purchases" ${$('#purchases')?.open ? 'open' : ''}>
            <summary>購入履歴（${bought.length}件）</summary>${rows(bought, '購入履歴はありません')}
        </details>`;
}
function shoppingList() {
    return `<section class="card" id="shopping" aria-labelledby="shop-title">
        <div class="panelhead"><h2 id="shop-title"><span class="panelicon">${icon('shop')}</span>買い物リスト</h2>
            ${btn('商品を追加', 'new:shop', 'primary', 'plus')}</div>
        <div class="tools">
            <label class="search">${icon('search')}<input id="shop-query" aria-label="商品を検索" placeholder="商品を検索" value="${esc(shopQuery)}"></label>
            <select id="shop-category" aria-label="商品のカテゴリ絞り込み">${opt([['', '全カテゴリ'], ...state.categories.map(c => [c.id, c.name])], shopCategory)}</select>
        </div>
        <div id="shop-results">${shoppingResults()}</div>
    </section>`;
}
function wishList() {
    const wishes = items('wish').sort((a,b) => b.updated.localeCompare(a.updated));
    const done = wishes.filter(w => w.done);
    return `<section class="card" id="wishes" aria-labelledby="wish-title">
        <div class="panelhead"><h2 id="wish-title"><span class="panelicon">${icon('wish')}</span>やりたいことリスト</h2>
            ${btn('追加','new:wish','primary','plus')}</div>
        <div id="pending-wishes">${rows(wishes.filter(w => !w.done), 'やりたいことを追加しましょう')}</div>
        <details id="achieved" ${$('#achieved')?.open ? 'open' : ''}>
            <summary>達成済み（${done.length}件）</summary>${rows(done, '達成済みの項目はありません')}
        </details>
    </section>`;
}
function list() {
    let rs = items(route);
    const options = route === 'task' ? ['すべて', '今日', '近日中', '期限切れ', '期限なし', '以降', '完了履歴'] : ['未整理', '整理済み', 'すべて'];
    const f = options.includes(filter) ? filter : options[0];
    if (route === 'task')
        rs = rs.filter(t => f === '完了履歴' ? t.done : !t.done && (f === 'すべて' || bucket(t) === f));
    if (route === 'inbox' && f !== 'すべて')
        rs = rs.filter(t => t.organized === (f === '整理済み'));
    rs = rs.filter(t => (!catFilter || t.cat === catFilter) && (!prioFilter || t.priority === prioFilter) && [t.title, t.body, t.tags, cat(t.cat)?.name].join(' ').toLowerCase().includes(query.toLowerCase()));
    rs.sort((a, b) => (route === 'task' && sort === '期限順' ? (a.due || '9999').localeCompare(b.due || '9999') : route === 'task' && sort === '優先度順' ? ['高', '中', '低', '未設定'].indexOf(a.priority) - ['高', '中', '低', '未設定'].indexOf(b.priority) : 0) || b.updated.localeCompare(a.updated));
    return heading(names[route], sub[route], btn('追加', 'new:' + route, 'primary', 'plus')) + `<div class="tabs">${options.map(o => btn(o, 'filter:' + o, f === o ? 'selected' : '')).join('')}</div><section class="card"><div class="tools"><label class="search">${icon('search')}<input id="query" aria-label="検索" placeholder="キーワードで検索" value="${esc(query)}"></label><select id="catfilter" aria-label="カテゴリ絞り込み">${opt([['', '全カテゴリ'], ...state.categories.map(c => [c.id, c.name])], catFilter)}</select>${route === 'task' ? `<select id="priofilter" aria-label="優先度絞り込み">${opt([['', '全優先度'], ...priorities], prioFilter)}</select><select id="sort" aria-label="並べ替え">${opt(['期限順', '優先度順', '更新順'], sort)}</select>` : ''}</div><div id="results">${rows(rs)}</div></section>` + (route === 'task' ? shoppingList() + wishList() : '');
}
function calendar() {
    const first = mode === '月' ? focus.slice(0, 8) + '01' : focus, start = shift(first, -((dayOf(first).getUTCDay() + 6) % 7));
    const es = items('event'), ts = items('task').filter(t => !t.done);
    const at = d => [...es.filter(e => occurs(e, d)).sort((a, b) => a.start.localeCompare(b.start)), ...ts.filter(t => t.due.startsWith(d))];
    let cells = '';
    if (mode !== '日') {
        const count = mode === '週' ? 7 : Math.ceil((Number(shift(month(first, 1), -1).slice(8)) + (dayOf(first).getUTCDay() + 6) % 7) / 7) * 7;
        for (let i = 0; i < count; i++) {
            let d = shift(start, i), rs = at(d);
            cells += `<button class="cell ${d === today() ? 'istoday' : ''} ${d === focus ? 'focused' : ''} ${mode === '月' && d.slice(0, 7) !== focus.slice(0, 7) ? 'muted' : ''}" data-act="focus:${d}"><b>${Number(d.slice(8))}</b>${rs.slice(0, 2).map(r => `<span style="--c:${cat(r.cat)?.color || 'var(--accent)'}">${r.type === 'task' ? '□ ' : '● '}${esc(r.title)}</span>`).join('')}${rs.length > 2 ? `<small>+${rs.length - 2}</small>` : ''}</button>`;
        }
    }
    return heading('カレンダー', sub.event, btn('予定を追加', 'new:event', 'primary', 'plus')) + `<div class="tabs calendar-tabs">${['月', '週', '日'].map(m => btn(m + '表示', 'mode:' + m, mode === m ? 'selected' : '')).join('')}${cloud.calendarSync()}</div><section class="card"><div class="panelhead"><h2>${when(focus, { year: 'numeric', month: 'long', ...(mode === '日' ? { day: 'numeric' } : {}) })}</h2><div class="actions">${ib('前へ', 'move:-1', 'prev')}${btn('今日', 'calnow', 'subbtn')}${ib('次へ', 'move:1', 'next')}</div></div>${cells ? `<div class="cal">${'月火水木金土日'.split('').map(w => `<small>${w}</small>`).join('')}${cells}</div>` : ''}</section>` + panel(short(focus) + ' の一覧', 'event', rows(at(focus), '予定・タスクの期限はありません')) + cloud.calendarTools(true);
}
function categories() {
    const c = cat(selected);
    return heading(c?.name || 'カテゴリ', sub.category, btn(c ? '編集' : 'カテゴリを追加', c ? 'editcat:' + c.id : 'newcat', 'primary', c ? 'pen' : 'plus')) + (c ? btn('カテゴリ一覧', 'nav:category', 'subbtn', 'prev') + ['task', 'event', 'shop', 'wish'].map(t => panel(groups[t], t, rows(items(t).filter(r => r.cat === c.id)))).join('') : `<div class="grid">${state.categories.map(c => `<button data-act="cat:${esc(c.id)}" class="categorycard">${tag(c.id)}<small>${state.items.filter(r => r.type !== 'memo' && r.cat === c.id).length} 件 ${icon('next', 14)}</small></button>`).join('')}</div>`);
}
function legacyDrafts() {
    const drafts = [];
    try {
        for (const key of Object.keys(localStorage)) {
            if (!key.startsWith(storagePrefix+'draft-')) continue;
            const raw = localStorage.getItem(key);
            try {
                const value = JSON.parse(raw);
                if (value?.type === 'memo') drafts.push(value);
            } catch { drafts.push({raw}); }
        }
    } catch { /* Storage can be unavailable in private browsing. */ }
    return drafts;
}
function settings() {
    return heading('設定', sub.settings) + cloud.settings() + panel('表示', 'sun', btn(theme === 'dark' ? 'ライトテーマにする' : 'ダークテーマにする', 'theme', 'subbtn')) + panel('バックアップ', 'inbox', `<p>このブラウザの全項目とカテゴリを JSON ファイルに保存できます。復元時は現在の内容を置き換えます。</p><div class="actions">${btn('エクスポート', 'export', 'primary')}${btn('インポート', 'import', 'subbtn')}<input type="file" accept=".json,application/json" id="file" hidden>${legacyDrafts().length ? btn('旧下書きを書き出す','export-drafts','subbtn') : ''}</div>`);
}
function render() {
    frame();
    const warning=cloud.error && route!=='settings'?btn('同期を保留中 · 設定を確認','nav:settings','late'):'';
    main.innerHTML = warning + (route === 'home' ? home() : route === 'event' ? calendar() : route === 'category' ? categories() : route === 'settings' ? settings() : list());
}
function locationRead() {
    const [r, id] = location.hash.slice(1).split('/').map(decodeURIComponent);
    const jumpToShop = r === 'shop' || (r === 'task' && id === 'shop');
    if (r === 'shop') history.replaceState(history.state, '', '#task/shop');
    route = jumpToShop ? 'task' : Object.hasOwn(names, r) ? r : 'home';
    selected = id || '';
    filter = route === 'task' && !jumpToShop ? selected : '';
    shopQuery = shopCategory = '';
    if (route === 'event' && /^\d{4}-\d{2}-\d{2}$/.test(selected) && Number.isFinite(+dayOf(selected))) {
        focus = selected;
        mode = '日';
    } else if (route === 'event') {
        focus = today();
        mode = '週';
    }
    query = '';
    catFilter = '';
    prioFilter = '';
    render();
    if (jumpToShop) $('#shopping').scrollIntoView();
    else window.scrollTo(0, 0);
    cloud.view();
}
function go(r, id = '') {
    const hash = '#' + r + (id ? '/' + encodeURIComponent(id) : '');
    if (hash === location.hash)
        locationRead();
    else
        location.hash = hash;
}
function show(html) {
    dialog.innerHTML = html;
    if (!dialog.open)
        dialog.showModal();
}
function dialogHead(title) {
    return `<div class="panelhead"><h2 id="dialog-heading">${esc(title)}</h2>${ib('閉じる', 'dismiss', 'close')}</div>`;
}
const field = (name, label, type, value, extra = '') => `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area = (name, label, v, lines = 4) => `<label>${esc(label)}<textarea name="${name}" rows="${lines}">${esc(v)}</textarea></label>`;
const choice = (name, label, choices, value) => `<label>${label}<select name="${name}">${opt(choices, value)}</select></label>`;
let sourceVersion = '';
function editor(r, source = '') {
    if (!r || r.type === 'memo') return;
    sourceVersion = item(source)?.updated || '';
    edit = structuredClone(r);
    openBase = item(r.id)?.updated || '';
    conversion = source;
    const t = r.type, existing = !!item(r.id);
    let form = t === 'inbox' ? area('title', '内容', r.title, 6) : field('title', t === 'shop' ? '商品名' : 'タイトル', 'text', r.title, 'required');
    if (t !== 'inbox')
        form += choice('cat', 'カテゴリ', [['', '未分類'], ...state.categories.map(c => [c.id, c.name])], r.cat);
    if (t === 'task')
        form += `<div class="formgrid">${field('day', '期限日', 'date', r.due.slice(0, 10))}${field('time', '期限時刻', 'time', r.due.slice(11))}<label class="task-priority">優先度<select class="priority" name="priority" data-priority="${esc(r.priority)}">${opt(priorities, r.priority)}</select></label>${choice('repeat', '繰り返し', cycles, r.repeat)}</div>`;
    if (t === 'event')
        form += cloud.eventFields(r) + `<label class="check"><input name="allDay" type="checkbox" ${r.allDay ? 'checked' : ''}>終日予定</label><div class="formgrid">${field('start', '開始', r.allDay ? 'date' : 'datetime-local', r.start, 'required')}${field('end', '終了', r.allDay ? 'date' : 'datetime-local', r.end, 'required')}</div>${field('place', '場所', 'text', r.place)}`;
    if (t === 'shop')
        form += `<div class="formgrid">${field('price', '予定価格（円）', 'number', r.price, 'min="0" step="any"')}${field('actual', '購入価格（円）', 'number', r.actual, 'min="0" step="any"')}</div>${field('url', '商品URL', 'url', r.url, 'placeholder="https://"')}${r.url ? `<a href="${esc(r.url)}" rel="noopener noreferrer" target="_blank">商品ページを開く</a>` : ''}${choice('priority', '優先度', priorities, r.priority)}`;
    if (t !== 'inbox')
        form += area('body', t === 'wish' ? '補足情報（任意）' : '詳細メモ', r.body, 3);
    const promoting = t === 'task' && item(r.id)?.type === 'wish';
    show(dialogHead(promoting ? 'やりたいことをタスクに変換' : (source ? 'インボックスから変換 · ' : '') + groups[t] + (existing ? 'を編集' : 'を追加')) +
        `<form id="editor">${form}<div id="error" role="alert"></div><div class="formfoot">${existing && !promoting ? ib('削除', 'delete:' + r.id, 'trash') : ''}<button class="primary">${source || promoting ? '変換する' : '保存'}</button></div></form>`);
}
function collect() {
    const form = $('#editor'), f = new FormData(form), r = { ...edit };
    for (const key of ['title', 'body', 'cat', 'priority', 'repeat', 'start', 'end', 'place', 'url'])
        if (f.has(key))
            r[key] = String(f.get(key));
    if (r.type === 'task') {
        if (f.get('time') && !f.get('day'))
            throw Error('時刻に対応する期限日を入力してください。');
        r.due = f.get('day') + (f.get('day') && f.get('time') ? 'T' + f.get('time') : '');
        if (r.repeat !== 'なし' && !r.due)
            throw Error('繰り返すタスクには期限日が必要です。');
        if (r.due !== edit.due)
            delete r.anchor;
    }
    if (r.type === 'event') {
        r.allDay = f.has('allDay');
        if (r.start > r.end)
            throw Error('終了を開始以降に設定してください。');
    }
    if (r.type === 'shop') {
        for (const k of ['price', 'actual'])
            r[k] = f.get(k) === '' ? '' : Number(f.get(k));
        if (r.url && !/^https?:\/\//i.test(r.url))
            throw Error('URL は https:// または http:// で入力してください。');
    }
    if (!r.title.trim())
        throw Error('内容を入力してください。');
    return r;
}
async function commit(r, source = '') {
    if(r.type==='event'){
        const fields=new FormData($('#editor'));
        if(await cloud.write(r,r.google?'patch':'insert',fields.get('target'),fields.get('frequency'),source)){
            if(source) await save(s=>{
                const origin=s.items.find(x=>x.id===source);
                if(!origin || origin.updated!==sourceVersion) throw Error('Google に登録しました。原文の変更を確認してください。');
                origin.organized=true;origin.updated=now();
            });
            return;
        }
    }
    const expected = openBase;
    r.updated = now();
    await save(s => putItem(s, r, expected, source, sourceVersion));
    openBase = r.updated;
    edit = { ...r };
}
function closed() {
    recovery=null;
    dialog.close();
    dialog.innerHTML='';
    edit = null;
    conversion = '';
}
function dismiss() {
    if(saving && ($('#resetPassword')||$('#resetEmail'))) return;
    closed();
}
function catEditor(id) {
    edit = null;
    const c = cat(id);
    show(dialogHead('カテゴリ' + (c ? 'を編集' : 'を追加')) + `<form id="catForm" data-id="${esc(id || '')}">${field('name', '名前', 'text', c?.name || '', 'required')}${field('color', '識別色', 'color', c?.color || '#879dff')}<div id="error" role="alert"></div><div class="formfoot">${c ? ib('カテゴリを削除', 'delcat:' + id, 'trash') : ''}<button class="primary">保存</button></div></form>`);
}
async function action(a) {
    if(a==='recover') return recoveryScreen(null);
    const i = a.indexOf(':'), k = i < 0 ? a : a.slice(0, i), v = a.slice(i + 1);
    if(k==='cloud') return cloud.action(v);
    if(k==='fast'){
        const src=item(v);
        const task=record('task',src.title.trim().split('\n')[0].slice(0,120));
        if(src.title!==task.title) task.body=src.title;
        await save(s=>putItem(s,task,'',src.id,src.updated));
        toast('タスクに追加しました。原文は整理済みにあります。');
        return;
    }
    if (k === 'export-drafts') {
        download(legacyDrafts(),'my-dashboard-drafts');
        return;
    }
    if (k === 'theme') {
        theme = theme === 'dark' ? 'light' : 'dark';
        try {
            localStorage.setItem(storagePrefix+'theme', theme);
        }
        catch { }
        await save(s=>{s.settings={...s.settings,theme};});
        return;
    }
    if (k === 'dismiss')
        return dismiss();
    if (k === 'nav') {
        if (dialog.open)
            closed();
        go(v);
        return;
    }
    if (k === 'cat') {
        go('category', v);
        return;
    }
    if (k === 'tasks') {
        go('task', v);
        return;
    }
    if (k === 'day') {
        focus = v;
        mode = '日';
        go('event', v);
        return;
    }
    if (k === 'filter') {
        filter = v;
        render();
        return;
    }
    if (k === 'new') {
        let r = record(v);
        if (v === 'event' && route === 'event')
            r.start = r.end = focus;
        editor(r);
        return;
    }
    if (k === 'edit') {
        editor(item(v));
        return;
    }
    if (k === 'promote') {
        editor(taskFromWish(item(v)));
        return;
    }
    if (k === 'toggle') {
        await save(s => {
            let r = s.items.find(x => x.id === v);
            if (!r)
                return;
            if (r.type === 'task')
                toggleTask(s, r);
            else if (r.type === 'wish')
                r.done = r.done ? '' : now();
            else
                r.bought = !r.bought;
            r.updated = now();
        });
        return;
    }
    if (k === 'organize') {
        conversion = v;
        show(dialogHead('整理先を選択') + `<p class="snippet">${esc(item(v).title)}</p><div class="choices">${['task', 'event', 'shop', 'wish'].map(t => btn(groups[t] + 'に変換', 'convert:' + t, 'subbtn', t)).join('')}</div>`);
        return;
    }
    if (k === 'convert') {
        const origin = item(conversion);
        let r = record(v, origin.title.trim().split('\n')[0].slice(0, 120));
        if (r.title !== origin.title)
            r.body = origin.title;
        editor(r, origin.id);
        return;
    }
    if (k === 'delete') {
        if (edit?.google) {
            if (!confirm('Google カレンダーからこの予定を削除しますか？')) return;
            await cloud.write(edit,'delete');
            closed();
            toast('Google の予定を削除しました');
            return;
        }
        if (!confirm('この項目を削除しますか？'))
            return;
        await save(s => {
            const target = s.items.find(x => x.id === v);
            if (!target || target.type !== edit?.type || target.updated !== openBase)
                throw Error('別の画面で更新されました。内容を確認してから削除してください。');
            s.items = s.items.filter(x => x.id !== v);
        });
        closed();
        toast('削除しました');
        return;
    }
    if (k === 'newcat' || k === 'editcat') {
        catEditor(k === 'newcat' ? '' : v);
        return;
    }
    if (k === 'delcat') {
        if (!confirm('カテゴリを削除しますか？ 関連する項目は「未分類」に移します。'))
            return;
        await save(s => removeCategory(s, v));
        closed();
        go('category');
        return;
    }
    if (k === 'focus' || k === 'mode' || k === 'move' || k === 'calnow') {
        if (k === 'focus')
            focus = v;
        if (k === 'mode')
            mode = v;
        if (k === 'move')
            focus = mode === '月' ? month(focus, Number(v), Number(focus.slice(8))) : shift(focus, Number(v) * (mode === '週' ? 7 : 1));
        if (k === 'calnow')
            focus = today();
        render();
        cloud.view();
        return;
    }
    if (k === 'menu') {
        show(dialogHead('メニュー') + `<div class="choices">${Object.keys(names).map(nav).join('')}</div>`);
        return;
    }
    if (k === 'export') {
        download(await transact());
        return;
    }
    if (k === 'import')
        $('#file').click();
}
document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b && !saving)
        action(b.dataset.act).catch(fail);
});
document.addEventListener('input', e => {
    if (e.target.id === 'quicktext')
        captured = e.target.value;
    if (e.target.id === 'shop-query') {
        shopQuery = e.target.value;
        $('#shop-results').innerHTML = shoppingResults();
    }
    if (e.target.id === 'query') {
        query = e.target.value;
        const updated = document.createElement('template');
        updated.innerHTML = list();
        $('#results').replaceChildren(...updated.content.querySelector('#results').childNodes);
    }
    if (e.target.matches?.('select.priority')) e.target.dataset.priority = e.target.value;
});
document.addEventListener('change', async (e) => {
    try {
        const t = e.target;
        if(t.dataset.calendar) return await cloud.visibility(t.dataset.calendar,t.checked);
        if (t.id === 'shop-category') {
            shopCategory = t.value;
            $('#shop-results').innerHTML = shoppingResults();
        }
        if (t.id === 'catfilter' || t.id === 'priofilter' || t.id === 'sort') {
            if (t.id === 'catfilter')
                catFilter = t.value;
            if (t.id === 'priofilter')
                prioFilter = t.value;
            if (t.id === 'sort')
                sort = t.value;
            render();
        }
        if (t.name === 'allDay') {
            for (const [k, h] of [['start', '09:00'], ['end', '10:00']]) {
                const input = $('#editor').elements[k], d = input.value.slice(0, 10) || today();
                input.type = t.checked ? 'date' : 'datetime-local';
                input.value = d + (t.checked ? '' : 'T' + h);
            }
        }
        if (t.id === 'file' && t.files[0]) {
            const data = validate(JSON.parse(await t.files[0].text()));
            t.value = '';
            if (confirm(data.items.length + ' 件を復元し、端末の内容を置き換えますか？ 次の同期でクラウドにも削除と変更が反映されます。')) {
                await save(() => data);
                toast('復元しました');
            }
        }
    }
    catch (e) {
        if ($('#file'))
            $('#file').value = '';
        fail(e);
    }
});
document.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving)
        return;
    saving = true;
    try {
        if(e.target.id==='resetEmail'){
            await requestReset(e.target.elements.email.value);
            show(dialogHead('メールを確認してください')+'<p>登録済みのアドレスなら再設定メールが届きます。このPCでサーバーを起動したまま、最新のメールのリンクを開いてください。</p>'+btn('閉じる','dismiss','primary'));
            return;
        }
        if(e.target.id==='resetPassword'){
            const {password,repeat}=e.target.elements;
            const email=await resetOwner(recovery?.token,password.value,repeat.value);
            closed();
            const form=$('#login');
            form.closest('details').open=true;
            if(navigator.locks) await vault.lock(()=>vault.clear()).catch(()=>toast('ログイン状態の削除に失敗しました。'));
            form.elements.email.value=email;
            form.elements.password.value='';
            form.elements.password.focus();
            const message=document.createElement('p');
            message.setAttribute('role','status');
            message.textContent='変更が完了しました。新しいパスワードでログインしてください。';
            form.prepend(message);
            return;
        }
        if(e.target.id==='login') {await cloud.login(e.target);render();}
        if(e.target.id==='issue') await cloud.issue(e.target);
        if (e.target.id === 'quick') {
            const original = captured, val = original.trim();
            if (!val)
                return;
            await save(s => {
                s.items.push(record('inbox', val));
            });
            if (captured === original)
                captured = '';
            render();
            $('#quicktext')?.focus();
            toast('インボックスに保存しました');
        }
        if (e.target.id === 'editor') {
            await commit(collect(), conversion);
            closed();
            toast('保存しました');
        }
        if (e.target.id === 'catForm') {
            const f = new FormData(e.target), id = e.target.dataset.id, name = String(f.get('name')).trim(), color = f.get('color');
            if (!name)
                throw Error('名前を入力してください。');
            await save(s => {
                let c = s.categories.find(x => x.id === id);
                if (id && !c)
                    throw Error('カテゴリが見つかりません。');
                if (!c) {
                    c = stamp();
                    s.categories.push(c);
                }
                Object.assign(c, { name, color, updated: now() });
            });
            closed();
        }
    }
    catch (e) {
        fail(e);
    }
    finally {
        saving = false;
    }
});
dialog.addEventListener('cancel', e => {
    e.preventDefault();
    dismiss();
});
document.addEventListener('keydown', e => {
    if(!e.isComposing && !dialog.open && route==='home' && e.key==='/' && !['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)){
        e.preventDefault();$('#quicktext')?.focus();
    }
    if (!e.isComposing && e.target.id === 'quicktext' && (e.ctrlKey || e.metaKey) && e.key === 'Enter')
        $('#quick').requestSubmit();
});
function recoveryScreen(result){
    const reset=!!result?.token;
    const inputs=reset?
        '<label>新しいパスワード（8文字以上）<input type="password" name="password" autocomplete="new-password" minlength="8" required></label>'+
        '<label>新しいパスワード（確認）<input type="password" name="repeat" autocomplete="new-password" minlength="8" required></label>':
        '<p>My Dashboard の所有者として登録したメールアドレスを入力してください。</p>'+
        '<label>メールアドレス<input type="email" name="email" autocomplete="email" required></label>';
    show(dialogHead('パスワードを再設定')+
        `<form class="connection" method="post" id="${reset?'resetPassword':'resetEmail'}">${inputs}
        <div id="error" role="alert">${esc(result?.error||'')}</div>
        <button class="primary">${reset?'パスワードを変更':'再設定メールを送信'}</button></form>`);
}
async function start() {
    try {
        state = await transact();
        locationRead();
        if(recovery) recoveryScreen(recovery);
        else void cloud.restore();
        window.addEventListener('hashchange', ()=>{
            const callback=takeRecovery(location,globalThis.history);
            if(callback){
                // A same-document callback must not reuse a logged-in session.
                if(dialog.open||saving||!$('#login') && route==='settings'){
                    toast('新しいタブで再設定リンクを開いてください。');
                    return;
                }
                recovery=callback;
                locationRead();
                if($('#login')) recoveryScreen(recovery);
                else {recovery=null;toast('ログアウトして再設定メールを再送してください。');}
                return;
            }
            if(recovery && dialog.open) history.replaceState(null,'',location.pathname+'#settings');
            locationRead();
        });
        listen(async () => {
            try {
                state = await transact();
                render();
            }
            catch (e) {
                fail(e);
            }
        });
        const poll=()=>{if(!document.hidden && !dialog.open && !saving) cloud.poll();};
        window.addEventListener('online',poll);
        document.addEventListener('visibilitychange',poll);
        setInterval(poll,60000);
        let minute = japan();
        function updateClock() {
            const clock = japan();
            if (document.hidden || clock === minute) return;
            const agenda = $('#agenda'), day = clock.slice(0, 10);
            if (agenda && agenda.dataset.date !== day) {
                // A suspended PWA may resume on another day while quick entry is focused.
                const draft = $('#quicktext'), focused = document.activeElement === draft;
                render();
                $('#quicktext').replaceWith(draft);
                if (focused) draft.focus({preventScroll:true});
            } else if (dialog.open || ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) {
                if (!agenda) return;
                agenda.innerHTML = agendaRows(items('event').filter(e => occurs(e, day))
                    .sort((a,b) => a.start.localeCompare(b.start)));
            } else render();
            minute = clock;
        }
        let clockTimer;
        function scheduleClock() {
            clearTimeout(clockTimer);
            if (document.hidden) return;
            updateClock();
            clockTimer = window.setTimeout(scheduleClock, 60000 - Date.now() % 60000);
        }
        document.addEventListener('visibilitychange', scheduleClock);
        window.addEventListener('pageshow', scheduleClock);
        window.addEventListener('focus', scheduleClock);
        scheduleClock();
        if ('serviceWorker' in navigator)
            navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(() => toast('オフライン利用を準備できませんでした'));
    }
    catch (e) {
        main.textContent = 'データを読み込めません。ブラウザのストレージ設定を確認してください。 ' + e.message;
    }
}
start();
