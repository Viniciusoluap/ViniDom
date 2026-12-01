// Gera o relatório em PDF no próprio navegador (window.print não funciona no Chrome do iPad).
// sections: [{ heading, stats: [[rótulo, valor]], table: { head: [...], body: [[...]], foot: [...] } }]
const clean = (value) => String(value ?? '').replace(/\u2212/g, '-').replace(/\u202f/g, ' ');

export async function buildPdfReport({ title, subtitle, sections }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  const width = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(clean(title), margin, 50);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(clean(`${subtitle ? `${subtitle} · ` : ''}Gerado em ${new Date().toLocaleString('pt-BR')}`), margin, 66);
  doc.setTextColor(0);
  let y = 90;

  for (const section of sections) {
    if (y > 760) { doc.addPage(); y = 50; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(clean(section.heading), margin, y);
    y += 8;
    if (section.stats?.length) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'plain',
        styles: { fontSize: 10, cellPadding: 4 },
        columnStyles: { 0: { textColor: 110 }, 1: { fontStyle: 'bold', halign: 'right' } },
        body: section.stats.map(([label, value]) => [clean(label), clean(value)]),
      });
      y = doc.lastAutoTable.finalY + 20;
    }
    if (section.table) {
      const { head, body, foot } = section.table;
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [head.map(clean)],
        body: body.length ? body.map((row) => row.map(clean)) : [[{ content: 'Sem dados no período.', colSpan: head.length }]],
        foot: foot ? [foot.map(clean)] : undefined,
        styles: { fontSize: 9, cellPadding: 5 },
        headStyles: { fillColor: [30, 30, 30], textColor: 255 },
        footStyles: { fillColor: [240, 236, 230], textColor: 20, fontStyle: 'bold' },
        columnStyles: Object.fromEntries(head.map((_, i) => [i, { halign: i === 0 ? 'left' : 'right' }])),
      });
      y = doc.lastAutoTable.finalY + 24;
    }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`${i}/${pages}`, width - margin, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  return doc.output('blob');
}

// No iPad abre o menu de compartilhar (Salvar em Arquivos, Imprimir, WhatsApp...); nos outros, baixa o arquivo.
export async function shareOrDownloadPdf(blob, filename) {
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'application/pdf' }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

export async function exportPdfReport(options, filename) {
  const blob = await buildPdfReport(options);
  return shareOrDownloadPdf(blob, filename);
}
