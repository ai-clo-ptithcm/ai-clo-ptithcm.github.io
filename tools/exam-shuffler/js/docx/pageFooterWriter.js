/* Generate one canonical Word footer for each shuffled exam, with live page fields. */
const W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG="http://schemas.openxmlformats.org/package/2006/relationships";
const CT="http://schemas.openxmlformats.org/package/2006/content-types";
const xmlEscape=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const serialize=d=>new XMLSerializer().serializeToString(d);
function parse(s){
 const d=new DOMParser().parseFromString(s,"application/xml");
 if(d.getElementsByTagName("parsererror").length)throw Error("XML Word không hợp lệ khi tạo footer.");
 return d;
}
async function read(zip,path){
 const f=zip.file(path);
 if(!f)throw Error("Thiếu thành phần Word: "+path);
 return parse(await f.async("string"));
}
function wEl(doc,name){return doc.createElementNS(W,"w:"+name);}
function makeFooterXml(code){
 const rPr='<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>';
 const text=t=>'<w:r>'+rPr+'<w:t xml:space="preserve">'+xmlEscape(t)+'</w:t></w:r>';
 const field=name=>'<w:r>'+rPr+'<w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r>'+rPr+'<w:instrText xml:space="preserve"> '+name+' </w:instrText></w:r><w:r>'+rPr+'<w:fldChar w:fldCharType="separate"/></w:r>'+text("1")+'<w:r>'+rPr+'<w:fldChar w:fldCharType="end"/></w:r>';
 return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="'+W+'"><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="right"/></w:pPr>'+text("Đề "+code+" - Trang ")+field("PAGE")+text("/")+field("NUMPAGES")+'</w:p></w:ftr>';
}
export async function applyPageFooter(zip,examCode){
 const code=String(examCode??"").trim();
 if(!code)throw Error("Thiếu mã đề khi tạo footer.");
 const [doc,types]=await Promise.all([read(zip,"word/document.xml"),read(zip,"[Content_Types].xml")]);
 const relPath="word/_rels/document.xml.rels";
 const rel=zip.file(relPath)?await read(zip,relPath):parse('<Relationships xmlns="'+PKG+'"/>');
 const usedIds=new Set(Array.from(rel.getElementsByTagNameNS(PKG,"Relationship")).map(n=>n.getAttribute("Id")));
 const usedTargets=new Set(Array.from(rel.getElementsByTagNameNS(PKG,"Relationship")).map(n=>n.getAttribute("Target")));
 let i=1;while(usedIds.has("rIdAicloFooter"+i))i++;
 const rid="rIdAicloFooter"+i;
 let j=1;while(zip.file("word/footer"+j+".xml")||usedTargets.has("footer"+j+".xml")||usedTargets.has("/word/footer"+j+".xml"))j++;
 const name="footer"+j+".xml",part="word/"+name;
 const relation=rel.createElementNS(PKG,"Relationship");
 relation.setAttribute("Id",rid);relation.setAttribute("Type",R+"/footer");relation.setAttribute("Target",name);rel.documentElement.appendChild(relation);
 const override=types.createElementNS(CT,"Override");
 override.setAttribute("PartName","/"+part);override.setAttribute("ContentType","application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml");types.documentElement.appendChild(override);
 const body=doc.getElementsByTagNameNS(W,"body")[0];
 if(!body)throw Error("Thiếu phần thân Word.");
 let sections=Array.from(doc.getElementsByTagNameNS(W,"sectPr")).filter(n=>n.parentNode?.localName==="body"||n.parentNode?.localName==="pPr");
 if(!sections.some(n=>n.parentNode===body)){const sec=wEl(doc,"sectPr");body.appendChild(sec);sections.push(sec);}
 for(const sec of sections){
  // Replace references only; original header, section layout and other parts stay intact.
  for(const child of Array.from(sec.childNodes))if(child.namespaceURI===W&&child.localName==="footerReference")sec.removeChild(child);
  const anchor=Array.from(sec.childNodes).find(n=>n.nodeType===1&&!(n.namespaceURI===W&&n.localName==="headerReference"))||null;
  // Explicitly cover first, odd/default and even pages, including multi-section documents.
  for(const type of ["default","first","even"]){
   const ref=wEl(doc,"footerReference");ref.setAttributeNS(W,"w:type",type);ref.setAttributeNS(R,"r:id",rid);sec.insertBefore(ref,anchor);
  }
  // PAGE must count the whole exam, even if the source restarted numbering by section.
  const num=Array.from(sec.childNodes).find(n=>n.namespaceURI===W&&n.localName==="pgNumType");
  if(num){num.removeAttributeNS(W,"start");num.setAttributeNS(W,"w:fmt","decimal");}
 }
 zip.file(part,makeFooterXml(code));zip.file("word/document.xml",serialize(doc));zip.file(relPath,serialize(rel));zip.file("[Content_Types].xml",serialize(types));
 return {part,sections:sections.length};
}
