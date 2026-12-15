import {connection,synchronize,Conflict,windowFor,updateCalendar,dashboardProject} from './cloud.js';
import {vault} from './session.js';
import {syncStore} from './storage.js';
import {esc,btn,opt} from './view.js';
import {today,japan} from './model.js';

export function integrations(ui){
    let restoring=false, client, binding, syncing, queued, googleBusy;
    let linked=false, ready=false, conflict=false, last='', status='', googleStatus='', pending=false;
    const empty=()=>({events:[],calendars:[],cursors:{}});
    let calendar=empty();
    const time=iso=>iso?japan(new Date(iso)).replace('T',' '):'未同期';
    const label=()=>syncing?'同期中…':status||(binding?(pending?'端末に保存・同期待ち':'接続済み'):'ローカル保存');
    const selected=()=>ui.state().settings?.calendars;
    const active=()=>calendar.calendars.filter(c=>selected()?selected().includes(c.id):c.primary);
    const calendarSync=()=>linked?btn('手動同期','cloud:calendar','subbtn'):'';
    function calendarTools(compact=false){
        if(!linked) return '';
        return `<section class="card connection${compact?' calendar-options':''}"><div class="panelhead"><h2>Google カレンダー</h2>${compact?'':calendarSync()}</div>
            <p role="status">${esc(googleStatus||'同期済み')} · 最終同期 ${time(calendar.at)}</p>
            <div class="checks">${calendar.calendars.map(c=>`<label><input type="checkbox" data-calendar="${esc(c.id)}" ${active().includes(c)?'checked':''}>${esc(c.name)}${c.writable?'':'（閲覧のみ）'}</label>`).join('')}</div></section>`;
    }
    function settings(){

        const form=restoring?'<p>ログイン状態を確認中です。</p>':`<form id="login" class="connection" method="post">
            <label>メールアドレス<input name="email" type="email" autocomplete="username" required></label>
            <label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>
            <label class="check"><input type="checkbox" name="remember" checked>この端末でログインを維持する</label>
            <button class="primary">ログイン</button>${btn('パスワードを忘れた場合','recover','link')}</form>`;
        return `<section class="card connection"><div class="panelhead"><h2>端末間の同期</h2>${binding?btn('ログアウト','cloud:logout','subbtn'):''}</div>
            <p role="status">${esc(label())} · 最終同期 ${time(last)}</p>
            ${binding?`<div class="actions">${btn('今すぐ同期','cloud:sync','primary')}
            ${ready?btn('Google と接続','cloud:connect','subbtn')+btn('AI 連携と履歴','cloud:keys','subbtn'):''}
            ${linked?btn('Google 接続を解除','cloud:disconnect','subbtn'):''}</div>`:
            `<details><summary>Supabase にログイン</summary><p>初回同期時にこの端末の内容を確認します。個人用の端末でのみログインを維持してください。ログアウト後も端末内のデータは残ります。</p>${form}</details>`}
            ${conflict?`<p>競合した項目はどちらの版を採用しますか？ 削除も反映されます。先に両方の JSON を保存できます。</p>
            <div class="actions">${btn('端末版を保存','export','subbtn')}${btn('クラウド版を保存','cloud:download','subbtn')}${btn('端末を優先','cloud:local','subbtn')}${btn('クラウドを優先','cloud:remote','subbtn')}</div>`:''}
            ${btn('移行・競合解決前の端末版','cloud:backup','link')+btn('移行・競合解決前のクラウド版','cloud:copy','link')}</section>`+calendarTools();
    }
    function eventFields(r){
        if(!r.google && ui.state().items.some(x=>x.id===r.id)) return '<p>この端末の予定</p>';
        if(!linked) return '';
        if(r.google) return `<p>Google · ${esc(calendar.calendars.find(c=>c.id===r.google.calendar)?.name)}${r.google.instance?' · この回のみ編集・削除':''}（日本時間）</p>`;
        const choices=active().filter(c=>c.writable).map(c=>[c.id,c.name]);
        choices.push(['','この端末のみ']);
        return `<label>保存先<select name="target">${opt(choices,choices[0][0])}</select></label>
            <label>繰り返し（Google 予定）<select name="frequency">${opt([['','なし'],['DAILY','毎日'],['WEEKLY','毎週'],['MONTHLY','毎月'],['YEARLY','毎年']],'')}</select></label>`;
    }
    async function refresh(force=false){
        if(!linked) return;
        if(googleBusy && !force) return googleBusy;
        while(googleBusy) await googleBusy;
        if(!linked) return;
        const range=windowFor(ui.day());
        const current=client, selection=selected(), cache=calendar;
        googleStatus='同期中…';
        googleBusy=(async()=>{
            try{
                const cursors=cache.range?.start===range.start?cache.cursors:{};
                const result=await current.call('google/sync',{...range,selected:selection,cursors});
                if(current!==client||!linked) return;
                calendar=updateCalendar(cache,result,range);
                googleStatus='同期済み';
            }catch(e){
                if(current===client) googleStatus='同期保留 · '+e.message;
            }finally{
                googleBusy=null;
                ui.redraw();
            }
        })();
        return googleBusy;
    }
    function approve(local,payload){
        return confirm('初回同期を開始しますか？\nこの端末 '+local.items.filter(r=>r.type!=='event').length+' 件、クラウド '+(payload?.items.length||0)+' 件。カテゴリと設定も統合します。端末の予定は送信しません。移行前のコピーを端末に保存します。');
    }
    async function sync(choice){
        if(!binding || syncing) return;
        if(choice && !confirm('競合する全項目に選択した側の編集・削除を反映しますか？')) return;
        const current=client;
        status='';pending=false;
        syncing=synchronize(syncStore,current.call,binding,approve,choice);
        try{
            const result=await syncing;
            if(!result){status='初回同期を保留中';return;}
            ready=true;conflict=false;last=result.at;linked=result.linked;
            if(!linked) calendar=empty();
            await ui.reload();
            if(linked && (!calendar.at || Date.now()-Date.parse(calendar.at)>55000 ||
               JSON.stringify(active().map(c=>c.id).sort())!==JSON.stringify(Object.keys(calendar.cursors).sort()))) await refresh(true);
        }catch(e){
            if(e.code==='login_required'||e.code==='owner_denied'){
                disconnect();
                await current.logout().catch(()=>{});
                status='再ログインしてください。';
                return;
            }
            conflict=e instanceof Conflict;
            status='同期保留 · '+e.message;
            pending=true;
            ui.notice(status);
        }finally{
            syncing=null;
            ui.redraw();
        }
    }
    function changed(){
        if(!ready) return;
        pending=true;
        clearTimeout(queued);
        queued=setTimeout(()=>{if(!conflict) sync();},1200);
    }
    function disconnect(){
        clearTimeout(queued);
        ready=false;binding=null;client=null;linked=false;conflict=false;pending=false;last='';status='';googleStatus='';calendar=empty();
    }
    async function restore(){
        if(!globalThis.isSecureContext||!navigator.locks||binding||restoring) return;
        restoring=true;
        const candidate=connection(dashboardProject,fetch,vault);
        try{
            const identity=await candidate.restore();
            if(!identity) return;
            client=candidate;binding=identity;
            await sync();
        }catch(e){
            status=e.code==='login_required'?'再ログインしてください。':'ログインを復元できません。通信を確認して再読み込みしてください。';
        }finally{
            restoring=false;
            ui.redraw();
        }
    }
    async function login(form){
        if(restoring||binding) return;
        const f=new FormData(form);
        const candidate=connection(dashboardProject,fetch,vault);
        const identity=await candidate.login(f.get('email').trim(),f.get('password'));
        await candidate.call('snapshot');
        try{
            if(f.has('remember')) await candidate.remember();
            else if(navigator.locks) await vault.lock(()=>vault.clear());
        }catch{
            ui.notice('ログイン状態を保存できません。このタブだけで接続します。');
        }
        form.reset();
        binding=identity;client=candidate;
        await sync();
    }
    async function keys(){
        const data=await client.call('keys/list');
        ui.modal('AI 連携と操作履歴',`<form id="issue"><p>必要な操作だけを許可してください。</p><div class="checks">
            ${data.operations.map(op=>`<label><input type="checkbox" name="scope" value="${esc(op)}">${esc(op)}</label>`).join('')}</div>
            <label>有効日数（1〜90）<input type="number" min="1" max="90" name="days" value="30" required></label><button class="primary">専用キーを発行</button></form>
            <h3>発行済みキー</h3>${data.keys.map(k=>`<div class="row"><small>${esc(k.id.slice(0,8))} · ${time(k.expires_at)} まで<br>${esc(k.scopes.join(' / '))}</small>${k.revoked_at?'失効済み':btn('失効','cloud:revoke:'+k.id,'subbtn')}</div>`).join('')||'<p>発行履歴はありません</p>'}
            <h3>直近の変更</h3>${data.audit.map(a=>`<p>${time(a.created_at)} · ${esc(a.operation)} · ${esc(a.receipt.id)}</p>`).join('')||'<p>履歴はありません</p>'}`);
    }
    async function issue(form){
        const f=new FormData(form),scopes=f.getAll('scope');
        if(!scopes.length) throw Error('操作を選択してください。');
        const result=await client.call('keys/issue',{scopes,days:Number(f.get('days'))});
        ui.modal('専用キーを発行しました',`<p>表示は今回だけです。接続先の秘密情報欄に保存してください。</p><textarea readonly rows="4">${esc(result.key)}</textarea>`);
    }
    async function action(key){
        if(key==='backup'||key==='copy'){
            const data=await syncStore.backup(key==='copy'?'cloud-copy:':'backup:');
            if(!data) throw Error('移行前バックアップはまだありません。');
            return ui.download(data,key==='copy'?'cloud-before-sync':'local-before-sync');
        }
        if(syncing || googleBusy) throw Error('同期中です。完了後に操作してください。');
        if(key==='logout'){
            const current=client;
            disconnect();
            ui.redraw();
            await current.logout();
        }else if(key==='sync') await sync();
        else if(key==='local'||key==='remote') await sync(key);
        else if(key==='download') ui.download((await client.call('snapshot')).payload,'cloud');
        else if(key==='calendar') await refresh(true);
        else if(key==='keys') await keys();
        else if(key.startsWith('revoke:') && confirm('このキーを失効しますか？')){
            await client.call('keys/revoke',{id:key.slice(7)});
            await keys();
        }else if(key==='connect'){
            const {url}=await client.call('google/begin');
            ui.modal('Google カレンダーと接続',`<p>認証後にこの画面へ戻り、「今すぐ同期」を押してください。</p><a target="_blank" rel="noopener noreferrer" href="${esc(url)}">Google で認証する</a>`);
        }else if(key==='disconnect' && confirm('サーバー上の Google 接続情報を削除しますか？')){
            await client.call('google/unlink');
            linked=false;googleStatus='';calendar=empty();ui.redraw();
        }
    }
    async function write(r,action,target,frequency,source){
        const calendarId=r.google?.calendar||target;
        if(!calendarId){
            if(frequency) throw Error('繰り返しには Google カレンダーを選択してください。');
            return false;
        }
        if(!active().find(c=>c.id===calendarId)?.writable) throw Error('このカレンダーへの書き込み権限を確認してください。');
        const {title,body,place,cat,start,end,allDay}=r;
        if(action!=='delete' && !allDay && start>=end) throw Error('終了時刻を開始より後に設定してください。');
        await client.call('google/write',{action,calendar:calendarId,id:r.google?.id,etag:r.google?.etag,
            requestId:source||r.id,event:{title,body,place,cat,start,end,allDay,frequency}});
        await refresh(true);
        return true;
    }
    async function visibility(id,checked){
        const ids=new Set(active().map(c=>c.id));
        if(checked) ids.add(id); else ids.delete(id);
        await ui.preference('calendars',[...ids]);
        await refresh(true);
    }
    return {settings,calendarTools,calendarSync,eventFields,restore,login,issue,action,changed,write,visibility,
        get events(){return calendar.events.filter(e=>active().some(c=>c.id===e.google.calendar));},
        get label(){return label();},
        get error(){return conflict||status.startsWith('同期保留')||googleStatus.startsWith('同期保留');},
        view(){if(linked && calendar.range?.start!==windowFor(ui.day()).start) refresh(true);},
        poll(){if(ready&&!conflict&&!syncing) sync();}
    };
}
