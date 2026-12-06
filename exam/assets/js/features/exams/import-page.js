import { getPaperWorkspace,addQuestion } from '../../services/papers.js';
import { invokeFunction } from '../../core/supabase.js';
import { storageService } from '../../services/storage.js';
import { readFirstSheet,pick } from '../../services/spreadsheet.js';
import { mountRichEditor } from '../../components/rich-editor.js';
import { sanitizeHtml } from '../../core/sanitize.js';
import { typesetMath } from '../../core/math.js';
import { hasPermission } from '../../core/permissions.js';
import { loadUiState,saveUiState } from '../../state.js';
import { escapeHtml,toast,setBusy,errorMessage,confirmDialog } from '../../core/ui.js';
import { parseDocxQuestions,parseTexQuestions } from './importer.js';

const KEYS=['A','B','C','D'];

function normalizeClo(value){
  const raw=String(value??'').trim().toUpperCase();
  if(!raw)return '';
  const m=raw.match(/CLO\s*[:=\-]?\s*(?:CLO\s*)?(\d+)/i);
  if(m)return `CLO${m[1]}`;
  return /^\d+$/.test(raw)?`CLO${Number(raw)}`:raw;
}
function normalizeAnswer(value){const m=String(value||'').toUpperCase().match(/\b([A-D])\b/);return m?m[1]:'';}
function normalizeQuestionNo(value){const m=String(value??'').match(/\d+/);return m?Number(m[0]):null;}
function textHtml(value){return escapeHtml(String(value||'')).replace(/\n/g,'<br>');}
function unique(items){return [...new Set((items||[]).filter(Boolean))];}
function cleanParserWarnings(items){return unique((items||[]).filter(x=>!/Chưa nhận CLO|Chưa có CLO/i.test(String(x))));}
function plain(html=''){return String(html).replace(/<[^>]+>/g,'').replace(/&nbsp;/gi,' ').trim();}

function fromParsed(q,index){
  const choices=KEYS.map(k=>{
    const c=(q.choices||[]).find(x=>x.key===k)||{};
    return {key:k,html:c.html||textHtml(c.text||'')};
  });
  return {
    sourceNo:Number(q.sourceNo)||index+1,
    include:q.include!==false,
    bodyHtml:q.bodyHtml||textHtml(q.body||''),
    choices,
    correct:q.correct||'',
    clo:normalizeClo(q.clo||''),chapter:String(q.chapter||'').trim().slice(0,80),
    points:Number(q.points??1),
    answerSource:q.answerSource||'',
    cloSource:q.cloSource||'',
    reviewWarnings:cleanParserWarnings(q.reviewWarnings||q.warnings),
    conflicts:Array.isArray(q.conflicts)?q.conflicts:[],
    reviewApproved:!!q.reviewApproved,
    format:q.format||'',sourceRegion:q.sourceRegion||'',sourceImages:q.sourceImages||[],aiOriginal:q.aiOriginal||null
  };
}

async function parseAnswerFile(file){
  const rows=await readFirstSheet(file),out=[],issues=[],seen=new Set();
  for(let i=0;i<rows.length;i++){
    const row=rows[i];
    const no=normalizeQuestionNo(pick(row,['Câu','Cau','Question','Số câu','So cau','STT']));
    const answer=normalizeAnswer(pick(row,['Đáp án','Dap an','Answer','ĐA','DA']));
    const clo=normalizeClo(pick(row,['CLO','Clo','Chuẩn đầu ra','Chuan dau ra']));
    if(no===null&&!answer&&!clo)continue;
    if(no===null){issues.push(`Dòng ${i+2}: thiếu số câu.`);continue;}
    if(seen.has(no)){issues.push(`Dòng ${i+2}: câu ${no} bị lặp trong Excel.`);continue;}
    seen.add(no);
    if(!answer)issues.push(`Dòng ${i+2}: câu ${no} chưa có đáp án A–D.`);
    out.push({sourceNo:no,answer,clo,rowNo:i+2});
  }
  if(!out.length)throw new Error('Excel chưa có dữ liệu hợp lệ. Cần các cột Câu, Đáp án; cột CLO được phép để trống.');
  if(issues.some(x=>/bị lặp/.test(x)))throw new Error(issues.filter(x=>/bị lặp/.test(x)).join(' '));
  return {rows:out,issues};
}

function mergeExcel(rows,answerRows){
  const byNo=new Map(rows.map(q=>[Number(q.sourceNo),q])),unmatched=[];
  for(const x of answerRows){
    const q=byNo.get(Number(x.sourceNo));
    if(!q){unmatched.push(x.sourceNo);continue;}
    q.reviewApproved=false;
    q.conflicts=(q.conflicts||[]).filter(c=>!['correct','clo'].includes(c.field));
    if(x.answer){
      if(q.correct&&q.correct!==x.answer)q.conflicts.push({field:'correct',message:`Đáp án Excel (${x.answer}) khác ${q.answerSource||q.format?.toUpperCase()||'file đề'} (${q.correct}); đang ưu tiên Excel.`});
      q.correct=x.answer;q.answerSource='Excel';
    }
    if(x.clo){
      if(q.clo&&q.clo!==x.clo)q.conflicts.push({field:'clo',message:`CLO Excel (${x.clo}) khác ${q.cloSource||q.format?.toUpperCase()||'file đề'} (${q.clo}); đang ưu tiên Excel.`});
      q.clo=x.clo;q.cloSource='Excel';
    }
  }
  return unmatched;
}

