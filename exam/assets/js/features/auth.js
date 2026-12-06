import { signInStaff,signOutStaff,getStaffContext,invokeFunction } from '../core/supabase.js';
import { studentApi,getDeviceId } from '../services/student-api.js';
import { bootstrapService } from '../services/bootstrap.js';
import { setState } from '../state.js';
import { navigate } from '../router.js';
import { toast,setBusy,errorMessage,escapeHtml } from '../core/ui.js';

export function renderAuth(root,mode='student'){
  root.innerHTML=`<section class="auth-shell">
    <div class="auth-brand"><div class="brand-mark"><strong>AI-CLO</strong><span>EXAM</span></div><h1>Hỗ trợ kiểm tra giữa kỳ</h1><p>Giảng viên tổ chức kiểm tra; sinh viên vào làm bài bằng tài khoản tạm thời của từng bài kiểm tra.</p></div>
    <div class="auth-panel"><div class="auth-card">
      <div class="segmented" style="margin-bottom:20px;width:100%"><button data-mode="student" class="${mode==='student'?'active':''}" style="flex:1">Sinh viên</button><button data-mode="staff" class="${mode==='staff'?'active':''}" style="flex:1">Giảng viên</button></div>
      <div data-auth-body></div>
    </div></div>
  </section>`;
  root.querySelectorAll('[data-mode]').forEach(btn=>btn.addEventListener('click',()=>renderAuth(root,btn.dataset.mode)));
  if(mode==='staff') mountStaff(root.querySelector('[data-auth-body]')); else mountStudent(root.querySelector('[data-auth-body]'));
}

function mountStaff(host){
  host.innerHTML=`<div class="stack"><div><h2>Đăng nhập giảng viên</h2><p class="muted">Quản lý bài kiểm tra và kết quả trong phạm vi được cấp quyền.</p></div><form id="staff-login" class="stack"><div class="field"><label>Email</label><input class="input" name="email" type="email" autocomplete="username" required></div><div class="field"><label>Mật khẩu</label><input class="input" name="password" type="password" autocomplete="current-password" required></div><button class="btn btn-primary" type="submit">Đăng nhập</button></form><div class="alert">Tài khoản phải được Admin kích hoạt trước khi sử dụng hệ thống thi.</div><button type="button" class="btn btn-secondary" data-activate>Kích hoạt tài khoản lần đầu</button><div data-bootstrap-slot></div></div>`;
  host.querySelector('#staff-login').addEventListener('submit',async e=>{e.preventDefault();const btn=e.currentTarget.querySelector('button[type=submit]');setBusy(btn,true);try{const fd=new FormData(e.currentTarget);await signInStaff(fd.get('email'),fd.get('password'));const {session,profile}=await getStaffContext();if(!profile?.active){await signOutStaff();throw new Error('Tài khoản chưa được Admin kích hoạt.');}setState({staff:session,profile});navigate('/');}catch(err){toast(errorMessage(err),'error');}finally{setBusy(btn,false);}});
  host.querySelector('[data-activate]').onclick=()=>mountActivation(host);
  mountBootstrap(host.querySelector('[data-bootstrap-slot]'));
}

async function mountBootstrap(slot){
  try{
    const status=await bootstrapService.status();
    if(!status?.available){slot.innerHTML='';return;}
    slot.innerHTML=`<div class="card stack first-admin-card"><div><strong>Khởi tạo Admin đầu tiên</strong><div class="muted">Chỉ xuất hiện khi hệ thống chưa có tài khoản. Sau khi tạo thành công chức năng này tự khóa.</div></div><form id="first-admin-form" class="stack"><div class="field"><label>Họ và tên</label><input class="input" name="fullName" autocomplete="name" required></div><div class="field"><label>Email</label><input class="input" name="email" type="email" autocomplete="email" required></div><div class="field"><label>Mật khẩu mới</label><input class="input" name="password" type="password" minlength="12" autocomplete="new-password" required><div class="muted">Tối thiểu 12 ký tự.</div></div><div class="field"><label>Mã bootstrap một lần</label><input class="input" name="bootstrapCode" autocomplete="one-time-code" required></div><button class="btn btn-primary" type="submit">Tạo Admin đầu tiên</button></form></div>`;
    slot.querySelector('#first-admin-form')?.addEventListener('submit',async e=>{
      e.preventDefault();const form=e.currentTarget,btn=form.querySelector('button[type=submit]');setBusy(btn,true,'Đang khởi tạo…');
      try{
        const fd=new FormData(form);const email=String(fd.get('email')||'').trim();const password=String(fd.get('password')||'');
        await bootstrapService.createFirstAdmin({email,fullName:String(fd.get('fullName')||'').trim(),password,bootstrapCode:String(fd.get('bootstrapCode')||'').trim()});
        toast('Đã tạo Admin đầu tiên. Đang đăng nhập…','success',5000);
        await signInStaff(email,password);const {session,profile}=await getStaffContext();if(!profile?.active||profile.system_role!=='admin')throw new Error('Tài khoản Admin chưa sẵn sàng.');
        setState({staff:session,profile});navigate('/');
      }catch(err){toast(errorMessage(err),'error',6000);setBusy(btn,false);}
    });
  }catch{slot.innerHTML='';}
}

