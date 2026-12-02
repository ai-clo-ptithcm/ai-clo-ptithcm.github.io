// Midterm credentials. Never expose the pepper or store plaintext passwords.
export const MIDTERM_CODE=/^MID-[0-9]{6}$/;
export function midtermPin(code:unknown){const s=String(code||'');return MIDTERM_CODE.test(s)?s.slice(4):null;}
export function defaultPassword(fullName:unknown){
  const last=String(fullName||'').trim().split(/\s+/).pop()||'';
  const s=last.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').replace(/[^a-zA-Z0-9]/g,'');
  if(!s)throw new Error('Tên sinh viên không tạo được mật khẩu mặc định.');
  return s[0].toUpperCase()+s.slice(1).toLowerCase()+'@1234';
}
export function generatePin(){
  const limit=4294000000;let n=0;
  do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=limit);
  return String(n%1000000).padStart(6,'0');
}
export async function credentialHash(studentId:string,password:string){
  const pepper=Deno.env.get('EXAM_PASSWORD_PEPPER');
  if(!pepper||pepper.length<32)throw new Error('Missing EXAM_PASSWORD_PEPPER');
  const encoder=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',encoder.encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,encoder.encode(studentId+'\u0000'+password));
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
export function constantEqual(a:string,b:string){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
