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
      if(cols.length===1){const nameCols={};row.eachCell((c,n)=>{const h=normalizeHeader(cellText(c));if(['ho ten','ho va ten','full name'].includes(h))nameCols.full=n;else if(['ho lot','ho dem','ho','ho va ten dem'].includes(h))nameCols.family=n;else if(['ten','given name'].includes(h))nameCols.given=n;});tables.push({sheet,header:r,idCol:cols[0],nameCols});break;}
    }
  }return tables;
}
export function resultMap(rows){
  const map=new Map();
  for(const row of rows){const k=id(row.studentCode);if(!k)continue;
    if(map.has(k))throw new Error('Trùng MSSV trong kết quả: '+k);
    const n=row.score==null||row.score===''?NaN:Number(row.score);
    if(row.status==='submitted'&&(!Number.isFinite(n)||n<0||n>10))throw new Error('Điểm chưa hợp lệ cho MSSV '+k+'. Cần đồng bộ backend trước khi xuất.');
    map.set(k,{...row,grade:row.status==='submitted'&&Number.isFinite(n)&&n>=0&&n<=10?round(n):null});
  }return map;
}
export function planRows(table,rows){
  const map=resultMap(rows),seen=new Set(),plan=[];
  for(let r=table.header+1;r<=table.sheet.rowCount;r++){
    const k=id(cellText(table.sheet.getCell(r,table.idCol)));
    if(!k||(!map.has(k)&&!/[0-9]/.test(k)))continue;
    if(seen.has(k))throw new Error('MSSV trùng trong file: '+k);
    seen.add(k);const result=map.get(k),nc=table.nameCols||{},v=c=>c?cellText(table.sheet.getCell(r,c)):'',fullName=v(nc.full)||[v(nc.family),v(nc.given)].filter(Boolean).join(' ');plan.push({r,k,result,fullName});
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
  const clo=[...new Set(rows.flatMap(x=>Object.keys(x.cloMax||{}).concat(Object.keys(x.cloScores||{}))))].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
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

export function validateExportRows(rows){
 for(const r of rows){if(r.status!=='submitted')continue;
   if(!r.cloScores||!Object.keys(r.cloScores).length||!r.cloCorrect||!Object.keys(r.cloCorrect).length||r.score==null||r.score==='')throw Error('Backend chưa trả đủ kết quả CLO/số câu đúng. Không xuất file điểm thiếu dữ liệu; hãy đồng bộ exam-results.');
   const total=Number(r.score),sum=Object.values(r.cloScores).reduce((a,b)=>a+Number(b),0),count=Object.values(r.cloCorrect).reduce((a,b)=>a+Number(b),0);
   if(!Number.isFinite(total)||total<0||total>10||!Number.isFinite(sum)||Math.abs(sum-total)>0.0001||!Number.isInteger(count)||count!==Number(r.correctCount))throw Error('Điểm CLO và tổng điểm không khớp ở MSSV '+r.studentCode+'. Cần kiểm tra dữ liệu trước khi xuất.');
 }
}
export function makeCountSheet(wb,table,rows){
 const used=new Set(wb.worksheets.map(s=>s.name));let name='So cau dung',i=2;while(used.has(name))name='So cau dung '+i++;
 const sheet=wb.addWorksheet(name),{plan,missing}=planRows(table,rows),keys=[...new Set(rows.flatMap(r=>Object.keys(r.cloMax||{}).concat(Object.keys(r.cloCorrect||{}))))].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
 sheet.addRow(['STT','MSSV','Họ tên','Lớp',...keys,'Tổng đúng','Đã trả lời','Trạng thái']);
 sheet.getRow(1).font={bold:true};
 for(const [n,x] of plan.entries()){const r=x.result,submitted=r?.grade!=null;sheet.addRow([n+1,x.k,r?.fullName||x.fullName||'',r?.className||'',...keys.map(k=>submitted?r.cloCorrect?.[k]??0:null),submitted?r.correctCount:null,submitted?r.answeredCount:null,!r?'MSSV không khớp':r.status==='submitted'?'Đã nộp':r.status==='absent'||r.status==='expired'?'Vắng / chưa làm':'Chưa nộp']);}
 sheet.columns.forEach((c,i)=>{c.width=i===2?28:i===1?18:15;});sheet.views=[{state:'frozen',ySplit:1}];return {missing};
}
