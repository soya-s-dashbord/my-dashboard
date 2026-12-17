import {validate,now,month} from './model.js';

const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
function stable(x){
    if(Array.isArray(x)) return x.map(stable);
    if(x && typeof x==='object') return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));
    return x;
}
export function projection(data){
    const {version,categories,settings={},items}=data;
    return structuredClone({version,categories,settings,items:items.filter(r=>r.type!=='event')});
}
export function withLocalEvents(data,local){
    const ids=new Set(data.categories.map(c=>c.id));
    const events=local.items.filter(r=>r.type==='event').map(r=>{
        if(ids.has(r.cat) || !r.cat) return r;
        const original=local.categories.find(c=>c.id===r.cat);
        const replacement=data.categories.find(c=>c.name===original?.name && c.color===original.color);
        return {...r,cat:replacement?.id||''};
    });
    return validate({...data,items:[...data.items,...events]});
}
export class Conflict extends Error {
    constructor(label){ super('同じ項目が両方で変更されています。同期を保留しました。 '+label); }
}
function reconcile(base,local,remote,label,choice){
    if(same(local,remote)||same(base,remote)) return local;
    if(same(local,base)) return remote;
    if(choice==='local') return local;
    if(choice==='remote') return remote;
    throw new Conflict(label);
}
function combine(base,local,remote,choice){
    const maps=[base,local,remote].map(list=>new Map(list.map(x=>[x.id,x])));
    const records=[];
    for(const id of new Set([...maps[1].keys(),...maps[2].keys()])){
        const [b,l,r]=maps.map(m=>m.get(id));
        const ref=l||r;
        const next=reconcile(b,l,r,(ref.title||ref.name).slice(0,40),choice);
        if(next) records.push(next);
    }
    return records;
}
export function merge(base,left,right,choice){
    const local=projection(left);
    if(!right){
        if(base) throw new Conflict('クラウドデータを確認してください。');
        return local;
    }
    const remote=projection(validate(right));
    if(!base){
        // Each new device generates independent IDs for the same starter categories.
        for(const c of local.categories){
            if(remote.categories.some(x=>x.id===c.id)) continue;
            const match=remote.categories.find(x=>x.name===c.name && x.color===c.color);
            if(!match || local.categories.some(x=>x.id===match.id)) continue;
            for(const r of local.items) if(r.cat===c.id) r.cat=match.id;
            Object.assign(c,match);
        }
    }
    const categories=combine(base?.categories||[],local.categories,remote.categories,choice);
    // Simultaneous completion on two offline devices can generate two UUIDs
    // for the same occurrence. Never silently keep both or discard edits.
    const previous=new Set(base?.items.map(r=>r.id)||[]);
    const newChildren=list=>new Map(list.filter(r=>r.parent&&!previous.has(r.id)).map(r=>[r.parent,r.id]));
    const leftChildren=newChildren(local.items);
    for (const [parent,rightId] of newChildren(remote.items)){
        const leftId=leftChildren.get(parent);
        if(!leftId || leftId===rightId) continue;
        if(!choice) throw new Conflict('繰り返しタスクの次回分');
        const losing=choice==='local'?remote:local;
        const drop=choice==='local'?rightId:leftId;
        if(losing.items.some(r=>r.parent===drop)) throw new Conflict('複数回の繰り返しを個別に確認してください。');
        losing.items=losing.items.filter(r=>r.id!==drop);
    }
    const items=combine(base?.items||[],local.items,remote.items,choice);
    const settings={};
    for(const k of ['theme','calendars']){
        const val=reconcile(base?.settings?.[k],local.settings[k],remote.settings[k],k,choice);
        if(val!==undefined) settings[k]=val;
    }
    for (const r of items) {
        if(!r.cat || categories.some(c=>c.id===r.cat)) continue;
        if(!choice) throw new Conflict('カテゴリの削除と項目の編集が競合しています。');
        const selected=(choice==='local'?local:remote).categories.find(c=>c.id===r.cat);
        if(selected) categories.push(selected);
        else r.cat='';
    }
    return validate({version:1,categories,items,settings});
}
export async function synchronize(store,call,binding,approve,choice){
    let {local,meta}=await store.read();
    if(meta && meta.binding!==binding) throw Error('このブラウザは別の接続先に紐づいています。別のブラウザプロファイルを使用してください。');
    for(let attempt=0;attempt<3;attempt++){
        const {payload,revision,linked}=await call('snapshot');
        if(!meta && !approve(local,payload)) return null;
        const merged=merge(meta?.base,local,payload,choice);
        const combined=withLocalEvents(merged,local);
        if(!meta || choice) await store.backupBeforeWrite(local,payload);
        try{
            if(!same(payload,merged)) await call('commit',{revision,payload:merged});
        }catch(e){
            if(e.code==='conflict' && !choice) continue;
            throw e;
        }
        const details={binding,base:merged,at:now()};
        try {
            await store.install(local,combined,details,meta,choice);
        } catch (error) {
            // The server acknowledged our exact snapshot, but the user kept
            // editing before IndexedDB could save the acknowledgement.
            if (error.code!=='local_changed' || !meta || choice ||
                same(payload,merged) || !same(projection(local),merged)) throw error;
            const latest=await store.read();
            if(!same(latest.meta,meta)) throw error;
            // Compare-and-swap only the sync base. Preserve all subsequent edits.
            await store.install(latest.local,latest.local,details,meta);
            if(attempt===2) throw error;
            local=latest.local;
            meta=details;
            continue;
        }
        return {data:combined,linked,at:details.at};
    }
    throw Error('ほかの端末が更新中です。再同期してください。');
}
// Only the browser-safe publishable key belongs here. Never trust a callback
// parameter or an editable login field to choose the recovery host.
export const dashboardProject=Object.freeze({
    url:'https://zyhdahsjwalbyamspbnp.supabase.co',
    key:'sb_publishable_hr7o0t2M545EYEU3f89oAg_SVhzIZbk'
});
export function siteRoot(href=location.href){
    const base=new URL('./',href);
    if(base.protocol!=='https:'&&base.origin!=='http://127.0.0.1:4178') throw Error('安全な接続で開いてください。');
    return base.href;
}
const expired='リンクが無効か、有効期限が切れています。新しいメールをリクエストしてください。';

