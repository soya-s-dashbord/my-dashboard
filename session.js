// Keep auth separate from dashboard data, sync, backups and the PWA cache.
// AES-GCM protects against copying a ciphertext alone, not hostile same-origin JS.
const name='my-dashboard:zyhdahsjwalbyamspbnp:'+new URL('./',import.meta.url).pathname;
let opening;
async function record(mode,operation){
    opening??=new Promise((resolve,reject)=>{
        const req=indexedDB.open(name,1);
        req.onupgradeneeded=()=>req.result.createObjectStore('auth');
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
    });
    const db=await opening;
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('auth',mode);
        const req=operation(tx.objectStore('auth'));
        tx.oncomplete=()=>resolve(req.result);
        tx.onabort=()=>reject(tx.error);
    });
}
export const vault={
    lock:fn=>navigator.locks.request(name,fn),
    clear:()=>record('readwrite',store=>store.delete('session')),
    async write(session){
        const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const bytes=new TextEncoder().encode(JSON.stringify(session));
        const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes);
        await record('readwrite',store=>store.put({key,iv,sealed},'session'));
    },
    async read(){
        const entry=await record('readonly',store=>store.get('session'));
        if(!entry) return null;
        try{
            const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv},entry.key,entry.sealed);
            return JSON.parse(new TextDecoder().decode(bytes));
        }catch{
            await this.clear();
            return null;
        }
    }
};
