import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export function formatMAD(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return '0,00 MAD';
  return (
    new Intl.NumberFormat('fr-MA', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num) + ' MAD'
  );
}

export function formatNum(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return '0';
  return new Intl.NumberFormat('fr-MA', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDateFR(dateStr: string | Date | null | undefined): string {
  if (!dateStr) return '—';
  if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Africa/Casablanca',
  }).format(d);
}

export function formatDateTimeFR(dateStr: string | Date | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Casablanca',
  }).format(d);
}

export function exportToExcel(rows: Array<Record<string, unknown>>, fileName: string, sheetName = 'Données') {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, `${fileName}.xlsx`);
}

export function exportToCSV(rows: Array<Record<string, unknown>>, fileName: string) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(worksheet, { FS: ';' });
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportTableToPDF(params: {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  fileName: string;
}) {
  const doc = new jsPDF({ orientation: params.columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text('STOCK PRO', 14, 16);

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(params.title, 14, 25);

  if (params.subtitle) {
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(params.subtitle, 14, 31);
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Généré le ${formatDateTimeFR(new Date())} · Devise : MAD`, 14, 37);

  autoTable(doc, {
    startY: 42,
    head: [params.columns],
    body: params.rows,
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`${params.fileName}.pdf`);
}

export function exportCommercialDocumentPDF(params: {
  docTitle: string;
  docNumber: string;
  date: string;
  dueDate?: string | null;
  status: string;
  partyLabel: string;
  partyName: string;
  partyDetails?: string;
  warehouseName: string;
  items: Array<{
    sku: string;
    name: string;
    qty: number;
    unitPrice: number;
    discount: number;
    total: number;
  }>;
  subtotal: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  notes?: string | null;
}) {
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.setTextColor(15, 118, 110);
  doc.text('STOCK PRO', 14, 18);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('Distribution & Commerce de Gros · Casablanca, Maroc', 14, 24);

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`${params.docTitle} N° ${params.docNumber}`, 196, 18, { align: 'right' });
  doc.setFontSize(9);
  doc.text(`Date : ${formatDateFR(params.date)}`, 196, 25, { align: 'right' });
  if (params.dueDate) {
    doc.text(`Échéance : ${formatDateFR(params.dueDate)}`, 196, 30, { align: 'right' });
  }
  doc.text(`Statut : ${params.status}`, 196, 35, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.line(14, 41, 196, 41);

  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(params.partyLabel, 14, 49);
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(params.partyName, 14, 55);
  if (params.partyDetails) {
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(params.partyDetails, 14, 61);
  }
  doc.setFontSize(9);
  doc.text(`Entrepôt : ${params.warehouseName}`, 196, 55, { align: 'right' });

  autoTable(doc, {
    startY: 70,
    head: [['Référence', 'Désignation', 'Qté', 'PU HT (MAD)', 'Remise %', 'Total HT (MAD)']],
    body: params.items.map((it) => [
      it.sku,
      it.name,
      formatNum(it.qty),
      formatNum(it.unitPrice),
      `${formatNum(it.discount)}%`,
      formatNum(it.total),
    ]),
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  });

  const finalY = ((doc as any).lastAutoTable?.finalY || 120) + 10;
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Sous-total HT : ${formatMAD(params.subtotal)}`, 196, finalY, { align: 'right' });
  doc.text(`Remise globale : -${formatMAD(params.discountAmount)}`, 196, finalY + 6, { align: 'right' });
  doc.text(`TVA (${formatNum(params.taxRate)}%) : ${formatMAD(params.taxAmount)}`, 196, finalY + 12, {
    align: 'right',
  });
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(`TOTAL TTC : ${formatMAD(params.totalAmount)}`, 196, finalY + 20, { align: 'right' });

  doc.setFontSize(9);
  doc.setTextColor(15, 118, 110);
  doc.text(`Montant réglé : ${formatMAD(params.paidAmount)}`, 196, finalY + 27, { align: 'right' });
  const remaining = Math.max(0, params.totalAmount - params.paidAmount);
  doc.setTextColor(remaining > 0 ? 185 : 15, remaining > 0 ? 28 : 118, remaining > 0 ? 28 : 110);
  doc.text(`Reste à payer : ${formatMAD(remaining)}`, 196, finalY + 33, { align: 'right' });

  if (params.notes) {
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Notes : ${params.notes}`, 14, finalY + 42);
  }

  doc.save(`${params.docNumber}.pdf`);
}
