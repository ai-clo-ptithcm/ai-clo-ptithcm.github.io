export const MARKER="AI-CLO Scan v1";
export const text=v=>String(v??"").trim();
export function validateColumns(columns,target){
 if(!Array.isArray(columns)||!columns.length||columns.length>252||columns.some(x=>!text(x))||new Set(columns.map(x=>text(x).toLowerCase())).size!==columns.length)throw Error("Tên cột trống, trùng hoặc vượt giới hạn 252 cột.");
 if(target==="clo"&&(columns.length<3||columns[0]!=="SBD"||columns[1]!=="Mã đề"||columns.slice(2).some((x,i)=>x!==String(i+1))))throw Error("CLO cần SBD, Mã đề và số câu liên tục 1, 2, …");
 return columns;
}
export function validateRow(row,columns,target){
 if(!Array.isArray(row)||row.length!==columns.length||row.some(v=>text(v).includes("?")))return "Còn ô không rõ (?) hoặc thiếu cột.";
 if(target==="clo"){
  if(!/^\d{1,12}$/.test(text(row[0]))||Number(row[0])===0)return "SBD phải là số nguyên dương (tối đa 12 chữ số).";
  if(!/^[A-Za-z0-9_-]{1,20}$/.test(text(row[1])))return "Mã đề không hợp lệ.";
  if(row.slice(2).some(v=>!/^([ABCD]{0,4})$/.test(text(v).toUpperCase())||new Set(text(v).toUpperCase()).size!==text(v).length))return "Đáp án chỉ nhận A–D, tổ hợp không lặp hoặc bỏ trống.";
 }else if(!row.some(v=>text(v)))return "Dòng hoàn toàn trống: xóa dòng hoặc xác nhận trang trống.";
 return "";
}
export function prepareResult(raw,columns,target){
 if(!raw||!Array.isArray(raw.rows)||raw.rows.length>500||typeof raw.note!=="string")throw Error("AI trả sai cấu trúc.");
 return {note:raw.note,rows:raw.rows.map(row=>{
  if(!Array.isArray(row)||row.length!==columns.length||row.some(x=>typeof x!=="string"))throw Error("AI trả sai số cột; cần nhận diện lại hoặc nhập tay.");
  return {cells:row.map((x,i)=>target==="clo"&&i>=2?text(x).toUpperCase():text(x)),confirmed:false};
 })};
}
export function exportRows(pages,columns,target,expected){
 validateColumns(columns,target);
 if(!pages.length||pages.some(p=>!p.confirmed||p.rows.some(r=>!r.confirmed)))throw Error("Còn trang hoặc dòng chưa xác nhận.");
 const rows=pages.flatMap(p=>p.rows.map(r=>r.cells.map(text)));
 if(!rows.length)throw Error("Không có dữ liệu.");
 if(expected!==null&&rows.length!==expected)throw Error("Số dòng khác số phiếu dự kiến: "+rows.length+"/"+expected+".");
 const seen=new Set();
 for(const row of rows){const err=validateRow(row,columns,target);if(err)throw Error(err);
  if(target==="clo"){const id=String(Number(row[0]));if(seen.has(id))throw Error("Trùng SBD "+row[0]);seen.add(id);}
 }
 return target==="clo"?[[MARKER],["STT",...columns.slice(0,2),...columns.slice(2).map(Number)],...rows.map((r,i)=>[i+1,...r.slice(0,2),...r.slice(2).map(a=>a.toUpperCase())])]:[columns,...rows];
}
