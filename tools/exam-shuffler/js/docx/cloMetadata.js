/* Parse matched CLO tags, keeping an exact rational point value as strings. */
function gcd(a,b){while(b){const t=a%b;a=b;b=t;}return a;}
function rational(n,d){
 if(d<=0n||n<0n)return null;
 const g=gcd(n,d)||1n;return {numerator:String(n/g),denominator:String(d/g)};
}
export function parsePoints(raw){
 const s=String(raw??"").trim().replace(/,/g,".");
 if(s.length>40)return null;
 let m=s.match(/^(\d+)\s*\/\s*(\d+)$/);
 if(m)return rational(BigInt(m[1]),BigInt(m[2]));
 m=s.match(/^(\d+)(?:\.(\d+))?$/);
 if(!m)return null;
 const frac=m[2]||"";return rational(BigInt(m[1]+frac),10n**BigInt(frac.length));
}
export function parseCloMetadata(text){
 const source=String(text||"");
 const records=[],warnings=[];
 const bracket=/\(([^()[\]]*)\)|\[([^()[\]]*)\]/g;
 let m;
 const read=(body,raw)=>{
  const t=body.trim();
  const id=t.match(/^CLO\s*[-:]?\s*(\d+)\b/i);
  if(!id)return;
  const clo=String(Number(id[1]));
  if(!Number.isSafeInteger(Number(id[1]))||Number(clo)<1){warnings.push("CLO không hợp lệ: "+raw);return;}
  let rest=t.slice(id[0].length).trim();
  let points=null;
  if(rest){
   rest=rest.replace(/^[:;,–—-]\s*/,"");
   if(/CLO\s*[-:]?\s*\d+/i.test(rest)){warnings.push("Nhiều CLO trong một câu: "+raw);return;}
   const weight=rest.match(/^(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)\s*(điểm|đ|points?|%)?$/i);
   if(!weight){warnings.push("Không hiểu trọng số: "+raw);}
   else if(weight[2]==="%"){warnings.push("Trọng số phần trăm cần xác nhận: "+raw);}
   else {points=parsePoints(weight[1]);if(!points)warnings.push("Điểm không hợp lệ: "+raw);}
  }
  records.push({clo,points,raw});
 };
 while((m=bracket.exec(source)))read(m[1]??m[2],m[0]);
 // Bare tags only on question stem, not inside malformed brackets.
 if(!records.length&&!warnings.length&&!/[\[(]\s*CLO|CLO\s*\d+\s*[\])]/i.test(source)){
  const plain=source.match(/(?:^|\s)CLO\s*[-:]?\s*(\d+)\b(?=\s|$|[.,;:])/i);
  if(plain)read("CLO"+plain[1],plain[0].trim());
 }
 const remaining=source.replace(bracket,"");
 if(/[\[(]\s*CLO|CLO\s*[-:]?\s*\d+\s*[\])]/i.test(remaining))warnings.push("Ngoặc CLO không khớp.");
 const ids=[...new Set(records.map(r=>r.clo))];
 const values=[...new Set(records.filter(r=>r.points).map(r=>r.points.numerator+"/"+r.points.denominator))];
 if(ids.length>1)warnings.push("Nhiều CLO khác nhau; cần xác nhận một CLO.");
 if(values.length>1)warnings.push("Trọng số điểm mâu thuẫn.");
 return {clo:ids.length===1?ids[0]:"",points:values.length===1?records.find(r=>r.points).points:null,warnings:[...new Set(warnings)],tags:records.map(r=>r.raw)};
}
export function sumPoints(values){
 let n=0n,d=1n;
 for(const p of values){if(!p)return null;const a=BigInt(p.numerator),b=BigInt(p.denominator);n=n*b+a*d;d*=b;const g=gcd(n,d)||1n;n/=g;d/=g;}
 return rational(n,d);
}
export function pointText(p){return p?(p.denominator==="1"?p.numerator:p.numerator+"/"+p.denominator):"";}
export function pointNumber(p){return p?Number(p.numerator)/Number(p.denominator):null;}
