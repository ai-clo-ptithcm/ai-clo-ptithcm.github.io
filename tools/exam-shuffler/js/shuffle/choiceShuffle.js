/* =====================================================
   choiceShuffle.js v2.9.1
   - Trộn A/B/C/D.
   - Tự chọn layout 1 dòng / 2 dòng / 4 dòng theo độ rộng phương án.
   - Không phụ thuộc layout của file Word nguồn với câu hỏi chuẩn.
   - Loại bỏ Word Numbering trực tiếp hoặc qua paragraph style khỏi đầu ra.
   - Không dùng table.
   - Làm sạch định dạng đáp án: không bold/italic/underline/màu.
   - Chuẩn hóa vị trí cột đáp án trên toàn bộ đề.
===================================================== */

const LABELS = ["A", "B", "C", "D"];
const W_NAMESPACE = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const ANSWER_LEFT_INDENT = 340;
const TWO_COLUMN_TAB_POSITIONS = [4706];
const FOUR_COLUMN_TAB_POSITIONS = [2495, 4706, 6917];
const ONE_LINE_SLOT_UNITS = 17;
const TWO_LINE_SLOT_UNITS = 36;

function shuffleChoicesArray(choices) {
    const shuffled = [...choices];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

function updateChoiceLabelInNodes(nodes, newLabel) {
    for (const node of nodes) {
        if (!node || typeof node.getElementsByTagNameNS !== "function") continue;
        const textNodes = node.getElementsByTagNameNS(W_NAMESPACE, "t");
        for (let i = 0; i < textNodes.length; i++) {
            const text = textNodes[i].textContent || "";
            if (/^\s*[A-D]\s*[\.\:\)]/.test(text)) {
                textNodes[i].textContent = text.replace(/^(\s*)[A-D](\s*[\.\:\)])/, `$1${newLabel}$2`);
                return true;
            }
        }
    }
    return false;
}

function removeDescendants(node, localName) {
    if (!node || typeof node.getElementsByTagNameNS !== "function") return;
    const list = node.getElementsByTagNameNS(W_NAMESPACE, localName);
    for (let i = list.length - 1; i >= 0; i--) {
        const item = list[i];
        if (item.parentNode) item.parentNode.removeChild(item);
    }
}

function ensureRunProperty(run, localName, value) {
    const doc = run.ownerDocument;
    let rPr = Array.from(run.childNodes || []).find(
        child => child.nodeType === 1 && (child.localName === "rPr" || child.nodeName === "w:rPr")
    );
    if (!rPr) {
        rPr = doc.createElementNS(W_NAMESPACE, "w:rPr");
        run.insertBefore(rPr, run.firstChild);
    }
    const prop = doc.createElementNS(W_NAMESPACE, `w:${localName}`);
    if (value != null) prop.setAttributeNS(W_NAMESPACE, "w:val", value);
    rPr.appendChild(prop);
}

function normalizeAnswerFormatting(node) {
    if (!node || typeof node.getElementsByTagNameNS !== "function") return;
    const runs = [];
    if (node.nodeType === 1 && (node.localName === "r" || node.nodeName === "w:r")) runs.push(node);
    const nested = node.getElementsByTagNameNS(W_NAMESPACE, "r");
    for (let i = 0; i < nested.length; i++) runs.push(nested[i]);

    for (const run of runs) {
        ["b", "bCs", "u", "color", "rStyle"].forEach(name => removeDescendants(run, name));
        ensureRunProperty(run, "b", "0");
        ensureRunProperty(run, "bCs", "0");
        ensureRunProperty(run, "u", "none");
        ensureRunProperty(run, "color", "auto");
    }
}

function stripTabs(node) {
    removeDescendants(node, "tab");
}

function makeTabRun(doc) {
    const run = doc.createElementNS(W_NAMESPACE, "w:r");
    const tab = doc.createElementNS(W_NAMESPACE, "w:tab");
    run.appendChild(tab);
    return run;
}

function directChild(parent, localName) {
    return Array.from(parent?.childNodes || []).find(
        child => child.nodeType === 1 && (child.localName === localName || child.nodeName === `w:${localName}`)
    ) || null;
}

function ensureParagraphProperties(paragraph) {
    let pPr = directChild(paragraph, "pPr");
    if (!pPr) {
        pPr = paragraph.ownerDocument.createElementNS(W_NAMESPACE, "w:pPr");
        paragraph.insertBefore(pPr, paragraph.firstChild);
    }
    return pPr;
}

function removeDirectChildren(parent, localName) {
    const children = Array.from(parent?.childNodes || []);
    for (const child of children) {
        if (child.nodeType === 1 && (child.localName === localName || child.nodeName === `w:${localName}`)) {
            parent.removeChild(child);
        }
    }
}

function createTabStop(doc, position) {
    const tab = doc.createElementNS(W_NAMESPACE, "w:tab");
    tab.setAttributeNS(W_NAMESPACE, "w:val", "left");
    tab.setAttributeNS(W_NAMESPACE, "w:pos", String(position));
    return tab;
}

