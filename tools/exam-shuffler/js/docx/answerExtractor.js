/* =====================================================
   answerExtractor.js v2.7
   - CLO: (CLO1), (CLO 1), [CLO1], [CLO 1].
   - Nhận đáp án A/B/C/D gõ trực tiếp hoặc Word Numbering.
   - Đáp án có thể nằm 4 dòng, 2 dòng dùng Tab, hoặc 1 dòng dùng Tab.
   - Đáp án đúng có thể được đánh dấu bằng underline, màu đỏ, hoặc bold phần nội dung.
   - Với Word Numbering, chuyển nhãn động thành A./B./C./D. thật trước pipeline trộn.
===================================================== */

import { parseCloMetadata } from "./cloMetadata.js?v=12.10.2";

const W_NAMESPACE = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const M_NAMESPACE = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const REDS = new Set(["FF0000", "EE0000", "E60000", "D90000", "CC0000", "C00000", "RED"]);
const LABELS = ["A", "B", "C", "D"];

function isElement(node, localName) {
    return Boolean(node && node.nodeType === 1 &&
        (node.localName === localName || node.nodeName === `w:${localName}`));
}

function allText(node) {
    if (!node || typeof node.getElementsByTagNameNS !== "function") return "";
    let text = "";
    const wText = node.getElementsByTagNameNS(W_NAMESPACE, "t");
    for (let i = 0; i < wText.length; i++) text += wText[i].textContent || "";
    const mathText = node.getElementsByTagNameNS(M_NAMESPACE, "t");
    for (let i = 0; i < mathText.length; i++) text += mathText[i].textContent || "";
    return text;
}

export function getParagraphText(node) {
    if (!node) return "";
    const text = allText(node);
    return text ? text.trim() : (node.textContent ? node.textContent.trim() : "");
}

function directRunText(run) {
    if (!run || typeof run.getElementsByTagNameNS !== "function") return "";
    return allText(run);
}

function choiceLabelFromText(text) {
    const match = (text || "").match(/^\s*([A-D])\s*[\.\:\)]/);
    return match ? match[1] : null;
}

function cloneRunWithChildren(run, children) {
    const clone = run.cloneNode(false);
    const rPr = Array.from(run.childNodes).find(child => isElement(child, "rPr"));
    if (rPr) clone.appendChild(rPr.cloneNode(true));
    children.forEach(child => clone.appendChild(child.cloneNode(true)));
    return clone;
}

function splitRunAtChoiceLabels(run) {
    if (!isElement(run, "r")) return [run];
    const contentChildren = Array.from(run.childNodes).filter(child => !isElement(child, "rPr"));
    const boundaries = [];
    contentChildren.forEach((child, index) => {
        if (isElement(child, "t") && choiceLabelFromText(child.textContent || "")) boundaries.push(index);
    });
    if (boundaries.length <= 1) return [run];

    const pieces = [];
    const starts = [0, ...boundaries.slice(1)];
    for (let i = 0; i < starts.length; i++) {
        const from = starts[i];
        const to = i + 1 < starts.length ? starts[i + 1] : contentChildren.length;
        pieces.push(cloneRunWithChildren(run, contentChildren.slice(from, to)));
    }
    return pieces;
}

function normalizeChoiceParagraph(paragraph) {
    const clone = paragraph.cloneNode(true);
    const children = Array.from(clone.childNodes);
    for (const child of children) {
        if (!isElement(child, "r")) continue;
        const parts = splitRunAtChoiceLabels(child);
        if (parts.length <= 1) continue;
        for (const part of parts) clone.insertBefore(part, child);
        clone.removeChild(child);
    }
    return clone;
}

function getRuns(nodes) {
    const runs = [];
    for (const node of nodes) {
        if (!node || node.nodeType !== 1) continue;
        if (isElement(node, "r")) runs.push(node);
        if (typeof node.getElementsByTagNameNS === "function") {
            const nested = node.getElementsByTagNameNS(W_NAMESPACE, "r");
            for (let i = 0; i < nested.length; i++) runs.push(nested[i]);
        }
    }
    return runs;
}

function propertyEnabled(run, localName) {
    if (!run || typeof run.getElementsByTagNameNS !== "function") return false;
    const props = run.getElementsByTagNameNS(W_NAMESPACE, localName);
    for (let i = 0; i < props.length; i++) {
        const value = (
            props[i].getAttributeNS(W_NAMESPACE, "val") ||
            props[i].getAttribute("w:val") ||
            props[i].getAttribute("val") ||
            ""
        ).toLowerCase();
        if (!["0", "false", "off", "none"].includes(value)) return true;
    }
    return false;
}

