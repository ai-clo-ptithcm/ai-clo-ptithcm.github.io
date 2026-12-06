import { CONFIG } from '../config.js';
import { supabase } from '../core/supabase.js';

function safeName(name='file'){
  return name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/-+/g,'-').slice(-120)||'file';
}
const SOURCE_MIME={tex:'text/plain',txt:'text/plain',csv:'text/csv',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pdf:'application/pdf',zip:'application/zip'};
export function uploadMime(file,kind){
 const ext=String(file?.name||'').split('.').pop().toLowerCase();
 return (kind==='source'&&SOURCE_MIME[ext])||file.type||'application/octet-stream';
}
function safeId(value=''){return String(value||'').replace(/[^a-fA-F0-9-]/g,'');}
async function scopedMetadata(examId,metadata={}){
  const out={...(metadata||{})};if(out.session_id)return out;
  try{
    const user=(await supabase.auth.getUser()).data.user;if(!user)return out;
    const {data}=await supabase.from('exam_members').select('permissions').eq('exam_id',examId).eq('user_id',user.id).maybeSingle();
    const ids=[...new Set((data?.permissions||[]).filter(x=>String(x).startsWith('manage_assets@')).map(x=>String(x).split('@')[1]).filter(Boolean))];
    if(ids.length===1)out.session_id=ids[0];
  }catch{}
  return out;
}

class StorageAdapter{
  async upload({examId,file,kind='other',metadata={}}){
    if(!examId||!file) throw new Error('Thiếu examId hoặc file.');
    const effectiveMetadata=await scopedMetadata(examId,metadata),sessionId=safeId(effectiveMetadata?.session_id||'');
    const base=sessionId?`exams/${examId}/sessions/${sessionId}/${kind}`:`exams/${examId}/${kind}`;
    const objectPath=`${base}/${crypto.randomUUID()}-${safeName(file.name)}`;
    const mime=uploadMime(file,kind);
    // Storage SDK uses multipart for File/Blob; set the MIME on the actual payload as well.
    const payload=file.type===mime?file:new Blob([file],{type:mime});
    const {error:uploadError}=await supabase.storage.from(CONFIG.storageBucket).upload(objectPath,payload,{cacheControl:'3600',upsert:false,contentType:mime});
    if(uploadError) throw uploadError;
    const user=(await supabase.auth.getUser()).data.user;
    const {data,error}=await supabase.from('exam_assets').insert({exam_id:examId,provider:'supabase',bucket:CONFIG.storageBucket,object_path:objectPath,kind,mime_type:mime,size_bytes:file.size,original_name:file.name,metadata:effectiveMetadata,created_by:user?.id}).select().single();
    if(error){await supabase.storage.from(CONFIG.storageBucket).remove([objectPath]);throw error;}
    return data;
  }
  async list(examId,kind=null){
    let query=supabase.from('exam_assets').select('*').eq('exam_id',examId).is('deleted_at',null).order('created_at',{ascending:false});
    if(kind) query=query.eq('kind',kind);
    const {data,error}=await query;if(error)throw error;return data||[];
  }
  async signedUrl(asset,expiresIn=300){
    const row=typeof asset==='string'?(await supabase.from('exam_assets').select('*').eq('id',asset).single()).data:asset;
    if(!row) throw new Error('Không tìm thấy tài nguyên.');
    if(row.provider!=='supabase') throw new Error(`Storage provider ${row.provider} chưa được cấu hình.`);
    const {data,error}=await supabase.storage.from(row.bucket).createSignedUrl(row.object_path,Math.max(30,Math.min(3600,expiresIn)));
    if(error) throw error;return data.signedUrl;
  }
  async remove(assetId){
    const {data:row,error}=await supabase.from('exam_assets').select('*').eq('id',assetId).single();
    if(error) throw error;
    if(row.provider==='supabase'){
      const {error:storageError}=await supabase.storage.from(row.bucket).remove([row.object_path]);
      if(storageError) throw storageError;
    }
    const {error:dbError}=await supabase.from('exam_assets').update({deleted_at:new Date().toISOString()}).eq('id',assetId);
    if(dbError) throw dbError;
  }
}

export const storageService=new StorageAdapter();
