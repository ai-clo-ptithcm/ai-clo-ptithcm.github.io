import { createClient } from "jsr:@supabase/supabase-js@2.116.0";

const URL=Deno.env.get('SUPABASE_URL')!;
const SERVICE=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db=createClient(URL,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}});
const ORIGINS=new Set(['https://ai-clo-ptithcm.github.io','https://apmaths.github.io']);
const roles=new Set(['admin','exam_officer','teacher','proctor']);
function cors(req:Request){const o=req.headers.get('origin')||'';const ok=ORIGINS.has(o)||o.startsWith('http://localhost:')||o.startsWith('http://127.0.0.1:');return {'Access-Control-Allow-Origin':ok?o:'https://ai-clo-ptithcm.github.io','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json; charset=utf-8','Vary':'Origin'};}
function out(req:Request,b:any,s=200){return new Response(JSON.stringify(b),{status:s,headers:cors(req)});}
function password(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';const a=new Uint8Array(14);crypto.getRandomValues(a);return [...a].map(x=>chars[x%chars.length]).join('');}
async function admin(req:Request){const jwt=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');if(!jwt)throw Object.assign(new Error('Chưa đăng nhập.'),{status:401});const u=await db.auth.getUser(jwt);if(u.error||!u.data.user)throw Object.assign(new Error('Phiên đăng nhập không hợp lệ.'),{status:401});const p=await db.from('profiles').select('*').eq('id',u.data.user.id).maybeSingle();if(p.error)throw p.error;if(!p.data?.active||p.data.system_role!=='admin')throw Object.assign(new Error('Chỉ Admin hệ thống được quản lý tài khoản.'),{status:403});return {user:u.data.user,profile:p.data};}
async function log(actorId:string,action:string,userId:string,payload:any){await db.from('audit_logs').insert({actor_user_id:actorId,action,entity_type:'profile',entity_id:userId,payload});}
async function protectLastAdmin(targetId:string,newRole:string,newActive:boolean){const target=await db.from('profiles').select('system_role,active').eq('id',targetId).single();if(target.error)throw target.error;if(target.data.system_role==='admin'&&target.data.active&&(newRole!=='admin'||!newActive)){const c=await db.from('profiles').select('id',{count:'exact',head:true}).eq('system_role','admin').eq('active',true);if((c.count||0)<=1)throw Object.assign(new Error('Không thể vô hiệu hóa hoặc hạ quyền Admin hoạt động cuối cùng.'),{status:409});}}

// New staff use a one-time activation code; the shared initial phrase is never an Auth password.
async function hash(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');}
function activationCode(){return Array.from(crypto.getRandomValues(new Uint8Array(24))).map(x=>x.toString(16).padStart(2,'0')).join('');}
async function createStaff(a:any,b:any){
 const email=String(b.email||'').trim().toLowerCase(),fullName=String(b.fullName||'').trim(),role=String(b.role||'teacher');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!fullName||fullName.length>160||!['teacher','admin'].includes(role))throw Object.assign(new Error('Họ tên, email hoặc vai trò không hợp lệ.'),{status:400});
 const code=activationCode(),r=await db.auth.admin.createUser({email,password:activationCode()+password(),email_confirm:true,user_metadata:{full_name:fullName},app_metadata:{exam_activation_hash:await hash(code),exam_activation_until:Date.now()+7*86400000}});
 if(r.error)throw r.error;
 const up=await db.from('profiles').update({email,full_name:fullName,system_role:role,active:false}).eq('id',r.data.user.id).select('id').single();
 if(up.error){await db.auth.admin.deleteUser(r.data.user.id);throw up.error;}
 await log(a.user.id,'staff_create',r.data.user.id,{email,role,pendingActivation:true});
 return {ok:true,userId:r.data.user.id,email,fullName,role,activationCode:code};
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors(req)});
 if(req.method!=='POST')return out(req,{error:'Method not allowed'},405);
 try{
 const a=await admin(req),b=await req.json().catch(()=>({})),action=String(b.action||'');
 if(action==='create')return out(req,await createStaff(a,b));
 if(action==='create-bulk'){
  if(!Array.isArray(b.rows)||!b.rows.length||b.rows.length>20)return out(req,{error:'Mỗi lượt tối đa 20 tài khoản.'},400);
  const results=[];for(const row of b.rows){try{results.push(await createStaff(a,{...row,role:'teacher'}));}catch(e){results.push({ok:false,email:String(row.email||''),error:String((e as any)?.message||'Không tạo được tài khoản.')});}}return out(req,{results});
 }
 if(action==='update'){
  const userId=String(b.userId||''),role=String(b.role||''),active=b.active===true;
  if(!userId||!roles.has(role))return out(req,{error:'Dữ liệu không hợp lệ.'},400);
  // Avoid self-lock and concurrent demotion of all admins; existing admins cannot demote themselves.
  if(userId===a.user.id&&(role!=='admin'||!active))return out(req,{error:'Không tự hạ quyền hoặc khóa tài khoản Admin đang dùng.'},409);
  await protectLastAdmin(userId,role,active);
  const u=await db.auth.admin.getUserById(userId);if(u.error)throw u.error;
  if(active&&u.data.user?.app_metadata?.exam_activation_hash)return out(req,{error:'Giảng viên phải kích hoạt và đổi mật khẩu trước.'},409);
  const fullName=String(b.fullName||'').trim();
  const patch:any={system_role:role,active};if(fullName)patch.full_name=fullName.slice(0,160);
  const r=await db.from('profiles').update(patch).eq('id',userId).select().single();if(r.error)throw r.error;
  await log(a.user.id,'staff_update',userId,{role,active});return out(req,{ok:true,profile:r.data});
 }
 if(action==='reset-password'){
  const userId=String(b.userId||'');if(!userId)return out(req,{error:'Thiếu tài khoản.'},400);
  const u=await db.auth.admin.getUserById(userId);if(u.error)throw u.error;
  if(u.data.user?.app_metadata?.exam_activation_hash){
   const code=activationCode(),r=await db.auth.admin.updateUserById(userId,{app_metadata:{exam_activation_hash:await hash(code),exam_activation_until:Date.now()+7*86400000}});if(r.error)throw r.error;
   return out(req,{ok:true,activationCode:code});
  }
  const temp=password(),r=await db.auth.admin.updateUserById(userId,{password:temp});if(r.error)throw r.error;
  await log(a.user.id,'staff_password_reset',userId,{});return out(req,{ok:true,temporaryPassword:temp});
 }
 return out(req,{error:'Action không hợp lệ.'},400);
 }catch(e){console.error(e);const s=Number((e as any)?.status||500);return out(req,{error:s>=500?'Máy chủ đang gặp lỗi.':String((e as any)?.message||'Có lỗi xảy ra.')},s);}
});
