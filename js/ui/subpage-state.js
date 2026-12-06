/* AI-CLO PTITHCM V12.6.36 — shared subpage/workspace persistence.
   One state contract for every full-page child workspace.
   Module-specific draft stores remain the source of form data; this layer restores WHERE the user was.
   Browser tab switches are treated as a freeze: keep the existing DOM and do not render on resume. */
(()=>{
'use strict';
const VERSION='12.6.36';
const TTL=24*60*60*1000;
const SCROLL_IDLE_MS=400;
const DETECT_IDLE_MS=90;
const RESUME_FREEZE_MS=4000;
let restoring=false,queued=false,observer=null,pendingStudentId='',navigationInstalled=false;
let detectTimer=null,scrollTimer=null,cacheKey='',cacheValue=null,cacheSignature='';
let browserTabHidden=false,resumeFreezeUntil=0,resumeFreezeUserId='';
const registry=new Map();
const userId=()=>state?.user?.id||'guest';
const storageKey=()=>`aiclo:v1182:subpage:${userId()}`;
const legacyKey=()=>`aiclo:v1181:subpage:${userId()}`;
const safeParse=v=>{try{return JSON.parse(v||'null')}catch{return null}};
const normalize=x=>{if(!x)return null;const {updated_at,...rest}=x;return rest};
const signature=x=>{try{return JSON.stringify(normalize(x))}catch{return''}};
function resetCache(){cacheKey='';cacheValue=null;cacheSignature=''}
function readRaw(){
 const key=storageKey();
 if(cacheKey===key&&cacheValue)return cacheValue;
 try{
  const value=safeParse(sessionStorage.getItem(key))||safeParse(sessionStorage.getItem(legacyKey()));
  cacheKey=key;cacheValue=value;cacheSignature=signature(value);return value;
 }catch{return null}
}
function read(){const x=readRaw();if(!x)return null;if(Date.now()-(+x.updated_at||0)>TTL){clear();return null}return x}
function write(x){
 const key=storageKey(),sig=signature(x);
 if(cacheKey===key&&sig&&sig===cacheSignature)return false;
 const value={...normalize(x),updated_at:Date.now()};
 try{sessionStorage.setItem(key,JSON.stringify(value));sessionStorage.removeItem(legacyKey());cacheKey=key;cacheValue=value;cacheSignature=sig;return true}catch{return false}
}
function clear(){try{sessionStorage.removeItem(storageKey());sessionStorage.removeItem(legacyKey())}catch{}pendingStudentId='';resetCache()}
const context=()=>({space:state?.space||'system',view:state?.view||'dashboard',subjectId:state?.subjectId||null});
function remember(kind,payload={}){if(restoring||!kind)return false;return write({...context(),kind,...payload,scrollY:Math.max(0,Math.round(window.scrollY||0))})}
function sameContext(x){return !!x&&x.space===(state?.space||'system')&&x.view===(state?.view||'dashboard')&&(x.subjectId||null)===(state?.subjectId||null)}
function savePosition(){const x=read();if(!x||!sameContext(x))return false;const y=Math.max(0,Math.round(window.scrollY||0));if(Math.abs((+x.scrollY||0)-y)<4)return false;return write({...x,scrollY:y})}
function waitFor(fn,timeout=3500){return new Promise(resolve=>{const start=Date.now(),tick=()=>{let v;try{v=fn()}catch{}if(v)return resolve(v);if(Date.now()-start>=timeout)return resolve(null);setTimeout(tick,60)};tick()})}
function register(kind,spec={}){if(!kind||typeof spec.restore!=='function')return()=>{};registry.set(kind,{detect:typeof spec.detect==='function'?spec.detect:null,isActive:typeof spec.isActive==='function'?spec.isActive:null,restore:spec.restore});return()=>registry.delete(kind)}
function unregister(kind){registry.delete(kind)}
function genericMarker(){const el=document.querySelector('[data-aiclo-subpage-kind]');if(!el)return null;return {kind:el.dataset.aicloSubpageKind,entityType:el.dataset.aicloEntityType||null,entityId:el.dataset.aicloEntityId||null,mode:el.dataset.aicloSubpageMode||null}}
function activeExamId(){try{return sessionStorage.getItem(`aiclo:v115:active-exam:${state.subjectId}`)||''}catch{return''}}
function activeBuilder(){try{return safeParse(localStorage.getItem(`aiclo:v118:active:${userId()}:${state.subjectId}`))}catch{return null}}
function questionWorkspace(){try{return window.AICLO_QUESTION_WORKSPACE?.current?.()||window.AICLO_QUESTION_WORKSPACE?.review?.()||null}catch{return null}}
function finalWorkspace(){try{return safeParse(sessionStorage.getItem(`ai-clo:v11:final-workspace:${userId()}:${state.subjectId||'subject'}`))}catch{return null}}
function detect(){
 if(restoring)return false;
 const marker=genericMarker();if(marker?.kind){remember(marker.kind,marker);return true}
 for(const [kind,spec] of registry){if(!spec.detect)continue;let payload=null;try{payload=spec.detect()}catch{}if(payload){remember(kind,payload===true?{}:payload);return true}}
 return false
}
function scheduleDetect(reason='mutation'){
 clearTimeout(detectTimer);
 detectTimer=setTimeout(()=>{detectTimer=null;detect();queueRestore(reason)},DETECT_IDLE_MS)
}
async function restore(reason='auto'){
 if(restoring)return false;const x=read();if(!x||!sameContext(x))return false;
 const spec=registry.get(x.kind);if(!spec)return false;
 try{if(spec.isActive?.(x))return true}catch{}
 restoring=true;let ok=false;
 try{ok=!!(await spec.restore(x));if(ok&&Number.isFinite(+x.scrollY)){const y=Math.max(0,+x.scrollY);requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo({top:y,left:0,behavior:'auto'})))}}catch(e){console.warn(`AI-CLO subpage restore (${reason}/${x.kind})`,e)}finally{restoring=false}
 return ok
}
function liveChildWorkspace(){return !!document.querySelector('.ub-workspace,.assessment-builder-v122,.assessment-detail-page,.assessment-detail-v122,.assessment-final-builder-v122,.assessment-final-detail-v122,.assessment-export-center,.academic-profile-page,.question-workspace,.live-exam,#sideDrawer:not(.hidden)')}
function queueRestore(reason){
 if(queued||document.hidden)return;
 if(liveChildWorkspace()||document.querySelector('#modal[open],#confirmDialog[open]'))return;
 queued=true;setTimeout(async()=>{queued=false;if(document.hidden||liveChildWorkspace()||document.querySelector('#modal[open],#confirmDialog[open]'))return;await restore(reason)},55)
}
function applyStartupLocation(){
 const x=read();if(!x)return false;
 // Stored navigation is only a preference, never proof of current enrollment.
 if((x.subjectId&&!state.subjects.some(s=>s.id===x.subjectId))||(x.space==='course'&&!x.subjectId)){clear();return false}
 if(x.subjectId){state.subjectId=x.subjectId;try{localStorage.setItem('aiclo_subject',x.subjectId)}catch{}}
 if(x.space){state.space=x.space;try{localStorage.setItem('aiclo_space',x.space)}catch{}}
 if(x.view)state.view=x.view;return true
}
async function fetchExam(id){if(!id)return null;try{const {data,error}=await db.from('exams').select('*').eq('id',id).maybeSingle();if(error)throw error;return data||null}catch(e){console.warn('AI-CLO subpage: cannot load exam',e);return null}}
register('exam-detail',{
 detect(){if(!document.querySelector('.assessment-detail-page'))return null;const id=activeExamId();return id?{entityType:'exam',entityId:id}:null},
 isActive:()=>!!document.querySelector('.assessment-detail-page'),
 async restore(x){const exam=await fetchExam(x.entityId);if(!exam){clear();return false}const fn=window.AICLO_ASSESSMENT?.openExamDetail||window.openExamAttempts;if(typeof fn!=='function')return false;await fn(exam);return !!document.querySelector('.assessment-detail-page')}
});
register('exam-builder',{
 detect(){if(!document.querySelector('.ub-workspace'))return null;const a=activeBuilder();return a?.type?{entityType:a.type,entityId:a.examId||null,mode:a.type}:null},
 isActive:()=>!!document.querySelector('.ub-workspace'),
 async restore(x){try{await window.AICLO_FEATURES?.ensureView?.('exams')}catch{}const fn=window.AICLO_EXAM_BUILDER?.open;if(typeof fn!=='function')return false;await fn(x.mode||x.entityType||'chapter_test',x.entityId||null);return !!document.querySelector('.ub-workspace')}
});
register('student-profile',{
 detect(){if(!document.querySelector('.academic-profile-page'))return null;const old=read(),id=pendingStudentId||(old?.kind==='student-profile'?old.entityId:'');return id?{entityType:'student',entityId:id,originView:old?.originView||state.view}:null},
 isActive:()=>!!document.querySelector('.academic-profile-page'),
 async restore(x){pendingStudentId=x.entityId||'';let selector=`[data-profile="${CSS.escape(x.entityId||'')}"]`;let selector2=`[data-student-profile="${CSS.escape(x.entityId||'')}"]`;let button=await waitFor(()=>document.querySelector(selector)||document.querySelector(selector2),1700);if(!button&&typeof window.render==='function'){await window.render();button=await waitFor(()=>document.querySelector(selector)||document.querySelector(selector2),2200)}if(!button)return false;button.click();return !!(await waitFor(()=>document.querySelector('.academic-profile-page'),2600))}
});
register('question-workspace',{
 detect(){if(!document.querySelector('.question-workspace'))return null;const f=finalWorkspace();if(f)return null;const q=questionWorkspace();return q?{entityType:q.kind||'question',entityId:q.id||null,mode:q.bank||null}:null},
 isActive:()=>!!document.querySelector('.question-workspace')&&!finalWorkspace(),
 async restore(){if(typeof window.render==='function')await window.render();return !!(await waitFor(()=>document.querySelector('.question-workspace'),2600))}
});
register('final-workspace',{
 detect(){if(!document.querySelector('.question-workspace'))return null;const f=finalWorkspace();return f?{entityType:'final_exam',mode:f.stage||'matrix'}:null},
 isActive:()=>!!document.querySelector('.question-workspace')&&!!finalWorkspace(),
 async restore(){try{await window.AICLO_FEATURES?.ensureView?.('exams')}catch{}if(typeof window.render==='function')await window.render();return !!(await waitFor(()=>document.querySelector('.question-workspace'),3200))}
});
function shouldFreezeResume(){
 const app=document.querySelector('#app');
 return browserTabHidden&&Date.now()<=resumeFreezeUntil&&resumeFreezeUserId===userId()&&!!state?.user&&!!state?.profile&&!!app&&!app.classList.contains('hidden');
}
function installEnterApp(){const base=window.enterApp;if(typeof base!=='function'||base.__aicloSubpageState)return;const wrapped=function(...args){
 if(shouldFreezeResume()){
  browserTabHidden=false;resumeFreezeUntil=0;resumeFreezeUserId='';
  return;
 }
 applyStartupLocation();const r=base.apply(this,args);Promise.resolve(r).finally(()=>queueRestore('enter-app'));return r
};wrapped.__aicloSubpageState=true;wrapped.__aicloBase=base;window.enterApp=wrapped}
function installNavigation(){if(navigationInstalled)return;navigationInstalled=true;const base=window.navigate;if(typeof base!=='function'||base.__aicloSubpageNavigation)return;const wrapped=function(view,...args){if(!restoring){const x=read();if(x&&view!==state.view)clear()}return base.call(this,view,...args)};wrapped.__aicloSubpageNavigation=true;wrapped.__aicloBase=base;window.navigate=wrapped}
function explicitLeaveTarget(el){return el?.closest?.('#nav [data-view],#systemHomeBtn,#courseSystemReturn,#logoutBtn,[data-open-course],#examDetailBack,#academicProfileBack,#questionBack,#finalAssessmentListBack,[data-aiclo-subpage-back]')}
function isBuilderBack(el){const b=el?.closest?.('.ub-workspace button,.assessment-builder-v122 button');if(!b)return false;return /quay lại|danh sách|hủy/i.test(String(b.textContent||''))}
document.addEventListener('click',e=>{
 const target=e.target.closest?.('[data-attempts],[data-profile],[data-student-profile]');
 if(target?.dataset.attempts&&!document.querySelector('.assessment-detail-page'))remember('exam-detail',{entityType:'exam',entityId:target.dataset.attempts});
 if(target?.dataset.profile||target?.dataset.studentProfile){pendingStudentId=target.dataset.profile||target.dataset.studentProfile;remember('student-profile',{entityType:'student',entityId:pendingStudentId,originView:state.view})}
 if(explicitLeaveTarget(e.target)||isBuilderBack(e.target))clear();
},true);
document.addEventListener('change',e=>{if(e.target?.matches?.('#subjectSelect'))clear()},true);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){
  browserTabHidden=true;resumeFreezeUserId=userId();resumeFreezeUntil=0;
  clearTimeout(detectTimer);detect();savePosition();
  return;
 }
 if(browserTabHidden){
  const token=Date.now()+RESUME_FREEZE_MS;resumeFreezeUntil=token;
  setTimeout(()=>{if(resumeFreezeUntil===token&&Date.now()>=token){browserTabHidden=false;resumeFreezeUntil=0;resumeFreezeUserId=''}},RESUME_FREEZE_MS+50);
 }
 /* Intentional freeze: returning to the same browser tab must not restore or render anything. */
});
window.addEventListener('pagehide',()=>{clearTimeout(detectTimer);detect();savePosition()});
window.addEventListener('pageshow',()=>{
 /* bfcache/browser resume keeps its DOM; hard reload/startup is handled by init(). */
});
window.addEventListener('scroll',()=>{clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{scrollTimer=null;savePosition()},SCROLL_IDLE_MS)},{passive:true});
function init(){
 installEnterApp();installNavigation();
 const host=document.querySelector('#content');
 if(host&&!observer){observer=new MutationObserver(records=>{if(records.some(r=>r.addedNodes.length||r.removedNodes.length))scheduleDetect('content-change')});observer.observe(host,{childList:true,subtree:true})}
 detect();queueRestore('init')
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
window.AICLO_SUBPAGE_STATE=Object.freeze({version:VERSION,remember,clear,current:read,restore:()=>restore('api'),detect,savePosition,isRestoring:()=>restoring,register,unregister,applyStartupLocation});
})();
