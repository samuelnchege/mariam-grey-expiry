'use strict';
const fs = require('fs');
const D = require('../logic/dates');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HEADERS = ['No.', 'Product Name', 'Batch Number', 'Manufacturing Date', 'Expiry Date', 'Status', 'Physical Verification / Remarks'];

function periodLabel(filter, today) {
  switch (filter.kind) {
    case 'month': return `${MONTHS[filter.month - 1]} ${filter.year}`;
    case 'thisMonth': { const p = D.parseISO(today); return `${MONTHS[p.m - 1]} ${p.y} (this month)`; }
    case 'nextMonth': { const r = D.filterRange(filter, today); const p = D.parseISO(r.start); return `${MONTHS[p.m - 1]} ${p.y} (next month)`; }
    case 'within3': return `Expiring within 3 months (${D.formatDMY(today)} to ${D.formatDMY(D.addMonths(today, 3))})`;
    case 'within6': return `Expiring within 6 months (${D.formatDMY(today)} to ${D.formatDMY(D.addMonths(today, 6))})`;
    case 'expired': return `Already expired (as at ${D.formatDMY(today)})`;
    default: return 'All batches';
  }
}

/**
 * One shared structure so PDF and Excel contain exactly the same rows (the filtered results only).
 * Heading: reportBranding 'both' | 'name' | 'logo'. A missing logo always falls back to showing the name.
 */
function buildReport(rows, { pharmacyName, filter, today, reportBranding = 'both', logo = null }) {
  const showLogo = reportBranding !== 'name' && !!logo;
  return {
    pharmacyName,
    showName: reportBranding !== 'logo' || !showLogo,
    logo: showLogo ? logo : null,
    title: 'Expiry Report',
    period: periodLabel(filter, today),
    generated: D.formatDMY(today),
    headers: HEADERS,
    rows: rows.map((r, i) => [String(i + 1), r.productName, r.batchNumber, r.manufacturingDate, r.expiryDate, r.statusLabel, ''])
  };
}
const fitLogo = (logo, maxW, maxH) => { const s = Math.min(maxW / logo.width, maxH / logo.height); return { w: logo.width * s, h: logo.height * s }; };

async function exportExcel(report, file) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = report.pharmacyName;
  const ws = wb.addWorksheet('Expiry Report', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [6, 42, 20, 20, 16, 20, 36].map((w) => ({ width: w }));
  const showName = report.showName !== false;
  let titleRow;
  if (report.logo) {
    const { w, h } = fitLogo(report.logo, 170, 56);
    const id = wb.addImage({ buffer: report.logo.buffer, extension: report.logo.mime === 'image/png' ? 'png' : 'jpeg' });
    titleRow = ws.addRow(showName ? ['', '', report.pharmacyName] : ['']);
    titleRow.height = Math.ceil(h * 0.75) + 6; // points
    ws.addImage(id, { tl: { col: 0, row: 0 }, ext: { width: w, height: h } });
    if (showName) { titleRow.getCell(3).font = { bold: true, size: 16, color: { argb: 'FF14523A' } }; titleRow.getCell(3).alignment = { vertical: 'middle' }; }
  } else {
    titleRow = ws.addRow([report.pharmacyName]);
    titleRow.font = { bold: true, size: 16, color: { argb: 'FF14523A' } };
  }
  ws.addRow([report.title]).font = { bold: true, size: 13 };
  ws.addRow(['Reporting period:', report.period]);
  ws.addRow(['Generated:', report.generated]);
  ws.addRow([]);
  const head = ws.addRow(report.headers);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F7A55' } }; c.alignment = { vertical: 'middle', wrapText: true }; });
  const headRow = head.number;
  for (const r of report.rows) {
    const row = ws.addRow(r);
    row.eachCell({ includeEmpty: true }, (c) => { c.border = { bottom: { style: 'thin', color: { argb: 'FFD9D9D9' } } }; c.alignment = { vertical: 'top', wrapText: true }; });
  }
  ws.views = [{ state: 'frozen', ySplit: headRow }];
  if (report.rows.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: headRow, column: report.headers.length } };
  await wb.xlsx.writeFile(file);
}

function exportPdf(report, file) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: `${report.title} - ${report.period}`, Author: report.pharmacyName } });
    const out = fs.createWriteStream(file);
    out.on('finish', resolve); out.on('error', reject); doc.on('error', reject);
    doc.pipe(out);
    const left = 36, W = doc.page.width - 72;
    const widths = [30, 215, 95, 80, 80, 100, W - 600];
    const showName = report.showName !== false;
    const header = () => {
      let y = doc.y; let x = left;
      doc.font('Helvetica-Bold').fontSize(9);
      doc.rect(left, y, W, 22).fill('#1f7a55');
      doc.fillColor('#ffffff');
      report.headers.forEach((h, i) => { doc.text(h, x + 4, y + 6, { width: widths[i] - 8, height: 14, lineBreak: false, ellipsis: true }); x += widths[i]; });
      doc.fillColor('#000000'); doc.y = y + 22;
    };
    // ---- heading: logo and/or name ----
    let textX = left, bottom = 36;
    if (report.logo) {
      const { w, h } = fitLogo(report.logo, 170, 56);
      doc.image(report.logo.buffer, left, 32, { width: w, height: h });
      textX = left + w + 14; bottom = 32 + h;
    }
    if (showName) {
      const ny = report.logo ? 32 + Math.max(0, (bottom - 32 - 22) / 2) : 36;
      doc.font('Helvetica-Bold').fontSize(18).fillColor('#14523a').text(report.pharmacyName, textX, ny, { lineBreak: false });
      bottom = Math.max(bottom, ny + 22);
    }
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#000000').text(report.title, left, bottom + 10);
    doc.font('Helvetica').fontSize(10).text(`Reporting period: ${report.period}`, left).text(`Generated: ${report.generated}`, left);
    doc.moveDown(0.8);
    if (report.rows.length === 0) {
      doc.fontSize(11).text('No batches match this filter.', left);
    } else {
      header();
      doc.font('Helvetica').fontSize(9);
      for (const r of report.rows) {
        const textH = Math.max(...r.map((c, i) => (i === 6 ? 0 : doc.heightOfString(c, { width: widths[i] - 8 }))));
        const h = Math.max(24, textH + 10);
        if (doc.y + h > doc.page.height - 50) { doc.addPage(); header(); doc.font('Helvetica').fontSize(9); }
        const y = doc.y; let x = left;
        r.forEach((c, i) => { doc.text(c, x + 4, y + 5, { width: widths[i] - 8, height: h - 6 }); x += widths[i]; });
        doc.moveTo(left, y + h).lineTo(left + W, y + h).lineWidth(0.5).strokeColor('#bbbbbb').stroke();
        let vx = left; widths.forEach((w) => { vx += w; doc.moveTo(vx, y).lineTo(vx, y + h).stroke(); });
        doc.y = y + h;
      }
      doc.fontSize(9).fillColor('#444444').text(`Total batches: ${report.rows.length}`, left, doc.y + 8);
    }
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor('#666666')
        .text(showName ? `${report.pharmacyName} - ${report.title}` : report.title, left, doc.page.height - 28, { lineBreak: false })
        .text(`Page ${i + 1} of ${range.count}`, left, doc.page.height - 28, { width: W, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}
module.exports = { buildReport, periodLabel, exportExcel, exportPdf, HEADERS };
