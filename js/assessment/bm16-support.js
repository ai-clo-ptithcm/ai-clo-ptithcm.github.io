/* AI-CLO PTITHCM — BM16 preview and targeted XLSX cell patching. */
(()=>{
"use strict";
const keys=["CLO1","CLO2","CLO3","GPA"];
const zeroNote="Không đủ ĐK dự thi";
const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/Đ/g,"D").toLowerCase().replace(/[^a-z0-9]/g,"");
const idKey=v=>String(v??"").trim().toUpperCase();
const round=v=>Math.round((Number(v)+Number.EPSILON)*10)/10;
const numeric=v=>v!==null&&v!==undefined&&String(v).trim()!==""&&Number.isFinite(Number(v));
const score=v=>numeric(v)&&Number(v)>=0&&Number(v)<=10?round(v):null;
const names={id:["masv","mssv","masinhvien","masosinhvien","studentid"],name:["hovaten","hoten","hotensinhvien","fullname","studentname","name"],surname:["holot","hodem","hovatendem","ho"],given:["ten","tensinhvien","firstname","givenname"],CLO1:["clo1","diemclo1"],CLO2:["clo2","diemclo2"],CLO3:["clo3","diemclo3"],GPA:["gpa","diemtong","diemtonggpa"],note:["ghichu","note","remarks"]};
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function inspectSheet(X,sheet){
 if(!sheet?.["!ref"])return null;
 const bounds=X.utils.decode_range(sheet["!ref"]);
 const cell=(r,c)=>sheet[X.utils.encode_cell({r,c})];
 const val=(r,c)=>cell(r,c)?.v??"";
 const display=(r,c)=>String(cell(r,c)?.w??val(r,c)).trim();
 let header=null;
 for(let r=bounds.s.r;r<=Math.min(bounds.e.r,bounds.s.r+99);r++){
  const cols={};
  for(let rr=r;rr<=Math.min(r+2,bounds.e.r);rr++){
   for(let c=bounds.s.c;c<=Math.min(bounds.e.c,bounds.s.c+199);c++){
    const v=norm(val(rr,c));if(!v)continue;
    for(const [k,options] of Object.entries(names))if(cols[k]==null&&options.includes(v))cols[k]=c;
   }
   if(cols.id!=null&&keys.every(k=>cols[k]!=null)&&cols.note!=null&&(cols.name!=null||cols.surname!=null||cols.given!=null)){
    const dest=[cols.id,...keys.map(k=>cols[k]),cols.note];
    if(new Set(dest).size!==dest.length)continue;
    header={cols,end:rr,start:r};break;
   }
  }
  if(header)break;
 }
 // Prefer full BM16; otherwise locate a simple roster header and append missing columns.
 let addedHeaders=[];
 if(!header){
  for(let r=bounds.s.r;r<=Math.min(bounds.e.r,bounds.s.r+99);r++){
   const cols={};
   for(let c=bounds.s.c;c<=Math.min(bounds.e.c,bounds.s.c+199);c++){
    const v=norm(val(r,c));if(!v)continue;
    for(const [k,options] of Object.entries(names))if(cols[k]==null&&options.includes(v))cols[k]=c;
   }
   if(cols.id==null||(cols.name==null&&cols.surname==null&&cols.given==null))continue;
   const dest=[cols.id,...[...keys,"note"].map(k=>cols[k]).filter(c=>c!=null)];
   if(new Set(dest).size!==dest.length)continue;
   let next=bounds.e.c+1;
   for(const k of [...keys,"note"])if(cols[k]==null){
    if(next>16383)throw Error("Sheet không còn cột trống bên phải để bổ sung điểm.");
    cols[k]=next++;
    addedHeaders.push({address:X.utils.encode_cell({r,c:cols[k]}),type:"text",value:k==="note"?"Ghi chú":k});
   }
   header={cols,end:r,start:r};break;
  }
 }
 if(!header)return null;
 const {cols,end,start}=header;
 const nameCols=new Set([cols.name,cols.surname,cols.given].filter(c=>c!=null));
 if(cols.name!=null){
  for(const m of sheet["!merges"]||[])if(m.s.c===cols.name&&m.s.r>=start&&m.s.r<=end&&m.e.c<cols.id&&m.e.c-m.s.c<=2)for(let c=m.s.c;c<=m.e.c;c++)nameCols.add(c);
  if(!addedHeaders.length&&cols.name+1<cols.id&&cols.given==null&&cols.surname==null&&norm(val(start,cols.name+1))==="")nameCols.add(cols.name+1);
 }
 const idCol=X.utils.encode_col(cols.id);
 const addresses=Object.keys(sheet).filter(a=>new RegExp("^"+idCol+"[0-9]+$").test(a)).map(a=>X.utils.decode_cell(a).r).filter(r=>r>end).sort((a,b)=>a-b);
 const rows=[];
 for(const r of addresses){
  const id=display(r,cols.id);
  if(!/^[a-z0-9._-]{2,40}$/i.test(id)||norm(id)==="mssv"||norm(id)==="masv")continue;
  const fullName=[...nameCols].sort((a,b)=>a-b).map(c=>display(r,c)).filter(Boolean).join(" ");
  if(!fullName&&!/^[a-z0-9]*\d[a-z0-9._-]*$/i.test(id))continue;
  const addresses=Object.fromEntries([...keys,"note"].map(k=>[k,X.utils.encode_cell({r,c:cols[k]})]));
  rows.push({row:r+1,id,fullName,addresses,old:Object.fromEntries(keys.map(k=>[k,val(r,cols[k])])),oldNote:display(r,cols.note),formulaKeys:[...keys,"note"].filter(k=>!!sheet[addresses[k]]?.f)});
  if(rows.length>10000)throw Error("BM16 có quá 10.000 dòng; vui lòng chia file.");
 }
 return rows.length?{rows,cols,headerRow:end+1,addedHeaders}:null;
}
function proposedScores(group,policy){
 const submitted=group.filter(a=>a.submitted_at);
 if(!submitted.length)return {values:Object.fromEntries(keys.map(k=>[k,0])),status:group.length?"pending":"absent"};
 const order=(a,b)=>String(b.submitted_at||"").localeCompare(String(a.submitted_at||""))||String(b.id||"").localeCompare(String(a.id||""));
 let chosen;
 if(policy==="average")chosen=submitted;
 else if(policy==="latest")chosen=[...submitted].sort(order).slice(0,1);
 else chosen=[...submitted].sort((a,b)=>(numeric(b.score)?Number(b.score):-Infinity)-(numeric(a.score)?Number(a.score):-Infinity)||order(a,b)).slice(0,1);
 const values={};
 for(const k of keys){
  const nums=chosen.map(a=>{
   if(k==="GPA")return score(a.score)==null?null:Number(a.score);
   const pair=Object.entries(a._clo||{}).find(([c])=>norm(c)===norm(k));
   const m=pair?.[1];return a._cloComplete&&m?.total&&score(m.score)!=null?Number(m.score):null;
  });
  values[k]=nums.some(v=>v==null)?null:score(nums.reduce((s,v)=>s+v,0)/nums.length);
 }
 return {values,status:keys.some(k=>values[k]==null)?"incomplete":"submitted"};
}
function buildPreview(template,profiles,attempts,policy){
 const byMssv=new Map(),groups=new Map(),counts=new Map(),fileIds=new Set(template.rows.map(r=>idKey(r.id)));
 for(const p of profiles){const k=idKey(p.mssv);if(!k)continue;const g=byMssv.get(k)||[];g.push(p);byMssv.set(k,g);}
 for(const a of attempts){const g=groups.get(a.student_id)||[];g.push(a);groups.set(a.student_id,g);}
 for(const r of template.rows){const k=idKey(r.id);counts.set(k,(counts.get(k)||0)+1);}
 const rows=template.rows.map(r=>{
  const k=idKey(r.id),matches=byMssv.get(k)||[],duplicate=counts.get(k)>1||matches.length>1,p=matches.length===1?matches[0]:null;
  if(duplicate||!p){
   const warning=duplicate?"Trùng MSSV – cần đối chiếu":"MSSV không khớp danh sách lớp";
   const note=r.formulaKeys.includes("note")||norm(r.oldNote).includes(norm(warning))?r.oldNote:[r.oldNote,warning].filter(Boolean).join("; ");
   return {...r,status:duplicate?"duplicate":"unknown",editable:false,values:{},note};
  }
  const result=proposedScores(groups.get(p.id)||[],policy);
  const note=result.values.GPA===0&&!norm(r.oldNote).includes(norm(zeroNote))?[r.oldNote,zeroNote].filter(Boolean).join("; "):r.oldNote;
  return {...r,fullName:r.fullName||p.full_name||"",systemName:p.full_name||"",nameMismatch:!!r.fullName&&!!p.full_name&&norm(r.fullName)!==norm(p.full_name),editable:true,...result,note,autoNote:note!==r.oldNote};
 });
 const missing=profiles.filter(p=>idKey(p.mssv)&&!fileIds.has(idKey(p.mssv)));
 const outside=attempts.filter(a=>a.submitted_at&&!profiles.some(p=>p.id===a.student_id));
 return {rows,missing,outside:outside.length,addedHeaders:template.addedHeaders||[]};
}
// Patch only the selected worksheet XML and (if necessary) append numeric styles.
// All unrelated workbook entries, sheets, drawings, formulas and relationships remain intact.
const elements=(root,tag)=>Array.from(root.getElementsByTagNameNS("*",tag));
const children=(root,tag)=>Array.from(root.children).filter(n=>n.localName===tag);
function parseXml(text){const doc=new DOMParser().parseFromString(text,"application/xml");if(doc.getElementsByTagName("parsererror").length)throw Error("File Excel có XML không hợp lệ.");return doc;}
const serialize=doc=>new XMLSerializer().serializeToString(doc);
const create=(doc,tag)=>doc.createElementNS(doc.documentElement.namespaceURI,tag);
async function readXml(zip,path){const file=zip.file(path);if(!file)throw Error("Không tìm thấy thành phần Excel: "+path);return parseXml(await file.async("string"));}
function resolvePath(base,target){
 const parts=(target.startsWith("/")?target.slice(1):base+"/"+target).split("/"),out=[];
 for(const p of parts){if(p===".." ){if(!out.length)throw Error("Đường dẫn Excel không hợp lệ");out.pop();}else if(p&&p!==".")out.push(p);}
 return out.join("/");
}
async function patchWorkbook(zipLib,bytes,sheetName,changes){
 const zip=await zipLib.loadAsync(bytes);
 if(zip.file("xl/vbaProject.bin")||zip.file("_xmlsignatures/origin.sigs"))throw Error("File có macro hoặc chữ ký số; vui lòng dùng bản XLSX thông thường.");
 const book=await readXml(zip,"xl/workbook.xml"),rels=await readXml(zip,"xl/_rels/workbook.xml.rels");
 const sheet=elements(book,"sheet").find(x=>x.getAttribute("name")===sheetName);
 if(!sheet)throw Error("Không tìm thấy sheet đã chọn.");
 const rid=Array.from(sheet.attributes).find(x=>x.localName==="id"&&x.namespaceURI)?.value;
 const relation=elements(rels,"Relationship").find(x=>x.getAttribute("Id")===rid);
 if(!relation||relation.getAttribute("TargetMode")==="External")throw Error("Liên kết sheet Excel không hợp lệ.");
 const path=resolvePath("xl",relation.getAttribute("Target"));
 const doc=await readXml(zip,path);
 if(elements(doc,"sheetProtection").length)throw Error("Sheet đang được bảo vệ; hãy bỏ bảo vệ trên bản sao trước khi tải lên.");
 const sheetData=elements(doc,"sheetData")[0];if(!sheetData)throw Error("Không tìm thấy bảng dữ liệu.");
 const styleRel=elements(rels,"Relationship").find(x=>x.getAttribute("Type")?.endsWith("/styles"));
 const stylePath=styleRel?resolvePath("xl",styleRel.getAttribute("Target")):"xl/styles.xml";
 const styles=await readXml(zip,stylePath),styleRoot=styles.documentElement,cellXfs=elements(styles,"cellXfs")[0];
 if(!cellXfs)throw Error("File thiếu định dạng ô.");
 let numFmts=elements(styles,"numFmts")[0],styleChanged=false;
 if(!numFmts){numFmts=create(styles,"numFmts");numFmts.setAttribute("count","0");styleRoot.insertBefore(numFmts,styleRoot.firstElementChild);styleChanged=true;}
 let fmt=children(numFmts,"numFmt").find(x=>x.getAttribute("formatCode")==="0.0"),fmtId;
 if(fmt)fmtId=fmt.getAttribute("numFmtId");
 else{
  const ids=children(numFmts,"numFmt").map(x=>Number(x.getAttribute("numFmtId"))).filter(Number.isFinite);
  fmtId=String(Math.max(163,...ids)+1);fmt=create(styles,"numFmt");fmt.setAttribute("numFmtId",fmtId);fmt.setAttribute("formatCode","0.0");numFmts.appendChild(fmt);numFmts.setAttribute("count",String(children(numFmts,"numFmt").length));styleChanged=true;
 }
 const cache=new Map(),xfs=children(cellXfs,"xf");
 function oneDecimal(old){
  const i=Number(old||0);if(cache.has(i))return cache.get(i);
  const src=xfs[i]||xfs[0];if(!src)throw Error("Định dạng ô Excel không hợp lệ.");
  if(src.getAttribute("numFmtId")===fmtId){cache.set(i,i);return i;}
  const clone=src.cloneNode(true);clone.setAttribute("numFmtId",fmtId);clone.setAttribute("applyNumberFormat","1");
  const index=children(cellXfs,"xf").length;cellXfs.appendChild(clone);cellXfs.setAttribute("count",String(index+1));cache.set(i,index);styleChanged=true;return index;
 }
 const rowMap=new Map(children(sheetData,"row").map(r=>[Number(r.getAttribute("r")),r]));
 const colIndex=a=>[...a.replace(/\d+/g,"")].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
 const rowIndex=a=>Number(a.match(/\d+$/)?.[0]);
 // Extend the worksheet dimension when new score columns are appended.
 const dim=elements(doc,"dimension")[0];
 if(dim&&changes.length){
  const [first,last=first]=(dim.getAttribute("ref")||"A1").split(":");
  const colName=n=>{let s="";while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
  const maxCol=Math.max(colIndex(last),...changes.map(x=>colIndex(x.address)));
  const maxRow=Math.max(rowIndex(last),...changes.map(x=>rowIndex(x.address)));
  dim.setAttribute("ref",first+":"+colName(maxCol)+maxRow);
 }
 let replacedFormula=false;
 for(const change of changes){
  const rowNum=Number(change.address.match(/\d+$/)?.[0]),row=rowMap.get(rowNum);
  if(!row)throw Error("Không tìm thấy dòng "+rowNum+" trong file gốc.");
  const cells=children(row,"c");let c=cells.find(x=>x.getAttribute("r")===change.address);
  if(!c){c=create(doc,"c");c.setAttribute("r",change.address);const following=cells.find(x=>colIndex(x.getAttribute("r")||"")>colIndex(change.address));if(following)row.insertBefore(c,following);else row.appendChild(c);}
  const fs=children(c,"f");
  if(fs.some(f=>f.getAttribute("t")==="shared"||f.getAttribute("t")==="array"||f.getAttribute("t")==="dataTable"))throw Error("Ô "+change.address+" thuộc công thức mảng/chia sẻ; hãy dùng bản BM16 có ô điểm độc lập.");
  if(fs.length)replacedFormula=true;
  for(const child of Array.from(c.children))if(["f","v","is"].includes(child.localName))child.remove();
  if(change.type==="number"){
   c.setAttribute("t","n");c.setAttribute("s",String(oneDecimal(c.getAttribute("s"))));const v=create(doc,"v");v.textContent=String(change.value);c.appendChild(v);
  }else{
   c.setAttribute("t","inlineStr");const is=create(doc,"is"),t=create(doc,"t");t.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");t.textContent=change.value;is.appendChild(t);c.appendChild(is);
  }
 }
 // Replacing formulas can leave stale calculation-chain references; remove only the chain.
 if(replacedFormula){
  const chain=elements(rels,"Relationship").find(x=>x.getAttribute("Type")?.endsWith("/calcChain"));
  if(chain){
   const chainPath=resolvePath("xl",chain.getAttribute("Target"));zip.remove(chainPath);chain.remove();zip.file("xl/_rels/workbook.xml.rels",serialize(rels));
   const types=await readXml(zip,"[Content_Types].xml");for(const el of elements(types,"Override"))if(el.getAttribute("PartName")==="/"+chainPath)el.remove();zip.file("[Content_Types].xml",serialize(types));
  }
 }
 const calc=elements(book,"calcPr")[0];
 if(calc){calc.setAttribute("fullCalcOnLoad","1");zip.file("xl/workbook.xml",serialize(book));}
 zip.file(path,serialize(doc));if(styleChanged)zip.file(stylePath,serialize(styles));
 return zip.generateAsync({type:"blob",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",compression:"DEFLATE"});
}
const statuses={submitted:"Đã nộp",absent:"Chưa làm",pending:"Chưa nộp / đang làm",incomplete:"Thiếu dữ liệu điểm",unknown:"MSSV ngoài lớp / không khớp",duplicate:"Trùng MSSV"};
function open({exam,load,notify,showError}){
 if(document.querySelector("#aicloBm16Dialog"))return;
 const dialog=document.createElement("dialog");dialog.id="aicloBm16Dialog";dialog.className="aiclo-bm16-dialog";
 dialog.innerHTML='<div class="bm16-head"><div><h3>Hỗ trợ xuất BM16</h3><p>'+safe(exam.title||"Bài kiểm tra")+'</p></div><button type="button" data-close class="secondary">Đóng ×</button></div><div class="bm16-config"><label class="field">File BM16 hoặc danh sách MSSV, họ tên<input type="file" accept=".xlsx" data-file></label><label class="field">Cách lấy điểm<select data-policy><option value="official">Theo cấu hình bài kiểm tra</option><option value="highest">Điểm cao nhất</option><option value="latest">Lần nộp cuối</option><option value="average">Trung bình các lần nộp</option></select></label><label class="field" data-sheet-field hidden>Sheet danh sách<select data-sheet></select></label><button type="button" data-read class="primary" disabled>Đọc và đối chiếu</button></div><p class="hint">CLO và GPA theo thang 10, làm tròn 1 chữ số. Chỉ đề xuất ghi điểm vào file; không sửa dữ liệu hệ thống.</p><div data-message role="status"></div><div data-preview></div><div class="bm16-footer"><label><input type="checkbox" data-confirm disabled> Tôi đã kiểm tra điểm, ghi chú và xác nhận xuất file.</label><button type="button" class="primary" data-download disabled>OK · Tải BM16 xuống</button></div>';
 document.body.appendChild(dialog);const $=sel=>dialog.querySelector(sel),file=$("[data-file]"),read=$("[data-read]"),policy=$("[data-policy]"),sheetPick=$("[data-sheet]"),message=$("[data-message]"),preview=$("[data-preview]"),confirm=$("[data-confirm]"),download=$("[data-download]");
 let bytes=null,zipLib=null,book=null,candidates=[],source=null,result=null,busy=false;
 const resetConfirm=()=>{confirm.checked=false;download.disabled=true;};
 const changeCount=()=>collectChanges().length;
 function collectChanges(){
  if(!result)return [];
  const changes=[...result.addedHeaders];
  for(const r of result.rows){
   if(r.editable)for(const k of keys){const v=score(r.values[k]);if(v!=null)changes.push({address:r.addresses[k],type:"number",value:v});}
   if(r.note!==r.oldNote&&!r.formulaKeys.includes("note"))changes.push({address:r.addresses.note,type:"text",value:r.note});
  }
  return changes;
 }
 function setBusy(on){busy=on;file.disabled=on;read.disabled=on||!file.files.length;policy.disabled=on;sheetPick.disabled=on;confirm.disabled=on||!result;download.disabled=on||!result||!confirm.checked;read.textContent=on?"Đang xử lý…":"Đọc và đối chiếu";}
 function clear(){result=null;source=null;candidates=[];book=null;bytes=null;preview.innerHTML="";message.textContent="";$("[data-sheet-field]").hidden=true;resetConfirm();confirm.disabled=true;}
 function policyValue(){return policy.value==="official"?["highest","latest","average"].includes(source?.exam?.score_policy)?source.exam.score_policy:exam.score_policy||"highest":policy.value;}
 function render(){
  const counts=Object.fromEntries(Object.keys(statuses).map(k=>[k,result.rows.filter(r=>r.status===k).length]));
  const formulas=result.rows.filter(r=>r.editable&&r.formulaKeys.some(k=>keys.includes(k)?r.values[k]!=null:r.note!==r.oldNote)).length;
  const submitted=source.attempts.filter(a=>a.submitted_at).length;
  const unmatched=counts.unknown+counts.duplicate;
  message.innerHTML=(!submitted?'<p class="bm16-warning"><b>Cảnh báo: bài kiểm tra chưa có lượt nộp nào.</b> Các sinh viên khớp lớp sẽ được đề xuất 0.0. Chỉ xác nhận nếu đã kiểm tra tình trạng bài.</p>':source.exam?.status!=="closed"?'<p class="bm16-warning">Bài kiểm tra chưa đóng; điểm có thể thay đổi. Kiểm tra trước khi xác nhận.</p>':'')+
   (result.addedHeaders.length?'<p class="hint">Danh sách chưa đủ cột điểm. Sẽ bổ sung '+result.addedHeaders.map(h=>safe(h.value)).join(", ")+' vào bên phải, giữ các cột hiện có.</p>':'')+
   (unmatched?'<p class="bm16-warning"><b>'+unmatched+' dòng MSSV không khớp hoặc trùng.</b> Không tự ghi điểm 0; các điểm cũ giữ nguyên. File vẫn có thể xuất. Ghi chú cảnh báo được bổ sung nếu ô ghi chú không chứa công thức.</p>':'')+
   (formulas?'<p class="bm16-warning">Có '+formulas+' dòng chứa công thức trong ô đích. Chỉ công thức ở các ô được điền sẽ bị thay bằng giá trị; các công thức khác giữ nguyên.</p>':'')+
   (result.missing.length?'<details><summary>'+result.missing.length+' sinh viên trong lớp không có trong file BM16</summary><div>'+result.missing.map(p=>safe(p.mssv)+" · "+safe(p.full_name)).join("<br>")+'</div></details>':'')+
   (result.outside?'<p class="bm16-warning">'+result.outside+' lượt nộp ngoài danh sách thành viên hiện tại; không tự ghi.</p>':'');
  preview.innerHTML='<div class="bm16-stats">'+Object.entries(counts).filter(([k,v])=>v>0).map(([k,v])=>'<span>'+safe(statuses[k])+': <b>'+v+'</b></span>').join("")+'<span>Tổng danh sách: <b>'+result.rows.length+'</b></span><span data-zero></span></div><div class="bm16-filter"><input data-search placeholder="Tìm MSSV hoặc họ tên"><select data-filter><option value="all">Tất cả sinh viên</option>'+Object.entries(statuses).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")+'<option value="zero">GPA = 0</option><option value="mismatch">Khác họ tên</option></select></div><div class="bm16-table-wrap"><table class="bm16-table"><thead><tr><th>STT</th><th>MSSV</th><th>Họ và tên</th><th>Trạng thái</th>'+keys.map(k=>'<th>'+k+'</th>').join("")+'<th>Ghi chú</th></tr></thead><tbody data-rows></tbody></table></div><p class="hint">Ô trống = giữ giá trị trong BM16. Dòng không khớp hoặc trùng MSSV giữ nguyên điểm; ghi chú cảnh báo được bổ sung. Vẫn có thể xuất file.</p>';
  const draw=()=>{
   const search=norm($("[data-search]").value),filter=$("[data-filter]").value;
   $("[data-rows]").innerHTML=result.rows.map((r,i)=>({r,i})).filter(({r})=>(!search||norm(r.id+" "+r.fullName+" "+(r.systemName||"")).includes(search))&&(filter==="all"||(filter==="zero"?r.editable&&score(r.values.GPA)===0:filter==="mismatch"?r.nameMismatch:r.status===filter))).map(({r,i})=>{
    const badge=statuses[r.status]+(r.nameMismatch?" · Khác họ tên":"");
    return '<tr data-row="'+i+'" class="'+(!r.editable?"bm16-unmatched":r.editable&&score(r.values.GPA)===0?"bm16-zero":"")+'"><td>'+(i+1)+'</td><td>'+safe(r.id)+'</td><td><b>'+safe(r.fullName)+'</b>'+(r.nameMismatch?'<small>Hệ thống: '+safe(r.systemName)+'</small>':'')+'</td><td>'+safe(badge)+'</td>'+keys.map(k=>'<td>'+(r.editable?'<input type="number" min="0" max="10" step="0.1" data-score="'+k+'" aria-label="'+k+' '+safe(r.id)+'" value="'+(score(r.values[k])==null?"":score(r.values[k]).toFixed(1))+'" placeholder="'+safe(r.old[k])+'">':safe(r.old[k]))+'</td>').join("")+'<td>'+(r.editable?'<textarea rows="2" data-note aria-label="Ghi chú '+safe(r.id)+'">'+safe(r.note)+'</textarea>':safe(r.note))+'</td></tr>';
   }).join("")||'<tr><td colspan="9">Không có dòng phù hợp.</td></tr>';
   updateZero();
  };
  const updateZero=()=>{const el=$("[data-zero]");if(el)el.textContent="GPA = 0: "+result.rows.filter(r=>r.editable&&score(r.values.GPA)===0).length;};
  $("[data-search]").oninput=draw;$("[data-filter]").onchange=draw;
  $("[data-rows]").oninput=e=>{
   const el=e.target,tr=el.closest("[data-row]");if(!tr)return;
   const r=result.rows[Number(tr.dataset.row)];if(!r.editable)return;
   if(el.dataset.score){
    const k=el.dataset.score;r.values[k]=el.value===""?null:el.value;
    if(k==="GPA"){
     if(score(el.value)===0&&!norm(r.note).includes(norm(zeroNote))){r.note=[r.note,zeroNote].filter(Boolean).join("; ");r.autoNote=true;tr.querySelector("[data-note]").value=r.note;}
     else if(score(el.value)!==0&&r.autoNote){r.note=r.note.replace(new RegExp("(?:; )?"+zeroNote+"$"),"");r.autoNote=false;tr.querySelector("[data-note]").value=r.note;}
     tr.classList.toggle("bm16-zero",score(el.value)===0);updateZero();
    }
   }else if(el.hasAttribute("data-note")){r.note=el.value;r.autoNote=false;}
   resetConfirm();confirm.disabled=false;
  };
  $("[data-rows]").onchange=e=>{if(e.target.dataset.score&&e.target.value!==""&&score(e.target.value)!=null)e.target.value=score(e.target.value).toFixed(1);};
  draw();resetConfirm();confirm.disabled=false;
 }
 function build(){result=buildPreview(candidates.find(c=>c.name===sheetPick.value).template,source.profiles,source.attempts,policyValue());render();}
 file.onchange=()=>{clear();read.disabled=!file.files.length;};
 policy.onchange=()=>{if(source&&candidates.length)build();};
 sheetPick.onchange=()=>{if(source)build();};
 confirm.onchange=()=>{download.disabled=!confirm.checked||busy||!result;};
 read.onclick=async()=>{
  if(busy||!file.files.length)return;clear();setBusy(true);
  try{
   const chosen=file.files[0];if(!/\.xlsx$/i.test(chosen.name)||chosen.size>35*1024*1024)throw Error("Chọn file .xlsx không quá 35 MB.");
   const [X,Zip,ab,data]=await Promise.all([window.AICLO_OFFICE_LIBS.xlsx(),window.AICLO_OFFICE_LIBS.zip(),chosen.arrayBuffer(),load()]);
   bytes=ab;zipLib=Zip;source=data;book=X.read(bytes,{type:"array",cellFormula:true,cellText:true});
   candidates=book.SheetNames.map(name=>({name,template:inspectSheet(X,book.Sheets[name])})).filter(c=>c.template);
   if(!candidates.length)throw Error("Không tìm thấy sheet có tiêu đề MSSV và Họ tên/Tên.");
   sheetPick.innerHTML=candidates.map(c=>'<option value="'+safe(c.name)+'">'+safe(c.name)+'</option>').join("");
   const preferred=candidates.find(c=>norm(c.name)==="bm16"&&!c.template.addedHeaders.length)||candidates.find(c=>!c.template.addedHeaders.length)||candidates.find(c=>norm(c.name)==="bm16");if(preferred)sheetPick.value=preferred.name;
   $("[data-sheet-field]").hidden=candidates.length===1;build();
  }catch(e){result=null;preview.innerHTML="";message.textContent=e.message||String(e);showError?.(e);}
  finally{setBusy(false);}
 };
 download.onclick=async()=>{
  if(busy||!confirm.checked||!result)return;
  if(result.rows.some(r=>r.editable&&keys.some(k=>r.values[k]!=null&&r.values[k]!==""&&score(r.values[k])==null))){message.textContent="Có điểm không hợp lệ. Hãy nhập số từ 0 đến 10.";resetConfirm();return;}
  const changes=collectChanges();setBusy(true);download.textContent="Đang tạo file…";
  try{
   const blob=changes.length?await patchWorkbook(zipLib,bytes,sheetPick.value,changes):new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),url=URL.createObjectURL(blob),a=document.createElement("a");
   a.href=url;a.download=file.files[0].name.replace(/\.xlsx$/i,"")+"_AI-CLO.xlsx";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);notify?.("Đã xuất BM16; dữ liệu hệ thống giữ nguyên.");
  }catch(e){message.textContent=e.message||String(e);showError?.(e);}
  finally{download.textContent="OK · Tải BM16 xuống";setBusy(false);resetConfirm();}
 };
 $("[data-close]").onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
}
window.AICLO_BM16=Object.freeze({open,inspectSheet,buildPreview,proposedScores,patchWorkbook,version:"12.6.61"});
})();