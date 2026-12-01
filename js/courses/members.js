/* AI-CLO PTITHCM V11 — course members / class list module. */
(() => {
'use strict';

const oldUsers=window.users;
const teacherRoles=['teacher','lecturer','giangvien'];
const roleLabel=r=>r==='admin'?'Admin':teacherRoles.includes(r)?'Giảng viên':'Sinh viên';
const memberTime=value=>{if(!value)return'Chưa từng đăng nhập';const seconds=Math.max(0,(Date.now()-new Date(value).getTime())/1000);if(seconds<90)return'Vừa xong';if(seconds<3600)return`${Math.floor(seconds/60)} phút trước`;if(seconds<86400)return`${Math.floor(seconds/3600)} giờ trước`;if(seconds<172800)return'Hôm qua';if(seconds<2592000)return`${Math.floor(seconds/86400)} ngày trước`;return new Date(value).toLocaleString('vi-VN')};

async function openClassMembershipManager(members,memberType='students'){
 const subject=activeSubject();
 let profiles=[];
 try{
  profiles=await q('profiles','id,full_name,email,mssv,role,is_active',x=>x.order('full_name'));
 }catch(ex){return err(ex)}
 const currentIds=new Set(members.map(m=>m.user_id));
 const wanted=p=>memberType==='teachers'?teacherRoles.includes(p.role):p.role==='student';
 const scopedMembers=members.filter(m=>memberType==='teachers'?teacherRoles.includes(m.role):m.role==='student');
 const eligible=profiles.filter(p=>wanted(p)&&p.is_active!==false&&!currentIds.has(p.id));
 modal(`Thành viên · ${subject?.name||'Học phần'}`,`<div class="class-manager v1053-class-manager">
  <div class="class-column">
   <h4>Thêm tài khoản đã có vào lớp</h4>
   <p class="hint">Chỉ chọn tài khoản đã tồn tại trong hệ thống. Trang này không tạo tài khoản mới.</p>
   ${memberType==='students'?'<section class="panel"><h4>Nhập danh sách Excel / CSV</h4><p class="hint">Chỉ thêm sinh viên đã có tài khoản; không tạo mới, không đổi mật khẩu.</p><input id="classRosterFile" type="file" accept=".xlsx,.xls,.csv,.tsv"><div id="classRosterPreview"></div><button id="classRosterAdd" class="primary" type="button" disabled>Thêm từ file</button></section>':''}
   <input id="memberSearch" placeholder="Tìm tên, email, MSSV…">
   <div id="candidateList" class="member-list"></div>
   <button id="addSelectedMembers" class="primary">+ Thêm vào lớp</button>
  </div>
  <div class="class-column">
   <h4>${memberType==='teachers'?'Giảng viên':'Sinh viên'} hiện tại (${scopedMembers.length})</h4>
   <div class="member-list">${scopedMembers.map(m=>{let p=profiles.find(x=>x.id===m.user_id);return `<div class="member-item"><span><b>${esc(p?.full_name||m.user_id)}</b><small>${esc(p?.email||'')}${p?.mssv?` · ${esc(p.mssv)}`:''}</small></span><button class="danger" data-remove-member="${m.id}">Gỡ</button></div>`}).join('')||'<div class="empty">Chưa có thành viên.</div>'}</div>
  </div>
 </div>`);
 const draw=list=>$('#candidateList').innerHTML=list.map(p=>`<label class="member-item"><input type="checkbox" value="${p.id}"><span><b>${esc(p.full_name)}</b><small>${esc(p.email)} · ${esc(p.mssv||roleLabel(p.role))}</small></span></label>`).join('')||'<div class="empty">Không còn tài khoản phù hợp để thêm.</div>';
 draw(eligible);
 const fileInput=$('#classRosterFile');
 if(fileInput){
  const preview=$('#classRosterPreview'),button=$('#classRosterAdd'),sid=subject?.id||state.subjectId;
  let selected=[],token=0;
  fileInput.onchange=async e=>{
   const t=++token;selected=[];button.disabled=true;preview.textContent='Đang đối chiếu MSSV/email…';
   try{
    const parsed=await window.AICLO_ROSTER.read(e.target.files[0],{membership:true});
    const key=window.AICLO_ROSTER.key,ids=[...new Set(parsed.rows.flatMap(r=>r.mssv?[r.mssv,r.mssv.toUpperCase(),r.mssv.toLowerCase()]:[]))],emails=[...new Set(parsed.rows.map(r=>r.email).filter(Boolean))];
    const found=new Map();
    for(const [col,values] of [['mssv',ids],['email',emails]]){
     for(let i=0;i<values.length;i+=50){
      const {data,error}=await db.from('profiles').select('id,full_name,email,mssv,role,is_active').in(col,values.slice(i,i+50));
      if(error)throw error;for(const p of data||[])found.set(p.id,p);
     }
    }
    if(t!==token)return;
    const byId=new Map(),byEmail=new Map();
    for(const p of found.values()){
     if(p.mssv){const k=key(p.mssv),g=byId.get(k)||[];g.push(p);byId.set(k,g);}
     if(p.email){const k=key(p.email),g=byEmail.get(k)||[];g.push(p);byEmail.set(k,g);}
    }
    const report=[],seen=new Set();
    for(const r of parsed.rows){
     const idMatches=r.mssv?byId.get(key(r.mssv))||[]:[],emailMatches=r.email?byEmail.get(key(r.email))||[]:[];
     const matches=r.mssv?idMatches:emailMatches;
     let p=matches.length===1?matches[0]:null,status;
     if(matches.length>1||emailMatches.length>1||(p&&emailMatches.length&&emailMatches[0].id!==p.id))status='Trùng hoặc mâu thuẫn MSSV/email';
     else if(!p)status='Chưa có tài khoản khớp';
     else if(p.role!=='student')status='Không phải tài khoản sinh viên';
     else if(p.is_active===false)status='Tài khoản bị khóa';
     else if(currentIds.has(p.id))status='Đã có trong lớp';
     else if(seen.has(p.id))status='Trùng tài khoản trong file';
     else{status='Sẽ thêm';seen.add(p.id);selected.push(p);}
     report.push({r,p,status});
    }
    preview.innerHTML='<p><b>'+selected.length+' sinh viên có thể thêm</b> · '+(report.length-selected.length)+' dòng bỏ qua · '+parsed.issues.length+' dòng không hợp lệ</p><div class="table-wrap" style="max-height:220px;overflow:auto"><table><thead><tr><th>MSSV</th><th>Họ tên</th><th>Kết quả</th></tr></thead><tbody>'+report.map(x=>'<tr><td>'+esc(x.r.mssv||x.r.email)+'</td><td>'+esc(x.p?.full_name||x.r.full_name)+'</td><td>'+esc(x.status)+'</td></tr>').join('')+'</tbody></table></div>'+(parsed.issues.length?'<details><summary>Dòng lỗi</summary>'+parsed.issues.map(x=>'<p>Dòng '+x.row+': '+esc(x.reason)+'</p>').join('')+'</details>':'');
    button.disabled=!selected.length;
   }catch(ex){if(t!==token)return;preview.textContent=ex.message;err(ex);}
  };
  button.onclick=async()=>{
   if(!selected.length||state.subjectId!==sid||role()!=='admin')return toast('Vui lòng mở lại đúng học phần.',true);
   if(!await confirmAction('Thêm sinh viên',`Thêm ${selected.length} sinh viên đã có tài khoản vào học phần ${subject?.name||''}?`,{confirmLabel:'Thêm vào lớp'}))return;
   button.disabled=true;fileInput.disabled=true;
   try{
    const rows=selected.map(p=>({subject_id:sid,user_id:p.id,role:'student'}));
    const {error}=await db.from('subject_members').upsert(rows,{onConflict:'subject_id,user_id',ignoreDuplicates:true});
    if(error)throw error;closeModal();toast('Đã xử lý danh sách '+rows.length+' sinh viên; thành viên cũ được giữ nguyên');render();
   }catch(ex){err(ex);button.disabled=false;fileInput.disabled=false;}
  };
 }
 $('#memberSearch').oninput=e=>{let s=e.target.value.toLowerCase();draw(eligible.filter(p=>[p.full_name,p.email,p.mssv].some(v=>String(v||'').toLowerCase().includes(s))))};
 $('#addSelectedMembers').onclick=async()=>{
  let ids=$$('#candidateList input:checked').map(x=>x.value);if(!ids.length)return toast('Chưa chọn tài khoản',true);
  let rows=profiles.filter(p=>ids.includes(p.id)).map(p=>({subject_id:state.subjectId,user_id:p.id,role:p.role}));
  let {error}=await db.from('subject_members').upsert(rows,{onConflict:'subject_id,user_id'});if(error)return err(error);
  closeModal();toast(`Đã thêm ${rows.length} thành viên vào lớp`);render();
 };
 $$('[data-remove-member]').forEach(b=>b.onclick=async()=>{
  if(!await confirmAction('Gỡ khỏi lớp','Gỡ tài khoản này khỏi học phần hiện tại? Tài khoản hệ thống sẽ không bị xóa.',{confirmLabel:'Gỡ khỏi lớp',danger:true}))return;
  let {error}=await db.from('subject_members').delete().eq('id',b.dataset.removeMember);if(error)return err(error);
  closeModal();toast('Đã gỡ thành viên khỏi lớp');render();
 });
}

window.users=async function(c){
 if(role()!=='admin'||state.space!=='course')return oldUsers(c);
 if(!state.subjectId){c.replaceChildren(empty());return}
 const subject=activeSubject();
 const members=await q('subject_members','id,user_id,subject_id,role',x=>x.eq('subject_id',state.subjectId));
 const memberIds=[...new Set(members.map(m=>m.user_id).filter(Boolean))];
 const profiles=memberIds.length?await q('profiles','id,full_name,email,mssv,role,is_active,last_login_at',x=>x.in('id',memberIds).order('full_name')):[];
 const memberIdsSet=new Set(memberIds);
 const classProfiles=profiles.filter(p=>memberIdsSet.has(p.id)&&p.role==='student');
 const membership=new Map(members.map(m=>[m.user_id,m]));

 if($('#usersNavLabel'))$('#usersNavLabel').textContent='Danh sách lớp';
 if($('#pageTitle'))$('#pageTitle').textContent='Danh sách lớp';
 if($('#pageSub'))$('#pageSub').textContent=`Thành viên thuộc ${subject?.name||'học phần hiện tại'}`;

 const total=classProfiles.length;
 const students=classProfiles.filter(p=>p.role==='student').length;
 const locked=classProfiles.filter(p=>p.is_active===false).length;
 c.innerHTML=`<div class="stats v1053-class-stats">
   <div class="stat"><small>Tổng sinh viên</small><b>${students}</b></div>
   <div class="stat"><small>Đang hoạt động</small><b>${students-locked}</b></div>
   <div class="stat"><small>Đang bị khóa</small><b>${locked}</b></div>
  </div>
  <div class="toolbar v1053-class-toolbar">
   <input id="classMemberSearch" placeholder="Tìm sinh viên…">
   <select id="classMemberStatus"><option value="all">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="locked">Đã khóa</option></select>
   <button id="manageCurrentClass" class="primary">+ Thêm / bớt sinh viên</button>
  </div>
  <div class="panel table-wrap v1053-class-table"><table><thead><tr><th>Họ tên</th><th>Email / MSSV</th><th>Đăng nhập gần nhất</th><th>Trạng thái</th><th></th></tr></thead><tbody id="classMemberRows"></tbody></table></div>`;

 const draw=()=>{
  const s=$('#classMemberSearch').value.toLowerCase(),sf=$('#classMemberStatus').value;
  const list=classProfiles.filter(p=>[p.full_name,p.email,p.mssv].some(v=>String(v||'').toLowerCase().includes(s))).filter(p=>sf==='all'||(sf==='active'?p.is_active!==false:p.is_active===false));
  $('#classMemberRows').innerHTML=list.map(p=>`<tr class="${p.is_active===false?'account-locked':''}"><td><b>${esc(p.full_name)}</b></td><td>${esc(p.email)}<br><small>${esc(p.mssv||'')}</small></td><td>${esc(memberTime(p.last_login_at))}</td><td><span class="badge ${p.is_active===false?'red':'green'}">${p.is_active===false?'Đã khóa':'Hoạt động'}</span></td><td class="row-actions"><button class="danger" data-remove-class-member="${membership.get(p.id)?.id||''}">Gỡ</button></td></tr>`).join('')||'<tr><td colspan="5" class="empty">Không có sinh viên phù hợp.</td></tr>';
 };
 draw();
 $('#classMemberSearch').oninput=draw;$('#classMemberStatus').onchange=draw;
 $('#manageCurrentClass').onclick=()=>openClassMembershipManager(members);
 $('#classMemberRows').onclick=async e=>{
  const b=e.target.closest('[data-remove-class-member]');if(!b||!b.dataset.removeClassMember)return;
  if(!await confirmAction('Gỡ khỏi lớp','Gỡ tài khoản này khỏi học phần hiện tại? Tài khoản hệ thống vẫn được giữ nguyên.',{confirmLabel:'Gỡ khỏi lớp',danger:true}))return;
  let {error}=await db.from('subject_members').delete().eq('id',b.dataset.removeClassMember);if(error)return err(error);
  toast('Đã gỡ thành viên khỏi lớp');render();
 };
};

window.AICLO_COURSE_MEMBERS=Object.freeze({openManager:openClassMembershipManager});
})();