function hasUnderline(nodes) {
    return getRuns(nodes).some(run => directRunText(run).trim() && propertyEnabled(run, "u"));
}

function hasRed(nodes) {
    for (const run of getRuns(nodes)) {
        if (!directRunText(run).trim()) continue;
        const colors = run.getElementsByTagNameNS(W_NAMESPACE, "color");
        for (let i = 0; i < colors.length; i++) {
            const value = (
                colors[i].getAttributeNS(W_NAMESPACE, "val") ||
                colors[i].getAttribute("w:val") ||
                colors[i].getAttribute("val") ||
                ""
            ).trim().toUpperCase();
            if (REDS.has(value)) return true;
        }
    }
    return false;
}

function hasBoldContent(nodes) {
    const runs = getRuns(nodes);
    const runTexts = runs.map(directRunText);
    const combined = runTexts.join("");
    const label = combined.match(/^\s*[A-D]\s*[\.\:\)]\s*/);
    const labelEnd = label ? label[0].length : 0;

    let offset = 0;
    for (let i = 0; i < runs.length; i++) {
        const text = runTexts[i];
        const start = offset;
        const end = offset + text.length;
        offset = end;
        // bCs is complex-script bold, not evidence of bold Latin/Vietnamese text.
        if (!propertyEnabled(runs[i], "b")) continue;
        const contentStart = Math.max(start, labelEnd);
        if (contentStart >= end) continue;
        if (text.slice(contentStart - start).trim().length > 0) return true;
    }
    return false;
}

// Explicit red/underline marks take precedence over incidental bold text.
function choiceEvidence(nodes) {
    return hasRed(nodes) ? 3 : hasUnderline(nodes) ? 2 : hasBoldContent(nodes) ? 1 : 0;
}

function isCorrectChoice(nodes) {
    return choiceEvidence(nodes) > 0;
}

// A separate indented/lowercase paragraph may be a wrapped option rather
// than question-level content. Do not move tables, numbered items or notes.
function continuationNodes(paragraph, previous, resolver, hasNextChoice) {
    if (!isElement(paragraph, "p") || !previous || resolver?.resolve(paragraph)) return null;
    const text = getParagraphText(paragraph);
    if (!text || /^[A-Da-d]\s*[.):：、]/.test(text) ||
        /^(?:Câu\s*\d+|Question\s*\d+|Ghi chú|Lưu ý|Họ tên|Ký tên|HẾT\b)/i.test(text)) return null;
    if (["sectPr","bookmarkStart","bookmarkEnd","commentRangeStart","commentRangeEnd","fldChar","instrText","sdt","ins","del","moveFrom","moveTo","permStart","permEnd"].some(k=>paragraph.getElementsByTagNameNS(W_NAMESPACE,k).length)) return null;
    const ind=paragraph.getElementsByTagNameNS(W_NAMESPACE,"ind")[0];
    const left=Number(ind?.getAttributeNS(W_NAMESPACE,"left")||ind?.getAttributeNS(W_NAMESPACE,"start")||0);
    const lowercase=/^\p{Ll}/u.test(text);
    // After D require strong indentation evidence; between options also
    // allow a lowercase continuation after an unfinished sentence.
    if (!(left>=360 && lowercase) && !(hasNextChoice && lowercase && !/[.!?;:]$/.test(previous.text.trim()))) return null;
    const doc=paragraph.ownerDocument;
    const run=doc.createElementNS(W_NAMESPACE,"w:r");
    run.appendChild(doc.createElementNS(W_NAMESPACE,"w:br"));
    return [run,...Array.from(paragraph.childNodes).filter(c=>!isElement(c,"pPr")).map(c=>c.cloneNode(true))];
}

function createRowTemplate(paragraph) {
    const template = paragraph.cloneNode(false);
    const pPr = Array.from(paragraph.childNodes).find(child => isElement(child, "pPr"));
    if (pPr) template.appendChild(pPr.cloneNode(true));
    return template;
}

