import { invokeFunction } from '../core/supabase.js';

const FN='exam-operations';
const call=(action,payload={})=>invokeFunction(FN,{action,...payload});

export const operations={
  createMidterm:(payload)=>call('create-midterm',payload),
  importRoster:(examId,rows)=>call('import-roster',{examId,rows}),
  generateCodes:(examId,studentIds=[],mode='random')=>call('generate-codes',{examId,studentIds,mode}),
  transferDevice:(attemptId)=>call('transfer-device',{attemptId}),
  lockAttempt:(attemptId,reason='')=>call('lock-attempt',{attemptId,reason}),
  unlockAttempt:(attemptId)=>call('unlock-attempt',{attemptId}),
  reopenAttempt:(attemptId,extraMinutes=5)=>call('reopen-attempt',{attemptId,extraMinutes}),
  applyPaperHotfix:(examId,questionId,newQuestionVersionId,newPaperVersionId)=>invokeFunction('paper-hotfix',{examId,questionId,newQuestionVersionId,newPaperVersionId})
};