function structuralErrors(q){
  const out=[];
  if((q.reviewWarnings||[]).some(w=>/Trùng ký hiệu|ngoài A–D|nhiều đáp án được đánh dấu/i.test(w))&&!q.reviewApproved)out.push('Cần kiểm tra ký hiệu hoặc đáp án trùng');
  if(!plain(q.bodyHtml)&&!/<(?:img|math)\b/i.test(q.bodyHtml||''))out.push('Thiếu nội dung câu hỏi');
  if((q.choices||[]).some(x=>!plain(x.html)&&!/<(?:img|math)\b/i.test(x.html||'')))out.push('Có lựa chọn trống');
  if(!KEYS.includes(q.correct))out.push('Chưa chọn đáp án đúng');
  if(!Number.isFinite(q.points)||q.points<=0)out.push('Điểm phải lớn hơn 0');
  if(q.format==='ai'&&!q.reviewApproved)out.push('Cần xác nhận kết quả nhận diện AI');
  return out;
}
function reviewNotices(q){return unique([...(q.reviewWarnings||[]),...(q.conflicts||[]).map(x=>x.message)]);}
function pendingNotices(q){return q.reviewApproved?[]:reviewNotices(q);}
function statusInfo(q){
  const errors=structuralErrors(q),reviews=pendingNotices(q),allReviews=reviewNotices(q);
  if(errors.length)return {text:'Cần sửa',type:'danger'};
  if(reviews.length)return {text:'Cần kiểm tra',type:'warning'};
  if(q.reviewApproved&&allReviews.length)return {text:'Đã kiểm tra',type:'success'};
  return {text:'Hợp lệ',type:'success'};
}

function matrixHtml(rows){
 const selected=rows.filter(x=>x.include),total=selected.reduce((s,q)=>s+Math.max(0,Number(q.points)||0),0),map=new Map(),byChapter=new Map();
 for(const q of selected){const key=q.clo||'Không gán CLO',v=map.get(key)||{count:0,points:0};v.count++;v.points+=Number(q.points||0);map.set(key,v);const ch=q.chapter||'Chưa gán chương',m=byChapter.get(ch)||new Map();m.set(key,(m.get(key)||0)+1);byChapter.set(ch,m);}
 const keys=[...map.keys()].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
 return `<div class="table-wrap"><table class="table"><thead><tr><th>CLO</th><th>Số câu</th><th>Trọng số</th><th>Tỷ trọng</th><th>Điểm tối đa /10</th></tr></thead><tbody>${keys.map(k=>{const v=map.get(k);return `<tr><td>${escapeHtml(k)}</td><td>${v.count}</td><td>${Number(v.points.toFixed(2))}</td><td>${total?(100*v.points/total).toFixed(1):'—'}%</td><td>${total?(10*v.points/total).toFixed(2):'—'}</td></tr>`;}).join('')}</tbody></table></div><h4>Ma trận số câu theo chương và CLO</h4><div class="table-wrap"><table class="table"><thead><tr><th>Chương / mục</th>${keys.map(k=>`<th>${escapeHtml(k)}</th>`).join('')}<th>Tổng</th></tr></thead><tbody>${[...byChapter.entries()].sort(([a],[b])=>a.localeCompare(b,'vi',{numeric:true})).map(([ch,m])=>`<tr><td>${escapeHtml(ch)}</td>${keys.map(k=>`<td>${m.get(k)||0}</td>`).join('')}<td>${[...m.values()].reduce((a,b)=>a+b,0)}</td></tr>`).join('')}</tbody></table></div>`;

}

function warningBox(q){
  const errors=structuralErrors(q),reviews=pendingNotices(q);
  return `${errors.length?`<div class="alert alert-danger"><strong>Lỗi cần sửa:</strong> ${errors.map(escapeHtml).join(' · ')}</div>`:''}${reviews.length?`<div class="alert alert-warning"><strong>Cần kiểm tra:</strong> ${reviews.map(escapeHtml).join(' · ')}</div>`:''}`;
}

function cardShell(q,index){
  const status=statusInfo(q),canApprove=pendingNotices(q).length>0;
  return `<article class="card import-page-question" data-index="${index}" style="margin-bottom:14px;scroll-margin-top:20px">
    <div class="toolbar" style="align-items:flex-start">
      <div class="row wrap" style="align-items:center">
        <label class="choice-row"><input type="checkbox" data-include ${q.include?'checked':''}><strong>Câu</strong><input class="input" data-source-no type="number" min="1" value="${Number(q.sourceNo)}" style="width:85px"></label>
        <span class="badge badge-${status.type}" data-status>${status.text}</span>
        ${canApprove?'<button type="button" class="btn btn-secondary" data-approve-review>Đã kiểm tra – OK</button>':''}
      </div>
      <div class="row wrap" style="align-items:flex-start">
        <div class="field" style="min-width:180px"><label style="min-height:20px">CLO <span class="muted">(tùy chọn)</span></label><input class="input" data-clo value="${escapeHtml(q.clo||'')}" placeholder="CLO1"><div class="muted" style="min-height:18px" data-clo-source>${q.cloSource?`Nguồn: ${escapeHtml(q.cloSource)}`:'Có thể để trống'}</div></div>
        <div class="field" style="width:125px"><label>Chương / mục</label><input class="input" data-chapter maxlength="80" value="${escapeHtml(q.chapter||'')}" placeholder="Chương 1"></div><div class="field" style="width:110px"><label style="min-height:20px">Điểm</label><input class="input" data-points type="number" min="0" step="0.25" value="${Number(q.points??1)}"><div class="muted" style="min-height:18px">&nbsp;</div></div>
        <div class="field" style="width:150px"><label style="min-height:20px">Đáp án đúng</label><select class="select" data-correct><option value="">-- Chọn --</option>${KEYS.map(k=>`<option value="${k}" ${q.correct===k?'selected':''}>${k}</option>`).join('')}</select><div class="muted" style="min-height:18px" data-answer-source>${q.answerSource?`Nguồn: ${escapeHtml(q.answerSource)}`:'&nbsp;'}</div></div>
      </div>
    </div>
    <div data-warning-box>${warningBox(q)}</div>${q.aiOriginal?`<details><summary>Vùng gốc và nội dung trước AI</summary><pre style="white-space:pre-wrap">${escapeHtml(q.sourceRegion||'')}</pre><div class="question-card">${q.aiOriginal.bodyHtml}${q.aiOriginal.choices.map(c=>`<p>${c.key}. ${c.html}</p>`).join('')}</div><p>Đáp án trước AI: ${escapeHtml(q.aiOriginal.correct||'Chưa rõ')} · CLO: ${escapeHtml(q.aiOriginal.clo||'Chưa rõ')}</p></details>`:''}
    <div class="field"><label>Nội dung câu hỏi</label><div data-body-editor></div></div>
    <div class="form-grid">${KEYS.map(k=>`<div class="field"><label>Lựa chọn ${k}</label><div data-choice-editor="${k}"></div></div>`).join('')}</div>
    <details data-preview-wrap><summary>Xem trước câu hỏi</summary><div class="question-card" data-preview style="margin-top:10px"></div></details>
  </article>`;
}

