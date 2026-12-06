let XLSXPromise;
async function XLSX(){
 if(globalThis.XLSX?.read)return globalThis.XLSX;
 if(!XLSXPromise)XLSXPromise=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';script.async=true;
   script.onload=()=>globalThis.XLSX?.read?resolve(globalThis.XLSX):reject(Error('Thư viện Excel không hợp lệ.'));
   script.onerror=()=>{script.remove();reject(Error('Không tải được thư viện Excel. Kiểm tra kết nối mạng rồi thử lại.'));};
   document.head.appendChild(script);
 }).catch(async()=>{const m=await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');return m.read?m:m.default;}).catch(e=>{XLSXPromise=null;throw e;});
 return XLSXPromise;
}

export async function readFirstSheet(file){const xlsx=await XLSX();const buffer=await file.arrayBuffer();const wb=xlsx.read(buffer,{type:'array',cellDates:true});const ws=wb.Sheets[wb.SheetNames[0]];return xlsx.utils.sheet_to_json(ws,{defval:'',raw:false});}

export async function downloadXlsx(rows,fileName='export.xlsx',sheetName='Data'){
  const xlsx=await XLSX();const wb=xlsx.utils.book_new();const ws=xlsx.utils.json_to_sheet(rows);xlsx.utils.book_append_sheet(wb,ws,sheetName.slice(0,31));xlsx.writeFile(wb,fileName,{compression:true});
}

export function normalizeHeader(k=''){return String(k).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim();}
export function pick(row,names){const wanted=new Set(names.map(normalizeHeader));for(const [k,v] of Object.entries(row)){if(wanted.has(normalizeHeader(k)))return v;}return '';}

export async function exportAccessCodes(codes,sessionMap,roomMap,fileName='ma-thi.xlsx'){
  const rows=codes.map((x,i)=>({STT:i+1,MSSV:x.studentCode,'Họ tên':x.fullName,'Lớp':x.className||'','Ca thi':sessionMap.get(x.sessionId)||'','Phòng':roomMap.get(x.roomId)||'','Mã thi':x.accessCode}));
  return downloadXlsx(rows,fileName,'Ma thi');
}

export function printAccessCodes(codes,sessionMap,roomMap,title='Danh sách mã thi'){
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
  const w=window.open('','_blank','noopener,noreferrer');if(!w)throw new Error('Trình duyệt đang chặn cửa sổ in.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #bbb;padding:5px;text-align:left}th{background:#eee}@media print{body{margin:8mm}}</style></head><body><h1>${esc(title)}</h1><table><thead><tr><th>STT</th><th>MSSV</th><th>Họ tên</th><th>Lớp</th><th>Ca</th><th>Phòng</th><th>Mã thi</th></tr></thead><tbody>${codes.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.studentCode)}</td><td>${esc(x.fullName)}</td><td>${esc(x.className||'')}</td><td>${esc(sessionMap.get(x.sessionId)||'')}</td><td>${esc(roomMap.get(x.roomId)||'')}</td><td><strong>${esc(x.accessCode)}</strong></td></tr>`).join('')}</tbody></table><script>onload=()=>setTimeout(()=>print(),200)<\/script></body></html>`);w.document.close();
}

// Read physical row numbers, not the first nonempty row. Preserve leading zeroes via raw:false.
export function rosterRowsFromGrid(rows,kind='student',firstRow=1){
 const aliases=kind==='teacher'?['email','email đăng nhập','e-mail','thư điện tử']:['mssv','mã sinh viên','mã sv','sbd','số báo danh'];
 const keys=new Set(aliases.map(normalizeHeader));
 const names=new Set(['họ tên','họ và tên','full name','họ lót','họ đệm','họ','tên'].map(normalizeHeader));
 for(let i=0;i<Math.min(100,rows.length);i++){
   const headers=(rows[i]||[]).map(v=>String(v??'').trim());
   if(!headers.some(v=>keys.has(normalizeHeader(v)))||!headers.some(v=>names.has(normalizeHeader(v))))continue;
   const data=rows.slice(i+1).map((r,j)=>Object.assign(Object.fromEntries(headers.map((h,c)=>[h,r?.[c]??'']).filter(([h])=>h)),{__row:firstRow+i+j+1}));
   return {headerRow:firstRow+i,rows:data};
 }
 return null;
}
export async function readRosterSheet(file,kind='student'){
 if(!file)throw Error('Chưa chọn file Excel/CSV.');
 const x=await XLSX(),wb=x.read(await file.arrayBuffer(),{type:'array',cellDates:true});
 for(const name of wb.SheetNames){
  const ws=wb.Sheets[name];if(!ws?.['!ref'])continue;
  const firstRow=x.utils.decode_range(ws['!ref']).s.r+1;
  const rows=x.utils.sheet_to_json(ws,{header:1,defval:'',raw:false,blankrows:true});
  const found=rosterRowsFromGrid(rows,kind,firstRow);
  if(found){found.rows.headerRow=found.headerRow;found.rows.sheetName=name;return found.rows;}
 }
 throw new Error('Không tìm thấy tiêu đề '+(kind==='teacher'?'Email':'MSSV')+' và Họ tên trong 100 dòng đầu. Kiểm tra tên cột.');
}
