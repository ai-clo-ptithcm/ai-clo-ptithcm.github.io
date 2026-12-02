import { listExams,createExam,createSession,createRoom } from '../../services/exams.js';
import { createPaper } from '../../services/papers.js';
import { staffShell } from '../../core/shell.js';
import { canCreateExam } from '../../core/permissions.js';
import { openModal,closeModal,toast,setBusy,errorMessage,escapeHtml,badge,formatDateTime } from '../../core/ui.js';

const statusType=s=>s==='live'?'success':s==='ready'?'info':s==='closed'?'warning':'';
const statusLabel={draft:'Nháp',ready:'Sẵn sàng',live:'Đang kiểm tra',closed:'Đã kết thúc',archived:'Lưu trữ'};
const typeLabel={midterm:'Giữa kỳ',final:'Cuối kỳ',other:'Khác'};
const localTime=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);

export async function renderExamList(root,profile){
  const exams=await listExams();
  const table=items=>items.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Bài kiểm tra</th><th>Môn học</th><th>Trạng thái</th><th>Tạo lúc</th><th></th></tr></thead><tbody>${items.map(x=>`<tr><td><a href="#/exam/${x.id}"><strong>${escapeHtml(x.name)}</strong></a><div class="muted">${escapeHtml(typeLabel[x.exam_type]||x.exam_type)}</div></td><td>${escapeHtml(x.subject_name)}</td><td>${badge(statusLabel[x.status]||x.status,statusType(x.status))}</td><td>${formatDateTime(x.created_at)}</td><td><a class="btn btn-secondary" href="#/exam/${x.id}">Mở</a></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">Chưa có bài kiểm tra.</div>';
  const midterms=exams.filter(x=>x.exam_type==='midterm'),legacy=exams.filter(x=>x.exam_type!=='midterm');
  root.innerHTML=staffShell({profile,active:'exams',title:'Kiểm tra giữa kỳ',content:`<div class="page-header"><div><h1>Kiểm tra giữa kỳ</h1><p class="muted">Tạo bài kiểm tra, nhập danh sách sinh viên, tải đề Word/TeX và xuất điểm.</p></div>${canCreateExam(profile)?'<button id="create-exam" class="btn btn-primary">+ Tạo bài kiểm tra</button>':'<span class="muted">Quyền tạo mới do Admin cấp ở phiên bản hiện tại.</span>'}</div><div class="card">${table(midterms)}</div>${legacy.length?`<details class="card"><summary>Kỳ thi cũ (${legacy.length})</summary>${table(legacy)}</details>`:''}`});
  root.querySelector('#create-exam')?.addEventListener('click',()=>showCreate(profile));
}

function showCreate(profile){
  const start=new Date(Date.now()+3600000),end=new Date(start.getTime()+60*60000);
  openModal({title:'Tạo bài kiểm tra giữa kỳ',body:`<form id="exam-create" class="stack"><div class="form-grid"><div class="field"><label>Môn học</label><input class="input" name="subject_name" required placeholder="Giải tích 1"></div><div class="field"><label>Lớp / nhóm</label><input class="input" name="class_name" required placeholder="D26"></div><div class="field"><label>Giờ mở</label><input class="input" type="datetime-local" name="starts_at" value="${localTime(start)}" required></div><div class="field"><label>Giờ đóng</label><input class="input" type="datetime-local" name="ends_at" value="${localTime(end)}" required></div><div class="field"><label>Thời lượng (phút)</label><input class="input" name="duration_minutes" type="number" min="1" max="600" value="60" required></div><div class="field"><label>Công bố điểm</label><select class="select" name="score_visibility"><option value="hidden">Không hiện</option><option value="immediate">Sau khi nộp</option><option value="after_close">Khi kết thúc</option></select></div></div><p class="muted">Hệ thống tự tạo một nhóm kiểm tra và một đề nháp. Không cần khai báo ca/phòng riêng.</p></form>`,footer:'<button class="btn btn-secondary" data-cancel>Hủy</button><button class="btn btn-primary" data-save>Tạo bài kiểm tra</button>',onMount(modal){
    modal.querySelector('[data-cancel]').onclick=closeModal;
    modal.querySelector('[data-save]').onclick=async e=>{
      const form=modal.querySelector('#exam-create');if(!form.reportValidity())return;
      const raw=Object.fromEntries(new FormData(form)),start=new Date(raw.starts_at),end=new Date(raw.ends_at),duration=Number(raw.duration_minutes);
      const subject=raw.subject_name.trim(),className=raw.class_name.trim();
      if(!subject||!className||!Number.isInteger(duration)||duration<1||end-start<duration*60000)return toast('Kiểm tra tên môn, lớp và thời gian mở/đóng.','error');
      const btn=e.currentTarget;setBusy(btn,true);let exam=null;
      try{
        exam=await createExam({code:'GK-'+crypto.randomUUID().slice(0,12),name:subject+' – '+className+' – Giữa kỳ',subject_name:subject,subject_group:'other',exam_type:'midterm',score_visibility:raw.score_visibility},profile.id);
        const session=await createSession(exam.id,{name:className,starts_at:start,ends_at:end,duration_minutes:duration});
        await createRoom(session.id,{name:'Kiểm tra trực tuyến'});
        await createPaper(session.id,{title:exam.name},profile.id);
        closeModal();toast('Đã tạo bài kiểm tra và đề nháp.','success');location.hash='#/exam/'+exam.id;
      }catch(err){
        if(exam){closeModal();location.hash='#/exam/'+exam.id;toast('Bài kiểm tra đã tạo nhưng thiết lập chưa hoàn tất. Mở Thiết lập để bổ sung: '+errorMessage(err),'error',6500);}
        else{toast(errorMessage(err),'error');setBusy(btn,false);}
      }
    };
  }});
}
