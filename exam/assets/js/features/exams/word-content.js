// Native Word math is converted structurally, not by flattening m:t runs.
const children=n=>Array.from(n?.children||[]);
const child=(n,k)=>children(n).find(x=>x.localName===k);
const val=n=>n?.getAttribute('m:val')??n?.getAttribute('val')??'';
const mathNS='http://schemas.openxmlformats.org/officeDocument/2006/math';
const escapeTex=s=>String(s).replace(/[\\{}%#$&_]/g,c=>'\\'+c);
const symbols={'−':'-','×':'\\times ','÷':'\\div ','∞':'\\infty ','≤':'\\le ','≥':'\\ge ','≠':'\\ne ','∈':'\\in ','∑':'\\sum ','∫':'\\int ','∏':'\\prod ','√':'\\sqrt{}','→':'\\to ','α':'\\alpha ','β':'\\beta ','γ':'\\gamma ','θ':'\\theta ','π':'\\pi ','λ':'\\lambda ','μ':'\\mu ','σ':'\\sigma ','φ':'\\phi ','Ω':'\\Omega '};
const atom=s=>Array.from(String(s)).map(c=>symbols[c]??escapeTex(c)).join('');
const delimiter=s=>({'{':'\\{','}':'\\}','':' .','|':'|','‖':'\\Vert ','⟨':'\\langle ','⟩':'\\rangle '})[s]??atom(s);
export function ommlToTex(node){
  const warnings=[];
  function walk(n){
    if(!n)return '';
    const k=n.localName,sub=x=>walk(child(n,x)),all=()=>children(n).map(walk).join(''),prop=(p,x,d)=>{const a=child(child(n,p),x);return a?val(a):d;};
    if(k==='t')return atom(n.textContent||'');
    if(k.endsWith('Pr')||['ctrlPr','argPr','rPr'].includes(k))return '';
    switch(k){
      case 'f':{const type=prop('fPr','type','bar');if(type==='noBar')return '\\binom{'+sub('num')+'}{'+sub('den')+'}';if(type!=='bar')warnings.push('Kiểu phân số Word đặc biệt cần đối chiếu.');return '\\frac{'+sub('num')+'}{'+sub('den')+'}';}
      case 'sSup':return '{'+sub('e')+'}^{'+sub('sup')+'}';
      case 'sSub':return '{'+sub('e')+'}_{'+sub('sub')+'}';
      case 'sSubSup':return '{'+sub('e')+'}_{'+sub('sub')+'}^{'+sub('sup')+'}';
      case 'sPre':return '{}_{'+sub('sub')+'}^{'+sub('sup')+'}{'+sub('e')+'}';
      case 'rad':{const d=sub('deg');return '\\sqrt'+(d&&prop('radPr','degHide','0')!=='1'?'['+d+']':'')+'{'+sub('e')+'}';}
      case 'd':return '\\left'+delimiter(prop('dPr','begChr','('))+children(n).filter(x=>x.localName==='e').map(walk).join('\\middle'+delimiter(prop('dPr','sepChr','|')))+'\\right'+delimiter(prop('dPr','endChr',')'));
      case 'nary':{const op=prop('naryPr','chr','∫'),known={'∫':'\\int','∬':'\\iint','∭':'\\iiint','∮':'\\oint','∑':'\\sum','∏':'\\prod','⋃':'\\bigcup','⋂':'\\bigcap'};if(!known[op])warnings.push('Toán tử Word đặc biệt cần đối chiếu.');return (known[op]||atom(op))+'_{'+sub('sub')+'}^{'+sub('sup')+'}{'+sub('e')+'}';}
      case 'm':return '\\begin{matrix}'+children(n).filter(x=>x.localName==='mr').map(r=>children(r).filter(x=>x.localName==='e').map(walk).join('&')).join('\\\\')+'\\end{matrix}';
      case 'eqArr':return '\\begin{gathered}'+children(n).filter(x=>x.localName==='e').map(walk).join('\\\\')+'\\end{gathered}';
      case 'func':return sub('fName')+'\\, '+sub('e');
      case 'limLow':return '\\underset{'+sub('lim')+'}{'+sub('e')+'}';
      case 'limUpp':return '\\overset{'+sub('lim')+'}{'+sub('e')+'}';
      case 'bar':return (prop('barPr','pos','top')==='bot'?'\\underline':'\\overline')+'{'+sub('e')+'}';
      case 'acc':{const op={'̂':'hat','̃':'tilde','⃗':'vec','̇':'dot','̈':'ddot','̌':'check','̆':'breve','̄':'bar'}[prop('accPr','chr','̂')];if(!op)warnings.push('Dấu trên công thức Word cần đối chiếu.');return '\\'+(op||'hat')+'{'+sub('e')+'}';}
      case 'oMath':case 'oMathPara':case 'r':case 'e':case 'num':case 'den':case 'sup':case 'sub':case 'deg':case 'lim':case 'fName':case 'mr':case 'box':return all();
      default:warnings.push('Cấu trúc Equation chưa hỗ trợ: '+k);return all();
    }
  }
  return {tex:walk(node),warnings:[...new Set(warnings)]};
}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const raster={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',bmp:'image/bmp'};
export async function readWordContent(zip,doc){
  const rels=new Map(),media=new Map();
  const rel=zip.file('word/_rels/document.xml.rels');
  if(rel){const xml=new DOMParser().parseFromString(await rel.async('text'),'application/xml');for(const r of xml.getElementsByTagNameNS('*','Relationship')){
    const target=r.getAttribute('Target')||'';
    if(r.getAttribute('TargetMode')==='External'||!/^media\/[^/]+$/i.test(target))continue;
    rels.set(r.getAttribute('Id'),'word/'+target);
  }}
  let total=0;
  for(const [id,path] of rels){
    const mime=raster[path.split('.').pop().toLowerCase()],file=zip.file(path);
    if(!mime||!file)continue;
    const bytes=await file.async('uint8array');
    if(bytes.length>2*1024*1024||total+bytes.length>12*1024*1024)continue;
    total+=bytes.length;const data=await file.async('base64');media.set(id,'data:'+mime+';base64,'+data);
  }
  const tokens=new Map();let serial=0;
  const token=html=>{const key='⟦WORD'+(++serial)+'⟧';tokens.set(key,html);return key;};
  function paragraph(p){
    const warnings=[];
    function image(n){
      const refs=[n,...Array.from(n.getElementsByTagName('*'))].filter(x=>['blip','imagedata'].includes(x.localName));
      for(const r of refs){const id=r.getAttribute('r:embed')||r.getAttribute('r:id')||'';if(media.has(id))return token('<img src="'+media.get(id)+'" alt="Ảnh từ đề Word">');}
      warnings.push('Ảnh hoặc MathType không có bản xem trước raster hỗ trợ (EMF/WMF/OLE). Hãy chèn ảnh gốc hoặc dùng Gemini.');
      return token('<span>[Ảnh/công thức chưa chuyển đổi — cần thay]</span>');
    }
    function walk(n){
      const k=n.localName;
      if(n.namespaceURI===mathNS&&['oMath','oMathPara'].includes(k)){const m=ommlToTex(n);warnings.push(...m.warnings);return token(esc('\\('+m.tex+'\\)'));}
      if(['drawing','pict','object'].includes(k)){if(k==='object')warnings.push('Đối tượng MathType/OLE: đối chiếu ảnh xem trước.');return image(n);}
      if(k==='AlternateContent'){const a=child(n,'Choice')||child(n,'Fallback');return children(a).map(walk).join('');}
      if(k==='t')return n.textContent||'';
      if(k==='tab')return ' ';
      if(k==='br')return '\n';
      if(k.endsWith('Pr'))return '';
      return children(n).map(walk).join('');
    }
    return {text:walk(p).trim(),warnings};
  }
  function table(node){
 const rows=children(node).filter(x=>x.localName==='tr');
 const html='<table class="table"><tbody>'+rows.map(r=>'<tr>'+children(r).filter(x=>x.localName==='tc').map(c=>{const span=Number(val(child(child(c,'tcPr'),'gridSpan')))||1;return '<td colspan="'+Math.min(30,Math.max(1,span))+'">'+children(c).filter(x=>x.localName==='p').map(p=>toHtml(paragraph(p).text)).join('<br>')+'</td>';}).join('')+'</tr>').join('')+'</tbody></table>';
 return token(html);
 }
 const sourceText=s=>String(s).replace(/⟦WORD\d+⟧/g,k=>{const h=tokens.get(k)||'';return h.startsWith('<img')?'[Ảnh nhúng trong đề]':h.replace(/<\/td>/gi,'\t').replace(/<\/tr>/gi,'\n').replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");});
  const sourceImages=s=>[...new Set((String(s).match(/⟦WORD\d+⟧/g)||[]).map(k=>tokens.get(k)?.match(/src="(data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)"/)?.[1]).filter(Boolean))];
  const toHtml=s=>esc(s).replace(/\n/g,'<br>').replace(/⟦WORD\d+⟧/g,k=>tokens.get(k)||k);
  return {paragraph,table,toHtml,sourceText,sourceImages};
}
