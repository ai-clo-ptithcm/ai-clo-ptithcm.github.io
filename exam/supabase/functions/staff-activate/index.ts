import { createClient } from "jsr:@supabase/supabase-js@2.116.0";
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://ai-clo-ptithcm.github.io','https://apmaths.github.io']);
const headers=(req:Request)=>({'Access-Control-Allow-Origin':origins.has(req.headers.get('origin')||'')?req.headers.get('origin')!:'https://ai-clo-ptithcm.github.io','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Vary':'Origin'});
const out=(req:Request,body:any,status=200)=>new Response(JSON.stringify(body),{status,headers:headers(req)});
async function hash(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');}
function equal(a:string,b:string){if(a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:headers(req)});
 if(req.method!=='POST')return out(req,{error:'Method not allowed'},405);
 const invalid=()=>out(req,{error:'Thông tin kích hoạt không hợp lệ hoặc đã hết hạn.'},400);
 try{
 const b=await req.json(),email=String(b.email||'').trim().toLowerCase(),code=String(b.activationCode||'').trim().toLowerCase(),password=String(b.password||'');
 if(email.length>254||!email||!/^[a-f0-9]{48}$/.test(code)||b.initialPassword!=='Ptithcm'||password.length<12||password.length>128||password.toLowerCase().includes('ptithcm'))return invalid();
 const p=await db.from('profiles').select('id,active').eq('email',email).maybeSingle();if(p.error||!p.data||p.data.active)return invalid();
 const u=await db.auth.admin.getUserById(p.data.id),meta=u.data.user?.app_metadata||{};
 if(u.error||typeof meta.exam_activation_hash!=='string'||Number(meta.exam_activation_until)<Date.now()||!equal(meta.exam_activation_hash,await hash(code)))return invalid();
 // No valid shared-password session exists. Keep profile inactive until the private password has been installed.
 const r=await db.auth.admin.updateUserById(p.data.id,{password,app_metadata:{exam_activation_hash:null,exam_activation_until:null}});if(r.error)throw r.error;
 const v=await db.from('profiles').update({active:true}).eq('id',p.data.id).eq('active',false).select('id').single();if(v.error)throw v.error;
 await db.from('audit_logs').insert({actor_user_id:p.data.id,action:'staff_activated',entity_type:'profile',entity_id:p.data.id,payload:{}});
 return out(req,{ok:true});
 }catch(e){console.error('staff activation failed');return out(req,{error:'Không thể kích hoạt. Liên hệ Admin.'},500);}
});
