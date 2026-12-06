import { studentApi } from '../services/student-api.js';
import { createAutosaveQueue } from '../services/autosave.js';
import { sanitizeHtml } from '../core/sanitize.js';
import { typesetMath } from '../core/math.js';
import { getState,setState } from '../state.js';
import { renderAuth } from './auth.js';
import { toast,escapeHtml,confirmDialog,errorMessage } from '../core/ui.js';
import { CONFIG } from '../config.js';

const mountedExams=new WeakMap();
export async function renderStudent(root){
  let data=getState().studentSession;
  if(!data&&studentApi.hasToken()){
    try{data=await studentApi.resume();setState({studentSession:data});}catch(e){if([401,410].includes(e.status)){await studentApi.logout();}else{root.innerHTML='<div class="boot-screen"><h2>Chưa kết nối được máy chủ</h2><p>Phiên làm bài và đáp án đã lưu trên máy vẫn được giữ.</p><button class="btn btn-primary" data-retry>Thử lại</button></div>';root.querySelector('[data-retry]').onclick=()=>renderStudent(root);return;}}
  }
  if(!data){renderAuth(root,'student');return;}
  if(data.status==='submitted'){renderSubmitted(root,data);return;}
  if(data.status==='locked'){renderLockedWaiting(root,data);return;}
  if(data.status==='in_progress'){await mountExam(root,data);return;}
  renderReady(root,data);
}

function renderReady(root,data){
  root.innerHTML=`<main class="auth-shell"><div class="auth-brand"><div class="brand-mark"><strong>AI-CLO</strong><span>EXAM</span></div><h1>${escapeHtml(data.exam?.subjectName||'Kỳ thi')}</h1><p>Kiểm tra đúng thông tin cá nhân trước khi bắt đầu.</p></div><div class="auth-panel"><section class="auth-card stack"><div><h2>${escapeHtml(data.exam?.name||'Kỳ thi')}</h2><p class="muted">${escapeHtml(data.student?.fullName||'')} · ${escapeHtml(data.student?.studentCode||'')}</p></div><div class="card"><div class="stack"><div><span class="muted">Thời gian làm:</span> <strong>${Number(data.session?.durationMinutes||0)} phút</strong></div><div><span class="muted">Bắt đầu:</span> ${formatTime(data.session?.startsAt)}</div></div></div><div class="alert alert-warning" role="note"><strong>Lưu ý trước khi làm bài</strong><ul style="margin:8px 0 0;padding-left:20px"><li>Không rời tab làm bài. Hệ thống ghi nhận số lần rời tab để giảng viên xem xét.</li><li>Đáp án được lưu tự động. Kiểm tra trạng thái lưu trước khi nộp.</li><li>Thời gian tính trên máy chủ; tải lại hoặc đổi thiết bị không làm đặt lại thời gian.</li></ul></div><label class="choice-row"><input type="checkbox" data-rules><span>Tôi đã đọc lưu ý làm bài.</span></label><button class="btn btn-primary" data-start disabled>Bắt đầu làm bài</button><button class="btn btn-secondary" data-logout>Thoát</button></section></div></main>`;
  root.querySelector('[data-rules]').onchange=e=>{root.querySelector('[data-start]').disabled=!e.target.checked;};
  root.querySelector('[data-start]').onclick=async e=>{const btn=e.currentTarget;if(!btn||btn.disabled)return;btn.disabled=true;btn.textContent='Đang mở đề…';try{const started=await studentApi.start();const merged={...data,status:started.status,attempt:{...(data.attempt||{}),...(started.attempt||{})},serverNow:started.serverNow};setState({studentSession:merged});await mountExam(root,merged);}catch(err){toast(errorMessage(err),'error',5000);btn.disabled=false;btn.textContent='Bắt đầu làm bài';}};
  root.querySelector('[data-logout]').onclick=async()=>{await studentApi.logout();setState({studentSession:null});renderAuth(root,'student');};
}