function mountStudent(host){
  host.innerHTML=`<div class="stack"><div><h2>Vào bài kiểm tra</h2><p class="muted">Nhập PIN 6 chữ số do giảng viên cung cấp, MSSV và mật khẩu tạm thời.</p></div><form id="student-login" class="stack"><div class="field" data-pin-field><label>PIN bài kiểm tra</label><input class="input" name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required></div><div class="field"><label>MSSV</label><input class="input" name="studentCode" autocomplete="off" spellcheck="false" required></div><div class="field"><label data-password-label>Mật khẩu</label><input class="input" name="accessCode" type="password" autocomplete="current-password" spellcheck="false" required></div><button class="btn btn-primary" type="submit">Vào bài kiểm tra</button><label class="choice-row"><input type="checkbox" name="legacy"> Dùng mã thi cũ (không có PIN)</label></form><p class="muted">Tài khoản chỉ dùng cho bài kiểm tra được cấp. Nếu chưa được đổi mật khẩu, dùng tên cuối không dấu + @1234, ví dụ Minh@1234.</p></div>`;
  const form=host.querySelector('#student-login'),pin=form.elements.pin,legacy=form.elements.legacy;
  legacy.onchange=()=>{pin.required=!legacy.checked;pin.disabled=legacy.checked;host.querySelector('[data-pin-field]').hidden=legacy.checked;host.querySelector('[data-password-label]').textContent=legacy.checked?'Mã thi cũ':'Mật khẩu';};
  form.addEventListener('submit',async e=>{e.preventDefault();const btn=form.querySelector('button[type=submit]');setBusy(btn,true);try{const fd=new FormData(form);const data=await studentApi.login(String(fd.get('studentCode')||''),String(fd.get('accessCode')||''),getDeviceId(),legacy.checked?'':String(fd.get('pin')||''));if(data.status==='submitted'){host.innerHTML=`<div class="stack"><h2>Đã nộp bài</h2><p><strong>${escapeHtml(data.student?.fullName||'')}</strong></p><p>${escapeHtml(data.exam?.name||'')}</p>${data.scoreVisible?`<div class="stat-value">${escapeHtml(data.score)}</div>`:'<div class="alert">Kết quả chưa được công bố.</div>'}</div>`;return;}setState({studentSession:data});navigate('/student');}catch(err){toast(errorMessage(err),'error');}finally{setBusy(btn,false);}});
}

function mountActivation(host){
 host.innerHTML=`<form id="activate-staff" class="stack"><h2>Kích hoạt tài khoản giảng viên</h2><p>Nhập mật khẩu khởi tạo và mã kích hoạt riêng do Admin cấp, sau đó đặt mật khẩu mới.</p><label>Email<input class="input" type="email" name="email" required></label><label>Mật khẩu khởi tạo<input class="input" type="password" name="initialPassword" required></label><label>Mã kích hoạt<input class="input" name="activationCode" autocomplete="off" required></label><label>Mật khẩu mới (ít nhất 12 ký tự)<input class="input" type="password" name="password" minlength="12" maxlength="128" autocomplete="new-password" required></label><button class="btn btn-primary" type="submit">Kích hoạt</button><button class="btn btn-secondary" type="button" data-back>Quay lại đăng nhập</button></form>`;
 host.querySelector('[data-back]').onclick=()=>mountStaff(host);
 host.querySelector('form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,btn=form.querySelector('[type=submit]');setBusy(btn,true);try{const data=Object.fromEntries(new FormData(form));await invokeFunction('staff-activate',data);toast('Đã kích hoạt. Đăng nhập bằng mật khẩu mới.','success');mountStaff(host);}catch(err){toast(errorMessage(err),'error');}finally{setBusy(btn,false);}};
}
