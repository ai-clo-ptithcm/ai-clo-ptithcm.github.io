export function validateRubric(items){
 if(!Array.isArray(items)||items.length<1||items.length>60)throw Error("Cần 1–60 tiêu chí.");
 const seen=new Set();
 for(const x of items){if(!/^[A-Za-z0-9_.-]{1,30}$/.test(x.id)||seen.has(x.id)||["__proto__","constructor","prototype"].includes(x.id)||!x.question?.trim()||!x.clo?.trim()||/CHUA_XAC_DINH|CHƯA XÁC ĐỊNH/i.test(x.clo)||!x.rule?.trim()||!Number.isFinite(x.max)||x.max<=0||x.max>100||Math.abs(x.max*100-Math.round(x.max*100))>1e-7)throw Error("Tiêu chí không hợp lệ hoặc mã trùng: "+x.id);seen.add(x.id);}
 const total=items.reduce((s,x)=>s+Math.round(x.max*100),0);if(total>10000)throw Error("Tổng thang điểm vượt 100.");return items;
}
export function parseRubric(s){return validateRubric(s.trim().split(/\r?\n/).filter(x=>x.trim()).map((line,i)=>{const a=line.split("\t");if(a.length!==5)throw Error("Dòng "+(i+1)+" cần 5 cột cách nhau bằng Tab: mã, câu, CLO, điểm, tiêu chí.");return {id:a[0].trim(),question:a[1].trim(),clo:a[2].trim(),max:a[3].trim()?Number(a[3].replace(",",".")):NaN,rule:a[4].trim()};}));}
export function rubricText(items){return items.map(x=>[x.id,x.question,x.clo,x.max,x.rule.replace(/[\t\r\n]+/g," ")].join("\t")).join("\n");}
export function validScore(v,max){return typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max&&Math.abs(v*100-Math.round(v*100))<1e-7;}
export function scoreSummary(items,scores){
 validateRubric(items);const byQuestion=Object.create(null),byClo=Object.create(null);let total=0,max=0;
 for(const c of items){const v=scores[c.id];if(!validScore(v,c.max))throw Error("Điểm chưa hợp lệ: "+c.id);const n=Math.round(v*100),m=Math.round(c.max*100);total+=n;max+=m;for(const [obj,key] of [[byQuestion,c.question],[byClo,c.clo]]){obj[key]??={score:0,max:0};obj[key].score+=n;obj[key].max+=m;}}
 for(const obj of [byQuestion,byClo])for(const x of Object.values(obj)){x.score/=100;x.max/=100;}return {total:total/100,max:max/100,byQuestion,byClo};
}
export function validateSuggestion(result,items,pageCount){
 if(!result||!Array.isArray(result.criteria)||result.criteria.length!==items.length)throw Error("AI trả thiếu tiêu chí.");
 const map=new Map(items.map(x=>[x.id,x])),seen=new Set();
 for(const x of result.criteria){const c=map.get(x.id);if(!c||seen.has(x.id)||typeof x.unclear!=="boolean"||typeof x.reason!=="string"||!x.reason.trim()||(!x.unclear&&!validScore(x.score,c.max))||(x.unclear&&x.score!==null)||!Array.isArray(x.pages)||x.pages.some(p=>!Number.isInteger(p)||p<1||p>pageCount)||(!x.unclear&&x.score>0&&x.pages.length===0))throw Error("AI trả điểm hoặc căn cứ không hợp lệ: "+x.id);seen.add(x.id);}
 return result.criteria;
}
export function chooseBatch(ids,papers){if(!Array.isArray(ids)||ids.length<1||ids.length>2||new Set(ids).size!==ids.length)throw Error("Chỉ chọn 1–2 bài mỗi lượt.");return ids.map(id=>{const p=papers.find(x=>x.id===id);if(!p||!p.groupApproved||!p.pages.length||p.approved)throw Error("Bài chưa xác nhận phân trang hoặc đã duyệt điểm.");return p;});}
export function invalidate(p){p.approved=false;p.approvedAt=null;}
export function officialRows(papers,items,version,expected){
 if(!papers.length||papers.length!==expected)throw Error("Số bài không khớp số dự kiến.");
 const seen=new Set(),qs=[...new Set(items.map(x=>x.question))],cs=[...new Set(items.map(x=>x.clo))];const rows=[];
 for(const p of papers){const code=String(p.code||"").trim();if(!code||seen.has(code.toUpperCase())||!p.groupApproved||!p.approved||p.version!==version)throw Error("Còn bài chưa duyệt, số phách trùng hoặc hướng dẫn chấm đã đổi.");seen.add(code.toUpperCase());const s=scoreSummary(items,p.scores);rows.push([code,...items.map(c=>p.scores[c.id]),...qs.map(q=>s.byQuestion[q].score),...cs.map(c=>s.byClo[c].score),s.total,s.max,p.approvedAt||""]);}
 return {rows,headers:["Số phách",...items.map(c=>"Ý "+c.id),...qs.map(q=>"Câu "+q),...cs,...["Tổng điểm","Điểm tối đa","Thời điểm duyệt"]],qs,cs};
}