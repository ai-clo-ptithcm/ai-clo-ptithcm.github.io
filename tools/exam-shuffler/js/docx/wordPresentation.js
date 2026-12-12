/* Presentation profiles for exported exams. No changes to answer keys or source files. */
const W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const M="http://schemas.openxmlformats.org/officeDocument/2006/math";
const PROFILES={
 standard:{font:24,line:264,before:120,after:40,answerAfter:20},
 compact:{font:24,line:240,before:60,after:0,answerAfter:0}
};
export function normalizeWordProfile(value){return ["original","standard","compact"].includes(value)?value:"standard";}
export function getWordProfile(value){return PROFILES[normalizeWordProfile(value)]||null;}
const children=n=>Array.from(n?.childNodes||[]);
const is=(n,k)=>n?.nodeType===1&&n.namespaceURI===W&&n.localName===k;
const direct=(n,k)=>children(n).find(c=>is(c,k));
const attr=(n,k,v)=>n.setAttributeNS(W,"w:"+k,String(v));
const make=(n,k)=>n.ownerDocument.createElementNS(W,"w:"+k);
const drop=(n,k)=>children(n).filter(c=>is(c,k)).forEach(c=>n.removeChild(c));
const pOrder=["pStyle","keepNext","keepLines","pageBreakBefore","framePr","widowControl","numPr","suppressLineNumbers","pBdr","shd","tabs","suppressAutoHyphens","kinsoku","wordWrap","overflowPunct","topLinePunct","autoSpaceDE","autoSpaceDN","bidi","adjustRightInd","snapToGrid","spacing","ind","contextualSpacing","mirrorIndents","suppressOverlap","jc","textDirection","textAlignment","textboxTightWrap","outlineLvl","divId","cnfStyle","rPr","sectPr","pPrChange"];
const rOrder=["rStyle","rFonts","b","bCs","i","iCs","caps","smallCaps","strike","dstrike","outline","shadow","emboss","imprint","noProof","snapToGrid","vanish","webHidden","color","spacing","w","kern","position","sz","szCs","highlight","u","effect","bdr","shd","fitText","vertAlign","rtl","cs","em","lang","eastAsianLayout","specVanish","oMath","rPrChange"];
function ordered(parent,node,order){
 const rank=order.indexOf(node.localName);
 const anchor=children(parent).find(c=>c.namespaceURI===W&&order.indexOf(c.localName)>rank);
 parent.insertBefore(node,anchor||null);
}
function set(parent,k,values,order){
 drop(parent,k);const n=make(parent,k);for(const [key,value] of Object.entries(values))attr(n,key,value);ordered(parent,n,order);return n;
}
function props(node,k){let p=direct(node,k);if(!p){p=make(node,k);node.insertBefore(p,node.firstChild||null);}return p;}
const has=(n,k)=>Boolean(n.getElementsByTagNameNS(W,k).length);
function plainBlank(p){
 if(!is(p,"p"))return false;
 if(Array.from(p.getElementsByTagNameNS(W,"t")).some(t=>t.textContent.trim()))return false;
 if(p.getElementsByTagNameNS(M,"oMath").length||p.getElementsByTagNameNS(M,"oMathPara").length)return false;
 // Retain page/section breaks, figures, anchors, fields, revision markers etc.
 return children(p).every(c=>is(c,"pPr")?(children(c).every(x=>["pStyle","spacing","ind","jc","rPr","keepNext","keepLines","widowControl","contextualSpacing"].includes(x.localName))):is(c,"r")&&children(c).every(x=>is(x,"rPr")||is(x,"t")));
}
function textRun(r){
 if(!is(r,"r")||!children(r).some(c=>is(c,"t")))return false;
 if(["drawing","pict","object","fldChar","instrText","sym"].some(k=>has(r,k)))return false;
 // Never restyle equation runs, text boxes, or drawing internals.
 for(let n=r.parentNode;n&&!is(n,"p");n=n.parentNode)if(n.namespaceURI===M||["drawing","pict","object","txbxContent"].includes(n.localName))return false;
 return true;
}
function font(r,p){
 const pr=props(r,"rPr");
 set(pr,"rFonts",{ascii:"Times New Roman",hAnsi:"Times New Roman",eastAsia:"Times New Roman",cs:"Times New Roman"},rOrder);
 set(pr,"sz",{val:p.font},rOrder);set(pr,"szCs",{val:p.font},rOrder);
}
function styleParagraph(node,p,role){
 if(!is(node,"p")||has(node,"sectPr"))return;
 const pr=props(node,"pPr");
 // Only question-body paragraphs, not administrative tables or section layout.
 for(const k of ["pStyle","contextualSpacing","snapToGrid","pageBreakBefore"])drop(pr,k);
 set(pr,"spacing",{before:role==="start"?p.before:0,after:role==="answer"?p.answerAfter:p.after,line:p.line,lineRule:"auto"},pOrder);
 set(pr,"widowControl",{val:1},pOrder);
 set(pr,"keepLines",{val:1},pOrder);
 set(pr,"jc",{val:"left"},pOrder);
 if(role==="start"||role==="stem"){
  drop(pr,"tabs");set(pr,"ind",{left:0,right:0,firstLine:0},pOrder);
 }
 // Empty paragraph defaults and generated labels use the same font.
 fontDefault(pr,p);
 for(const r of children(node))if(textRun(r))font(r,p);
 // Hyperlink text is allowed; equations/drawing interiors are not.
 for(const h of children(node).filter(c=>is(c,"hyperlink")))for(const r of children(h))if(textRun(r))font(r,p);
}
function fontDefault(pr,p){
 let rpr=direct(pr,"rPr");if(!rpr){rpr=make(pr,"rPr");ordered(pr,rpr,pOrder);}
 set(rpr,"rFonts",{ascii:"Times New Roman",hAnsi:"Times New Roman",eastAsia:"Times New Roman",cs:"Times New Roman"},rOrder);
 set(rpr,"sz",{val:p.font},rOrder);set(rpr,"szCs",{val:p.font},rOrder);
}
const qStart=t=>/^\s*(?:(?:Câu|Question|Q)\s*\d+(?=\s|$|[. :\)–—-])|\d+\s*[.:\)])/.test(t);
const answerStart=t=>/^\s*[A-D]\s*[.:\)]/.test(t);
const text=n=>Array.from(n.getElementsByTagNameNS(W,"t")).map(t=>t.textContent).join("");
export function prepareQuestionProfiles(questions,mode){
 if(!getWordProfile(mode))return questions;
 for(const q of questions||[]){
  q.stem=(q.stem||[]).filter(n=>!plainBlank(n));
  q.trailing=(q.trailing||[]).filter(n=>!plainBlank(n));
  q.layoutRows=(q.layoutRows||[]).filter(r=>!r.passthrough||!plainBlank(r.node));
 }
 return questions;
}
export function formatQuestionProfiles(exam,mode){
 const p=getWordProfile(mode);if(!p)return exam;
 for(const q of exam.questions||[]){
  const original=q.nodes||[];
  const trailing=new Set(q.trailing||[]);
  // Cloned trailing nodes can differ by identity; use length as the fallback
  // only for the rebuilt question structure supplied by the shuffle pipeline.
  const trailingCount=(q.trailing||[]).length;
  const bodyEnd=Math.max(0,original.length-trailingCount);
  let started=false,answer=false;
  q.nodes=original.filter(n=>!plainBlank(n));
  for(let i=0;i<original.length;i++){
   const n=original[i];if(i>=bodyEnd||trailing.has(n)||!is(n,"p")||plainBlank(n))continue;
   const t=text(n);
   if(answerStart(t))answer=true;
   const role=!started&&qStart(t)?"start":answer?"answer":"stem";
   if(role==="start")started=true;
   // Unrecognized passthrough content (figures, tables, math-only paragraphs)
   // retains its original paragraph properties.
   if(!t.trim()||has(n,"drawing")||has(n,"object")||has(n,"pict"))continue;
   styleParagraph(n,p,role);
  }
  const body=original.slice(0,bodyEnd).filter(n=>is(n,"p")&&!plainBlank(n));
  const firstOption=body.findIndex(x=>answerStart(text(x)));
  // Keep stem through first option; avoid forcing long questions onto a new page.
  for(let i=0;i<body.length;i++){
   const n=body[i];if(has(n,"sectPr"))continue;
   const pr=props(n,"pPr");
   const keep=i<body.length-1&&(firstOption<0?i===0:i<firstOption);
   set(pr,"keepNext",{val:keep?1:0},pOrder);
  }
 }
 return exam;
}
// A4 is opt-in to avoid unexpectedly changing fixed-width institutional headers.
// Keep orientation and margins; scale explicitly sized multi-column sections.
export function applyPaperSize(doc,paper){
 if(paper!=="a4")return doc;
 for(const sec of Array.from(doc.getElementsByTagNameNS(W,"sectPr"))){
  if(!["body","pPr"].includes(sec.parentNode?.localName))continue;
  let size=direct(sec,"pgSz");
  if(!size){size=make(sec,"pgSz");const anchor=children(sec).find(n=>["pgMar","paperSrc","pgBorders","lnNumType","pgNumType","cols","formProt","vAlign","noEndnote","titlePg","textDirection","bidi","rtlGutter","docGrid","printerSettings","sectPrChange"].includes(n.localName));sec.insertBefore(size,anchor||null);}
  const oldW=Number(size.getAttributeNS(W,"w"))||11907;
  const landscape=size.getAttributeNS(W,"orient")==="landscape"||oldW>(Number(size.getAttributeNS(W,"h"))||16839);
  const newW=landscape?16839:11907;
  attr(size,"w",newW);attr(size,"h",landscape?11907:16839);drop(size,"code");size.removeAttributeNS(W,"code");
  const cols=direct(sec,"cols"),mar=direct(sec,"pgMar");
  const colNodes=children(cols).filter(c=>is(c,"col"));
  if(colNodes.length&&oldW!==newW){
   const n=(el,k,d)=>{const x=el?.getAttributeNS(W,k);return x==null||x===""?d:Number(x)||0;};
   const margins=n(mar,"left",1134)+n(mar,"right",1134)+n(mar,"gutter",0);
   const gap=colNodes.slice(0,-1).reduce((s,c)=>s+n(c,"space",n(cols,"space",720)),0);
   const oldAvail=oldW-margins-gap,newAvail=newW-margins-gap;
   if(oldAvail>0&&newAvail>0)for(const c of colNodes)if(n(c,"w",0)>0)attr(c,"w",Math.max(1,Math.round(n(c,"w",0)*newAvail/oldAvail)));
  }
 }
 return doc;
}