function applyStandardAnswerLayout(paragraph, slotCount, width=9600) {
    if (!paragraph || !paragraph.ownerDocument) return;
    const doc = paragraph.ownerDocument;
    const pPr = ensureParagraphProperties(paragraph);

    // Không kế thừa indent/tab/numbering động hoặc paragraph style từ file nguồn.
    removeDirectChildren(pPr, "ind");
    removeDirectChildren(pPr, "tabs");
    removeDirectChildren(pPr, "numPr");
    removeDirectChildren(pPr, "pStyle");

    const ind = doc.createElementNS(W_NAMESPACE, "w:ind");
    ind.setAttributeNS(W_NAMESPACE, "w:left", String(ANSWER_LEFT_INDENT + (slotCount===1?300:0)));
    ind.setAttributeNS(W_NAMESPACE, slotCount===1?"w:hanging":"w:firstLine", slotCount===1?"300":"0");
    pPr.appendChild(ind);

    let positions = [];
    const usable=Math.max(1000,width-ANSWER_LEFT_INDENT);
    if(slotCount===2||slotCount===4) positions=Array.from({length:slotCount-1},(_,i)=>Math.floor(ANSWER_LEFT_INDENT+usable*(i+1)/slotCount));
    if (positions.length > 0) {
        const tabs = doc.createElementNS(W_NAMESPACE, "w:tabs");
        positions.forEach(position => tabs.appendChild(createTabStop(doc, position)));
        pPr.appendChild(tabs);
    }
}

function localNameOf(node) {
    return String(node?.localName || node?.nodeName || "").replace(/^.*:/, "").toLowerCase();
}

function containsComplexGraphic(nodes) {
    const complexNames = new Set(["drawing", "pict", "object", "shape", "imagedata"]);
    const visit = node => {
        if (!node || node.nodeType !== 1) return false;
        if (complexNames.has(localNameOf(node))) return true;
        return Array.from(node.childNodes || []).some(visit);
    };
    return (nodes || []).some(visit);
}

function hasExplicitBreak(nodes) {
    const breakNames = new Set(["br", "cr"]);
    const visit = node => {
        if (!node || node.nodeType !== 1) return false;
        if (breakNames.has(localNameOf(node))) return true;
        return Array.from(node.childNodes || []).some(visit);
    };
    return (nodes || []).some(visit);
}

