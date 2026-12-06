import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const src=read('assets/js/features/exams/importer.js').replace(/^import .*$/gm,'').replace(/export (async function|function)/g,'$1');
const parse=new Function(src+';return parseTexQuestions;')();
const cases=[
  [
    "ex",
    "\\begin{ex}[CLO2] Tính $\\frac{1}{2}$. \\choice{$1$}{\\True $\\frac{1}{2}$}{$0$}{$2$}\\end{ex}",
    1,
    "B"
  ],
  [
    "plain",
    "Câu 1. (CLO1) Tính 2+2.\nA. 1\nB. 2\nC. 3\nD. 4\nĐáp án: D",
    1,
    "D"
  ],
  [
    "enumerate",
    "\\begin{enumerate}\\item Tính $2+2$.\\begin{enumerate}\\item 1\\item 2\\item 3\\item 4\\end{enumerate}\\end{enumerate}",
    1,
    ""
  ],
  [
    "exam",
    "\\begin{questions}\\question Tính $2+2$.\\begin{choices}\\choice 1\\choice 2\\choice 3\\CorrectChoice 4\\end{choices}\\end{questions}",
    1,
    "D"
  ],
  [
    "mixed",
    "\\begin{ex} X \\choice{1}{2}{3}{\\True 4}\\end{ex}\nCâu 2. Y\nA. 1\nB. 2\nC. 3\nD. 4",
    2,
    "D"
  ],
  [
    "optional",
    "\\begin{ex} X \\choice[2]{1}{2}{3}{\\True 4}\\end{ex}",
    1,
    "D"
  ],
  [
    "two true",
    "\\begin{ex} X \\choice{\\True 1}{2}{3}{\\True 4}\\end{ex}",
    1,
    ""
  ],
  [
    "extra",
    "\\begin{ex} X \\choice{1}{2}{3}{\\True 4}{5}\\end{ex}",
    1,
    "D"
  ]
];
for(const [name,source,count,correct] of cases){const r=parse(source);assert.equal(r.length,count,name);assert.equal(r[0].correct,correct,name);assert.ok(r[0].choices.every(c=>c.text),name);if(name==='extra')assert.ok(r[0].reviewWarnings.some(x=>x.includes('ngoài A–D')));}
const grade=new Function(read('supabase/functions/_shared/grading.ts').replace('export function','function')+';return gradeAttempt;')();
const items=[];for(const [clo,n,k] of [['CLO1',9,6],['CLO2',15,12],['CLO3',6,3]])for(let i=0;i<n;i++)items.push({points:1,clo,correctKey:'A',selected:i<k?'A':'B'});
const result=grade(items);assert.equal(result.score,7);assert.deepEqual(result.cloScores,{CLO1:2,CLO2:4,CLO3:1});assert.equal(result.correctCount,21);
assert.equal(grade([{points:3,clo:'CLO1',selected:'A',correctKey:'A'},{points:7,clo:'CLO2',selected:'B',correctKey:'A'}]).score,3);
assert.equal(grade([{points:1,selected:null,correctKey:'A'}]).score,0);
console.log('PASS: 8 TeX fixtures and 3 grading cases.');
