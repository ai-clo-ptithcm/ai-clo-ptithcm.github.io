import { readWordContent } from './word-content.js';
import { addQuestion } from '../../services/papers.js';
import { storageService } from '../../services/storage.js';
import { readFirstSheet,pick } from '../../services/spreadsheet.js';
import { loadUiState,saveUiState } from '../../state.js';
import { typesetMath } from '../../core/math.js';
import { escapeHtml,openModal,closeModal,toast,setBusy,errorMessage } from '../../core/ui.js';

const KEYS=['A','B','C','D'];
let jsZipLoader=null;

function normalizeClo(value){
  const raw=String(value??'').trim().toUpperCase();
  const m=raw.match(/CLO\s*[:=\-]?\s*(?:CLO\s*)?(\d+)/i);
  if(m)return `CLO${m[1]}`;
  return /^\d+$/.test(raw)?`CLO${Number(raw)}`:'';
}
function normalizeAnswer(value){
  const m=String(value||'').toUpperCase().match(/\b([A-D])\b/);
  return m?m[1]:'';
}
function normalizeQuestionNo(value){
  const m=String(value??'').match(/\d+/);
  return m?Number(m[0]):null;
}
function extractClo(text){
  const s=String(text||'');
  const patterns=[/\(\s*CLO\s*(\d+)\s*\)/i,/\[\s*CLO\s*(\d+)\s*\]/i,/\bCLO\s*[:=\-]?\s*(?:CLO\s*)?(\d+)\b/i];
  for(const p of patterns){const m=s.match(p);if(m)return `CLO${m[1]}`;}
  return '';
}
function stripClo(text){return String(text||'').replace(/^[ \t]*%[^\n]*\bCLO\s*[:=\-]?\s*(?:CLO\s*)?\d+[^\n]*\n?/gim,'').replace(/\(\s*CLO\s*\d+\s*\)/ig,'').replace(/\[\s*CLO\s*\d+\s*\]/ig,'').replace(/\bCLO\s*[:=\-]?\s*(?:CLO\s*)?\d+\b/ig,'').replace(/[ \t]+\n/g,'\n').trim();}
function textHtml(text){return escapeHtml(String(text||'')).replace(/\n/g,'<br>');}
function stripAnswerPrefix(text){return String(text||'').replace(/^\s*\\True\s*/,'').replace(/^\s*\*\s*/,'').trim();}
function uniqueMessages(items){return [...new Set((items||[]).filter(Boolean))];}


