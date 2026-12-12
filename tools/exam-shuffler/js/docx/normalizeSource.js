/* Normalize conservative question/choice boundaries without flattening OOXML. */
const W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const XML="http://www.w3.org/XML/1998/namespace";
const is=(n,k)=>n?.nodeType===1&&n.namespaceURI===W&&n.localName===k;
const kids=n=>Array.from(n?.childNodes||[]);
const isRun=n=>is(n,"r");
const labels=["A","B","C","D"];

// Map only direct Word text; equations, drawings, fields and hyperlinks are atomic.
function units(p){
 const out=[];let offset=0,text="";
 const add=(run,n,value,kind)=>{
  out.push({run,n,value,kind,start:offset,end:offset+value.length});
  offset+=value.length;text+=value;
 };
 for(const n of kids(p)){
  if(is(n,"pPr"))continue;
  if(isRun(n)){
   for(const c of kids(n)){
    if(is(c,"rPr"))continue;
    if(is(c,"t"))add(n,c,c.textContent||"","text");
    else if(is(c,"tab")||is(c,"cr")||(is(c,"br")&&!c.getAttributeNS(W,"type")))add(n,c,is(c,"tab")?"\t":"\n","separator");
    else add(n,c,"\uFFFC","atomic");
   }
  }else if(n.nodeType===1)add(null,n,"\uFFFC","atomic");
 }
 return {out,text};
}
function markerList(text){
 const found=[];
 const re=/(^|[\s\u00a0\uFFFC])([A-Da-d])\s*[.):：、]/g;
 let m;while((m=re.exec(text))){
  const start=m.index+m[1].length;
  found.push({start,end:re.lastIndex,label:m[2].toUpperCase()});
 }
 return found;
}
function questionMarkers(text){
 const result=[];
 const re=/(^|[\s\u00a0\uFFFC])(?:Câu|Question|Q)\s*(\d+)(?=\s|[.:\)–—-]|$)/gi;
 let m;while((m=re.exec(text)))result.push({start:m.index+m[1].length,number:Number(m[2])});
 return result;
}
const isLeading=(text,m)=>!text.slice(0,m.start).trim();
export function planParagraph(text,previousQuestion=0,previousChoice="",nextChoice=""){
 const cuts=[];let q=previousQuestion;
 const questions=questionMarkers(text),choices=markerList(text);
 // A mid-paragraph question is a boundary only if the preceding question has D,
 // and the explicit question number is the next one.
 for(const m of questions){
  if(isLeading(text,m)){q=m.number;continue;}
  const preceding=choices.filter(c=>c.start<m.start).at(-1);
  if(q>0&&m.number===q+1&&(preceding?.label==="D"||(!preceding&&previousChoice==="D"&&/[\n\t]\s*$/.test(text.slice(0,m.start))))){
   cuts.push({start:m.start,kind:"question",number:m.number});q=m.number;
  }
 }
 const ranges=[0,...cuts.map(c=>c.start),text.length];
 for(let i=0;i<ranges.length-1;i++){
  const from=ranges[i],to=ranges[i+1],part=text.slice(from,to);
  const ms=choices.filter(c=>c.start>=from&&c.start<to);
  if(!ms.length)continue;
  const startIndex=labels.indexOf(ms[0].label);
  const consecutive=ms.every((m,j)=>labels[startIndex+j]===m.label);
  const firstLeading=isLeading(part,{start:ms[0].start-from});
  const beginsQuestion=questionMarkers(part).some(m=>isLeading(part,m));
  // Single inline A can follow an explicit stem. Multiple markers must be ordered.
  // Do not treat isolated B/C/D inside normal question text as boundaries.
  const hardBoundary=/[\n\t]\s*$/.test(part.slice(0,ms[0].start-from));
  const fullSequence=ms.length===4&&ms[0].label==="A";
  const followsStem=q>0&&!previousChoice&&ms[0].label==="A"&&(hardBoundary||fullSequence);
  if(!consecutive||(!firstLeading&&!(ms[0].label==="A"&&(beginsQuestion||followsStem))))continue;
  // Avoid interpreting "A." in a stem as an option unless it has a following option,
  // or is separated by a soft break/tab (represented as whitespace by caller).
  if(!firstLeading&&ms.length===1&&nextChoice!=="B")continue;
  for(const m of ms)cuts.push({...m,kind:"choice"});
 }
 return {cuts:cuts.sort((a,b)=>a.start-b.start),question:q};
}
function copyTextNode(n,value){
 const c=n.cloneNode(true);c.textContent=value;
 if(/^\s|\s$/.test(value))c.setAttributeNS(XML,"xml:space","preserve");
 return c;
}
function appendUnit(p,u,from,to,state){
 if(u.end<=from||u.start>=to)return;
 if(u.kind==="text"){
  const value=u.value.slice(Math.max(0,from-u.start),Math.min(u.value.length,to-u.start));
  if(!value)return;
  appendChild(p,u,copyTextNode(u.n,value),state);
 }else if(u.start>=from&&u.end<=to)appendChild(p,u,u.n.cloneNode(true),state);
}
function appendChild(p,u,child,state){
 if(!u.run){p.appendChild(child);state.source=null;state.target=null;return;}
 if(state.source!==u.run){
  const clone=u.run.cloneNode(false);
  const prop=kids(u.run).find(x=>is(x,"rPr"));if(prop)clone.appendChild(prop.cloneNode(true));
  p.appendChild(clone);state.source=u.run;state.target=clone;
 }
 state.target.appendChild(child);
}
function appendLabel(p,map,cut){
 // Preserve marker formatting from the original label run, including red/underline.
 const source=map.out.find(u=>u.kind==="text"&&u.start<=cut.start&&u.end>cut.start);
 const doc=p.ownerDocument,r=doc.createElementNS(W,"w:r"),t=doc.createElementNS(W,"w:t");
 const prop=kids(source?.run).find(x=>is(x,"rPr"));if(prop)r.appendChild(prop.cloneNode(true));
 t.setAttributeNS(XML,"xml:space","preserve");t.textContent=cut.label+". ";r.appendChild(t);p.appendChild(r);
}
function makePiece(p,map,from,to,cut){
 const n=p.cloneNode(false);
 const prop=kids(p).find(x=>is(x,"pPr"));if(prop)n.appendChild(prop.cloneNode(true));
 if(cut?.kind==="choice"){
  appendLabel(n,map,cut);from=cut.end;
  // Only skip whitespace in direct text after label; never skip an image/equation.
  while(from<to&&/\s/.test(map.text[from]))from++;
 }
 const state={source:null,target:null};
 // Boundary separators belong to the original layout, not to a choice body.
 if(to<map.text.length){let tail=map.out.find(u=>u.end===to&&u.kind==="separator");while(tail){to=tail.start;tail=map.out.find(u=>u.end===to&&u.kind==="separator");}}
 for(const u of map.out)appendUnit(n,u,from,to,state);
 return n;
}
function isSafeToSplit(p){
 // Do not duplicate section breaks, bookmarks, tracked changes, fields or content controls.
 return !["sectPr","numPr","bookmarkStart","bookmarkEnd","commentRangeStart","commentRangeEnd","fldChar","instrText","sdt","ins","del","moveFrom","moveTo","permStart","permEnd"].some(k=>p.getElementsByTagNameNS(W,k).length);
}
export function normalizeSourceBody(body){
 let previousQuestion=0,previousChoice="",changed=0;
 const paragraphs=kids(body);
 for(let pi=0;pi<paragraphs.length;pi++){
  const p=paragraphs[pi];if(!is(p,"p"))continue;
  const map=units(p);if(!map.text.trim())continue;
  const next=paragraphs.slice(pi+1).find(n=>n.nodeType===1);
  const nt=is(next,"p")?units(next).text:"";
  const nm=markerList(nt).find(m=>isLeading(nt,m));
  const plan=planParagraph(map.text,previousQuestion,previousChoice,nm?.label||"");
  const markers=markerList(map.text);
  if(plan.question!==previousQuestion){previousQuestion=plan.question;previousChoice="";}
  if(markers.length)previousChoice=markers.at(-1).label;
  if(!previousQuestion||!plan.cuts.length||!isSafeToSplit(p))continue;
  // Preserve already-valid leading uppercase markers and original formatting when no split is needed.
  if(plan.cuts.length===1&&plan.cuts[0].kind==="choice"&&isLeading(map.text,plan.cuts[0])){
   const c=plan.cuts[0],u=map.out.find(x=>x.kind==="text"&&x.start<=c.start&&x.end>=c.end);
   if(u&&/^[A-D]\s*[.):]/.test(map.text.slice(c.start,c.end)))continue;
  }
  const boundaries=[...plan.cuts];if(boundaries[0].start>0)boundaries.unshift({start:0,kind:"prefix"});
  for(let i=0;i<boundaries.length;i++){
   const c=boundaries[i],end=boundaries[i+1]?.start??map.text.length;
   if(c.kind==="prefix"&&!map.text.slice(c.start,end).trim())continue;
   body.insertBefore(makePiece(p,map,c.start,end,c),p);
  }
  body.removeChild(p);changed++;
 }
 return changed;
}
