// Preserve the uploaded workbook rather than rebuilding a table.
import { normalizeHeader } from './spreadsheet.js';
import { storageService } from './storage.js';
import { supabase } from '../core/supabase.js';
const id=v=>String(v??'').trim().toUpperCase();
const aliases=new Set(['mssv','ma sinh vien','ma sv','sbd','so bao danh']);
const round=v=>Math.round((Number(v)+Number.EPSILON)*10)/10;
const cellText=c=>c.text||String(c.value??'');
let lib;
async function excel(){if(!lib)lib=import('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/+esm');const m=await lib;return m.default||m;}
export async function openWorkbook(file){
  if(!/\.xlsx$/i.test(file.name))throw new Error('Vui lòng lưu file ở định dạng .xlsx trước khi xuất theo mẫu.');
  if(file.size>20*1024*1024)throw new Error('File vượt 20 MB.');
  const E=await excel(),wb=new E.Workbook();await wb.xlsx.load(await file.arrayBuffer());return wb;
}
export function locateTables(wb){
  const tables=[];
  for(const sheet of wb.worksheets){
    for(let r=1;r<=Math.min(100,sheet.rowCount);r++){
      const row=sheet.getRow(r),cols=[];
      row.eachCell((c,n)=>{if(aliases.has(normalizeHeader(cellText(c))))cols.push(n);});
      if(cols.length===1){tables.push({sheet,header:r,idCol:cols[0]});break;}
    }
  }return tables;
}
export function resultMap(rows){
  const map=new Map();
  for(const row of rows){const k=id(row.studentCode);if(!k)continue;
    if(map.has(k))throw new Error('Trùng MSSV trong kết quả: '+k);
    const n=row.score==null||row.score===''?NaN:Number(row.score);
    map.set(k,{...row,grade:row.status==='submitted'&&Number.isFinite(n)&&n>=0&&n<=10?round(n):null});
  }return map;
}
export function planRows(table,rows){
  const map=resultMap(rows),seen=new Set(),plan=[];
  for(let r=table.header+1;r<=table.sheet.rowCount;r++){
    const k=id(cellText(table.sheet.getCell(r,table.idCol)));
    if(!k||!/[0-9]/.test(k))continue;
    if(seen.has(k))throw new Error('MSSV trùng trong file: '+k);
    seen.add(k);const result=map.get(k);plan.push({r,k,result});
  }
  return {plan,missing:rows.filter(x=>!seen.has(id(x.studentCode)))};
}
export async function rosterWorkbook(examId){
  const assets=await storageService.list(examId,'source');
  const asset=assets.find(a=>a.metadata?.purpose==='roster_original'&&/\.xlsx$/i.test(a.original_name));
  if(!asset)return null;
  const {data,error}=await supabase.storage.from(asset.bucket).download(asset.object_path);
  if(error)throw error;
  return new File([data],asset.original_name);
}
export async function saveWorkbook(wb,name){
  const bytes=await wb.xlsx.writeBuffer(),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
export function appendResults(table,rows){
  const {plan,missing}=planRows(table,rows),s=table.sheet;
  const first=s.columnCount+1;
  const clo=[...new Set(rows.flatMap(x=>Object.keys(x.cloScores||{})))].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
  const titles=[...clo,'Điểm GK','Trạng thái kiểm tra','Số câu đúng',...clo.map(c=>'Số câu đúng '+c)];
  titles.forEach((v,i)=>{const c=s.getCell(table.header,first+i);c.value=v;c.font={bold:true};s.getColumn(first+i).width=18;});
  for(const {r,result} of plan){
    if(!result){s.getCell(r,first+clo.length+1).value='MSSV không khớp';continue;}
    if(result.grade!==null){clo.forEach((key,i)=>{const v=result.cloScores?.[key];if(typeof v==='number'&&Number.isFinite(v)){const c=s.getCell(r,first+i);c.value=round(v);c.numFmt='0.0';}});const c=s.getCell(r,first+clo.length);c.value=result.grade;c.numFmt='0.0';}
    if(result.grade!==null){s.getCell(r,first+clo.length+2).value=result.correctCount??null;clo.forEach((key,i)=>{s.getCell(r,first+clo.length+3+i).value=result.cloCorrect?.[key]??null;});}
    s.getCell(r,first+clo.length+1).value=result.status==='submitted'?'Đã nộp':result.status==='absent'||result.status==='expired'?'Vắng / chưa làm':'Chưa nộp';
  }
  return {missing,unmatched:plan.filter(x=>!x.result).map(x=>x.k)};
}
