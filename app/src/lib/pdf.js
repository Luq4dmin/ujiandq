import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { formatDateTime, formatScore, sanitizeFilenamePart } from './format';
import { DETAIL_LETTERS_ARABIC, normalizeDetails } from './results';

const PDF_FONT_STACK = '"Amiri", "Segoe UI", Tahoma, sans-serif';
const OPTION_LETTERS = DETAIL_LETTERS_ARABIC;

function el(tag, style = {}, text = null) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== null) node.textContent = text;
  return node;
}

function optionText(detail, index) {
  if (index === null || index === undefined) return '-';
  if (detail.options[index] !== undefined && detail.options[index] !== '') {
    return detail.options[index];
  }
  return `الخيار ${index + 1}`;
}

function buildAnswerScriptElement({ submission, details, sessionName }) {
  const sub = submission || {};
  const list = normalizeDetails(details);
  const subjectLabel = [sub.kod, sub.subject]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(' ');

  const root = el('div', {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '800px',
    background: '#ffffff',
    color: '#0f172a',
    padding: '36px',
    boxSizing: 'border-box',
    fontFamily: PDF_FONT_STACK,
    direction: 'rtl',
    textAlign: 'right',
    lineHeight: '1.7'
  });

  /* ------------------------------- Header ------------------------------- */
  const header = el('div', {
    textAlign: 'center',
    borderBottom: '2px solid #047857',
    paddingBottom: '14px',
    marginBottom: '18px'
  });
  header.appendChild(
    el(
      'div',
      {
        fontSize: '26px',
        fontWeight: '800',
        color: '#047857',
        letterSpacing: '0.5px',
        direction: 'ltr',
        fontFamily: '"Plus Jakarta Sans", "Segoe UI", Tahoma, sans-serif'
      },
      'UjianDQ'
    )
  );
  header.appendChild(
    el(
      'div',
      { fontSize: '15px', fontWeight: '700', color: '#0f172a', marginTop: '4px' },
      'سكريب الإجابة — Skrip Jawapan'
    )
  );
  header.appendChild(
    el('div', { fontSize: '15px', fontWeight: '700', color: '#0f172a', marginTop: '8px' }, subjectLabel || '-')
  );
  const headerMeta = [];
  if (sessionName) headerMeta.push(`Sesi: ${sessionName}`);
  if (sub.semester) headerMeta.push(`الفصل الدراسي: ${sub.semester}`);
  if (headerMeta.length) {
    header.appendChild(
      el('div', { fontSize: '12px', color: '#475569', marginTop: '4px' }, headerMeta.join('  •  '))
    );
  }
  root.appendChild(header);

  /* --------------------------- Student summary -------------------------- */
  const summary = el('div', {
    background: '#f0fdf4',
    border: '1px solid #bbf7d0',
    borderRadius: '10px',
    padding: '14px 16px',
    marginBottom: '18px',
    fontSize: '14px'
  });

  const rows = [
    ['اسم الطالب', sub.name || '-'],
    ['رقم القيد (Matrik)', sub.matric || '-'],
    ['الفصل / Kelas', sub.className || '-'],
    ['Sesi', sessionName || sub.sessionId || '-'],
    ['رمز المادة', subjectLabel || '-'],
    ['الفصل الدراسي', sub.semester || '-'],
    [
      'الدرجة الكلية',
      `${formatScore(sub.score)} / 20 (${sub.percentage === null || sub.percentage === undefined ? '-' : sub.percentage}%)`
    ],
    [
      'الإجابات الصحيحة / الخاطئة',
      `${sub.correct ?? 0} صحيحة | ${sub.incorrect ?? 0} خاطئة | الوقت: ${sub.time || '-'}`
    ],
    ['تاريخ الإرسال', formatDateTime(sub.submittedAt)],
    ['الوضع', sub.mode === 'exam' ? 'Mod Peperiksaan' : 'Mod Latihan']
  ];

  rows.forEach(([label, value]) => {
    const row = el('div', { marginBottom: '3px' });
    row.appendChild(el('strong', { color: '#065f46' }, `${label}: `));
    row.appendChild(document.createTextNode(String(value)));
    summary.appendChild(row);
  });
  root.appendChild(summary);

  /* ------------------------- Questions and answers ---------------------- */
  if (!list.length) {
    root.appendChild(
      el(
        'div',
        {
          background: '#fffbeb',
          border: '1px solid #fde68a',
          borderRadius: '10px',
          padding: '14px 16px',
          fontSize: '13px',
          color: '#92400e',
          marginBottom: '18px'
        },
        'لا تتوفر تفاصيل الإجابات لهذا السجل. (Tiada butiran jawapan terperinci untuk rekod ini.)'
      )
    );
  } else {
    const sectionTitle = el(
      'div',
      {
        fontSize: '16px',
        fontWeight: '700',
        color: '#0f172a',
        borderBottom: '1px solid #e2e8f0',
        paddingBottom: '6px',
        marginBottom: '12px'
      },
      'ملخص الأسئلة والإجابات'
    );
    root.appendChild(sectionTitle);

    const listBox = el('div', {});
    list.forEach((detail, index) => {
      const number = index + 1;
      const block = el('div', {
        marginBottom: '12px',
        paddingBottom: '10px',
        borderBottom: '1px dashed #cbd5e1',
        fontSize: '13px',
        pageBreakInside: 'avoid'
      });

      const qLine = el('div', { marginBottom: '4px', fontSize: '15px', lineHeight: '1.9' });
      qLine.appendChild(el('strong', { color: '#047857' }, `السؤال ${number}: `));
      qLine.appendChild(
        el('span', { unicodeBidi: 'plaintext' }, detail.question || 'نص السؤال غير متوفر')
      );
      block.appendChild(qLine);

      if (detail.options.length) {
        const optionsBox = el('div', { marginBottom: '5px', fontSize: '13px' });
        detail.options.forEach((option, optionIndex) => {
          const isCorrectOption = detail.correct === optionIndex;
          const isSelectedWrong = detail.selected === optionIndex && !isCorrectOption;
          const style = {
            padding: '1px 6px',
            marginBottom: '2px',
            borderRadius: '6px',
            color: isCorrectOption ? '#166534' : isSelectedWrong ? '#b91c1c' : '#475569',
            fontWeight: isCorrectOption || isSelectedWrong ? '700' : '400',
            background: isCorrectOption ? '#f0fdf4' : isSelectedWrong ? '#fef2f2' : 'transparent'
          };
          const row = el('div', style);
          row.appendChild(el('strong', {}, `${OPTION_LETTERS[optionIndex] || optionIndex + 1}) `));
          row.appendChild(el('span', { unicodeBidi: 'plaintext' }, option));
          if (isCorrectOption) {
            row.appendChild(el('span', { color: '#166534' }, '  — الإجابة الصحيحة'));
          } else if (detail.selected === optionIndex) {
            row.appendChild(el('span', { color: '#b91c1c' }, '  — إجابة الطالب'));
          }
          optionsBox.appendChild(row);
        });
        block.appendChild(optionsBox);
      }

      const answerRow = el('div', { marginBottom: '2px' });
      answerRow.appendChild(el('strong', {}, 'إجابة الطالب: '));
      const selectedMissing = detail.selected === null;
      answerRow.appendChild(
        el(
          'span',
          {
            color: selectedMissing ? '#64748b' : detail.isCorrect ? '#166534' : '#b91c1c',
            fontWeight: selectedMissing ? '400' : '700'
          },
          selectedMissing ? 'لم يتم الإجابة' : optionText(detail, detail.selected)
        )
      );
      block.appendChild(answerRow);

      const correctRow = el('div', { marginBottom: '2px' });
      correctRow.appendChild(el('strong', {}, 'الإجابة الصحيحة: '));
      correctRow.appendChild(
        el('span', { color: '#166534', fontWeight: '700' }, optionText(detail, detail.correct))
      );
      block.appendChild(correctRow);

      const resultRow = el('div', { marginBottom: '2px' });
      resultRow.appendChild(el('strong', {}, 'النتيجة: '));
      resultRow.appendChild(
        el(
          'span',
          {
            color: detail.isCorrect ? '#166534' : selectedMissing ? '#64748b' : '#b91c1c',
            fontWeight: '700'
          },
          detail.isCorrect ? 'صحيح' : selectedMissing ? 'لم يتم الإجابة' : 'خطأ'
        )
      );
      block.appendChild(resultRow);

      if (detail.explanation) {
        const explanation = el('div', { color: '#334155', marginTop: '3px' });
        explanation.appendChild(el('strong', {}, 'التوضيح: '));
        explanation.appendChild(el('span', { unicodeBidi: 'plaintext' }, detail.explanation));
        block.appendChild(explanation);
      }

      listBox.appendChild(block);
    });
    root.appendChild(listBox);
  }

  root.appendChild(
    el(
      'div',
      {
        marginTop: '16px',
        paddingTop: '10px',
        borderTop: '1px solid #e2e8f0',
        fontSize: '11px',
        color: '#64748b'
      },
      `تم الإنشاء بواسطة UjianDQ — ${new Date().toLocaleString('ms-MY')}`
    )
  );

  return root;
}