// Shared source scanner. Ignore answer markers inside math braces and preserve source spans.
function optionParts(text){
 const parts=[],re=/(^|[\t\n]|\s{2,})\s*([A-E])\s*[.):\-]\s*/gim;let m;
 while((m=re.exec(text)))parts.push({at:m.index,from:re.lastIndex,key:m[2].toUpperCase()});
 // Some files use a single ordinary space; only use this heuristic if it finds the complete sequence.
 if(parts.length<4){const alt=[...text.matchAll(/(?:^|\s)([A-E])\s*[.):\-]\s*/gim)].map(x=>({at:x.index,from:x.index+x[0].length,key:x[1].toUpperCase()}));if(alt.map(x=>x.key).join('').includes('ABCD')&&alt.length>parts.length)return alt;}
 return parts;
}
function splitChoices(text){const a=optionParts(text);return {stem:a.length?text.slice(0,a[0].at).trim():text,choices:a.map((x,i)=>({key:x.key,text:text.slice(x.from,a[i+1]?.at??text.length).trim()}))};}
function checkChoices(q){
 const keys=q.choices.map(x=>x.key),warnings=q.reviewWarnings;
 if(keys.some(k=>!KEYS.includes(k)))warnings.push('Có lựa chọn ngoài A–D; cần xác nhận lại.');
 if(new Set(keys).size!==keys.length)warnings.push('Trùng ký hiệu lựa chọn; cần sửa.');
 if(KEYS.some(k=>!q.choices.some(c=>c.key===k&&c.text.trim())))warnings.push('Có lựa chọn trống');
 if(!q.correct)warnings.push('Chưa xác định đáp án đúng');
 if(!q.clo)warnings.push('Chưa nhận CLO');
 q.choices=KEYS.map(k=>q.choices.find(x=>x.key===k)||{key:k,text:''});
 return q;
}
function readBrace(source,start){let i=start;while(i<source.length&&/\s/.test(source[i]))i++;if(source[i]!=='{')return null;let depth=0;for(let j=i;j<source.length;j++){if(source[j]==='\\'){j++;continue;}if(source[j]==='{')depth++;if(source[j]==='}'&&--depth===0)return {text:source.slice(i+1,j),end:j+1};}return null;}
function texChoices(body){
 const warnings=[];let correct='',choices=[],stem=body,marks=[];
 const env=body.match(/\\begin\{(choices|oneparchoices|checkboxes|oneparcheckboxes|enumerate)\}/i);
 if(env){
  stem=body.slice(0,env.index);const rest=body.slice(env.index+env[0].length),end=rest.search(new RegExp('\\\\end\\{'+env[1]+'\\}','i')),content=end>=0?rest.slice(0,end):rest;
  const a=[...content.matchAll(/\\(CorrectChoice|choice|item)\b(?:\s*\[[^\]]*\])?/gi)];
  choices=a.map((m,i)=>{const value=content.slice(m.index+m[0].length,a[i+1]?.index??content.length).trim();if(/^correctchoice$/i.test(m[1])||/^\\True\b/.test(value))marks.push(KEYS[i]);return {key:KEYS[i]||String.fromCharCode(65+i),text:stripAnswerPrefix(value)};});
 }else{
  const m=body.match(/\\choice\b(?:\s*\[[^\]]*\])?/i);
  if(m){stem=body.slice(0,m.index);let pos=m.index+m[0].length;for(let i=0;i<12;i++){const g=readBrace(body,pos);if(!g)break;pos=g.end;const key=String.fromCharCode(65+i);if(/^\s*\\True\b|^\s*\*/.test(g.text))marks.push(key);choices.push({key,text:stripAnswerPrefix(g.text)});}}
  else {const p=splitChoices(body);stem=p.stem;choices=p.choices;}
 }
 const answer=body.match(/(?:^|\n)\s*(?:Đáp\s*án|Dap\s*an|Answer)\s*[:\-]\s*([A-E])\b/i);
 if(answer){correct=answer[1].toUpperCase();if(marks.length&&(marks.length!==1||marks[0]!==correct))warnings.push('Đáp án ghi rõ khác dấu đánh dấu.');choices=choices.map(x=>({...x,text:x.text.replace(/(?:^|\n)\s*(?:Đáp\s*án|Dap\s*an|Answer)\s*[:\-]\s*[A-E]\b[\s\S]*$/i,'').trim()}));}
 else if(marks.length===1)correct=marks[0];else if(marks.length>1)warnings.push('Có nhiều đáp án được đánh dấu đúng.');
 return {stem,choices,correct,warnings};
}
export function parseTexQuestions(source){
 const raw=String(source||'').replace(/\r\n?/g,'\n'),blocks=[],spans=[];
 // Remove comments while retaining line breaks; CLO comments are retained for extraction.
 const text=raw.replace(/(^|[^\\])%([^\n]*)/gm,(m,p,c)=>/CLO/i.test(c)?m:p+' '.repeat(c.length+1));
 const env=/\\begin\{(question|ex)\}(?:\s*\[([^\]]+)\])?([\s\S]*?)\\end\{\1\}/gi;let m;
 while((m=env.exec(text))){blocks.push({at:m.index,end:env.lastIndex,option:m[2]||'',body:m[3]});spans.push([m.index,env.lastIndex]);}
 const outside=i=>!spans.some(([a,b])=>i>=a&&i<b);
 const markers=[...text.matchAll(/(?:^|\n)\s*(?:(?:Câu|Cau|Question|Q)\s*(\d+)\s*[.:)]?|(\d+)\s*[.)]\s+|\\question\b(?:\s*\[[^\]]*\])?)/gim)].filter(x=>outside(x.index));
 // Support the standard exam class even if \question is not at start of line.
 const cmd=[...text.matchAll(/\\question\b(?:\s*\[[^\]]*\])?/g)].filter(x=>outside(x.index)&&!markers.some(y=>x.index>=y.index&&x.index<y.index+y[0].length));
 for(const x of cmd)markers.push(x);markers.sort((a,b)=>a.index-b.index);
 // Top-level enumerate with nested enumerate choices.
 if(!markers.length){const e=text.match(/\\begin\{enumerate\}(?:\s*\[[^\]]*\])?/);if(e){let depth=0;for(const x of text.slice(e.index).matchAll(/\\(begin|end)\{enumerate\}|\\item\b(?:\s*\[[^\]]*\])?/g)){if(x[1]==='begin')depth++;else if(x[1]==='end')depth--;else if(depth===1&&outside(e.index+x.index)){const fake=[x[0]];fake.index=e.index+x.index;markers.push(fake);}}}}
 for(let i=0;i<markers.length;i++){const x=markers[i];const end=Math.min(markers[i+1]?.index??text.length,...spans.filter(([a])=>a>x.index).map(([a])=>a));blocks.push({at:x.index,end,option:'',no:Number(x[1]||x[2])||null,body:text.slice(x.index+x[0].length,end).replace(/\\end\{(?:questions|document|enumerate)\}\s*$/g,'').trim()});}
 blocks.sort((a,b)=>a.at-b.at);
 return blocks.map((b,index)=>{
  const p=texChoices(b.body),noMatch=p.stem.match(/^\s*(?:Câu|Cau|Question|Q)\s*(\d+)\s*[.:)]?/i),sourceNo=b.no||Number(noMatch?.[1])||index+1;
  const clo=normalizeClo(b.option)||extractClo(b.body);
  const stem=stripClo(p.stem).replace(/^\s*(?:Câu|Cau|Question|Q)\s*\d+\s*[.:)]?\s*/i,'').trim();
  const warnings=p.warnings;if(/\\(?:includegraphics|input|include|tikzpicture)\b|\\begin\{tikzpicture\}/.test(b.body))warnings.push('Có ảnh, TikZ hoặc file TeX phụ; cần kiểm tra nội dung gốc.');
  return checkChoices({sourceNo,sourceRegion:'Câu '+sourceNo+'\n'+raw.slice(b.at,b.end),body:stem,choices:p.choices,correct:p.correct,clo,points:1,reviewWarnings:warnings,conflicts:[],format:'tex',answerSource:p.correct?'TeX':'',cloSource:clo?'TeX':''});
 });
}

