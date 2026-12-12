let dbPromise;function db(){return dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open("aiclo-essay-local-v1",1);r.onupgradeneeded=()=>r.result.createObjectStore("sessions");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function transact(mode,fn){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction("sessions",mode),req=fn(tx.objectStore("sessions"));tx.oncomplete=()=>resolve(req.result);tx.onerror=tx.onabort=()=>reject(tx.error||Error("Không lưu được phiên."));});}
export const save=(key,data)=>transact("readwrite",s=>s.put(data,key));
export const restore=key=>transact("readonly",s=>s.get(key));
export const clear=key=>transact("readwrite",s=>s.delete(key));