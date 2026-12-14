/** Independent minimal PDF builder with byte-accurate xref; no parser implementation reuse. */
export function pdfFixture(pages = ['Synthetic PDF 123.45'], { action, encrypted = false } = {}) {
  const objects = ['', ''];
  const pageIds = [];
  for (const text of pages) {
    const pageId = objects.length + 1;
    const contentId = pageId + 1;
    const escaped = text.replace(/([\\()])/g, '\\$1');
    const stream = text ? `BT /F1 14 Tf 40 700 Td (${escaped}) Tj ET` : '';
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    pageIds.push(`${pageId} 0 R`);
  }
  let actionRef = '';
  if (action) {
    objects.push(`<< /S /JavaScript /JS (${action.replace(/([\\()])/g, '\\$1')}) >>`);
    actionRef = ` /OpenAction ${objects.length} 0 R`;
  }
  let encryption = '';
  if (encrypted) {
    objects.push(
      `<< /Filter /Standard /V 1 /R 2 /O <${'00'.repeat(32)}> /U <${'01'.repeat(32)}> /P -4 >>`,
    );
    encryption = ` /Encrypt ${objects.length} 0 R /ID [<${'02'.repeat(16)}> <${'02'.repeat(16)}>]`;
  }
  objects[0] = `<< /Type /Catalog /Pages 2 0 R${actionRef} >>`;
  objects[1] = `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pages.length} >>`;
  let pdf = '%PDF-1.7\n';
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encryption} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
