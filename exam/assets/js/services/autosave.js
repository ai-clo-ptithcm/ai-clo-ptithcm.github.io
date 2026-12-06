import { studentApi } from './student-api.js';

const prefix='ai-clo-exam:pending:';
const answerPrefix='ai-clo-exam:answers:';

function readJson(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
function writeJson(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}

export function createAutosaveQueue(attemptId){
  const pendingKey=prefix+attemptId,answersKey=answerPrefix+attemptId;
  let pending=readJson(pendingKey,[]),answers=readJson(answersKey,{}),flushing=null;
  const persist=()=>{writeJson(pendingKey,pending);writeJson(answersKey,answers);};
  const enqueue=({attemptQuestionId,selectedKey,clientSeq,displayNo})=>{
    answers[displayNo]={attemptQuestionId,selectedKey,clientSeq};
    pending=pending.filter(x=>x.attemptQuestionId!==attemptQuestionId);
    pending.push({attemptQuestionId,selectedKey,clientSeq,displayNo,queuedAt:Date.now()});
    persist();return flush();
  };
  const flush=()=>{
    if(flushing)return flushing;
    if(!navigator.onLine||!pending.length)return Promise.resolve({pending:pending.length});
    flushing=Promise.resolve().then(async()=>{
      while(pending.length&&navigator.onLine){
        const item=pending[0];
        try{await studentApi.saveAnswer(item.attemptQuestionId,item.selectedKey,item.clientSeq);pending=pending.filter(x=>!(x.attemptQuestionId===item.attemptQuestionId&&x.clientSeq===item.clientSeq));persist();}catch(e){break;}
      }
      return {pending:pending.length};
    }).finally(()=>{flushing=null;});
    return flushing;
  };
  const clear=()=>{pending=[];answers={};try{localStorage.removeItem(pendingKey);localStorage.removeItem(answersKey);}catch{}};
  return {enqueue,flush,clear,getPendingCount:()=>pending.length,getAnswer:displayNo=>answers[displayNo]||null,getAnswers:()=>({...answers})};
}