async function renderElementToPdfBlob(element) {
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* ignore */
    }
  }

  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false
  });

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = 210;
  const pageHeight = 297;
  // Leave a small margin so content never touches paper edges.
  const margin = 8;
  const contentWidth = pageWidth - margin * 2;
  const contentHeight = pageHeight - margin * 2;

  const scale = contentWidth / canvas.width;
  const fullHeight = canvas.height * scale;

  if (fullHeight <= contentHeight) {
    const imageData = canvas.toDataURL('image/png');
    pdf.addImage(imageData, 'PNG', margin, margin, contentWidth, fullHeight);
    return pdf.output('blob');
  }

  const sliceHeightPx = Math.floor(contentHeight / scale);
  let renderedPx = 0;
  let pageIndex = 0;

  while (renderedPx < canvas.height) {
    const currentSlicePx = Math.min(sliceHeightPx, canvas.height - renderedPx);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;
    const ctx = sliceCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    ctx.drawImage(
      canvas,
      0,
      renderedPx,
      canvas.width,
      currentSlicePx,
      0,
      0,
      canvas.width,
      currentSlicePx
    );
    const sliceImage = sliceCanvas.toDataURL('image/png');
    if (pageIndex > 0) pdf.addPage();
    pdf.addImage(sliceImage, 'PNG', margin, margin, contentWidth, currentSlicePx * scale);
    renderedPx += currentSlicePx;
    pageIndex += 1;
  }

  return pdf.output('blob');
}

export function answerScriptFilename(submission) {
  const sub = submission || {};
  return `Skrip_Jawapan_${sanitizeFilenamePart(sub.matric)}_${sanitizeFilenamePart(sub.name)}.pdf`;
}

/** Builds a single lecturer answer-script PDF and returns it as a Blob. */
export async function buildAnswerScriptPdfBlob({ submission, details, sessionName = '' }) {
  const element = buildAnswerScriptElement({ submission, details, sessionName });
  document.body.appendChild(element);
  try {
    return await renderElementToPdfBlob(element);
  } finally {
    element.remove();
  }
}

/** Builds a single lecturer answer-script PDF and returns its raw bytes (for ZIP). */
export async function buildAnswerScriptPdfBytes(options) {
  const blob = await buildAnswerScriptPdfBlob(options);
  return new Uint8Array(await blob.arrayBuffer());
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadResultPdf(options) {
  const blob = await buildAnswerScriptPdfBlob(options);
  downloadBlob(blob, answerScriptFilename(options.submission));
}
