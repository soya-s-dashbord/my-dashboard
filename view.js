export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = { wish: 'M12 3l2.8 5.9 6.5.9-4.7 4.6 1.1 6.5-5.7-3-5.7 3 1.1-6.5-4.7-4.6 6.5-.9Z', home: 'M3 4h7v7H3z M14 4h7v5h-7z M3 15h7v5H3z M14 13h7v7h-7z', inbox: 'M3 14l3-9h12l3 9v5H3z M3 14h5l2 3h4l2-3h5', task: 'M20 13v7H4V4h12 M8 11l4 4 9-10', event: 'M3 7h18v14H3z M3 10h18 M7 3v5 M17 3v5', memo: 'M5 3h11l4 4v14H5z M9 12h7 M9 16h5', shop: 'M5 8h14l2 13H3z M8 9V7a4 4 0 018 0v2', category: 'M3 6h7l2 3h9v11H3z', settings: 'M3 6h8m4 0h6 M3 12h3m4 0h11 M3 18h11m4 0h3 M11 3v6 M7 9v6 M15 15v6', sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M16 12a4 4 0 11-8 0 4 4 0 018 0', moon: 'M20 14A9 9 0 0110 3a9 9 0 1010 11', pen: 'M4 16L16 4l4 4L8 20l-5 1z M13 7l4 4', send: 'M3 10l18-7-7 18-3-8z M11 13L21 3', next: 'M9 5l7 7-7 7', prev: 'M15 5l-7 7 7 7', arrow: 'M4 12h15m-6-6 6 6-6 6', clock: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0 M12 6v6l4 2', plus: 'M12 4v16 M4 12h16', menu: 'M3 6h18M3 12h18M3 18h18', check: 'M4 12l5 5L20 6', pin: 'M7 4h10l-1 6 3 4H5l3-4z M12 14v7', trash: 'M3 6h18 M8 6V3h8v3 M6 6l1 15h10l1-15', close: 'M5 5l14 14M19 5L5 19', dots: 'M4 12h2m5 0h2m5 0h2', search: 'M16 10a6 6 0 11-12 0 6 6 0 0112 0 M15 15l6 6' };
export const icon = (k, n = 18) => '<svg aria-hidden="true" width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' + (paths[k] || paths.category) + '"/></svg>';
export const btn = (label, action, cls = '', sym = '') => '<button type="button" class="' + cls + '" data-act="' + esc(action) + '">' + (sym ? icon(sym) : '') + esc(label) + '</button>';
export const ib = (label, action, sym) => '<button type="button" class="icon" aria-label="' + esc(label) + '" title="' + esc(label) + '" data-act="' + esc(action) + '">' + icon(sym) + '</button>';
export const opt = (arr, val) => arr.map(x => {
    let [v, t] = Array.isArray(x) ? x : [x, x];
    return '<option value="' + esc(v) + '" ' + (v === val ? 'selected' : '') + '>' + esc(t) + '</option>';
}).join('');
export function markdown(s) {
    return esc(s).split(/\r?\n/).map(l => {
        l = l.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
        if (/^#{1,3} /.test(l))
            return '<h3>' + l.replace(/^#+ /, '') + '</h3>';
        if (/^[-*] /.test(l))
            return '<div>• ' + l.slice(2) + '</div>';
        return '<div>' + (l || '<br>') + '</div>';
    }).join('');
}
