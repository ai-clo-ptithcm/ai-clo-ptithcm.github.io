import { getExam,getMembership,listSessions,updateExam } from '../../services/exams.js';
import { setExamStatus } from '../../services/lifecycle.js';
import { runPreflight } from '../../services/preflight.js';
import { staffShell } from '../../core/shell.js';
import { loadUiState,saveUiState,setState } from '../../state.js';
import { hasAnyPermission,expandScopedMembership,scopedSessionIds,isSystemAdmin } from '../../core/permissions.js';
import { escapeHtml,badge,toast,errorMessage,confirmDialog,setBusy,formatDateTime,openModal,closeModal } from '../../core/ui.js';
import { renderOverview } from './overview.js';
import { renderSessions } from './sessions.js';
import { renderRoster } from './roster.js';
import { renderPaper } from './paper.js';
import { renderQuestionImportPage } from './import-page.js';
import { renderMembers } from './members.js';
import { renderSources } from './sources.js';
import { renderPreflight } from './preflight.js';

const allTabs=[['overview','Tổng quan'],['roster','1. Danh sách SV'],['import','2. Tải đề Word / TeX'],['paper','3. Duyệt đề'],['preflight','Kiểm tra trước khi mở'],['sessions','Thời gian làm bài'],['sources','Tài liệu gốc'],['members','Nhân sự']];
const STATUS_LABEL={draft:'Bản nháp — chưa mở',ready:'Sẵn sàng — đã chốt đề',live:'Đang mở kiểm tra',closed:'Đã kết thúc',archived:'Lưu trữ'};
const STATUS_TYPE={ready:'info',live:'success',closed:'warning',archived:'warning'};