function estimateChoiceWidth(choice) {
    const raw = String(choice?.text || "")
        .replace(/^\s*[A-D]\s*[\.\:\)]\s*/i, "")
        .trim();
    let units = 2.2;
    for (const ch of raw) {
        if (/\s/.test(ch)) units += 0.45;
        else if (/[\.,:;!?'"`´\-–—()\[\]{}]/.test(ch)) units += 0.5;
        else if (/[ilI1jtfr]/.test(ch)) units += 0.55;
        else if (/[mwMW@%&QGƠƯÔ]/.test(ch)) units += 1.15;
        else if (ch === ch.toUpperCase() && ch !== ch.toLowerCase()) units += 1.0;
        else units += 0.85;
    }
    return units;
}

function chooseAutoLayout(choices, width=9600, mode="auto", targetFont=null) {
    if (!Array.isArray(choices) || choices.length !== 4) return 1;
    if (mode==="4" || choices.some(choice => containsComplexGraphic(choice.nodes) || hasExplicitBreak(choice.nodes))) return 1;
    const mathNames=new Set(["f","rad","m","nary","limlow","limupp","eqarr","d"]);
    const complexMath=node=>node?.nodeType===1&&((node.namespaceURI==="http://schemas.openxmlformats.org/officeDocument/2006/math"&&mathNames.has(localNameOf(node)))||Array.from(node.childNodes||[]).some(complexMath));
    if(choices.some(q=>(q.nodes||[]).some(complexMath)))return 1;
    const widths = choices.map(estimateChoiceWidth);
    const scale=Math.min(1.4,Math.max(.35,(width-ANSWER_LEFT_INDENT)/9260));
    const maxFont=Math.max(24,...choices.flatMap(q=>(q.nodes||[]).flatMap(n=>Array.from(n.getElementsByTagNameNS?.(W_NAMESPACE,"sz")||[]).map(x=>Number(x.getAttributeNS(W_NAMESPACE,"val"))||24))));
    const fontScale=24/(targetFont||maxFont);
    if (mode!=="2"&&widths.every(w => w <= ONE_LINE_SLOT_UNITS*scale*fontScale)) return 4;
    if (widths.every(w => w <= TWO_LINE_SLOT_UNITS*scale*fontScale)) return 2;
    return 1;
}

function findAnswerTemplate(question, choices) {
    const layoutRows = Array.isArray(question?.layoutRows) ? question.layoutRows : [];
    const row = layoutRows.find(item => !item?.passthrough && item?.template?.cloneNode);
    if (row) return row.template;
    const doc = choices?.[0]?.nodes?.[0]?.ownerDocument;
    if (!doc) return null;
    return doc.createElementNS(W_NAMESPACE, "w:p");
}

function appendChoiceToParagraph(paragraph, choice) {
    const segmentNodes = Array.isArray(choice?.nodes)
        ? choice.nodes.map(node => node && typeof node.cloneNode === "function" ? node.cloneNode(true) : node)
        : [];
    for (const segmentNode of segmentNodes) {
        if (!segmentNode) continue;
        stripTabs(segmentNode);
        normalizeAnswerFormatting(segmentNode);
        paragraph.appendChild(segmentNode);
    }
}

function buildAutoAnswerRows(question, choices, width, mode, targetFont) {
    const template = findAnswerTemplate(question, choices);
    if (!template) return [];
    const slotCount = chooseAutoLayout(choices,width,mode,targetFont);
    const rows = [];
    for (let start = 0; start < choices.length; start += slotCount) {
        const paragraph = template.cloneNode(true);
        applyStandardAnswerLayout(paragraph, slotCount, width);
        const rowChoices = choices.slice(start, start + slotCount);
        rowChoices.forEach((choice, index) => {
            appendChoiceToParagraph(paragraph, choice);
            if (index < rowChoices.length - 1) paragraph.appendChild(makeTabRun(paragraph.ownerDocument));
        });
        rows.push(paragraph);
    }
    return rows;
}

function buildRowsPreservingSpecialContent(question, choices, width) {
    const rows = [];
    let cursor = 0;
    const layoutRows = Array.isArray(question.layoutRows) ? question.layoutRows : [];
    for (const row of layoutRows) {
        if (row.passthrough) {
            if (row.node && typeof row.node.cloneNode === "function") rows.push(row.node.cloneNode(true));
            continue;
        }
        if (!row.template || typeof row.template.cloneNode !== "function") continue;
        const paragraph = row.template.cloneNode(true);
        const slotCount = Math.max(1, Number(row.slotCount) || (row.choiceIndexes?.length ?? 1));
        applyStandardAnswerLayout(paragraph, slotCount, width);
        for (let slot = 0; slot < slotCount; slot++) {
            const choice = choices[cursor++];
            if (!choice) break;
            appendChoiceToParagraph(paragraph, choice);
            if (slot < slotCount - 1) paragraph.appendChild(makeTabRun(paragraph.ownerDocument));
        }
        rows.push(paragraph);
    }
    return rows;
}

function buildAnswerRows(question, choices, width, mode, targetFont) {
    const layoutRows = Array.isArray(question.layoutRows) ? question.layoutRows : [];
    const hasPassthrough = layoutRows.some(row => row?.passthrough);
    let rows = hasPassthrough
        ? buildRowsPreservingSpecialContent(question, choices, width)
        : buildAutoAnswerRows(question, choices, width, mode, targetFont);
    if (rows.length === 0 && choices.length === 4) rows = buildAutoAnswerRows(question, choices, width, mode, targetFont);
    return rows;
}

export function shuffleChoices(question, width=9600, mode="auto", targetFont=null) {
    if (!question || !Array.isArray(question.choices)) return question;
    if (question.choices.length !== 4) {
        throw new Error(`Question ${question.number || "unknown"}: cần đúng 4 phương án A/B/C/D, nhưng phát hiện ${question.choices.length}.`);
    }

    const newQuestion = { ...question };
    const shuffledChoices = shuffleChoicesArray(question.choices).map((choice, index) => {
        const cloned = {
            ...choice,
            label: LABELS[index],
            nodes: Array.isArray(choice.nodes)
                ? choice.nodes.map(node => node && typeof node.cloneNode === "function" ? node.cloneNode(true) : node)
                : []
        };
        updateChoiceLabelInNodes(cloned.nodes, cloned.label);
        return cloned;
    });

    const correctChoices = shuffledChoices.filter(choice => choice.correct);
    if (correctChoices.length !== 1) {
        throw new Error(`Question ${question.number || "unknown"}: phải có đúng 1 đáp án được đánh dấu; phát hiện ${correctChoices.length}.`);
    }

    newQuestion.correct = correctChoices[0].label;
    newQuestion.choices = shuffledChoices;
    const answerRows = buildAnswerRows(newQuestion, shuffledChoices, width, mode, targetFont);
    const group=[...(question.stem||[]),...answerRows];
    // Keep short question blocks together; very long blocks may still span pages.
    const paragraphs=group.filter(n=>n?.namespaceURI===W_NAMESPACE&&n.localName==="p");
    if(group.length<=8)for(let i=0;i<paragraphs.length;i++){
        const p=paragraphs[i],pr=ensureParagraphProperties(p),doc=p.ownerDocument;
        removeDirectChildren(pr,"keepNext");
        if(i<paragraphs.length-1)pr.appendChild(doc.createElementNS(W_NAMESPACE,"w:keepNext"));
    }
    newQuestion.nodes = [
        ...(Array.isArray(question.stem) ? question.stem : []),
        ...answerRows,
        ...(Array.isArray(question.trailing) ? question.trailing : [])
    ];
    return newQuestion;
}

export function shuffleAllChoices(questions,width=9600,mode="auto",targetFont=null) {
    if (!Array.isArray(questions)) throw new TypeError("questions phải là Array.");
    return questions.map(q=>shuffleChoices(q,width,mode,targetFont));
}