async function ensureJSZip(){
  if(window.JSZip)return window.JSZip;
  if(!jsZipLoader)jsZipLoader=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';s.onload=()=>resolve(window.JSZip);s.onerror=()=>reject(new Error('Không tải được bộ đọc DOCX.'));document.head.appendChild(s);});
  return jsZipLoader;
}
function xmlText(node){return [...node.getElementsByTagName('*')].filter(x=>x.localName==='t').map(x=>x.textContent||'').join('');}
function isRedWordColor(value){
  const v=String(value||'').replace('#','').trim();
  if(!/^[0-9a-f]{6}$/i.test(v))return false;
  const r=parseInt(v.slice(0,2),16),g=parseInt(v.slice(2,4),16),b=parseInt(v.slice(4,6),16);
  return r>=170&&g<=120&&b<=120&&r>=g+60&&r>=b+60;
}
function paragraphInfo(p){
  const runs=[...p.getElementsByTagName('*')].filter(x=>x.localName==='r');let text='',redChars=0,underlineChars=0,boldChars=0,totalChars=0;
  for(const r of runs){
    const rt=xmlText(r);if(!rt)continue;text+=rt;const n=rt.replace(/\s/g,'').length||rt.length;totalChars+=n;
    const props=[...r.children].find(x=>x.localName==='rPr');let red=false,underline=false,bold=false;
    if(props){for(const x of props.children){
      if(x.localName==='b'&&x.getAttribute('w:val')!=='0'&&x.getAttribute('val')!=='0')bold=true;
      if(x.localName==='u'){const v=x.getAttribute('w:val')||x.getAttribute('val')||'single';if(v!=='none'&&v!=='0')underline=true;}
      if(x.localName==='color'){const v=x.getAttribute('w:val')||x.getAttribute('val')||'';if(isRedWordColor(v))red=true;}
    }}
    if(red)redChars+=n;if(underline)underlineChars+=n;if(bold)boldChars+=n;
  }
  if(!text)text=xmlText(p);
  const hasWordMath=[...p.getElementsByTagName('*')].some(x=>x.localName==='oMath'||x.localName==='oMathPara');
  return {text:text.trim(),red:redChars>0,underline:underlineChars>0,bold:totalChars>0&&boldChars/totalChars>=0.55,hasWordMath};
}

function chooseMarkedAnswer(current,explicitAnswer){
  const red=current.choices.filter(x=>x.red).map(x=>x.key),under=current.choices.filter(x=>x.underline).map(x=>x.key),bold=current.choices.filter(x=>x.bold).map(x=>x.key);
  const markedSet=new Set([...red,...under]);
  if(explicitAnswer){
    if(markedSet.size&&(!markedSet.has(explicitAnswer)||markedSet.size>1))current.reviewWarnings.push(`Dòng đáp án (${explicitAnswer}) khác đánh dấu màu/gạch chân trong Word`);
    return {correct:explicitAnswer,source:'Word: dòng đáp án'};
  }
  if(red.length===1&&under.length===1&&red[0]!==under[0]){current.reviewWarnings.push(`Đánh dấu Word mâu thuẫn: tô đỏ ${red[0]}, gạch chân ${under[0]}`);return {correct:'',source:''};}
  if(red.length>1){current.reviewWarnings.push(`Có nhiều đáp án tô đỏ trong Word: ${red.join(', ')}`);return {correct:'',source:''};}
  if(under.length>1){current.reviewWarnings.push(`Có nhiều đáp án gạch chân trong Word: ${under.join(', ')}`);return {correct:'',source:''};}
  if(red.length===1)return {correct:red[0],source:'Word: tô đỏ'};
  if(under.length===1)return {correct:under[0],source:'Word: gạch chân'};
  if(bold.length===1)return {correct:bold[0],source:'Word: in đậm'};
  if(bold.length>1)current.reviewWarnings.push('Có nhiều lựa chọn in đậm; không dùng in đậm để suy ra đáp án');
  return {correct:'',source:''};
}

