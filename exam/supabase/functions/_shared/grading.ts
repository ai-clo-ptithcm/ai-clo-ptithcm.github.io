// Shared calculation on the immutable versions assigned to each attempt.
export function gradeAttempt(items,midterm=true){
 const max=Object.create(null),earned=Object.create(null),counts=Object.create(null),correctCounts=Object.create(null);let total=0,raw=0,correct=0,answered=0;
 for(const q of items){
  const p=Number(q.points);if(!Number.isFinite(p)||p<=0)throw new Error('Trọng số câu không hợp lệ.');
  const clo=String(q.clo||'').trim().toUpperCase()||'Chưa gán CLO';
  max[clo]=(max[clo]||0)+p;earned[clo]=earned[clo]||0;counts[clo]=(counts[clo]||0)+1;correctCounts[clo]=correctCounts[clo]||0;total+=p;
  if(q.selected!=null)answered++;
  if(q.selected!=null&&String(q.selected)===String(q.correctKey)){raw+=p;correct++;earned[clo]+=p;correctCounts[clo]++;}
 }
 if(!total)throw new Error('Bài kiểm tra không có câu hỏi hợp lệ.');
 const round=x=>Math.round(x*1000000)/1000000,scale=midterm?10/total:1;
 return {score:round(raw*scale),correctCount:correct,answeredCount:answered,totalPoints:total,cloScores:Object.fromEntries(Object.keys(max).map(k=>[k,round(earned[k]*scale)])),cloMax:Object.fromEntries(Object.keys(max).map(k=>[k,round(max[k]*scale)])),cloCorrect:correctCounts,cloCounts:counts};
}