export async function renderExamDetail(root,profile,examId){
  const [{exam,members},rawMembership,allSessions]=await Promise.all([getExam(examId),getMembership(examId,profile.id),listSessions(examId)]);
  setState({selectedExam:exam});
  const rawPerms=Array.isArray(rawMembership?.permissions)?rawMembership.permissions:[],scopeIds=scopedSessionIds(rawMembership),hasGlobalOps=rawMembership?.exam_role==='owner'||rawPerms.some(p=>!String(p).includes('@')&&String(p)!=='view_exam')||isSystemAdmin(profile);
  const sessions=scopeIds.length&&!hasGlobalOps?allSessions.filter(s=>scopeIds.includes(s.id)):allSessions;
  const membership=expandScopedMembership(rawMembership);
  const canManageExam=isSystemAdmin(profile)||rawMembership?.exam_role==='owner'||rawPerms.includes('manage_exam');
  const canFullPreflight=canManageExam||rawPerms.includes('manage_paper');
  const simple=exam.exam_type==='midterm'||/^MID-\d{6}$/.test(exam.code);
  const tabs=allTabs.filter(([id])=>id!=='members'&&(!simple||id!=='sources')).filter(([id])=>id==='overview'||id==='sessions'||(id==='roster'&&hasAnyPermission(profile,rawMembership,'manage_roster'))||(id==='paper'&&hasAnyPermission(profile,rawMembership,'manage_paper'))||(id==='import'&&exam.status==='draft'&&hasAnyPermission(profile,rawMembership,'manage_paper'))||(id==='sources'&&hasAnyPermission(profile,rawMembership,'manage_assets'))||(id==='members'&&hasAnyPermission(profile,rawMembership,'manage_members'))||(id==='preflight'&&canFullPreflight));
  const key=`exam-tab:${examId}`;let active=loadUiState(key,exam.exam_type==='midterm'&&exam.status==='draft'?'roster':'overview');if(!tabs.some(t=>t[0]===active))active='overview';
  const finalize=canManageExam&&exam.status==='draft'?'<button class="btn btn-primary" data-finalize>Chốt đề và danh sách</button>':'';
  const open=canManageExam&&exam.status==='ready'?'<button class="btn btn-primary" data-open>Mở bài kiểm tra</button>':'';
  const finish=canManageExam&&exam.status==='live'?'<button class="btn btn-secondary" data-finish>Kết thúc kiểm tra</button>':'';
  const reopen=canManageExam&&exam.status==='ready'?'<button class="btn btn-secondary" data-reopen>Mở lại chỉnh sửa</button>':'';
  const live=hasAnyPermission(profile,rawMembership,'manage_live')?`<a class="btn btn-secondary" href="#/exam/${exam.id}/live">Theo dõi làm bài</a>`:'';
  const results=hasAnyPermission(profile,rawMembership,'view_results')?`<a class="btn btn-secondary" href="#/exam/${exam.id}/results">Kết quả</a>`:'';
  const scopeNote=scopeIds.length&&!hasGlobalOps?`<div class="muted">Phạm vi: ${sessions.map(s=>escapeHtml(s.name)).join(', ')||'chưa được gán ca'}</div>`:'';
  const typeBadge=badge(exam.exam_type==='final'?'Cuối kỳ':exam.exam_type==='midterm'?'Giữa kỳ':'Khác',exam.exam_type==='final'?'warning':'info');
  const statusBadge=badge(STATUS_LABEL[exam.status]||exam.status,STATUS_TYPE[exam.status]||'warning');
  const edit=canManageExam&&exam.status==='draft'?'<button class="btn btn-secondary" data-edit-exam>✎ Chỉnh sửa thông tin</button>':'';
  const time=sessions.length===1?sessions[0]:null;
  const content=`<div class="page-header"><div><div class="row wrap"><a class="btn btn-secondary" href="#/exams">← Bài kiểm tra</a>${typeBadge}</div><h1 class="exam-detail-title">${escapeHtml(exam.name)}</h1><p class="muted">${escapeHtml(exam.subject_name)} · ${escapeHtml(exam.code)}</p>${scopeNote}${/^MID-\d{6}$/.test(exam.code)?`<div class="row wrap"><strong>PIN: ${escapeHtml(exam.code.slice(4))}</strong><button class="btn btn-secondary" data-copy-pin>Sao chép PIN</button></div>`:''}</div><div class="row wrap">${edit}${finalize}${open}${finish}${reopen}${live}${results}</div></div><section class="card" style="margin-bottom:16px;border-left:4px solid var(--primary,#2563eb)"><div class="row wrap" style="justify-content:space-between;align-items:center"><div><div class="muted">TRẠNG THÁI BÀI KIỂM TRA</div><div style="font-size:1.2rem;font-weight:700;margin-top:6px">${statusBadge}</div></div>${time?`<div><div class="muted">Giờ mở</div><strong>${formatDateTime(time.starts_at)}</strong></div><div><div class="muted">Giờ đóng</div><strong>${formatDateTime(time.ends_at)}</strong></div><div><div class="muted">Thời lượng</div><strong>${Number(time.duration_minutes)} phút</strong></div>`:''}${canManageExam&&exam.status==='draft'&&time?'<button class="btn btn-secondary" data-edit-time-top>Chỉnh thời gian</button>':''}</div></section><div class="section-tabs" data-tabs>${tabs.map(([id,label])=>`<button class="section-tab ${id===active?'active':''}" data-tab="${id}">${label}</button>`).join('')}</div><div id="exam-tab-content" class="exam-tab-content"></div>`;
  root.innerHTML=staffShell({profile,active:'exam',examId:exam.id,title:exam.name,content});
  root.querySelector('[data-copy-pin]')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(exam.code.slice(4));toast('Đã sao chép PIN.','success');}catch{toast('Không sao chép được; hãy chọn PIN trên màn hình.','error');}});
  root.querySelector('[data-edit-exam]')?.addEventListener('click',()=>editExamInfo(exam,()=>renderExamDetail(root,profile,examId)));
  root.querySelector('[data-edit-time-top]')?.addEventListener('click',()=>root.querySelector('[data-tab="sessions"]')?.click());
  const host=root.querySelector('#exam-tab-content');
  const ctx={root,host,profile,exam,members,membership,rawMembership,sessions,allSessions,reload:()=>renderExamDetail(root,profile,examId)};

  const routePaperImportButton=()=>{
    if(exam.status==='draft'){
      const old=host.querySelector('[data-import]');
      if(old){const button=old.cloneNode(true);button.textContent='+ Nhập đề';old.replaceWith(button);button.addEventListener('click',()=>root.querySelector('[data-tab="import"]')?.click());}
      const lock=host.querySelector('[data-lock]');
      if(lock){const note=document.createElement('span');note.className='muted';note.textContent='Đề sẽ tự khóa khi Chốt kỳ thi.';lock.replaceWith(note);}
    }else{
      host.querySelectorAll('[data-edit-question],[data-add-question],[data-add-group],[data-import],[data-lock]').forEach(x=>x.remove());
      host.querySelectorAll('[data-shuffle-q],[data-shuffle-c]').forEach(x=>x.disabled=true);
    }
  };
  const freezePreparedControls=id=>{
    if(exam.status==='draft')return;
    if(id==='roster')host.querySelectorAll('[data-import],[data-codes]').forEach(x=>x.remove());
  };
  const mount=async id=>{
    saveUiState(key,id);root.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===id));host.innerHTML='<div class="card">Đang tải…</div>';
    if(id==='overview')await renderOverview(ctx);
    if(id==='sessions')await renderSessions(ctx);
    if(id==='roster')await renderRoster(ctx);
    if(id==='paper'){await renderPaper(ctx);routePaperImportButton();}
    if(id==='import')await renderQuestionImportPage(ctx);
    if(id==='sources')await renderSources(ctx);
    if(id==='members')await renderMembers(ctx);
    if(id==='preflight')await renderPreflight(ctx);
    freezePreparedControls(id);
  };
  root.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>mount(b.dataset.tab)));

  root.querySelector('[data-finalize]')?.addEventListener('click',async e=>{
    if(!await confirmDialog({title:'Chốt kỳ thi',message:'Hệ thống sẽ kiểm tra thời gian, sinh viên, mật khẩu và đề; sau khi chốt, dữ liệu chuẩn bị sẽ bị khóa. Có thể mở lại nếu chưa có sinh viên bắt đầu làm bài.',confirmText:'Chốt kỳ thi'}))return;
    const btn=e.currentTarget;setBusy(btn,true,'Đang kiểm tra…');
    try{
      const report=await runPreflight(exam.id,{allowDraftPapers:true});
      if(!report.ready){setBusy(btn,false);toast(`Chưa thể chốt: còn ${report.summary?.errors||0} lỗi cần xử lý.`,'error',6000);root.querySelector('[data-tab="preflight"]')?.click();return;}
      btn.textContent='Đang chốt…';
      await setExamStatus(exam.id,'ready');toast('Đã chốt kỳ thi. Đề, thời gian và danh sách sinh viên đã được khóa.','success',6000);await renderExamDetail(root,profile,examId);
    }catch(err){toast(errorMessage(err),'error',6500);setBusy(btn,false);}
  });

  root.querySelector('[data-reopen]')?.addEventListener('click',async e=>{
    if(!await confirmDialog({title:'Mở lại chỉnh sửa',message:'Chỉ mở lại khi chưa có sinh viên bắt đầu làm bài. Các đề hiện tại sẽ trở lại trạng thái nháp để tiếp tục chỉnh.',confirmText:'Mở lại chỉnh sửa'}))return;
    const btn=e.currentTarget;setBusy(btn,true,'Đang mở lại…');
    try{await setExamStatus(exam.id,'draft');toast('Đã mở lại kỳ thi để chỉnh sửa.','success');await renderExamDetail(root,profile,examId);}catch(err){toast(errorMessage(err),'error',6500);setBusy(btn,false);}
  });

  for(const [selector,target,label,message] of [
    ['[data-open]','live','Mở bài kiểm tra','Sinh viên có thể làm bài theo thời gian đã thiết lập.'],
    ['[data-finish]','closed','Kết thúc kiểm tra','Kết thúc nhận bài theo quy trình hiện có của máy chủ.']
  ]){
    root.querySelector(selector)?.addEventListener('click',async e=>{
      if(!await confirmDialog({title:label,message,confirmText:label}))return;
      const btn=e.currentTarget;setBusy(btn,true);
      try{await setExamStatus(exam.id,target);toast(label+' thành công.','success');await renderExamDetail(root,profile,examId);}
      catch(err){toast(errorMessage(err),'error',6000);setBusy(btn,false);}
    });
  }
  await mount(active);
}

