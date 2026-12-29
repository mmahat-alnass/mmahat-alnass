// Minimal PDF writer: one page, one JPEG image filling it (A4-ish fit).
export function buildPdf(jpegBytes, imgW, imgH) {
  const enc = new TextEncoder();
  const chunks = [];
  let len = 0;
  const push = u8 => { chunks.push(u8); len += u8.length; };
  const pushStr = s => push(enc.encode(s));

  const landscape = imgW > imgH;
  const pageW = landscape ? 842 : 595;
  const pageH = landscape ? 595 : 842;
  const margin = 0;
  const s = Math.min((pageW - margin * 2) / imgW, (pageH - margin * 2) / imgH);
  const dw = imgW * s, dh = imgH * s;
  const dx = (pageW - dw) / 2, dy = (pageH - dh) / 2;

  const offsets = [];
  const obj = (n, body) => { offsets[n] = len; pushStr(`${n} 0 obj\n${body}\nendobj\n`); };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  // image object (stream with binary data)
  offsets[4] = len;
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  push(jpegBytes);
  pushStr('\nendstream\nendobj\n');
  const content = `q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  obj(6, `<< /Producer (Mmahat Al-Nass) /Creator (Mmahat Al-Nass web app) /CreationDate (D:${stamp}Z) >>`);

  const xrefPos = len;
  let xref = `xref\n0 7\n0000000000 65535 f \n`;
  for (let i = 1; i <= 6; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pushStr(xref);
  const id = Math.random().toString(16).slice(2, 10) + Math.random().toString(16).slice(2, 10);
  pushStr(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const out = new Uint8Array(len);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