export function takeRecovery(loc,history){
    const hash=new URLSearchParams(loc.hash.slice(1)), query=new URLSearchParams(loc.search);
    const callback=p=>p.get('type')==='recovery'||['access_token','refresh_token','error','error_code','code','token_hash'].some(k=>p.has(k));
    if(!callback(hash)&&!callback(query)) return null;
    history.replaceState(null,'',loc.pathname+'#settings');
    const token=hash.get('access_token');
    if(hash.get('type')!=='recovery'||!token||hash.has('error')||hash.has('error_code')||callback(query))
        return {error:expired};
    return {token};
}
async function recoveryRequest(path,method,body,token,fetcher){
    const headers={apikey:dashboardProject.key,'Content-Type':'application/json'};
    if(token) headers.Authorization='Bearer '+token;
    let res,data;
    try{
        res=await fetcher(dashboardProject.url+path,{method,headers,body:JSON.stringify(body),
            cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(30000)});
        data=await res.json();
    }catch{throw Error('通信できませんでした。接続を確認してください。');}
    if(res.status===429) throw Error('試行回数の上限です。時間をおいてもう一度お試しください。');
    if(!res.ok){
        if(data?.error_code==='same_password') throw Error('現在と異なるパスワードを入力してください。');
        if(data?.error_code==='weak_password') throw Error('より長く複雑なパスワードを入力してください。');
        throw Error(token?expired:'メールを送信できませんでした。時間をおいてお試しください。');
    }
    return data;
}
export function requestReset(email,fetcher=fetch){
    return recoveryRequest('/auth/v1/recover?redirect_to='+encodeURIComponent(siteRoot()),'POST',{email:email.trim()},null,fetcher);
}
export async function resetOwner(token,password,repeat,fetcher=fetch){
    if(!token) throw Error(expired);
    if(password!==repeat) throw Error('パスワードが一致しません。');
    if(password.length<8) throw Error('8文字以上で入力してください。');
    const user=await recoveryRequest('/auth/v1/user','GET',undefined,token,fetcher);
    // RLS exposes only the authenticated owner's own row.
    const owners=await recoveryRequest('/rest/v1/dashboard_owner?select=owner_id','GET',undefined,token,fetcher);
    if(!user?.id||!user.email||user.is_anonymous||owners?.[0]?.owner_id!==user.id) throw Error('所有者の再設定リンクを使用してください。');
    await recoveryRequest('/auth/v1/user','PUT',{password},token,fetcher);
    return user.email;
}

