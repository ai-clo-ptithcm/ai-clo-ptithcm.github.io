/* AI-CLO PTITHCM — shared local roster reader; no uploads to external services. */
(()=>{
'use strict';
const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase().replace(/[^a-z0-9]/g,'');
const clean=v=>String(v??'').trim().replace(/\s+/g,' ');
const key=v=>clean(v).toLowerCase();
const aliases={
 mssv:['mssv','masv','masinhvien','masosinhvien','studentid','studentcode','studentnumber'],
 full_name:['hoten','hovaten','hotensinhvien','fullname','studentname','name'],
 last_name:['holot','hodem','hovatendem','ho','lastname','surname','familyname'],
 first_name:['ten','tensinhvien','firstname','givenname'],
 email:['email','emailptit','emaildangnhap','emailsinhvien','studentemail','mail','thudientu'],
 role:['role','vaitro','quyen']
};
const roleOf=v=>({student:'student',sinhvien:'student',sv:'student',teacher:'teacher',giangvien:'teacher',lecturer:'teacher',admin:'admin'}[normalize(v)]||'');
const emailOK=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
function findHeader(row){
 const h=row.map(normalize), idx={};
 for(const [k,values] of Object.entries(aliases))idx[k]=h.findIndex(v=>values.includes(v));
 return idx.mssv>=0 || (idx.email>=0 && (idx.full_name>=0 || idx.first_name>=0)) ? idx:null;
}
function parseRows(rows,{membership=false}={}){
 let index=-1, cols=null;
 for(let i=0;i<Math.min(rows.length,100);i++){const c=findHeader(rows[i]);if(c){index=i;cols=c;break;}}
 if(!cols){
  const first=rows.findIndex(r=>r.some(v=>clean(v)));
  const sample=rows[first]||[];
  // Headerless PTIT export: STT, MSSV, Họ lót, Tên, ..., Email.
  if(/^\d+$/.test(clean(sample[0]))&&/^[a-z0-9-]{5,30}$/i.test(clean(sample[1]))&&clean(sample[2])&&clean(sample[3])&&sample.length>=9){
   cols={mssv:1,last_name:2,first_name:3,email:8,full_name:-1,role:-1};index=first-1;
  }else if(membership&&first>=0&&rows.slice(first).filter(r=>r.some(v=>clean(v))).every(r=>r.filter(v=>clean(v)).length===1)){
   cols={mssv:0,last_name:-1,first_name:-1,email:-1,full_name:-1,role:-1};index=first-1;
  }else throw Error('Không nhận diện được tiêu đề. Cần cột MSSV/Mã SV, Họ tên hoặc Họ lót + Tên, Email.');
 }
 const result=[],issues=[],seenIds=new Set(),seenEmails=new Set();
 const get=(r,k)=>cols[k]>=0?clean(r[cols[k]]):'';
 for(let i=index+1;i<rows.length;i++){
  const row=rows[i];if(!row.some(v=>clean(v)))continue;
  if(findHeader(row))continue;
  let mssv=get(row,'mssv'),email=get(row,'email').toLowerCase(),full_name=get(row,'full_name')||[get(row,'last_name'),get(row,'first_name')].filter(Boolean).join(' '),rawRole=get(row,'role'),role=rawRole?roleOf(rawRole):'student';
  if(membership&&emailOK(mssv)&&!email){email=mssv;mssv='';}
  if(!mssv&&!email&&!full_name)continue;
  const fail=reason=>issues.push({row:i+1,mssv,email,full_name,reason});
  if(membership?!mssv&&!email:(!full_name||!emailOK(email)||!role||(role==='student'&&!mssv))){fail('Thiếu thông tin bắt buộc hoặc vai trò/email không hợp lệ');continue;}
  if(membership&&email&&!emailOK(email)){fail('Email không hợp lệ');continue;}
  if(mssv&&!/^[a-z0-9._-]{2,40}$/i.test(mssv)){fail('MSSV không hợp lệ');continue;}
  if((mssv&&seenIds.has(key(mssv)))||(email&&seenEmails.has(key(email)))){fail('Trùng MSSV hoặc email trong file');continue;}
  if(mssv)seenIds.add(key(mssv));if(email)seenEmails.add(key(email));
  result.push({full_name,email,role:membership?'student':role,mssv:mssv||null});
 }
 if(!result.length&&!issues.length)throw Error('Không có dòng sinh viên trong file.');
 return {rows:result,issues,headerRow:index+1};
}
async function read(file,options={}){
 if(!file)throw Error('Chưa chọn file.');
 if(file.size>15*1024*1024)throw Error('File vượt 15 MB.');
 if(!/\.(xlsx|xls|csv|tsv)$/i.test(file.name))throw Error('Chỉ hỗ trợ XLSX, XLS, CSV, TSV.');
 const X=await window.AICLO_OFFICE_LIBS.xlsx(),bytes=await file.arrayBuffer();
 let book;
 if(/\.(csv|tsv)$/i.test(file.name)){
  const b=new Uint8Array(bytes),encoding=b[0]===255&&b[1]===254?'utf-16le':b[0]===254&&b[1]===255?'utf-16be':'utf-8';
  const text=new TextDecoder(encoding,{fatal:true}).decode(bytes);
  book=X.read(text,{type:'string',raw:true});
 }else book=X.read(bytes,{type:'array'});
 let best=null;
 for(const name of book.SheetNames){
  try{
   const rows=X.utils.sheet_to_json(book.Sheets[name],{header:1,raw:false,defval:'',blankrows:true});
   const parsed=parseRows(rows,options);
   if(!best||parsed.rows.length>best.rows.length)best={...parsed,sheet:name};
  }catch(e){if(book.SheetNames.length===1)throw e;}
 }
 if(!best)throw Error('Không tìm thấy sheet danh sách phù hợp.');
 return best;
}
function preview(parsed,escape){
 const rows=parsed.rows,issues=parsed.issues;
 return '<p><b>'+rows.length+' dòng hợp lệ · '+issues.length+' dòng cần kiểm tra</b></p><div class="table-wrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>MSSV</th><th>Họ tên</th><th>Email</th><th>Vai trò</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+escape(r.mssv||'')+'</td><td>'+escape(r.full_name)+'</td><td>'+escape(r.email)+'</td><td>'+escape(r.role)+'</td></tr>').join('')+'</tbody></table></div>'+ (issues.length?'<details><summary>Dòng bỏ qua ('+issues.length+')</summary>'+issues.map(x=>'<p>Dòng '+x.row+': '+escape(x.reason)+' — '+escape(x.mssv||x.email||x.full_name)+'</p>').join('')+'</details>':'');
}
window.AICLO_ROSTER=Object.freeze({parseRows,read,preview,key});
})();