function paintPreview(card,q){
  const preview=card?.querySelector?.('[data-preview]');
  if(!preview)return;
  preview.innerHTML=`<div style="line-height:1.65">${q.bodyHtml||''}</div><div class="choice-grid" style="margin-top:10px">${q.choices.map(c=>`<div class="choice-row"><span class="choice-key">${c.key}</span><div class="grow">${c.html||''}</div>${q.correct===c.key?'<span class="badge badge-success">Đúng</span>':''}</div>`).join('')}</div>`;
  typesetMath(preview.querySelectorAll('div')).catch(()=>{});
}

function numberingWarnings(rows){
  const nums=rows.map(x=>Number(x.sourceNo)).filter(Number.isFinite),out=[],seen=new Set();
  for(const n of nums){if(seen.has(n))out.push(`Trùng số câu ${n}.`);seen.add(n);}
  if(nums.length){const sorted=[...seen].sort((a,b)=>a-b);for(let n=sorted[0];n<sorted[sorted.length-1];n++)if(!seen.has(n))out.push(`Thiếu câu ${n}.`);}
  return out;
}

export async function renderQuestionImportPage(ctx){
  const {host,profile,membership,exam,sessions,root}=ctx;
  if(!hasPermission(profile,membership,'manage_paper')){host.innerHTML='<div class="alert alert-danger">Bạn không có quyền quản lý đề thi.</div>';return;}
  if(!sessions.length){host.innerHTML='<div class="empty-state">Hãy tạo ca thi trước khi nhập đề.</div>';return;}

  const simple=/^MID-\d{6}$/.test(exam.code);
  const sessionKey=`paper-session:${exam.id}`;
  let sessionId=loadUiState(sessionKey,sessions[0].id);
  if(!sessions.some(s=>s.id===sessionId))sessionId=sessions[0].id;
  const ws=await getPaperWorkspace(sessionId);
  if(!ws.paper){
    host.innerHTML=`<div class="empty-state"><h3>Ca này chưa có đề</h3><p>Hãy sang tab Đề thi, tạo đề cho ca này rồi quay lại Nhập đề.</p><button class="btn btn-primary" data-go-paper>Đến Đề thi</button></div>`;
    host.querySelector('[data-go-paper]')?.addEventListener('click',()=>root.querySelector('[data-tab="paper"]')?.click());return;
  }
  if(ws.version?.status!=='draft'){host.innerHTML='<div class="alert alert-warning">Phiên bản đề hiện tại đã khóa. Chỉ nhập hàng loạt vào bản nháp.</div>';return;}

  const draftKey=`question-import-page:${exam.id}:${sessionId}:${ws.version.id}`;
  let autoBusy=false,rows=[],sourceFile=null,answerFile=null,sourceFileName='',answerFileName='',filter='all',persistTimer=null,rawSourceText='';
  const saved=loadUiState(draftKey,null);

  host.innerHTML=`<div class="stack">
    <div class="card">
      <div class="toolbar"><div><div class="card-title">Nhập và duyệt câu hỏi</div><div class="muted">Chỉnh trực tiếp bằng rich editor. CLO là tùy chọn. Cảnh báo có thể được giảng viên xác nhận sau khi kiểm tra.</div></div><div class="row wrap"><button class="btn btn-secondary" data-go-paper>← Đề thi</button><button class="btn btn-secondary" data-save-draft>Lưu nháp</button><button class="btn btn-primary" data-confirm-import disabled>Xác nhận nhập đề</button></div></div>
      <div class="form-grid" style="margin-top:10px">
        <div class="field" ${simple?'hidden':''}><label>Ca thi</label><select class="select" data-session>${sessions.map(s=>`<option value="${s.id}" ${s.id===sessionId?'selected':''}>${escapeHtml(s.name)}</option>`).join('')}</select></div>
        <div class="field"><label>1. File đề Word / TeX</label><input class="input" data-source-file type="file" accept=".docx,.tex"><label>Số câu dự kiến (bắt buộc đối chiếu)<input class="input" type="number" min="1" max="1000" data-expected placeholder="VD: 40"><button class="btn btn-secondary" type="button" data-find-missing>Tìm câu còn thiếu</button></label><div class="muted">DOCX hoặc TEX. Tự nhận diện lại vùng thiếu A–D bằng Gemini.</div><label class="choice-row"><input type="checkbox" data-auto-ai checked> Tự động gửi vùng lỗi và tìm câu thiếu bằng Gemini (chỉ nội dung đề)</label><div class="muted" data-auto-progress></div></div>
        <div class="field"><label>2. File Excel đáp án / CLO <span class="muted">(tùy chọn)</span></label><input class="input" data-answer-file type="file" accept=".xlsx,.xls,.csv"><div class="muted">Cột: Câu | Đáp án | CLO. CLO được phép để trống.</div></div>
      </div>
      <details class="card" style="margin-top:12px"><summary>AI hỗ trợ khi bộ đọc Word / TeX không nhận diện được</summary><div class="stack" style="margin-top:10px"><p class="muted">Chỉ gửi đoạn đề khó đọc hoặc ảnh chụp đề; không gửi danh sách sinh viên. AI chỉ tạo bản nháp cần duyệt, không tự đoán đáp án.</p><div class="field"><label>Đoạn đề / LaTeX cần nhận diện</label><textarea class="textarea" data-ai-text maxlength="24000" rows="5"></textarea></div><div class="field"><label>Ảnh chụp đề (tùy chọn, tối đa 2 MB)</label><input class="input" type="file" accept="image/png,image/jpeg,image/webp" data-ai-image></div><div class="row wrap"><button class="btn btn-secondary" data-ai-read-source type="button">Lấy nội dung TeX đã chọn</button><button class="btn btn-primary" data-ai-recognize type="button">Nhận diện bằng Gemini</button></div><div class="muted" data-ai-status></div></div></details>
      <div class="row wrap" style="margin-top:10px"><button class="btn btn-secondary" data-filter="all">Tất cả</button><button class="btn btn-secondary" data-filter="warning">Cần xem lại</button><button class="btn btn-secondary" data-filter="ai">AI đã xử lý</button><button class="btn btn-secondary" data-review>Rà soát đề</button><span class="muted" data-summary>Chưa có câu hỏi.</span></div>
      <div data-global-review></div><div data-matrix style="margin-top:8px"></div>
    </div>
    <div data-list></div>
  </div>`;

  const list=host.querySelector('[data-list]'),summary=host.querySelector('[data-summary]'),globalReview=host.querySelector('[data-global-review]'),matrix=host.querySelector('[data-matrix]'),confirmBtn=host.querySelector('[data-confirm-import]');
  const currentScroll=()=>window.scrollY;
  const saveDraft=()=>saveUiState(draftKey,{rows,sourceFileName,answerFileName,filter,expected:Number(host.querySelector('[data-expected]')?.value)||null,scrollY:currentScroll(),savedAt:Date.now()});
  const expectedInput=host.querySelector('[data-expected]');if(saved?.expected)expectedInput.value=saved.expected;expectedInput.onchange=()=>{saveDraft();syncSummary();};
  const scheduleSave=()=>{clearTimeout(persistTimer);persistTimer=setTimeout(saveDraft,160);};

  const syncSummary=()=>{
    if(!summary||!matrix||!confirmBtn)return;
    const selected=rows.filter(x=>x.include),errors=selected.reduce((n,x)=>n+structuralErrors(x).length,0),reviews=selected.filter(x=>pendingNotices(x).length).length,total=selected.reduce((s,x)=>s+Number(x.points||0),0);
    summary.innerHTML=`Dự kiến ${Number(expectedInput.value)||'—'} · Đang chọn <strong>${selected.length}</strong> câu · Tổng điểm <strong>${Number(total.toFixed(2))}</strong>${errors?` · <span class="text-danger">Lỗi cần sửa: <strong>${errors}</strong></span>`:''}${reviews?` · Cần kiểm tra: <strong>${reviews}</strong>`:''}`;
    matrix.innerHTML=selected.length?matrixHtml(rows):'';
    confirmBtn.disabled=autoBusy||!selected.length;
  };

  const applyFilter=mode=>{
    filter=mode;
    list?.querySelectorAll('.import-page-question').forEach(card=>{
      const q=rows[Number(card.dataset.index)],needsReview=q&&(structuralErrors(q).length||pendingNotices(q).length);
      card.style.display=mode==='all'||(mode==='warning'&&needsReview)||(mode==='ai'&&q.format==='ai')?'':'none';
    });
    scheduleSave();
  };

  const refreshCardStatus=(card,q)=>{
    if(!card||!q)return;
    const statusEl=card.querySelector?.('[data-status]'),box=card.querySelector?.('[data-warning-box]'),answerSource=card.querySelector?.('[data-answer-source]'),cloSource=card.querySelector?.('[data-clo-source]'),approve=card.querySelector?.('[data-approve-review]');
    const status=statusInfo(q);
    if(statusEl){statusEl.textContent=status.text;statusEl.className=`badge badge-${status.type}`;}
    if(box)box.innerHTML=warningBox(q);
    if(answerSource)answerSource.textContent=q.answerSource?`Nguồn: ${q.answerSource}`:'\u00a0';
    if(cloSource)cloSource.textContent=q.cloSource?`Nguồn: ${q.cloSource}`:'Có thể để trống';
    if(approve&&!pendingNotices(q).length)approve.remove();
  };

  const renderRows=()=>{
    if(!list)return;
    list.innerHTML=rows.map(cardShell).join('');
    list.querySelectorAll('.import-page-question').forEach(card=>{
      const index=Number(card.dataset.index),q=rows[index];
      if(!q)return;
      const bodyHost=card.querySelector('[data-body-editor]');
      if(!bodyHost)return;
      const bodyEditor=mountRichEditor(bodyHost,{value:q.bodyHtml,onChange:html=>{q.bodyHtml=html;scheduleSave();refreshCardStatus(card,q);syncSummary();}});
      const choiceEditors=new Map();
      for(const c of q.choices){
        const choiceHost=card.querySelector(`[data-choice-editor="${c.key}"]`);
        if(!choiceHost)continue;
        choiceEditors.set(c.key,mountRichEditor(choiceHost,{value:c.html,onChange:html=>{c.html=html;scheduleSave();refreshCardStatus(card,q);syncSummary();}}));
      }
      const include=card.querySelector('[data-include]');if(include)include.onchange=e=>{q.include=e.target.checked;syncSummary();scheduleSave();};
      const clo=card.querySelector('[data-clo]');if(clo)clo.oninput=e=>{q.clo=normalizeClo(e.target.value);q.cloSource='Giảng viên';q.conflicts=(q.conflicts||[]).filter(x=>x.field!=='clo');refreshCardStatus(card,q);syncSummary();scheduleSave();};
      const chapter=card.querySelector('[data-chapter]');if(chapter)chapter.oninput=e=>{q.chapter=e.target.value.trim().slice(0,80);syncSummary();scheduleSave();};const points=card.querySelector('[data-points]');if(points)points.oninput=e=>{q.points=Number(e.target.value||0);syncSummary();scheduleSave();};
      const correct=card.querySelector('[data-correct]');if(correct)correct.onchange=e=>{q.correct=e.target.value;q.answerSource='Giảng viên';q.conflicts=(q.conflicts||[]).filter(x=>x.field!=='correct');refreshCardStatus(card,q);syncSummary();scheduleSave();};
      const num=card.querySelector('[data-source-no]');if(num)num.onchange=()=>{const v=Number(num.value);if(Number.isInteger(v)&&v>0){q.sourceNo=v;syncSummary();scheduleSave();}else num.value=q.sourceNo;};const approve=card.querySelector('[data-approve-review]');if(approve)approve.onclick=()=>{q.reviewApproved=true;refreshCardStatus(card,q);syncSummary();scheduleSave();toast(`Câu ${q.sourceNo}: đã xác nhận kiểm tra.`,'success');};
      const preview=card.querySelector('[data-preview-wrap]');if(preview)preview.ontoggle=e=>{if(e.currentTarget.open){q.bodyHtml=bodyEditor.getHTML();for(const c of q.choices){const ed=choiceEditors.get(c.key);if(ed)c.html=ed.getHTML();}paintPreview(card,q);}};
    });
    applyFilter(filter);syncSummary();
  };

  host.querySelector('[data-go-paper]')?.addEventListener('click',()=>{saveDraft();root.querySelector('[data-tab="paper"]')?.click();});
  host.querySelector('[data-save-draft]')?.addEventListener('click',()=>{saveDraft();toast('Đã lưu bản nháp trên trình duyệt.','success');});
  host.querySelector('[data-session]')?.addEventListener('change',e=>{saveDraft();saveUiState(sessionKey,e.target.value);renderQuestionImportPage(ctx);});
  host.querySelectorAll('[data-filter]').forEach(btn=>btn.addEventListener('click',()=>applyFilter(btn.dataset.filter)));
  host.querySelector('[data-review]')?.addEventListener('click',()=>{applyFilter('warning');const first=[...list.querySelectorAll('.import-page-question')].find(x=>x.style.display!=='none');if(first){first.scrollIntoView({block:'center'});toast('Đang hiển thị các câu cần xem lại.','info');}else toast('Không còn câu cần kiểm tra.','success');});

  const sourceInput=host.querySelector('[data-source-file]');
  const autoProgress=host.querySelector('[data-auto-progress]');
  async function autoRecognize(){
    if(!host.querySelector('[data-auto-ai]')?.checked)return;
    const candidates=rows.filter(q=>q.sourceRegion&&(structuralErrors(q).some(e=>/Thiếu nội dung|lựa chọn trống/.test(e))||q.reviewWarnings.some(w=>/Nhận được .*lựa chọn|chưa chuyển đổi|chưa hỗ trợ|MathType|OLE/.test(w))));
    if(!candidates.length){autoProgress.textContent='Không có vùng cần AI nhận diện lại.';return;}
    autoBusy=true;sourceInput.disabled=true;confirmBtn.disabled=true;
    const answerInput=host.querySelector('[data-answer-file]'),manual=host.querySelector('[data-ai-recognize]');answerInput.disabled=true;manual.disabled=true;
    let fixed=0,failed=0;
    try{
      for(let i=0;i<Math.min(15,candidates.length);i++){
        const q=candidates[i];if(!host.contains(autoProgress))break;
        autoProgress.textContent='AI đang nhận diện câu '+q.sourceNo+' ('+(i+1)+'/'+Math.min(15,candidates.length)+')';
        try{
          if(q.sourceRegion.length>23000||q.sourceImages.length>1)throw Error('Vùng quá dài hoặc có nhiều ảnh; cần đối chiếu thủ công.');
          const image=q.sourceImages[0]?.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
          const data=await invokeFunction('exam-operations',{action:'recognize-questions',examId:exam.id,sessionId,text:q.sourceRegion,image:image?{mimeType:image[1],data:image[2]}:null});
          if(!host.contains(autoProgress))break;
          if(data.questions?.length!==1||Number(data.questions[0].sourceNo)!==q.sourceNo)throw Error('AI không trả về đúng một câu có số thứ tự khớp.');
          const next=fromParsed(data.questions[0],0);
          if(next.choices.some(x=>!plain(x.html)))throw Error('AI vẫn chưa nhận đủ A–D.');
          const original={bodyHtml:q.bodyHtml,choices:q.choices.map(x=>({...x})),correct:q.correct,clo:q.clo};
          // Preserve figures and native math. Do not silently replace fields with media.
          if([q.bodyHtml,...q.choices.map(x=>x.html)].some(x=>/<img\b/i.test(x)))throw Error('Câu có ảnh gốc: cần duyệt thủ công để giữ đúng vị trí ảnh.');
          Object.assign(q,{bodyHtml:next.bodyHtml,choices:next.choices,correct:q.correct||next.correct,clo:q.clo||next.clo,answerSource:q.answerSource||next.answerSource,cloSource:q.cloSource||next.cloSource,format:'ai',aiOriginal:original,reviewApproved:false,reviewWarnings:unique([...q.reviewWarnings,...next.reviewWarnings,'AI tự nhận diện lại vùng nguồn; bắt buộc đối chiếu trước khi nhập.'])});
          fixed++;
        }catch(e){q.reviewWarnings=unique([...q.reviewWarnings,'AI chưa xử lý được: '+errorMessage(e)]);failed++;}
      }
    }finally{
      autoBusy=false;sourceInput.disabled=false;answerInput.disabled=false;manual.disabled=false;
      autoProgress.textContent='AI đã xử lý '+fixed+' câu; '+failed+' câu cần chỉnh tay'+(candidates.length>15?'; '+(candidates.length-15)+' câu vượt giới hạn tự động mỗi lần nhập':'')+'.';
      if(host.contains(autoProgress)){renderRows();saveDraft();}
    }
  }
  // Recover missing questions from bounded source windows, never overwrite recognized rows.
  async function recoverMissing(){
    const expected=Number(expectedInput.value);if(autoBusy||!Number.isInteger(expected)||expected<1||expected>1000||!rawSourceText||rows.length>=expected)return;
    const missing=()=>{const found=new Set(rows.map(q=>Number(q.sourceNo)));return Array.from({length:expected},(_,i)=>i+1).filter(n=>!found.has(n));};
    // Automatic recovery is safe only for question numbering 1..N.
    if(rows.some(q=>q.sourceNo<1||q.sourceNo>expected)){autoProgress.textContent='Số câu gốc không theo 1…N. Dùng AI thủ công và chỉnh số câu.';return;}
    const raw=rawSourceText,windows=[],seen=new Set();
    function add(start,end){start=Math.max(0,start);end=Math.min(raw.length,end);const k=start+':'+end;if(end>start&&!seen.has(k)){seen.add(k);windows.push(raw.slice(start,end));}}
    // Focus on source labels for missing numbers; otherwise inspect sequential text chunks.
    for(const n of missing()){
      const re=new RegExp('(?:Câu|Cau|Question|Q)\\s*'+n+'(?!\\d)|(?:^|\\n)\\s*'+n+'[.)]','i'),m=raw.match(re);
      if(m)add(m.index-100,m.index+6500);
    }
    for(let pos=0;pos<raw.length;pos+=10000)add(pos,pos+11500);
    autoBusy=true;sourceInput.disabled=true;confirmBtn.disabled=true;let added=0,failed=0;
    try{for(let i=0;i<Math.min(5,windows.length)&&missing().length;i++){
      if(!host.contains(autoProgress))break;
      const need=missing();autoProgress.textContent='AI tìm câu còn thiếu: '+need.slice(0,30).join(', ')+' (vùng '+(i+1)+')';
      try{
        const data=await invokeFunction('exam-operations',{action:'recognize-questions',examId:exam.id,sessionId,text:'Chỉ trích xuất câu có số gốc thuộc danh sách '+need.slice(0,100).join(', ')+'. Không tự đặt số, không bịa câu hoặc đáp án. Nếu không có, trả mảng rỗng.\\n'+windows[i]});
        const known=new Set(rows.map(q=>q.sourceNo));for(const x of data.questions||[]){
          const n=Number(x.sourceNo);if(!need.includes(n)||known.has(n)||!Number.isInteger(n))continue;
          const q=fromParsed(x,0);if(!plain(q.bodyHtml)||q.choices.some(c=>!plain(c.html)))continue;
          q.format='ai';q.reviewApproved=false;q.reviewWarnings=unique([...q.reviewWarnings,'AI tìm lại câu chưa nhận diện; đối chiếu số câu, nội dung và đáp án với file gốc.']);q.sourceRegion=windows[i];rows.push(q);known.add(n);added++;
        }
      }catch(e){failed++;}
    }}finally{autoBusy=false;sourceInput.disabled=false;rows.sort((a,b)=>a.sourceNo-b.sourceNo);if(host.contains(autoProgress)){renderRows();saveDraft();autoProgress.textContent='Tìm thêm '+added+' câu; còn thiếu '+Math.max(0,expected-rows.length)+'; '+failed+' vùng lỗi. Nếu còn thiếu, dùng nhận diện thủ công.';}}
  }
  host.querySelector('[data-find-missing]').onclick=async()=>{if(!rawSourceText)return toast('Hãy tải lại file đề gốc.','info');if(!Number(expectedInput.value))return toast('Nhập số câu dự kiến trước.','error');if(!await confirmDialog({title:'Tìm câu thiếu',message:'Gửi tối đa 5 vùng văn bản đề cho Gemini, không thay thế câu đã nhận. Kết quả cần duyệt.',confirmText:'Tìm câu'}))return;await recoverMissing();};
  if(sourceInput)sourceInput.onchange=async e=>{
    sourceFile=e.target.files?.[0]||null;if(!sourceFile)return;
    rows=[];rawSourceText='';answerFile=null;answerFileName='';const answerField=host.querySelector('[data-answer-file]');if(answerField)answerField.value='';filter='all';renderRows();sourceFileName=sourceFile.name;saveDraft();if(confirmBtn)confirmBtn.disabled=true;if(globalReview)globalReview.innerHTML='<div class="alert">Đang phân tích file đề…</div>';
    try{
      const ext=sourceFile.name.toLowerCase().split('.').pop();if(ext==='tex')rawSourceText=await sourceFile.text();const parsed=ext==='tex'?parseTexQuestions(rawSourceText):ext==='docx'?await parseDocxQuestions(sourceFile):[];if(ext==='docx')rawSourceText=parsed.sourceText||'';
      if(!parsed.length&&!rawSourceText)throw new Error('Không tìm thấy câu hỏi hoặc văn bản đọc được. Hãy dùng AI từ ảnh/đoạn gốc.');
      rows=parsed.map(fromParsed);
      const numbering=numberingWarnings(rows);const expected=host.querySelector('[data-expected]');if(expected&&Number(expected.value)>0&&Number(expected.value)!==rows.length)numbering.push('Số câu nhận được '+rows.length+' khác số dự kiến '+expected.value+'.');
      if(globalReview)globalReview.innerHTML=numbering.length?`<div class="alert alert-warning"><strong>Số thứ tự câu:</strong> ${numbering.map(escapeHtml).join(' · ')}</div>`:`<div class="alert alert-success">Đã nhận ${rows.length} câu từ ${escapeHtml(sourceFile.name)}. Hãy duyệt và chỉnh trực tiếp bên dưới.</div>`;
      filter='all';await autoRecognize();if(host.querySelector('[data-auto-ai]')?.checked&&Number(expectedInput.value)>rows.length)await recoverMissing();renderRows();saveDraft();
    }catch(err){if(globalReview)globalReview.innerHTML=`<div class="alert alert-danger">${escapeHtml(errorMessage(err))}</div>`;toast(errorMessage(err),'error',6000);}
  };

  const aiText=host.querySelector('[data-ai-text]'),aiImage=host.querySelector('[data-ai-image]'),aiStatus=host.querySelector('[data-ai-status]'),aiBtn=host.querySelector('[data-ai-recognize]');
  host.querySelector('[data-ai-read-source]')?.addEventListener('click',async()=>{
    if(!sourceFile||!sourceFile.name.toLowerCase().endsWith('.tex'))return toast('Chỉ hỗ trợ lấy nội dung TeX trực tiếp. Với Word, hãy dán đoạn khó hoặc chụp ảnh.','info');
    const content=await sourceFile.text();if(content.length>24000)return toast('File dài: hãy dán riêng đoạn cần nhận diện (tối đa 24.000 ký tự).','error');
    aiText.value=content;
  });
  const imageData=file=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Không đọc được ảnh.'));
    reader.onload=()=>resolve({mimeType:file.type,data:String(reader.result).split(',')[1]});
    reader.readAsDataURL(file);
  });
  aiBtn?.addEventListener('click',async()=>{
    const source=aiText.value.trim(),file=aiImage.files?.[0];
    if(!source&&!file)return toast('Hãy dán đoạn đề hoặc chọn ảnh.','error');
    if(source.length>24000||file&&(file.size>2*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)))return toast('Đoạn đề hoặc ảnh vượt giới hạn hỗ trợ.','error');
    if(!await confirmDialog({title:'Gửi nội dung đề cho Gemini',message:'Đoạn đề / ảnh này sẽ được gửi tới Gemini để nhận diện. Không gửi dữ liệu sinh viên. Kết quả phải được đối chiếu trước khi nhập.',confirmText:'Nhận diện'}))return;
    setBusy(aiBtn,true,'Đang nhận diện…');aiStatus.textContent='Đang xử lý đoạn đề…';
    try{
      const data=await invokeFunction('exam-operations',{action:'recognize-questions',examId:exam.id,sessionId,text:source,image:file?await imageData(file):null});
      if(!data.questions?.length)throw new Error('Không có câu hỏi nhận diện được.');
      const incoming=data.questions.map(fromParsed);
      // Preserve the current parsed draft, including original figures and choices.
      // For matching question numbers replace only after explicit approval.
      const existing=new Set(rows.map(q=>Number(q.sourceNo))),overlap=incoming.filter(q=>existing.has(q.sourceNo));
      if(overlap.length&&!await confirmDialog({title:'Câu trùng số thứ tự',message:'AI nhận diện '+overlap.length+' câu có cùng số với bản nháp. Thay các câu đó bằng bản AI? Hình/bảng gốc của các câu bị thay có thể cần chèn lại.',confirmText:'Thay các câu trùng'})){
        aiStatus.textContent='Đã hủy thay câu; bản nháp không thay đổi.';return;
      }
      const replaceNos=new Set(incoming.map(q=>q.sourceNo));
      if(replaceNos.size!==incoming.length)throw new Error('AI trả về câu trùng số thứ tự; hãy gửi đoạn ngắn hơn.');
      rows=[...rows.filter(q=>!replaceNos.has(Number(q.sourceNo))),...incoming].sort((a,b)=>a.sourceNo-b.sourceNo);
      filter='all';renderRows();saveDraft();aiStatus.textContent='Đã nhận '+incoming.length+' câu. Cần kiểm tra và xác nhận từng câu AI.';
      toast('Đã thêm bản nháp AI.','success');
    }catch(e){aiStatus.textContent=errorMessage(e);toast(errorMessage(e),'error',6000);}finally{setBusy(aiBtn,false);}
  });

  const answerInput=host.querySelector('[data-answer-file]');
  if(answerInput)answerInput.onchange=async e=>{
    answerFile=e.target.files?.[0]||null;if(!answerFile)return;
    if(!rows.length){toast('Hãy tải file đề Word/TEX trước.','error');e.target.value='';return;}
    answerFileName=answerFile.name;
    try{
      const parsed=await parseAnswerFile(answerFile),unmatched=mergeExcel(rows,parsed.rows),notes=[...parsed.issues];
      if(unmatched.length)notes.push(`Excel có câu không tìm thấy trong đề: ${unmatched.join(', ')}.`);
      if(globalReview)globalReview.innerHTML=notes.length?`<div class="alert alert-warning"><strong>Excel:</strong> ${notes.map(escapeHtml).join(' · ')}</div>`:`<div class="alert alert-success">Đã ghép ${parsed.rows.length} dòng từ ${escapeHtml(answerFile.name)}. Đáp án/CLO Excel được ưu tiên khi có dữ liệu.</div>`;
      renderRows();saveDraft();
    }catch(err){toast(errorMessage(err),'error',6500);}
  };

  if(confirmBtn)confirmBtn.onclick=async e=>{
    if(autoBusy)return;const expected=Number(host.querySelector('[data-expected]')?.value);const selected=rows.filter(x=>x.include);if(!Number.isInteger(expected)||expected<=0)return toast('Nhập số câu dự kiến để đối chiếu với đề gốc.','error');if(expected!==selected.length)return toast('Số câu chọn ('+selected.length+') khác số câu dự kiến ('+expected+'). Hãy rà soát vùng thiếu hoặc câu trùng.','error');if(selected.some(q=>!Number.isInteger(q.sourceNo)||q.sourceNo<1))return toast('Số câu phải là số nguyên dương.','error');if(new Set(selected.map(q=>q.sourceNo)).size!==selected.length)return toast('Trùng số câu. Cần sửa số thứ tự hoặc bỏ câu bị trùng trước khi nhập.','error');if(!selected.length)return toast('Chưa chọn câu nào.','error');
    const blocking=selected.flatMap(q=>structuralErrors(q).map(w=>`Câu ${q.sourceNo}: ${w}`));
    if(blocking.length)return toast(`Còn ${blocking.length} lỗi bắt buộc cần sửa trước khi nhập. CLO không bắt buộc.`,'error',6000);
    const pending=selected.filter(q=>pendingNotices(q).length).length;
    const message=pending?`Có ${pending} câu còn cảnh báo chưa bấm “Đã kiểm tra – OK”. Cảnh báo không chặn nhập. Vẫn nhập ${selected.length} câu?`:`Nhập ${selected.length} câu vào bản nháp hiện tại?`;
    const btn=e.currentTarget;
    if(!await confirmDialog({title:'Xác nhận nhập đề',message,confirmText:'Nhập đề'}))return;
    if(autoBusy)return;autoBusy=true;setBusy(btn,true,'Đang nhập…');
    try{
      const archiveWarnings=[];
      for(const [file,metadata] of [[sourceFile,{purpose:'import_source',session_id:sessionId}],[answerFile,{purpose:'answer_key',session_id:sessionId,source_file:sourceFileName||null}]]){if(file)try{await storageService.upload({examId:exam.id,file,kind:'source',metadata});}catch(err){archiveWarnings.push(file.name+': '+errorMessage(err));}}
      if(archiveWarnings.length)toast('Không lưu được file gốc; vẫn nhập nội dung đã duyệt. '+archiveWarnings.join(' · '),'error',9000);
      for(let i=0;i<selected.length;i++){
        const q=selected[i];if(btn)btn.textContent=`Đang nhập ${i+1}/${selected.length}…`;
        const body=await sanitizeHtml(q.bodyHtml||''),choices=[];
        for(const c of q.choices)choices.push({key:c.key,html:await sanitizeHtml(c.html||'')});
        await addQuestion(ws.paper,ws.version,{code:null,group_id:null,group_version_id:null,body_html:body,choices,correct_key:q.correct,points:q.points,metadata:{shuffle_choices:true,clo_code:q.clo||null,chapter:q.chapter||null,import_source:sourceFileName||null,import_format:q.format==='ai'?'ai':sourceFileName.toLowerCase().endsWith('.tex')?'tex':'docx',answer_source:q.answerSource||null,clo_source:q.cloSource||null,answer_file:answerFileName||null,source_question_no:q.sourceNo||null,review_approved:!!q.reviewApproved}},profile.id);
      }
      saveUiState(draftKey,null);toast(`Đã nhập ${selected.length} câu vào đề.`,'success',5500);root.querySelector('[data-tab="paper"]')?.click();
    }catch(err){toast(errorMessage(err),'error',6500);setBusy(btn,false);}
    finally{autoBusy=false;}
  };

  if(saved?.rows?.length){
    rows=saved.rows.map((q,i)=>({...fromParsed(q,i),...q,reviewWarnings:cleanParserWarnings(q.reviewWarnings),reviewApproved:!!q.reviewApproved,choices:KEYS.map(k=>q.choices?.find(c=>c.key===k)||{key:k,html:''})}));
    sourceFileName=saved.sourceFileName||'';answerFileName=saved.answerFileName||'';filter=saved.filter||'all';
    if(globalReview)globalReview.innerHTML=`<div class="alert">Đã khôi phục bản nháp ${rows.length} câu${sourceFileName?` từ ${escapeHtml(sourceFileName)}`:''}. File gốc cần chọn lại nếu muốn lưu kèm lên hệ thống.</div>`;
    renderRows();requestAnimationFrame(()=>window.scrollTo(0,Number(saved.scrollY||0)));
  }
}
