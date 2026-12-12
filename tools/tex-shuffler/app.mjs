import {parseTex,buildTex,diagnostics} from "../exam-review/core.mjs";
const $=id=>document.getElementById(id),say=s=>$("status").textContent=s;
let parsed=null,answers={},working=false,epoch=0;
const sample=String.raw`\documentclass{article}
% Dùng template có định nghĩa ex, choice, True, loigiai của giảng viên.
\newcommand{\ExamCode}{101}
\begin{document}
Mã đề: \ExamCode
\begin{ex}% CLO1
Tính $1+1$.
\choice{$1$}{\True $2$}{$3$}{$4$}
\loigiai{$1+1=2$.}
\end{ex}
\begin{ex}% CLO2
Tính $\frac{1}{2}+\frac{1}{2}$.
\choice{\True $1$}{$2$}{$3$}{$4$}
\end{ex}
\end{document}`;
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function guard(fn){return async()=>{try{await fn();}catch(e){say(e.message||String(e));}};}
function reset(){epoch++;parsed=null;answers={};$("review").hidden=$("out").hidden=true;$("confirm").checked=false;}
$("file").onchange=reset;$("count").oninput=reset;
$("sample").onclick=()=>download(new Blob([sample],{type:"text/plain;charset=utf-8"}),"Mau_cau_hoi.tex");
$("analyze").onclick=guard(async()=>{if(working)return;reset();const seq=epoch,file=$("file").files[0],n=Number($("count").value);if(!file||! /\.tex$/i.test(file.name)||file.size>1000000)throw Error("Chọn file TeX dưới 1 MB.");if(!Number.isInteger(n)||n<1||n>500)throw Error("Nhập số câu 1–500.");const p=parseTex(await file.text(),n);if(seq!==epoch)return;parsed=p;const root=$("preview");root.replaceChildren();const items=diagnostics(p.blocks);for(const q of items){const div=document.createElement("div");div.className="tex-row";const title=document.createElement("strong");title.textContent="Câu "+q.sourceIndex+" · "+(q.clo?"CLO"+q.clo:"Chưa có CLO");const pre=document.createElement("pre");pre.textContent=q.stemText+"\n"+q.choices.map(c=>c.label+". "+c.text).join("\n");const warnings=document.createElement("p");warnings.textContent=q.warnings.join(" | ")||"Không thấy lỗi cấu trúc.";const label=document.createElement("label");label.textContent="Đáp án xác nhận ";const sel=document.createElement("select");for(const k of ["","A","B","C","D"])sel.add(new Option(k||"Chưa xác định",k));answers[q.sourceIndex]=q.correct;sel.value=q.correct;sel.onchange=()=>{answers[q.sourceIndex]=sel.value;$("confirm").checked=false;};label.append(sel);div.append(title,pre,warnings,label);root.append(div);}
$("review").hidden=$("out").hidden=false;$("summary").textContent=items.length+" câu; "+items.filter(q=>q.warnings.length).length+" câu có cảnh báo.";if(p.gaps.some(g=>g.trim())){$("qshuffle").checked=false;say("Có nội dung giữa các câu. Tự tắt trộn câu để bảo toàn nhóm/chương; có thể trộn phương án.");}else say("Đã đọc "+items.length+" câu. Hãy xác nhận đáp án và CLO.");});
for(const id of ["codes","qshuffle","ashuffle"])$(id).oninput=()=>{$("confirm").checked=false;};
$("export").onclick=guard(async()=>{if(working||!parsed)return;if(!$("confirm").checked)throw Error("Cần xác nhận đã đối chiếu đề.");const p=parsed,seq=epoch,codes=$("codes").value.split(",").map(c=>c.trim()).filter(Boolean);if(!codes.length||codes.length>20||new Set(codes).size!==codes.length||codes.some(c=>! /^\d{3}$/.test(c)))throw Error("Mã đề phải có 3 chữ số, không trùng, tối đa 20.");const a={...answers};if(p.blocks.some(q=>! /^[A-D]$/.test(a[q.sourceIndex]||"")))throw Error("Còn câu chưa xác nhận đáp án.");const qshuffle=$("qshuffle").checked,ashuffle=$("ashuffle").checked;working=true;$("export").disabled=$("analyze").disabled=true;try{const zip=new JSZip(),w=XLSX.utils.book_new(),rows=[],matrix=[["Mã đề","CLO","Số câu"]],byCode=new Map();let comments=0;for(const code of codes){const b=buildTex(p,code,a,qshuffle,ashuffle);const check=parseTex(b.tex,p.blocks.length);if(check.blocks.some((q,i)=>q.correct!==b.rows[i].correct||q.clo!==b.rows[i].clo))throw Error("Không khớp ánh xạ đáp án/CLO của mã "+code);zip.file("De_"+code+"_GV.tex",b.tex);if(!b.visibleCode)comments++;byCode.set(code,b.rows);const counts=new Map();for(const r of b.rows){const clo=r.clo?"CLO"+r.clo:"Chưa có CLO";rows.push([code,r.number,r.source,r.correct,clo]);counts.set(clo,(counts.get(clo)||0)+1);}for(const [clo,n] of counts)matrix.push([code,clo,n]);}
const add=(name,data)=>XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(data),name);add("Dap_an",[["Câu",...codes.flatMap(c=>[c,"CLO "+c])],...p.blocks.map((_,i)=>[i+1,...codes.flatMap(c=>{const r=byCode.get(c)[i];return [r.correct,r.clo?"CLO"+r.clo:""];})])]);add("Anh_xa",[["Mã đề","Câu mới","Câu gốc","Đáp án","CLO"],...rows]);add("Ma_tran_CLO",matrix);zip.file("Dap_an_CLO.xlsx",XLSX.write(w,{bookType:"xlsx",type:"array"}));zip.file("README.txt","Bản GV có đáp án và lời giải; KHÔNG phát cho sinh viên.\nKiểm tra biên dịch, mã đề hiển thị, lời giải tham chiếu nhãn phương án, macro, các file phụ thuộc. "+comments+" mã chỉ ghi chú mã đề trong nguồn.\nBM06/BM08 chưa hỗ trợ.");const blob=await zip.generateAsync({type:"blob"});if(seq!==epoch)throw Error("Đề đã thay đổi trong lúc xuất.");download(blob,"Bo_de_TeX.zip");say("Đã xuất "+codes.length+" mã đề GV và Excel. "+(comments?"Có "+comments+" mã cần bổ sung hiển thị mã đề khi biên dịch.":"Đã cập nhật macro mã đề; cần kiểm tra bản in."));}finally{working=false;$("export").disabled=$("analyze").disabled=false;}});