const errors={login_required:'再ログインしてください。',owner_denied:'所有者のアカウントを確認してください。',
google_reconnect:'Google カレンダーを再接続してください。',google_stale:'Google 側の予定が更新されました。同期して開き直してください。',
google_request:'Google の権限または予定を確認して再同期してください。',conflict:'同期中に更新されました。再同期してください。',
invalid_input:'入力内容と日時を確認してください。',too_large:'同期データが上限を超えています。'};
export function connection(config,fetcher=fetch,vault=null){
    let session,refreshing,remembered=false;
    async function post(path,body,token){
        const headers={'Content-Type':'application/json',apikey:config.key};
        if(token) headers.Authorization='Bearer '+token;
        const response=await fetcher(config.url+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
        if(response.status===204) return {};
        const result=await response.json();
        if(!response.ok) throw Object.assign(Error(errors[result.error]||'接続に失敗しました。設定と通信状態を確認してください。'),{code:result.error_code||result.error,status:response.status});
        return result;
    }
    const expiredSession=()=>Object.assign(Error(errors.login_required),{code:'login_required'});
    async function grant(type,body){
        const auth=await post('/auth/v1/token?grant_type='+type,body);
        if(!auth.access_token||!auth.user?.id||!Number.isFinite(auth.expires_in)) throw expiredSession();
        return {access:auth.access_token,refresh:auth.refresh_token,expires:Date.now()+auth.expires_in*1000,
            identity:config.url+'/'+auth.user.id, generation:session?.generation||crypto.randomUUID()};
    }
    async function current(){
        const saved=remembered?await vault.read():session;
        if(!saved || saved.generation!==session?.generation) throw expiredSession();
        if(saved.expires>Date.now()+60000) return saved;
        try{
            const next=await grant('refresh_token',{refresh_token:saved.refresh});
            if(next.identity!==saved.identity||!next.refresh) throw expiredSession();
            if(remembered) await vault.write(next);
            return next;
        }catch(e){
            if([400,401,403].includes(e.status)||e.code==='login_required'){
                if(remembered) await vault.clear();
                session=null;
                throw expiredSession();
            }
            throw e;
        }
    }
    async function access(){
        if(!session) throw expiredSession();
        refreshing??=(remembered?vault.lock(current):current()).finally(()=>refreshing=null);
        const result=await refreshing;
        if(!session||result.generation!==session.generation) throw expiredSession();
        session=result;
        return session.access;
    }
    return {
        async login(email,password){
            session=await grant('password',{email,password});
            return session.identity;
        },
        // Persist only after the Edge Function has accepted the owner.
        async remember(){
            if(!session?.refresh||!vault) throw expiredSession();
            await vault.lock(()=>vault.write(session));
            remembered=true;
        },
        async restore(){
            if(!vault) return;
            session=await vault.lock(()=>vault.read());
            if(!session) return;
            remembered=true;
            await access();
            return session.identity;
        },
        async call(path,body={}){
            return post('/functions/v1/dashboard/'+path,body,await access());
        },
        async logout(){
            const previous=session;
            session=null;
            if(remembered) await vault.lock(async()=>{
                if((await vault.read())?.generation===previous?.generation) await vault.clear();
            });
            if(previous) await post('/auth/v1/logout?scope=local',{},previous.access);
        }
    };
}
export function windowFor(day){
    return {start:month(day,-1),end:month(day,3)};
}
export function updateCalendar(previous,result,range){
    const calendars=result.calendars, cursors={}, events=[];
    for(const change of result.changes){
        const id=change.calendar;
        const rows=new Map();
        if(!change.reset) for(const e of previous.events) if(e.google.calendar===id) rows.set(e.id,e);
        for(const e of change.events){
            if(e.cancelled || e.start.slice(0,10)>=range.end || e.end.slice(0,10)<range.start) rows.delete(e.id);
            else rows.set(e.id,e);
        }
        events.push(...rows.values());
        cursors[id]=change.cursor;
    }
    return {calendars,events,cursors,range,at:now()};
}