export async function parseDocxQuestions(file){
  const JSZip=await ensureJSZip(),zip=await JSZip.loadAsync(await file.arrayBuffer()),entry=zip.file('word/document.xml');if(!entry)throw new Error('DOCX không có word/document.xml.');
  const xml=await entry.async('text'),doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('XML Word không hợp lệ.');
  const word=await readWordContent(zip,doc);
  const body=[...doc.getElementsByTagName('*')].find(x=>x.localName==='body');
  const paragraph=p=>({...paragraphInfo(p),...word.paragraph(p)});
  const paragraphs=[];
  // Preserve data tables as HTML; flatten tables used to arrange answer options.
  for(const node of Array.from(body?.children||[])){
    if(node.localName==='p')paragraphs.push(paragraph(node));
    else if(node.localName==='tbl'){
      const ps=[...node.getElementsByTagName('*')].filter(x=>x.localName==='p').map(paragraph);
      if(ps.some(p=>/^\s*(?:[A-E]\s*[.):\-]|(?:Câu|Cau|Question|Q)\s*\d+)/i.test(p.text)))paragraphs.push(...ps);
      else paragraphs.push({text:word.table(node),warnings:ps.flatMap(p=>p.warnings),hasWordMath:ps.some(p=>p.hasWordMath)});
    }else if(node.localName==='sdt')paragraphs.push(...[...node.getElementsByTagName('*')].filter(x=>x.localName==='p').map(paragraph));
  }
  const out=[];let current=null,lastChoice=null,explicitAnswer='',answerMode=false;const answerKey=new Map();
  const finish=()=>{
    if(!current)return;
    const picked=chooseMarkedAnswer(current,explicitAnswer);current.correct=picked.correct;current.answerSource=picked.source;
    if(current.hasWordMath)current.reviewWarnings.push('Có công thức Word: cần rà soát hiển thị');
    checkChoices(current);
    current.sourceRegion=word.sourceText(current.rawParagraphs.join('\n'));current.sourceImages=word.sourceImages(current.rawParagraphs.join('\n'));delete current.rawParagraphs;
    current.bodyHtml=word.toHtml(current.body);current.choices=current.choices.map(x=>({...x,html:word.toHtml(x.text)}));
    current.reviewWarnings=uniqueMessages(current.reviewWarnings);out.push(current);current=null;lastChoice=null;explicitAnswer='';
  };
  function appendChoices(parts,p){
    const split=parts.length>1;
    if(split&&(p.red||p.underline||p.bold)&&current)current.reviewWarnings.push('Nhiều đáp án cùng đoạn có định dạng đánh dấu; cần xác nhận đáp án đúng.');
    for(const c of parts){current.choices.push({...c,text:stripClo(c.text),red:!split&&p.red,underline:!split&&p.underline,bold:!split&&p.bold});lastChoice=current.choices[current.choices.length-1];}
  }
  for(const p of paragraphs){
    const segments=String(p.text||'').split('\n').filter(x=>x.trim());for(let segment=0;segment<segments.length;segment++){
    const s=segments[segment],fmt=segments.length>1?{...p,red:false,underline:false,bold:false}:p;
    if(/^\s*(?:BẢNG\s+)?(?:ĐÁP\s*ÁN|DAP\s*AN|ANSWER\s*KEY)\s*[:.]?\s*$/i.test(s)){finish();answerMode=true;continue;}
    if(answerMode){for(const m of s.matchAll(/(\d+)\s*[.):-]?\s*([A-D])\b/gi))answerKey.set(Number(m[1]),m[2].toUpperCase());continue;}
    const q=s.match(/^\s*(?:(?:Câu|Cau|Question|Q)\s*(\d+)\s*[.:)]?\s*|(\d+)\s*[.)]\s+)(.*)$/i);
    if(q){finish();const clo=extractClo(s),parts=splitChoices(stripClo(q[3]||''));current={sourceNo:Number(q[1]||q[2])||out.length+1,body:parts.stem,choices:[],correct:'',clo,points:1,rawParagraphs:[s],reviewWarnings:[...(p.warnings||[])],conflicts:[],format:'docx',hasWordMath:p.hasWordMath,answerSource:'',cloSource:clo?'Word':''};appendChoices(parts.choices,fmt);continue;}
    if(!current)continue;current.rawParagraphs.push(s);current.reviewWarnings.push(...(p.warnings||[]));if(p.hasWordMath)current.hasWordMath=true;
    const ans=s.match(/^\s*(?:Đáp\s*án|Dap\s*an|Answer)\s*[:\-]\s*([A-D])\b/i);if(ans){explicitAnswer=ans[1].toUpperCase();continue;}
    const clo=extractClo(s);if(!current.clo&&clo){current.clo=clo;current.cloSource='Word';}
    const parts=splitChoices(stripClo(s));if(parts.stem){if(lastChoice){lastChoice.text+='\n'+parts.stem;lastChoice.red=lastChoice.red||fmt.red;lastChoice.underline=lastChoice.underline||fmt.underline;lastChoice.bold=lastChoice.bold||fmt.bold;}else current.body+=(current.body?'\n':'')+parts.stem;}
    appendChoices(parts.choices,fmt);
    }
  }
  finish();
  for(const q of out){const key=answerKey.get(q.sourceNo);if(key){if(q.correct&&q.correct!==key)q.reviewWarnings.push('Bảng đáp án cuối đề mâu thuẫn với đánh dấu trong câu.');else{q.correct=key;q.answerSource='Word: bảng đáp án';q.reviewWarnings=q.reviewWarnings.filter(x=>x!=='Chưa xác định đáp án đúng');}}}
  if(!out.length)throw new Error('Không nhận ra câu hỏi. Hãy kiểm tra cách đánh số hoặc dùng AI nhận diện vùng gốc.');
  return out;
}

export async function parseAnswerSheet(file){
  const rows=await readFirstSheet(file),out=[],seen=new Set(),issues=[];
  for(let i=0;i<rows.length;i++){
    const row=rows[i];
    const no=normalizeQuestionNo(pick(row,['Câu','Cau','Question','Số câu','So cau','STT']));
    const answer=normalizeAnswer(pick(row,['Đáp án','Dap an','Answer','ĐA','DA']));
    const clo=normalizeClo(pick(row,['CLO','Clo','Chuẩn đầu ra','Chuan dau ra']));
    if(no===null&&!answer&&!clo)continue;
    if(no===null){issues.push(`Dòng ${i+2}: thiếu số câu.`);continue;}
    if(seen.has(no)){issues.push(`Dòng ${i+2}: câu ${no} bị lặp trong Excel.`);continue;}seen.add(no);
    if(!answer)issues.push(`Dòng ${i+2}: câu ${no} chưa có đáp án A–D.`);
    if(!clo)issues.push(`Dòng ${i+2}: câu ${no} chưa có CLO.`);
    out.push({sourceNo:no,answer,clo,rowNo:i+2});
  }
  if(!out.length)throw new Error('Excel chưa có dữ liệu hợp lệ. Cần 3 cột: Câu, Đáp án, CLO.');
  if(issues.some(x=>/bị lặp/.test(x)))throw new Error(issues.filter(x=>/bị lặp/.test(x)).join(' '));
  return {rows:out,issues};
}