async function mountExam(root,data){
  const attempt=data.attempt||{},total=Number(attempt.totalQuestions||0);
  const existing=mountedExams.get(root);if(existing?.attemptId===attempt.id&&existing.host?.isConnected)return;
  existing?.dispose();
  if(!attempt.id||!total){try{const resumed=await studentApi.resume();data={...data,...resumed,attempt:{...attempt,...resumed.attempt}};setState({studentSession:data});if(data.status!=='in_progress'){await renderStudent(root);return;}}catch(e){toast(errorMessage(e),'error');return;}}
  if(!data.attempt?.id||!Number(data.attempt.totalQuestions)){root.innerHTML='<div class="boot-screen"><h2>Chưa nhận được đề</h2><p>Hãy thử kết nối lại.</p><button class="btn btn-secondary" data-retry-exam>Thử lại</button></div>';root.querySelector('[data-retry-exam]').onclick=()=>renderStudent(root);return;}
  if(mountedExams.get(root)?.attemptId===data.attempt.id&&mountedExams.get(root)?.host?.isConnected)return;
  const queue=createAutosaveQueue(data.attempt.id);let current=1,question=null,serverOffset=Date.parse(data.serverNow||new Date().toISOString())-Date.now(),deadline=Date.parse(data.attempt.deadlineAt||data.attempt.deadline_at||''),disposed=false,submitting=false;
  const cache=new Map(),inFlight=new Map();let loadSeq=0,loadingNo=null,paintedNo=null,heartbeatBusy=false,lastTabEvent=0;
  const knownAnswers=new Map(Object.entries(queue.getAnswers()).map(([k,v])=>[Number(k),v]));
  root.innerHTML=`<div class="student-shell"><header class="student-topbar"><div class="student-brand">AI-CLO <span>EXAM</span><div class="save-state" data-save-state>● Sẵn sàng</div></div><div class="exam-timer" data-timer>--:--</div><div class="student-meta"><strong>${escapeHtml(data.student?.fullName||'')}</strong><div>${escapeHtml(data.student?.studentCode||'')} · ${escapeHtml(data.room?.name||'')}</div></div></header><div class="student-layout"><main class="exam-main"><div id="question-host" class="question-view"><div class="empty-state">Đang tải câu hỏi…</div></div><div class="question-actions"><button class="btn btn-secondary" data-prev>← Câu trước</button><button class="btn btn-secondary" data-next>Câu sau →</button></div></main><aside class="exam-sidebar"><div class="student-status-card stack"><div><strong>${escapeHtml(data.exam?.subjectName||'')}</strong><div class="muted">${escapeHtml(data.session?.name||'')} · ${escapeHtml(data.room?.name||'')}</div></div><div class="progress"><span data-progress style="width:0%"></span></div><div class="row" style="justify-content:space-between"><span class="muted">Đã trả lời</span><strong data-answered>${Number(data.attempt?.answeredCount||0)}/${Number(data.attempt?.totalQuestions||0)}</strong></div><div class="question-grid" data-question-grid>${Array.from({length:Number(data.attempt?.totalQuestions||0)},(_,i)=>`<button class="question-jump" data-jump="${i+1}">${i+1}</button>`).join('')}</div><button class="btn btn-primary" data-submit>Nộp bài</button><div class="muted" style="font-size:12px">Rời tab làm bài được ghi nhận. Giảng viên quyết định xử lý.</div></div></aside></div><div class="network-banner hidden" data-network></div><div id="exam-lock-root"></div></div>`;
  const host=root.querySelector('#question-host'),saveState=root.querySelector('[data-save-state]'),grid=root.querySelector('[data-question-grid]'),answeredEl=root.querySelector('[data-answered]'),progress=root.querySelector('[data-progress]'),network=root.querySelector('[data-network]');
  mountedExams.set(root,{attemptId:data.attempt.id,host,dispose:()=>dispose()});
  const markNav=()=>{for(const b of grid.querySelectorAll('[data-jump]')){const n=Number(b.dataset.jump),local=knownAnswers.get(n);b.classList.toggle('current',n===current);b.classList.toggle('answered',local?.selectedKey!=null);b.classList.toggle('pending',local?.selectedKey!=null&&queue.getPendingCount()>0);}const count=[...knownAnswers.values()].filter(x=>x?.selectedKey!=null).length;const serverCount=Number(data.attempt?.answeredCount||0);answeredEl.textContent=`${Math.max(count,serverCount)}/${data.attempt.totalQuestions}`;progress.style.width=`${Math.max(count,serverCount)/Math.max(1,data.attempt.totalQuestions)*100}%`;};
  const setSave=(text,type='')=>{saveState.textContent=`● ${text}`;saveState.className=`save-state ${type}`;};
  const showNetwork=(text)=>{network.textContent=text;network.classList.remove('hidden');};const hideNetwork=()=>network.classList.add('hidden');
  async function fetchQuestion(n,{force=false}={}){
    const hit=cache.get(n);
    // Reuse previously loaded questions briefly. Revalidate on later visits for teacher hotfixes.
    if(hit&&!force&&(!navigator.onLine||Date.now()-hit.at<30000))return hit.res;
    if(inFlight.has(n))return inFlight.get(n);
    if(!navigator.onLine){if(hit)return hit.res;throw Error('Câu này chưa được tải. Hãy kết nối lại mạng.');}
    const p=studentApi.getQuestion(n).then(res=>{if(!res?.question)throw Error('Máy chủ chưa trả nội dung câu hỏi.');cache.set(n,{res,at:Date.now()});return res;}).catch(e=>{if(hit&&![401,403,409,410].includes(e.status))return hit.res;throw e;}).finally(()=>inFlight.delete(n));
    inFlight.set(n,p);return p;
  }
  async function loadQuestion(n,{force=false}={}){
    if(disposed||submitting)return;
    const target=Math.min(Math.max(1,Number(n)||1),data.attempt.totalQuestions);
    if(!force&&(loadingNo===target||paintedNo===target&&current===target))return;
    const seq=++loadSeq;current=target;loadingNo=target;markNav();
    const hit=cache.get(target);
    if(!hit)host.innerHTML='<div class="empty-state">Đang tải câu hỏi…</div>';
    try{
      const res=await fetchQuestion(target,{force});if(seq!==loadSeq||disposed)return;
      const nextDeadline=Date.parse(res.deadlineAt||'');if(!hit&&Number.isFinite(nextDeadline))deadline=nextDeadline;
      const serverTime=Date.parse(res.serverNow||'');if(Number.isFinite(serverTime)&&!hit)serverOffset=serverTime-Date.now();
      question=res.question;const local=knownAnswers.get(target);
      const useLocal=local&&Number(local.clientSeq||0)>=Number(question.clientSeq||0);
      const selected=useLocal?local.selectedKey:question.selectedKey??null;
      knownAnswers.set(target,{attemptQuestionId:question.attemptQuestionId,selectedKey:selected,clientSeq:Math.max(Number(local?.clientSeq||0),Number(question.clientSeq||0))});
      const html=await questionHtml(res,selected);if(seq!==loadSeq||disposed)return;
      host.innerHTML=html;paintedNo=target;bindChoices(res);markNav();
      // Math rendering must never replace or block the next question.
      void typesetMath(host.querySelectorAll('.question-body,.group-body,.exam-choice'));
    }catch(e){if(seq!==loadSeq||disposed)return;paintedNo=null;host.innerHTML='<div class="alert alert-danger">'+escapeHtml(errorMessage(e))+'</div><button class="btn btn-secondary" data-retry-question>Thử lại câu '+target+'</button>';host.querySelector('[data-retry-question]').onclick=()=>loadQuestion(target,{force:true});}
    finally{if(seq===loadSeq)loadingNo=null;}
  }
  function bindChoices(res){host.querySelectorAll('[data-choice-key]').forEach(btn=>btn.onclick=async()=>{if(disposed||submitting||loadingNo!=null||res.question.displayNo!==current||Date.now()+serverOffset>=deadline)return;const displayNo=res.question.displayNo,selectedKey=btn.dataset.choiceKey,old=knownAnswers.get(displayNo)||{},clientSeq=Number(old.clientSeq||0)+1;knownAnswers.set(displayNo,{attemptQuestionId:res.question.attemptQuestionId,selectedKey,clientSeq});host.querySelectorAll('[data-choice-key]').forEach(x=>x.classList.toggle('selected',x.dataset.choiceKey===selectedKey));markNav();setSave('Đang lưu…');const result=await queue.enqueue({attemptQuestionId:res.question.attemptQuestionId,selectedKey,clientSeq,displayNo});if(result.pending){setSave(`Chờ đồng bộ (${result.pending})`,'text-danger');showNetwork(navigator.onLine?'Đang thử đồng bộ lại…':'Mất mạng — đáp án đã lưu trên máy');}else{setSave('Đã lưu','text-success');hideNetwork();}});}
  root.querySelector('[data-prev]').onclick=()=>loadQuestion(current-1);root.querySelector('[data-next]').onclick=()=>loadQuestion(current+1);grid.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>loadQuestion(Number(b.dataset.jump)));
  root.querySelector('[data-submit]').onclick=async()=>{if(submitting)return;if(!navigator.onLine)return toast('Đang mất mạng. Đáp án đã giữ trên máy; hãy chờ có mạng để nộp.','error',5500);await queue.flush();if(queue.getPendingCount())return toast('Còn đáp án chưa đồng bộ. Vui lòng chờ vài giây rồi nộp lại.','error');if(!await confirmDialog({title:'Nộp bài',message:'Bạn có chắc muốn nộp bài? Sau khi nộp, bài thi sẽ được chấm trên máy chủ.',confirmText:'Nộp bài'}))return;submitting=true;try{await queue.flush();if(queue.getPendingCount())throw new Error('Còn đáp án chưa đồng bộ. Hãy thử lại.');const result=await studentApi.submit();queue.clear();dispose();setState({studentSession:{...data,...result,status:'submitted'}});renderSubmitted(root,{...data,...result,status:'submitted'});}catch(e){submitting=false;toast(errorMessage(e),'error');}};
  const timer=setInterval(()=>{if(disposed)return;const left=deadline-(Date.now()+serverOffset),el=root.querySelector('[data-timer]');if(!el)return;const sec=Math.max(0,Math.ceil(left/1000));el.textContent=`${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;el.classList.toggle('warning',sec<=600&&sec>120);el.classList.toggle('danger',sec<=120);if(sec<=0&&!submitting&&navigator.onLine){submitting=true;queue.flush().then(async r=>{if(r.pending){showNetwork('Đã hết giờ. Một số đáp án chưa đến máy chủ; hệ thống chấm dữ liệu đã lưu. Liên hệ giảng viên để đối chiếu.');return {...await studentApi.submit(),unsyncedCount:r.pending};}return studentApi.submit();}).then(result=>{if(!result.unsyncedCount)queue.clear();dispose();setState({studentSession:{...data,...result,status:'submitted'}});renderSubmitted(root,{...data,...result,status:'submitted'});}).catch(()=>{submitting=false;});}},1000);
  const heartbeat=setInterval(async()=>{if(disposed||submitting||heartbeatBusy)return;heartbeatBusy=true;try{await queue.flush();const h=await studentApi.heartbeat();if(h.serverNow)serverOffset=Date.parse(h.serverNow)-Date.now();if(h.deadlineAt)deadline=Date.parse(h.deadlineAt);if(disposed)return;if(h.status==='locked')showLock(root,()=>resumeAfterLock());if(h.status==='submitted'){const unsyncedCount=queue.getPendingCount();if(!unsyncedCount)queue.clear();dispose();setState({studentSession:{...data,...h,unsyncedCount,status:'submitted'}});renderSubmitted(root,{...data,...h,unsyncedCount,status:'submitted'});return;}if(!queue.getPendingCount()){setSave('Đã đồng bộ','text-success');if(navigator.onLine)hideNetwork();}}catch(e){if(!disposed)setSave('Chưa đồng bộ','text-danger');}finally{heartbeatBusy=false;}},CONFIG.heartbeatMs);
  const onOffline=()=>{showNetwork('Mất mạng — tiếp tục làm, đáp án sẽ đồng bộ khi có mạng');studentApi.event('offline').catch(()=>{});};
  const onOnline=()=>{showNetwork('Đã có mạng — đang đồng bộ…');studentApi.event('online').catch(()=>{});queue.flush().then(r=>{if(!r.pending)hideNetwork();});};
  const onVisibility=()=>{if(!disposed&&!submitting&&document.visibilityState==='hidden'&&Date.now()-lastTabEvent>1000){lastTabEvent=Date.now();studentApi.event('tab_hidden').catch(()=>{});}};
  window.addEventListener('offline',onOffline);window.addEventListener('online',onOnline);document.addEventListener('visibilitychange',onVisibility);
  try{if(performance.getEntriesByType('navigation')?.[0]?.type==='reload')studentApi.event('reload').catch(()=>{});}catch{}
  async function resumeAfterLock(){try{const r=await studentApi.resume();if(r.status==='in_progress'){root.querySelector('#exam-lock-root').innerHTML='';data={...data,...r,attempt:{...data.attempt,...r.attempt}};toast('Giám thị đã mở bài.','success');await loadQuestion(current,{force:true});}}catch(e){toast(errorMessage(e),'error');}}
  function dispose(){if(disposed)return;disposed=true;loadSeq++;if(mountedExams.get(root)?.host===host)mountedExams.delete(root);window.removeEventListener('hashchange',hashCleanup);clearInterval(timer);clearInterval(heartbeat);window.removeEventListener('offline',onOffline);window.removeEventListener('online',onOnline);document.removeEventListener('visibilitychange',onVisibility);}
  const hashCleanup=()=>{if(location.hash!=='#/student'){dispose();window.removeEventListener('hashchange',hashCleanup);}};window.addEventListener('hashchange',hashCleanup);
  markNav();await loadQuestion(1);
}

async function questionHtml(res,selected){
  const q=res.question,group=res.group;const groupBody=group?.body_html?await sanitizeHtml(group.body_html):'';const qBody=await sanitizeHtml(q.bodyHtml||'');
  const groupAssets=renderAssets(group?.assets||[]),qAssets=renderAssets(q.assets||[]);
  return `${group?`<section class="group-panel"><div class="muted">${escapeHtml(group.part_label||'')}</div>${group.title?`<h3>${escapeHtml(group.title)}</h3>`:''}${groupBody?`<div class="group-body">${groupBody}</div>`:''}${groupAssets}</section>`:''}<div class="question-number">Câu ${q.displayNo}</div><div class="question-body">${qBody}</div>${qAssets}<div class="exam-choice-list">${(q.choices||[]).map((choice,i)=>`<button type="button" class="exam-choice ${String(choice.key)===String(selected)?'selected':''}" data-choice-key="${escapeHtml(choice.key)}"><span class="exam-choice-label">${String.fromCharCode(65+i)}</span><span>${choice.html||escapeHtml(choice.text||'')}</span></button>`).join('')}</div>`;
}
function renderAssets(assets){return assets.map(a=>a.kind==='audio'?`<audio class="asset-audio" controls preload="metadata" src="${escapeHtml(a.url)}"></audio>`:a.kind==='image'?`<img class="asset-image" loading="lazy" decoding="async" src="${escapeHtml(a.url)}" alt="Hình minh họa câu hỏi">`:``).join('');}
function showLock(root,onCheck){const h=root.querySelector('#exam-lock-root');if(!h||h.innerHTML)return;h.innerHTML=`<div class="exam-lock-overlay"><div class="exam-lock-card"><h2>Bài thi đang được giảng viên khóa</h2><p>Đáp án đã lưu vẫn được giữ. Vui lòng trao đổi trực tiếp với giảng viên.</p><button class="btn btn-primary" data-check>Kiểm tra lại trạng thái</button></div></div>`;h.querySelector('[data-check]').onclick=onCheck;}
function renderLockedWaiting(root,data){root.innerHTML=`<div class="boot-screen"><div class="brand-mark"><strong>AI-CLO</strong><span>EXAM</span></div><h2>Bài thi đang bị khóa</h2><p>Vui lòng liên hệ giảng viên. Thời gian bài thi không tự đặt lại.</p><button class="btn btn-secondary" data-check>Kiểm tra lại</button></div>`;root.querySelector('[data-check]').onclick=async()=>{try{const r=await studentApi.resume();setState({studentSession:r});renderStudent(root);}catch(e){toast(errorMessage(e),'error');}};}
function renderSubmitted(root,data){root.innerHTML=`<main class="auth-shell"><div class="auth-brand"><div class="brand-mark"><strong>AI-CLO</strong><span>EXAM</span></div><h1>Đã nộp bài</h1><p>Bài làm đã được ghi nhận trên máy chủ.</p>${data.unsyncedCount?`<div class="alert alert-warning">${Number(data.unsyncedCount)} đáp án chưa đồng bộ khi hết giờ. Máy chủ chỉ chấm dữ liệu đã nhận; liên hệ giảng viên để đối chiếu.</div>`:''}</div><div class="auth-panel"><section class="auth-card stack"><h2>${escapeHtml(data.exam?.name||'Kỳ thi')}</h2><p><strong>${escapeHtml(data.student?.fullName||'')}</strong><br><span class="muted">${escapeHtml(data.student?.studentCode||'')}</span></p>${data.scoreVisible?`<div class="card"><div class="stat-label">Điểm</div><div class="stat-value">${escapeHtml(data.score)}</div></div>`:'<div class="alert">Kết quả chưa được công bố.</div>'}<button class="btn btn-secondary" data-exit>Thoát</button></section></div></main>`;root.querySelector('[data-exit]').onclick=async()=>{await studentApi.logout();setState({studentSession:null});renderAuth(root,'student');};}
function formatTime(v){if(!v)return'—';return new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short'}).format(new Date(v));}
