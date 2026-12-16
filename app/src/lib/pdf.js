import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

const PDF_FONT_STACK = '"Amiri", "Segoe UI", Tahoma, sans-serif';

function el(tag, style = {}, text = null) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== null) node.textContent = text;
  return node;
}

function buildAnswerScriptElement({ result, attempt }) {
  const { student, config, mode, order, questions } = attempt;
  const details = Array.isArray(result.details) ? result.details : [];
  const isExam = mode === 'exam';
  const subjectLabel = `${config.kod} ${config.subjek}`.trim();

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

  // Header
  const header = el('div', {
    textAlign: 'center',
    borderBottom: '2px solid #047857',
    paddingBottom: '14px',
    marginBottom: '18px'
  });
  header.appendChild(
    el(
      'div',
      { fontSize: '22px', fontWeight: '700', color: '#047857', marginBottom: '6px' },
      'سكريب الإجابة — امتحان منتصف الفصل الدراسي'
    )
  );
  header.appendChild(el('div', { fontSize: '16px', fontWeight: '700', color: '#0f172a' }, subjectLabel));
  header.appendChild(
    el('div', { fontSize: '13px', color: '#475569', marginTop: '4px' }, `الفصل الدراسي: ${config.semester}`)
  );
  root.appendChild(header);

  // Student summary card
  const summary = el('div', {
    background: '#f0fdf4',
    border: '1px solid #bbf7d0',
    borderRadius: '10px',
    padding: '14px 16px',
    marginBottom: '18px',
    fontSize: '14px'
  });

  const rows = [
    ['اسم الطالب', student.name || '-'],
    ['رقم القيد (Matrik)', student.matric || '-'],
    ['الفصل / Kelas', student.className || '-'],
    ['رمز المادة', subjectLabel],
    ['الدرجة الكلية', `${result.score} / 20 (${result.percentage}%)`],
    [
      'الإجابات الصحيحة / الخاطئة',
      `${result.correct} صحيحة | ${result.incorrect} خاطئة | الوقت المستغرق: ${result.time}`
    ]
  ];

  rows.forEach(([label, value]) => {
    const row = el('div', { marginBottom: '3px' });
    row.appendChild(el('strong', { color: '#065f46' }, `${label}: `));
    row.appendChild(document.createTextNode(String(value)));
    summary.appendChild(row);
  });
  root.appendChild(summary);

  if (isExam) {
    const note = el(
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
      'وضع الامتحان: تم احتساب الدرجة بواسطة الخادم ولا تتوفر تفاصيل الإجابات. ' +
        '(Mod peperiksaan: markah disahkan pelayan; semakan jawapan terperinci tidak dipaparkan.)'
    );
    root.appendChild(note);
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

    const list = el('div', {});
    const byQ = new Map(details.map((item) => [Number(item.q), item]));
    const sequence = Array.isArray(order) && order.length ? order : questions.map((q) => q.id);
    let number = 0;

    sequence.forEach((qid) => {
      const question = questions.find((item) => item.id === qid);
      const detail = byQ.get(Number(qid));
      if (!question || !detail) return;
      number += 1;

      const block = el('div', {
        marginBottom: '12px',
        paddingBottom: '10px',
        borderBottom: '1px dashed #cbd5e1',
        fontSize: '13px',
        pageBreakInside: 'avoid'
      });

      const qLine = el('div', { marginBottom: '3px', fontSize: '15px', lineHeight: '1.9' });
      qLine.appendChild(el('strong', { color: '#047857' }, `السؤال ${number}: `));
      qLine.appendChild(el('span', { unicodeBidi: 'plaintext' }, question.q));
      block.appendChild(qLine);

      const optionsLine = el('div', { color: '#475569', marginBottom: '3px', fontSize: '12px' });
      optionsLine.textContent = `الخيارات: ${question.options.join('  •  ')}`;
      block.appendChild(optionsLine);

      const selected = detail.selected;
      const selectedText =
        selected === null || selected === undefined
          ? 'لم يتم الإجابة'
          : Array.isArray(question.options)
            ? question.options[selected]
            : '-';
      const correctText =
        Array.isArray(question.options) && detail.correct !== undefined
          ? question.options[detail.correct]
          : '-';

      const answerRow = el('div', { marginBottom: '2px' });
      answerRow.appendChild(el('strong', {}, 'إجابة الطالب: '));
      answerRow.appendChild(
        el('span', { color: detail.isCorrect ? '#166534' : '#b91c1c', fontWeight: '700' }, selectedText)
      );
      block.appendChild(answerRow);

      const correctRow = el('div', { marginBottom: '2px' });
      correctRow.appendChild(el('strong', {}, 'الإجابة الصحيحة: '));
      correctRow.appendChild(el('span', { color: '#166534', fontWeight: '700' }, correctText));
      block.appendChild(correctRow);

      const resultRow = el('div', { marginBottom: '2px' });
      resultRow.appendChild(el('strong', {}, 'النتيجة: '));
      resultRow.appendChild(
        el(
          'span',
          { color: detail.isCorrect ? '#166534' : '#b91c1c', fontWeight: '700' },
          detail.isCorrect ? 'صحيح' : 'خطأ'
        )
      );
      block.appendChild(resultRow);

      if (detail.explanation) {
        const explanation = el('div', { color: '#334155', marginTop: '3px' });
        explanation.appendChild(el('strong', {}, 'التوضيح: '));
        explanation.appendChild(el('span', { unicodeBidi: 'plaintext' }, detail.explanation));
        block.appendChild(explanation);
      }

      list.appendChild(block);
    });

    root.appendChild(list);
  }

  const footer = el(
    'div',
    { marginTop: '16px', paddingTop: '10px', borderTop: '1px solid #e2e8f0', fontSize: '11px', color: '#64748b' },
    `تم الإنشاء بواسطة نظام الاختبار — ${new Date().toLocaleString('ms-MY')}`
  );
  root.appendChild(footer);

  return root;
}

async function renderElementToPdf(element, filename) {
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
    pdf.save(filename);
    return;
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
    pdf.addImage(
      sliceImage,
      'PNG',
      margin,
      margin,
      contentWidth,
      currentSlicePx * scale
    );
    renderedPx += currentSlicePx;
    pageIndex += 1;
  }

  pdf.save(filename);
}

export async function downloadResultPdf({ result, attempt }) {
  const { student } = attempt;
  const element = buildAnswerScriptElement({ result, attempt });
  document.body.appendChild(element);
  try {
    const filePart = sanitizePart(`${student.matric}_${student.className}_${student.name}`);
    const filename = `Skrip_Jawapan_${filePart}.pdf`;
    await renderElementToPdf(element, filename);
  } finally {
    element.remove();
  }
}

function sanitizePart(value) {
  return (
    String(value || '')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'pelajar'
  );
}