function parseChoiceRow(paragraph) {
    if (!isElement(paragraph, "p")) return null;
    const normalized = normalizeChoiceParagraph(paragraph);
    const children = Array.from(normalized.childNodes).filter(child => !isElement(child, "pPr"));
    const starts = [];

    children.forEach((child, index) => {
        const label = choiceLabelFromText(directRunText(child));
        if (label) starts.push({ index, label });
    });
    if (starts.length === 0) return null;
    // If the normalizer could not safely separate a stem from options, do not discard its prefix.
    const prefix=children.slice(0,starts[0].index);
    if(prefix.some(n=>allText(n).trim() || n.getElementsByTagNameNS?.(W_NAMESPACE,"drawing").length || n.getElementsByTagNameNS?.(W_NAMESPACE,"object").length || n.namespaceURI===M_NAMESPACE)) return null;

    const segments = starts.map((start, idx) => {
        const end = idx + 1 < starts.length ? starts[idx + 1].index : children.length;
        const nodes = children.slice(start.index, end).map(node => node.cloneNode(true));
        return {
            label: start.label,
            nodes,
            text: nodes.map(allText).join("").trim(),
            correct: isCorrectChoice(nodes),
            fromNumbering: false
        };
    });
    return { template: createRowTemplate(normalized), segments };
}

function createLabelRun(doc, label) {
    const run = doc.createElementNS(W_NAMESPACE, "w:r");
    const text = doc.createElementNS(W_NAMESPACE, "w:t");
    text.setAttribute("xml:space", "preserve");
    text.textContent = `${label}. `;
    run.appendChild(text);
    return run;
}

function parseNumberedChoiceRow(paragraph, label) {
    if (!isElement(paragraph, "p")) return null;
    const normalized = paragraph.cloneNode(true);
    const content = Array.from(normalized.childNodes)
        .filter(child => !isElement(child, "pPr"))
        .map(node => node.cloneNode(true));
    if (!content.length) return null;

    const correct = isCorrectChoice(content);
    const nodes = [createLabelRun(normalized.ownerDocument, label), ...content];
    const bodyText = content.map(allText).join("").trim();
    return {
        template: createRowTemplate(normalized),
        segments: [{
            label,
            nodes,
            text: `${label}. ${bodyText}`.trim(),
            correct,
            fromNumbering: true
        }]
    };
}

function buildNumberedChoicePlan(questionNodes, numberingResolver) {
    const empty = new Map();
    if (!numberingResolver?.available || typeof numberingResolver.resolve !== "function") return empty;

    const sequences = [];
    let current = null;
    const finish = () => {
        if (current?.items?.length) sequences.push(current);
        current = null;
    };

    for (const node of questionNodes) {
        const info = numberingResolver.resolve(node);
        const valid = Boolean(info?.isChoiceLetter && getParagraphText(node));
        if (!valid) {
            finish();
            continue;
        }

        if (!current || current.key !== info.key) {
            finish();
            current = { key: info.key, items: [] };
        }
        current.items.push({ node, info });
    }
    finish();

    const exact = sequences.filter(sequence => sequence.items.length === 4);
    if (exact.length !== 1) return empty;

    const plan = new Map();
    exact[0].items.forEach((item, index) => plan.set(item.node, LABELS[index]));
    return plan;
}

function buildMixedChoicePlan(nodes, literalRows, resolver) {
    const plan = new Map();
    if (!resolver?.available) return plan;
    const events = [];
    for (const node of nodes) {
        const literal = literalRows.get(node);
        if (literal) {
            literal.segments.forEach(s => events.push({label:s.label}));
            continue;
        }
        const info = resolver.resolve(node);
        if (info?.isLetter && getParagraphText(node)) events.push({node,info});
    }
    if (events.length !== 4 || !events.some(e=>e.node)) return plan;
    let previous = null;
    for (let i=0;i<events.length;i++) {
        const e=events[i];
        if (e.label) {
            if (e.label !== LABELS[i]) return new Map();
            previous=null;
        } else {
            if ((!previous || previous.key!==e.info.key) && Number(e.info.start)!==i+1) return new Map();
            plan.set(e.node,LABELS[i]);previous=e.info;
        }
    }
    return plan;
}

function parseQuestionNumber(text) {
    let match = text.match(/^\s*(?:Câu|Question)\s*(\d+)(?=\s|$|[\.\:\)\-–—])/i);
    if (match) return Number(match[1]);
    match = text.match(/^\s*Q\s*(\d+)(?=\s|$|[\.\:\)\-–—])/i);
    if (match) return Number(match[1]);
    match = text.match(/^\s*(\d+)\s*[\.\:\)]/);
    return match ? Number(match[1]) : 0;
}

