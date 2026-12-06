import { readWordContent } from './word-content.js';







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
 const chapters=[...text.matchAll(/(?:^|\n)\s*(?:Chương|Chuong|Chapter)\s*(\d+)\b|\\chapter\s*\{\s*(?:Chương\s*)?(\d+)\b/gim)];
 return blocks.map((b,index)=>{
  const p=texChoices(b.body),noMatch=p.stem.match(/^\s*(?:Câu|Cau|Question|Q)\s*(\d+)\s*[.:)]?/i),sourceNo=b.no||Number(noMatch?.[1])||index+1;
  const clo=normalizeClo(b.option)||extractClo(b.body);
  const stem=stripClo(p.stem).replace(/^\s*(?:Câu|Cau|Question|Q)\s*\d+\s*[.:)]?\s*/i,'').trim();
  const warnings=p.warnings;if(/\\(?:includegraphics|input|include|tikzpicture)\b|\\begin\{tikzpicture\}/.test(b.body))warnings.push('Có ảnh, TikZ hoặc file TeX phụ; cần kiểm tra nội dung gốc.');
  const chapterMatch=chapters.filter(x=>x.index<b.at).at(-1);const chapter=chapterMatch?'Chương '+(chapterMatch[1]||chapterMatch[2]):'';
  return checkChoices({sourceNo,chapter,sourceRegion:'Câu '+sourceNo+'\n'+raw.slice(b.at,b.end),body:stem,choices:p.choices,correct:p.correct,clo,points:1,reviewWarnings:warnings,conflicts:[],format:'tex',answerSource:p.correct?'TeX':'',cloSource:clo?'TeX':''});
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
  const out=[];let current=null,lastChoice=null,explicitAnswer='',answerMode=false,chapter='';const answerKey=new Map();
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
    if(answerMode){for(const m of word.sourceText(s).matchAll(/(\d+)\s*[.):-]?\s*([A-D])\b/gi))answerKey.set(Number(m[1]),m[2].toUpperCase());continue;}
    const chapterMatch=s.match(/^\s*(?:Chương|Chuong|Chapter)\s*(\d+)\b/i);if(chapterMatch){finish();chapter='Chương '+chapterMatch[1];continue;}
    const q=s.match(/^\s*(?:(?:Câu|Cau|Question|Q)\s*(\d+)\s*[.:)]?\s*|(\d+)\s*[.)]\s+)(.*)$/i);
    if(q){finish();const clo=extractClo(s),parts=splitChoices(stripClo(q[3]||''));current={sourceNo:Number(q[1]||q[2])||out.length+1,body:parts.stem,choices:[],correct:'',clo,chapter,points:1,rawParagraphs:[s],reviewWarnings:[...(p.warnings||[])],conflicts:[],format:'docx',hasWordMath:p.hasWordMath,answerSource:'',cloSource:clo?'Word':''};appendChoices(parts.choices,fmt);continue;}
    if(!current)continue;current.rawParagraphs.push(s);current.reviewWarnings.push(...(p.warnings||[]));if(p.hasWordMath)current.hasWordMath=true;
    const ans=s.match(/^\s*(?:Đáp\s*án|Dap\s*an|Answer)\s*[:\-]\s*([A-D])\b/i);if(ans){explicitAnswer=ans[1].toUpperCase();continue;}
    const clo=extractClo(s);if(!current.clo&&clo){current.clo=clo;current.cloSource='Word';}
    const parts=splitChoices(stripClo(s));if(parts.stem){if(lastChoice){lastChoice.text+='\n'+parts.stem;lastChoice.red=lastChoice.red||fmt.red;lastChoice.underline=lastChoice.underline||fmt.underline;lastChoice.bold=lastChoice.bold||fmt.bold;}else current.body+=(current.body?'\n':'')+parts.stem;}
    appendChoices(parts.choices,fmt);
    }
  }
  finish();
  for(const q of out){const key=answerKey.get(q.sourceNo);if(key){if(q.correct&&q.correct!==key)q.reviewWarnings.push('Bảng đáp án cuối đề mâu thuẫn với đánh dấu trong câu.');else{q.correct=key;q.answerSource='Word: bảng đáp án';q.reviewWarnings=q.reviewWarnings.filter(x=>x!=='Chưa xác định đáp án đúng');}}}
  out.sourceText=word.sourceText(paragraphs.map(p=>p.text).join('\n'));
  return out;
}

