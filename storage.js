import { fresh, validate } from './model.js';
const path=new URL('./',import.meta.url).pathname;
export const storagePrefix=path==='/'?'my-dashboard-':'my-dashboard:'+path+':';
const open = new Promise((resolve, reject) => {
    const req = indexedDB.open(storagePrefix+'local-v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('dashboard');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
});
const bc = 'BroadcastChannel' in window ? new BroadcastChannel(storagePrefix+'changed') : null;
export const listen = f => bc?.addEventListener('message', f);
// Network calls stay outside IndexedDB transactions. Check the exact local
// snapshot again before installing a response, including cross-tab changes.
async function syncTransaction(install) {
    const db = await open;
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('dashboard',install?'readwrite':'readonly');
        const store=tx.objectStore('dashboard');
        const local=store.get('state'), meta=store.get('cloud-base');
        let error;
        meta.onsuccess=()=>{
            if(!install) return;
            try{ install(store,local.result,meta.result); }
            catch(e){error=e;tx.abort();}
        };
        tx.onabort=()=>reject(error||tx.error||Error('同期を中断しました。'));
        tx.oncomplete=()=>{
            if(install) bc?.postMessage(1);
            resolve({local:local.result,meta:meta.result});
        };
    });
}
export const syncStore={
    read:()=>syncTransaction(),
    install:(original,data,meta,prior,choice)=>syncTransaction((store,local,last)=>{
        if(JSON.stringify(last)!==JSON.stringify(prior))
            throw Error('別の画面で同期されました。もう一度同期してください。');
        if(JSON.stringify(original)!==JSON.stringify(local))
            throw Object.assign(Error('同期中に端末の内容が変わりました。もう一度同期してください。'), {code:'local_changed'});
        store.put(validate(data),'state');
        store.put(meta,'cloud-base');
    }),
    backupBeforeWrite:(original,remote)=>syncTransaction((store,local)=>{
        if(JSON.stringify(original)!==JSON.stringify(local)) throw Error('移行中に端末の内容が変わりました。再同期してください。');
        const at=new Date().toISOString();
        store.put(local,'backup:'+at);
        if(remote) store.put(remote,'cloud-copy:'+at);
    }),
    async backup(prefix='backup:'){
        const db=await open;
        return new Promise((resolve,reject)=>{
            const req=db.transaction('dashboard').objectStore('dashboard')
                .openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'),'prev');
            req.onsuccess=()=>resolve(req.result?.value);
            req.onerror=()=>reject(req.error);
        });
    }
};
export async function transact(change) {
    const db = await open;
    return new Promise((resolve, reject) => {
        const tx = db.transaction('dashboard', 'readwrite'), os = tx.objectStore('dashboard'), q = os.get('state');
        let data, err, wrote = false;
        q.onsuccess = () => {
            try {
                data = q.result || fresh();
                if (change)
                    data = change(data) || data;
                if (change || !q.result) {
                    os.put(validate(data), 'state');
                    wrote = true;
                }
            }
            catch (e) {
                err = e;
                tx.abort();
            }
        };
        tx.oncomplete = () => {
            if (wrote)
                bc?.postMessage(1);
            resolve(data);
        };
        tx.onabort = () => reject(err || tx.error || Error('保存を中断しました。'));
        tx.onerror = () => { };
    });
}