function editExamInfo(exam,reload){
  openModal({title:'Chỉnh sửa thông tin bài kiểm tra',body:`<form data-info-form class="stack"><div class="field"><label>Tên bài kiểm tra</label><input class="input" name="name" required maxlength="250" value="${escapeHtml(exam.name)}"></div><div class="field"><label>Môn học</label><input class="input" name="subject_name" required maxlength="160" value="${escapeHtml(exam.subject_name)}"></div><div class="form-grid"><div class="field"><label>Năm học (tùy chọn)</label><input class="input" name="academic_year" maxlength="30" value="${escapeHtml(exam.academic_year||'')}"></div><div class="field"><label>Học kỳ (tùy chọn)</label><input class="input" name="semester" maxlength="30" value="${escapeHtml(exam.semester||'')}"></div></div><div class="field"><label>Công bố điểm</label><select class="select" name="score_visibility">${[['hidden','Không hiện điểm'],['immediate','Ngay sau khi nộp'],['after_close','Sau khi kết thúc']].map(([v,l])=>`<option value="${v}" ${v===exam.score_visibility?'selected':''}>${l}</option>`).join('')}</select></div><p class="muted">PIN, danh sách sinh viên và nội dung đề không thay đổi.</p></form>`,footer:'<button class="btn btn-secondary" data-cancel>Hủy</button><button class="btn btn-primary" data-save>Lưu thay đổi</button>',onMount(modal){
    modal.querySelector('[data-cancel]').onclick=closeModal;
    modal.querySelector('[data-save]').onclick=async e=>{const form=modal.querySelector('[data-info-form]');if(!form.reportValidity())return;const raw=Object.fromEntries(new FormData(form));const patch={name:raw.name.trim(),subject_name:raw.subject_name.trim(),academic_year:raw.academic_year.trim()||null,semester:raw.semester.trim()||null,score_visibility:raw.score_visibility};if(!patch.name||!patch.subject_name)return toast('Tên bài kiểm tra và môn học không được để trống.','error');const btn=e.currentTarget;setBusy(btn,true);try{await updateExam(exam.id,patch,{draftOnly:true});closeModal();toast('Đã cập nhật thông tin bài kiểm tra.','success');await reload();}catch(err){toast(errorMessage(err),'error');setBusy(btn,false);}};
  }});
}