function mergeAnswerSheet(questions,answerRows){
  const byNo=new Map(questions.map(q=>[Number(q.sourceNo),q])),unmatched=[];
  for(const row of answerRows){
    const q=byNo.get(Number(row.sourceNo));if(!q){unmatched.push(row.sourceNo);continue;}
    q.conflicts=(q.conflicts||[]).filter(x=>!['correct','clo'].includes(x.field));
    if(row.answer){
      if(q.correct&&q.correct!==row.answer)q.conflicts.push({field:'correct',message:`Đáp án Excel (${row.answer}) khác ${q.answerSource||q.format?.toUpperCase()||'đề'} (${q.correct}); đang ưu tiên Excel.`});
      q.correct=row.answer;q.answerSource='Excel';
    }
    if(row.clo){
      if(q.clo&&q.clo!==row.clo)q.conflicts.push({field:'clo',message:`CLO Excel (${row.clo}) khác ${q.cloSource||q.format?.toUpperCase()||'đề'} (${q.clo}); đang ưu tiên Excel.`});
      q.clo=row.clo;q.cloSource='Excel';
    }
  }
  return unmatched;
}

function numberingWarnings(rows){
  const nums=rows.map(x=>Number(x.sourceNo)).filter(Number.isFinite),messages=[];
  const seen=new Set();for(const n of nums){if(seen.has(n))messages.push(`Trùng số câu ${n} trong đề.`);seen.add(n);}
  if(nums.length){const sorted=[...new Set(nums)].sort((a,b)=>a-b);for(let n=sorted[0];n<sorted[sorted.length-1];n++)if(!seen.has(n))messages.push(`Thiếu câu ${n} trong dãy số câu.`);}
  return messages;
}