export function analyzeQuestion(questionInput, numberingResolver = null) {
    const sourceNodes = Array.isArray(questionInput)
        ? questionInput
        : (questionInput && typeof questionInput === "object" ? questionInput.nodes ?? [] : []);
    const questionNodes = sourceNodes.map(node =>
        node && typeof node.cloneNode === "function" ? node.cloneNode(true) : node
    );

    const result = {
        number: 0,
        clo: "",
        nodes: [],
        stem: [],
        stemText: "",
        choices: [],
        layoutRows: [],
        trailing: [],
        correct: "",
        choicesFromNumbering: false
    };
    if (questionNodes.length === 0) return result;

    const fullText = questionNodes.map(getParagraphText).join("\n");
    result.number = parseQuestionNumber(fullText);


    const literalRows = new Map();
    let literalChoiceCount = 0;
    for (const node of questionNodes) {
        const row = parseChoiceRow(node);
        if (!row) continue;
        literalRows.set(node, row);
        literalChoiceCount += row.segments.length;
    }

    const numberedPlan = literalChoiceCount === 0
        ? buildNumberedChoicePlan(questionNodes, numberingResolver)
        : buildMixedChoicePlan(questionNodes, literalRows, numberingResolver);

    let choicesStarted = false;
    for (let nodeIndex=0; nodeIndex<questionNodes.length; nodeIndex++) {
        const node=questionNodes[nodeIndex];
        const numberedLabel = numberedPlan.get(node);
        const row = literalRows.get(node) || (numberedLabel ? parseNumberedChoiceRow(node, numberedLabel) : null);

        if (row) {
            choicesStarted = true;
            const indexes = [];
            for (const segment of row.segments) {
                const choiceIndex = result.choices.length;
                indexes.push(choiceIndex);
                result.choices.push({
                    label: segment.label,
                    choiceIndex,
                    nodes: segment.nodes,
                    correct: segment.correct,
                    text: segment.text,
                    fromNumbering: Boolean(segment.fromNumbering)
                });
                if (segment.fromNumbering) result.choicesFromNumbering = true;

            }
            result.layoutRows.push({
                passthrough: false,
                template: row.template,
                choiceIndexes: indexes,
                slotCount: indexes.length
            });
            continue;
        }

        if (!choicesStarted) result.stem.push(node);
        else {
            const previous=result.choices.at(-1);
            const lastRow=result.layoutRows.at(-1);
            const next=questionNodes.slice(nodeIndex+1).find(p=>getParagraphText(p));
            const hasNextChoice=Boolean(next&&(literalRows.has(next)||numberedPlan.has(next)));
            const continuation=lastRow&&!lastRow.passthrough&&!result.trailing.length
                ? continuationNodes(node,previous,numberingResolver,hasNextChoice) : null;
            if(continuation) {
                previous.nodes.push(...continuation);
                previous.text += "\n"+getParagraphText(node);
            } else if (result.choices.length < 4) result.layoutRows.push({ passthrough: true, node });
            else result.trailing.push(node);
        }
    }

    // Resolve evidence question-wide. If the strongest signal ties, leave
    // the answer unconfirmed so preview/manual override can resolve it.
    const scores=result.choices.map(c=>choiceEvidence(c.nodes));
    const strongest=Math.max(0,...scores);
    result.choices.forEach((c,i)=>{c.correct=strongest>0&&scores[i]===strongest;});
    const marked=result.choices.filter(c=>c.correct);
    result.correct=marked.length===1?marked[0].label:"";

    result.stemText = result.stem.map(getParagraphText).filter(Boolean).join("\n");
    const metadata = parseCloMetadata(result.stemText);
    result.clo = metadata.clo;
    result.points = metadata.points;
    result.cloWarnings = metadata.warnings;
    result.cloTags = metadata.tags;
    result.nodes = [
        ...result.stem,
        ...result.layoutRows.map(row => row.passthrough ? row.node : row.template),
        ...result.trailing
    ].filter(Boolean);
    return result;
}

export function analyzeQuestions(questionBlocks, numberingResolver = null) {
    if (!Array.isArray(questionBlocks)) throw new TypeError("questionBlocks must be an array.");
    return questionBlocks.map(block => analyzeQuestion(block, numberingResolver));
}
