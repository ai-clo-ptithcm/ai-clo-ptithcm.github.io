import { openModal,closeModal,escapeHtml,toast,errorMessage,setBusy,confirmDialog } from '../core/ui.js';
import { openWorkbook,locateTables,planRows,appendResults,rosterWorkbook,saveWorkbook,validateExportRows,makeCountSheet } from '../services/workbook-results.js';
import { normalizeHeader } from '../services/spreadsheet.js';
export async function showWorkbookExport(exam,rows,bm16=false){
  validateExportRows(rows);
  const original=bm16?null:await rosterWorkbook(exam.id).catch(()=>null);
  openModal({title:bm16?'Hỗ trợ xuất BM16':'Xuất Excel theo danh sách gốc',wide:true,body:`<div class="stack"><p>${bm16?'Tải BM16, chọn đúng sheet và cột điểm giữa kỳ.':'Dùng file đã nhập hoặc tải lại danh sách .xlsx.'} Chỉ ghi điểm đã nộp. Với BM16, điểm GK 0 có thể ghi Không đủ ĐK dự thi vào cột ghi chú riêng.</p><div class="field"><label>File Excel (.xlsx)</label><input class="input" type="file" accept=".xlsx" data-file></div><p data-filename class="muted"></p><div class="field"><label>Sheet danh sách</label><select class="select" data-sheet></select></div>${bm16?'<div class="field"><label>Cột điểm giữa kỳ (chọn chính xác)</label><select class="select" data-col></select></div><div class="field"><label>Cột ghi chú / điều kiện dự thi (tùy chọn)</label><select class="select" data-note></select></div>':''}<div data-preview></div></div>`,footer:'<button class="btn btn-secondary" data-close>Đóng</button><button class="btn btn-primary" data-save disabled>Tải Excel</button>',onMount(modal){
    let wb,tables=[],file,plan=[],table,col;
    const find=s=>modal.querySelector(s),save=find('[data-save]'),preview=find('[data-preview]'),sheet=find('[data-sheet]'),column=find('[data-col]'),note=find('[data-note]');
    find('[data-close]').onclick=closeModal;
    function refresh(){
      save.disabled=true;table=tables[Number(sheet.value)];if(!table)return;
      try{
        const p=planRows(table,rows);plan=p.plan;
        if(bm16){col=Number(column.value);if(!col||col===table.idCol)return;}
        const unmatched=plan.filter(x=>!x.result),matched=plan.filter(x=>x.result?.grade!=null);
        preview.innerHTML=`<p>Điểm sẽ ghi: <strong>${matched.length}</strong> · MSSV không khớp: ${unmatched.length} · Không có trong mẫu: ${p.missing.length}</p><div class="table-wrap" style="max-height:45vh;overflow:auto"><table class="table"><thead><tr><th>MSSV</th><th>Họ tên (kết quả)</th>${bm16?'<th>Điểm cũ</th>':''}<th>Điểm mới</th><th>Trạng thái</th></tr></thead><tbody>${plan.map(x=>`<tr><td>${escapeHtml(x.k)}</td><td>${escapeHtml(x.result?.fullName||x.fullName||'—')}</td>${bm16?`<td>${escapeHtml(table.sheet.getCell(x.r,col).text)}</td>`:''}<td>${x.result?.grade==null?'—':x.result.grade.toFixed(1)}</td><td>${!x.result?'Không khớp':x.result.grade==null?'Chưa có điểm':bm16&&x.result.grade===0?'Không đủ ĐK dự thi':'Khớp'}</td></tr>`).join('')}</tbody></table></div>`;
        save.disabled=!plan.length;
      }catch(e){preview.textContent=errorMessage(e);}
    }
    function changeSheet(){
      table=tables[Number(sheet.value)];if(!table)return;
      if(column){const opts=[];for(let c=1;c<=table.sheet.columnCount;c++){if(c===table.idCol)continue;const cell=table.sheet.getCell(table.header,c),below=table.sheet.getCell(table.header+1,c);opts.push(`<option value="${c}">${escapeHtml(cell.address.replace(/\d/g,''))} — ${escapeHtml(cell.text||below.text||'(trống)')}</option>`);}column.innerHTML='<option value="">Chọn cột điểm GK</option>'+opts.join('');if(note)note.innerHTML='<option value="">Không ghi cột ghi chú</option>'+opts.join('');}
      refresh();
    }
    async function load(f){save.disabled=true;preview.textContent='Đang đọc file…';try{file=f;wb=await openWorkbook(f);tables=locateTables(wb);if(!tables.length)throw new Error('Không tìm thấy tiêu đề MSSV trong 100 dòng đầu.');find('[data-filename]').textContent=f.name;sheet.innerHTML=tables.map((t,i)=>`<option value="${i}">${escapeHtml(t.sheet.name)} — dòng ${t.header}</option>`).join('');changeSheet();}catch(e){preview.textContent=errorMessage(e);}}
    sheet.onchange=changeSheet;if(column)column.onchange=refresh;if(note)note.onchange=refresh;
    find('[data-file]').onchange=e=>{if(e.target.files[0])load(e.target.files[0]);};
    save.onclick=async()=>{setBusy(save,true);try{
      if(bm16){
        const targets=plan.filter(x=>x.result?.grade!=null);const noteCol=Number(note?.value||0);if(noteCol&&(noteCol===col||noteCol===table.idCol))throw Error('Cột ghi chú phải khác cột MSSV và cột điểm.');
        if(targets.some(x=>[col,...(noteCol&&x.result.grade===0?[noteCol]:[])].some(c=>{const cell=table.sheet.getCell(x.r,c);return cell.isMerged||['formula','sharedFormula'].some(k=>cell.value&&typeof cell.value==='object'&&k in cell.value);})))throw new Error('Cột đích có ô gộp hoặc công thức. Hãy chọn cột điểm nhập tay.');
        if(!await confirmDialog({title:'Xác nhận cột điểm',message:'Ghi '+targets.length+' điểm vào cột '+table.sheet.getCell(table.header,col).address+' của sheet '+table.sheet.name+'?',confirmText:'Xuất BM16'}))return;
        for(const x of targets){const cell=table.sheet.getCell(x.r,col);cell.value=x.result.grade;cell.numFmt='0.0';if(noteCol&&x.result.grade===0)table.sheet.getCell(x.r,noteCol).value='Không đủ ĐK dự thi';}
      }else {appendResults(table,rows);makeCountSheet(wb,table,rows);}
      await saveWorkbook(wb,file.name.replace(/\.xlsx$/i,'')+(bm16?'_BM16_Da_dien_diem':'_Ket_qua')+'.xlsx');closeModal();
    }catch(e){toast(errorMessage(e),'error');}finally{setBusy(save,false);}};
    if(original)load(original);
  }});
}