function sourceBadge(source){return source?`<span class="badge badge-info">Nguồn: ${escapeHtml(source)}</span>`:'<span class="muted">Chưa xác định nguồn</span>';}
function cardHtml(q,index){
  const review=uniqueMessages([...(q.reviewWarnings||[]),...(q.conflicts||[]).map(x=>x.message)]);
  const warn=review.length?`<div class="alert alert-warning" data-review-warnings>${review.map(escapeHtml).join(' · ')}</div>`:'';
  return `<article class="card import-question" data-index="${index}" data-source-no="${escapeHtml(q.sourceNo||index+1)}" data-answer-source="${escapeHtml(q.answerSource||'')}" data-clo-source="${escapeHtml(q.cloSource||'')}" style="margin-bottom:12px"><div class="toolbar"><div class="row wrap"><label class="choice-row"><input type="checkbox" data-include ${q.include===false?'':'checked'}><strong>Câu ${escapeHtml(q.sourceNo||index+1)}</strong></label><span class="badge ${review.length?'badge-warning':'badge-success'}" data-status>${review.length?'Cần kiểm tra':'Hợp lệ'}</span></div><div class="row wrap"><div class="field" style="min-width:140px"><label>CLO</label><input class="input" data-clo value="${escapeHtml(q.clo||'')}" placeholder="CLO1"><div data-clo-source-label>${sourceBadge(q.cloSource)}</div></div><div class="field" style="width:100px"><label>Điểm</label><input class="input" data-points type="number" min="0" step="0.25" value="${Number(q.points??1)}"></div><div class="field" style="width:145px"><label>Đáp án</label><select class="select" data-correct><option value="">-- Chọn --</option>${KEYS.map(k=>`<option value="${k}" ${q.correct===k?'selected':''}>${k}</option>`).join('')}</select><div data-answer-source-label>${sourceBadge(q.answerSource)}</div></div></div></div>${warn}<div class="field"><label>Nội dung câu hỏi</label><textarea class="input" data-body rows="3">${escapeHtml(q.body||'')}</textarea></div><div class="form-grid">${KEYS.map(k=>{const c=q.choices.find(x=>x.key===k);return `<div class="field"><label>${k}</label><textarea class="input" data-choice="${k}" rows="2">${escapeHtml(c?.text||'')}</textarea></div>`;}).join('')}</div><details><summary>Xem trước công thức</summary><div class="question-card" data-preview style="margin-top:8px"></div></details></article>`;
}
function readConflicts(card){try{return JSON.parse(card.dataset.conflicts||'[]');}catch{return [];}}
function readReviewWarnings(card){try{return JSON.parse(card.dataset.reviewWarnings||'[]');}catch{return [];}}
function readCard(card){return {include:card.querySelector('[data-include]').checked,sourceNo:Number(card.dataset.sourceNo)||null,body:card.querySelector('[data-body]').value.trim(),choices:KEYS.map(k=>({key:k,text:card.querySelector(`[data-choice="${k}"]`).value.trim()})),correct:card.querySelector('[data-correct]').value,clo:normalizeClo(card.querySelector('[data-clo]').value),points:Number(card.querySelector('[data-points]').value||1),answerSource:card.dataset.answerSource||'',cloSource:card.dataset.cloSource||'',reviewWarnings:readReviewWarnings(card),conflicts:readConflicts(card)};}
function structuralWarnings(q){const a=[];if(!q.body)a.push('Thiếu nội dung');if(q.choices.some(x=>!x.text))a.push('Có lựa chọn trống');if(!KEYS.includes(q.correct))a.push('Chưa chọn đáp án đúng');if(!q.clo)a.push('Chưa có CLO');return a;}
function allWarnings(q){return uniqueMessages([...structuralWarnings(q),...(q.reviewWarnings||[]),...(q.conflicts||[]).map(x=>x.message)]);}
function blockingWarnings(q){return structuralWarnings(q).filter(w=>w!=='Chưa có CLO');}
async function refreshPreview(card){const q=readCard(card),host=card.querySelector('[data-preview]');host.innerHTML=`<div>${textHtml(q.body)}</div><div class="choice-grid" style="margin-top:8px">${q.choices.map(c=>`<div class="choice-row"><span class="choice-key">${c.key}</span><div>${textHtml(c.text)}</div>${q.correct===c.key?'<span class="badge badge-success">Đúng</span>':''}</div>`).join('')}</div>`;await typesetMath(host.querySelectorAll('div'));}
function syncSourceLabels(card){card.querySelector('[data-answer-source-label]').innerHTML=sourceBadge(card.dataset.answerSource||'');card.querySelector('[data-clo-source-label]').innerHTML=sourceBadge(card.dataset.cloSource||'');}
function attachRowMetadata(card,q){card.dataset.reviewWarnings=JSON.stringify(q.reviewWarnings||[]);card.dataset.conflicts=JSON.stringify(q.conflicts||[]);}
function setManualSource(card,field){
  if(field==='correct'){card.dataset.answerSource='Giảng viên';card.dataset.conflicts=JSON.stringify(readConflicts(card).filter(x=>x.field!=='correct'));}
  if(field==='clo'){card.dataset.cloSource='Giảng viên';card.dataset.conflicts=JSON.stringify(readConflicts(card).filter(x=>x.field!=='clo'));}
  syncSourceLabels(card);
}
function matrixHtml(rows){
  const map=new Map();for(const q of rows){const key=q.clo||'Chưa có CLO',v=map.get(key)||{count:0,points:0};v.count++;v.points+=Number(q.points||0);map.set(key,v);}
  const body=[...map.entries()].sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})).map(([k,v])=>`<tr><td>${escapeHtml(k)}</td><td>${v.count}</td><td>${Number(v.points.toFixed(2))}</td></tr>`).join('');
  return `<div class="table-wrap" style="margin-top:8px"><table class="table"><thead><tr><th>CLO</th><th>Số câu</th><th>Tổng điểm</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
function updateSummary(modal){
  const cards=[...modal.querySelectorAll('.import-question')],rows=cards.map(readCard).filter(x=>x.include),missing=rows.filter(x=>!x.clo).length,bad=rows.filter(x=>allWarnings(x).length).length,totalPoints=rows.reduce((s,x)=>s+Number(x.points||0),0);
  modal.querySelector('[data-summary]').innerHTML=`Đang chọn <strong>${rows.length}</strong> câu · Tổng điểm <strong>${Number(totalPoints.toFixed(2))}</strong>${missing?` · <span class="text-danger">Thiếu CLO: <strong>${missing}</strong></span>`:''}${bad?` · <span class="text-danger">Cần rà soát: <strong>${bad}</strong></span>`:''}`;
  modal.querySelector('[data-matrix]').innerHTML=rows.length?matrixHtml(rows):'';
  for(const card of cards){const q=readCard(card),warnings=allWarnings(q),status=card.querySelector('[data-status]');status.textContent=warnings.length?'Cần kiểm tra':'Hợp lệ';status.className=`badge ${warnings.length?'badge-warning':'badge-success'}`;const box=card.querySelector('[data-review-warnings]');if(box)box.innerHTML=uniqueMessages([...(q.reviewWarnings||[]),...(q.conflicts||[]).map(x=>x.message)]).map(escapeHtml).join(' · ');}
}
function serializeDraft(modal,extra={}){
  const list=modal.querySelector('[data-import-list]');return {...extra,rows:[...modal.querySelectorAll('.import-question')].map(readCard),listScrollTop:list?.scrollTop||0,filter:modal.dataset.filter||'all',savedAt:Date.now()};
}
function renderRows(modal,rows){
  const list=modal.querySelector('[data-import-list]');list.innerHTML=rows.map(cardHtml).join('');list.querySelectorAll('.import-question').forEach((card,i)=>{attachRowMetadata(card,rows[i]||{});syncSourceLabels(card);card.querySelector('details').addEventListener('toggle',e=>{if(e.currentTarget.open)refreshPreview(card);});});
}
function applyFilter(modal,mode){
  modal.dataset.filter=mode;for(const card of modal.querySelectorAll('.import-question')){const q=readCard(card),warnings=allWarnings(q);card.style.display=mode==='all'||(mode==='warning'&&warnings.length)||(mode==='clo'&&!q.clo)?'':'none';}
}

export function openQuestionImporter(ctx,sessionId,ws,onDone){
  if(ws.version?.status!=='draft')return toast('Chỉ nhập hàng loạt vào bản nháp.','error');
  const returnScrollY=window.scrollY,draftKey=`question-import:${ctx.exam.id}:${sessionId}:${ws.version.id}`;
  let selectedFile=null,selectedAnswerFile=null,parsed=[],answerSheetName='',sourceFileName='';
  const saved=loadUiState(draftKey,null);
  openModal({title:'Nhập đề DOCX / TEX + đáp án Excel',wide:true,body:`<div class="stack"><div class="alert"><strong>Quy trình:</strong> tải DOCX/TEX → hệ thống phân tích → có thể ghép Excel 3 cột <strong>Câu | Đáp án | CLO</strong> → rà soát/chỉnh trực tiếp → xác nhận nhập đề. Excel được ưu tiên cho Đáp án và CLO nhưng mọi mâu thuẫn đều được cảnh báo.</div><div class="form-grid"><div class="field"><label>File đề (.docx hoặc .tex)</label><input class="input" data-import-file type="file" accept=".docx,.tex"></div><div class="field"><label>Đáp án Excel (tùy chọn)</label><input class="input" data-answer-file type="file" accept=".xlsx,.xls,.csv"><div class="muted">Ba cột: Câu, Đáp án, CLO.</div></div></div><div class="row wrap"><button class="btn btn-secondary" type="button" data-filter="all">Tất cả</button><button class="btn btn-secondary" type="button" data-filter="warning">Cần kiểm tra</button><button class="btn btn-secondary" type="button" data-filter="clo">Chưa có CLO</button><button class="btn btn-secondary" type="button" data-review>Rà soát đề</button><span class="muted" data-summary>Chưa đọc file.</span></div><div class="row wrap"><div class="field" style="min-width:180px"><label>Đổi CLO hàng loạt</label><input class="input" data-bulk-clo placeholder="CLO1"></div><button class="btn btn-secondary" type="button" data-apply-clo>Áp dụng cho các câu đang chọn</button></div><div data-import-state class="muted">Word: ưu tiên dòng “Đáp án: B”, sau đó nhận tô đỏ hoặc gạch chân; in đậm chỉ là phương án dự phòng. TEX: nhận \\begin{question}/\\begin{ex}, \\choice và \\True.</div><div data-global-review></div><div data-matrix></div><div data-import-list style="max-height:58vh;overflow:auto"></div></div>`,footer:'<button class="btn btn-secondary" data-cancel>Hủy</button><button class="btn btn-primary" data-import disabled>Nhập các câu đã chọn</button>',onMount(modal){
    const input=modal.querySelector('[data-import-file]'),answerInput=modal.querySelector('[data-answer-file]'),list=modal.querySelector('[data-import-list]'),state=modal.querySelector('[data-import-state]'),globalReview=modal.querySelector('[data-global-review]'),importBtn=modal.querySelector('[data-import]');
    let persistTimer=null;
    const persist=()=>saveUiState(draftKey,serializeDraft(modal,{sourceFileName,answerSheetName,globalReview:globalReview.textContent||''}));
    const schedulePersist=()=>{clearTimeout(persistTimer);persistTimer=setTimeout(persist,140);};
    const restore=()=>{
      if(!saved?.rows?.length)return;
      parsed=saved.rows;sourceFileName=saved.sourceFileName||'';answerSheetName=saved.answerSheetName||'';renderRows(modal,parsed);state.textContent=`Đã khôi phục bản nháp ${parsed.length} câu${sourceFileName?` từ ${sourceFileName}`:''}. Hãy chọn lại file gốc nếu muốn lưu file nguồn cùng đề.`;globalReview.textContent=saved.globalReview||'';importBtn.disabled=false;applyFilter(modal,saved.filter||'all');requestAnimationFrame(()=>{list.scrollTop=Number(saved.listScrollTop||0);});updateSummary(modal);
    };
    modal.querySelector('[data-cancel]').onclick=()=>{persist();closeModal();window.scrollTo(0,returnScrollY);};
    input.onchange=async()=>{
      selectedFile=input.files?.[0]||null;if(!selectedFile)return;sourceFileName=selectedFile.name;selectedAnswerFile=null;answerSheetName='';answerInput.value='';state.textContent='Đang phân tích file đề…';list.innerHTML='';globalReview.innerHTML='';importBtn.disabled=true;
      try{const ext=selectedFile.name.toLowerCase().split('.').pop();parsed=ext==='tex'?parseTexQuestions(await selectedFile.text()):ext==='docx'?await parseDocxQuestions(selectedFile):[];if(!parsed.length)throw new Error('Không tìm thấy câu hỏi.');const numbering=numberingWarnings(parsed);globalReview.innerHTML=numbering.length?`<div class="alert alert-warning"><strong>Số thứ tự câu:</strong> ${numbering.map(escapeHtml).join(' · ')}</div>`:'';renderRows(modal,parsed);state.textContent=`Đã nhận ${parsed.length} câu từ ${selectedFile.name}. Hãy rà soát và sửa trực tiếp trước khi nhập.`;importBtn.disabled=false;applyFilter(modal,'all');updateSummary(modal);persist();}catch(e){state.textContent=errorMessage(e);toast(errorMessage(e),'error',6000);}
    };
    answerInput.onchange=async()=>{
      selectedAnswerFile=answerInput.files?.[0]||null;if(!selectedAnswerFile)return;if(!modal.querySelectorAll('.import-question').length)return toast('Hãy tải file DOCX/TEX trước rồi mới ghép Excel đáp án.','error',5000);
      try{answerSheetName=selectedAnswerFile.name;const previousScroll=list.scrollTop;const sheet=await parseAnswerSheet(selectedAnswerFile);parsed=[...modal.querySelectorAll('.import-question')].map(readCard);const unmatched=mergeAnswerSheet(parsed,sheet.rows);renderRows(modal,parsed);requestAnimationFrame(()=>{list.scrollTop=previousScroll;});const notes=[];if(sheet.issues.length)notes.push(...sheet.issues);if(unmatched.length)notes.push(`Excel có câu không tìm thấy trong đề: ${unmatched.join(', ')}.`);globalReview.innerHTML=notes.length?`<div class="alert alert-warning"><strong>Excel:</strong> ${notes.map(escapeHtml).join(' · ')}</div>`:`<div class="alert alert-success">Đã ghép ${sheet.rows.length} dòng đáp án/CLO từ Excel. Excel được ưu tiên khi có khác biệt.</div>`;state.textContent=`Đã ghép đáp án từ ${selectedAnswerFile.name}. Các khác biệt với Word/TEX được giữ lại dưới dạng cảnh báo.`;updateSummary(modal);persist();}catch(e){toast(errorMessage(e),'error',6500);}
    };
    list.addEventListener('input',e=>{const card=e.target.closest('.import-question');if(!card)return;if(e.target.matches('[data-clo]'))setManualSource(card,'clo');updateSummary(modal);schedulePersist();});
    list.addEventListener('change',e=>{const card=e.target.closest('.import-question');if(!card)return;if(e.target.matches('[data-correct]'))setManualSource(card,'correct');if(e.target.matches('[data-clo]'))setManualSource(card,'clo');updateSummary(modal);schedulePersist();});
    list.addEventListener('scroll',schedulePersist,{passive:true});
    modal.querySelectorAll('[data-filter]').forEach(btn=>btn.onclick=()=>{applyFilter(modal,btn.dataset.filter);persist();});
    modal.querySelector('[data-review]').onclick=()=>{applyFilter(modal,'warning');const first=[...list.querySelectorAll('.import-question')].find(x=>x.style.display!=='none');if(first){list.scrollTop=Math.max(0,first.offsetTop-list.offsetTop-8);first.querySelector('textarea,input,select')?.focus({preventScroll:true});toast('Đang hiển thị các câu cần kiểm tra.','info');}else toast('Không phát hiện câu cần kiểm tra.','success');persist();};
    modal.querySelector('[data-apply-clo]').onclick=()=>{const clo=normalizeClo(modal.querySelector('[data-bulk-clo]').value);if(!clo)return toast('Nhập CLO hợp lệ, ví dụ CLO1.','error');let n=0;for(const card of list.querySelectorAll('.import-question')){if(!card.querySelector('[data-include]').checked)continue;card.querySelector('[data-clo]').value=clo;setManualSource(card,'clo');n++;}updateSummary(modal);persist();toast(`Đã gán ${clo} cho ${n} câu đang chọn.`,'success');};
    importBtn.onclick=async e=>{
      const rows=[...list.querySelectorAll('.import-question')].map(readCard).filter(x=>x.include);if(!rows.length)return toast('Chưa chọn câu nào để nhập.','error');
      const blocking=rows.flatMap(q=>blockingWarnings(q).map(w=>`Câu ${q.sourceNo||'?'}: ${w}`));if(blocking.length)return toast(`Còn ${blocking.length} lỗi cần sửa trước khi nhập.`, 'error',6000);
      const missing=rows.filter(x=>!x.clo).length;if(missing&&!confirm(`Có ${missing} câu chưa có CLO. Vẫn nhập vào đề?`))return;
      const btn=e.currentTarget;setBusy(btn,true,'Đang nhập…');
      try{
        if(selectedFile)await storageService.upload({examId:ctx.exam.id,file:selectedFile,kind:'source',metadata:{purpose:'import_source',session_id:sessionId}});
        if(selectedAnswerFile)await storageService.upload({examId:ctx.exam.id,file:selectedAnswerFile,kind:'source',metadata:{purpose:'answer_key',session_id:sessionId,source_file:sourceFileName||null}});
        for(let i=0;i<rows.length;i++){
          const q=rows[i];btn.textContent=`Đang nhập ${i+1}/${rows.length}…`;
          await addQuestion(ws.paper,ws.version,{code:null,group_id:null,group_version_id:null,body_html:textHtml(q.body),choices:q.choices.map(c=>({key:c.key,html:textHtml(c.text)})),correct_key:q.correct,points:q.points,metadata:{shuffle_choices:true,clo_code:q.clo||null,import_source:sourceFileName||null,import_format:sourceFileName.toLowerCase().endsWith('.tex')?'tex':'docx',answer_source:q.answerSource||null,clo_source:q.cloSource||null,answer_file:answerSheetName||null,source_question_no:q.sourceNo||null}},ctx.profile.id);
        }
        saveUiState(draftKey,null);closeModal();toast(`Đã nhập ${rows.length} câu vào đề${missing?` (${missing} câu chưa có CLO)`:''}.`,'success',6000);await onDone?.();requestAnimationFrame(()=>window.scrollTo(0,returnScrollY));
      }catch(err){toast(errorMessage(err),'error',6500);setBusy(btn,false);}
    };
    restore();
  }});
}
