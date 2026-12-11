export interface ProformaPdfLigne {
  sku: string;
  designation: string;
  quantite: number;
  unite: string;
  prixUnitaireHt: number;
}

export interface ProformaPdfInput {
  fournisseurNom: string;
  fournisseurCode: string;
  fournisseurNifStat: string;
  fournisseurEmail: string;
  numeroDevis: string;
  dateEmission: string;
  dateValidite: string;
  daNumero?: string;
  departementNom?: string;
  delaiLivraisonJours: number;
  creditPaiementJours: number;
  tauxTva: number;
  lignes: ProformaPdfLigne[];
}

function formatNumberSpaces(n: number): string {
  const rounded = Math.round(n);
  const str = String(Math.abs(rounded));
  const parts: string[] = [];
  for (let i = str.length; i > 0; i -= 3) {
    parts.unshift(str.slice(Math.max(0, i - 3), i));
  }
  return (rounded < 0 ? '-' : '') + parts.join(' ');
}

function toWinAnsiPdfString(input: string): string {
  const normalized = input
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/[—–]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/·/g, '-')
    .replace(/€/g, 'EUR');

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const code = normalized.charCodeAt(i);
    if (ch === '\\' || ch === '(' || ch === ')') {
      out += '\\' + ch;
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code >= 160 && code <= 255) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += ' ';
    }
  }
  return `(${out})`;
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, Math.max(0, maxChars - 3)) + '...';
}

export function generateProformaPdfBytes(doc: ProformaPdfInput): Uint8Array {
  const cmds: string[] = [];

  const drawText = (
    text: string,
    x: number,
    y: number,
    size = 10,
    font: 'F1' | 'F2' = 'F1',
    rgb: [number, number, number] = [0.06, 0.09, 0.16]
  ) => {
    cmds.push(
      `BT /${font} ${size} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${toWinAnsiPdfString(text)} Tj ET`
    );
  };

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fillRgb?: [number, number, number],
    strokeRgb?: [number, number, number]
  ) => {
    if (fillRgb) {
      cmds.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`);
    }
    if (strokeRgb) {
      cmds.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG 0.7 w`);
    }
    const op = fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S';
    cmds.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number] = [0.8, 0.84, 0.88]) => {
    cmds.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG 0.6 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };

  // A4: 595 x 842 pt
  // En-tete fournisseur
  drawRect(40, 725, 515, 78, [0.95, 0.97, 0.98], [0.82, 0.87, 0.91]);
  drawText(truncateText(doc.fournisseurNom, 56), 54, 780, 13, 'F2', [0.05, 0.45, 0.42]);
  drawText(`Code : ${doc.fournisseurCode} | ${truncateText(doc.fournisseurNifStat, 62)}`, 54, 761, 8.5, 'F1', [0.28, 0.33, 0.41]);
  drawText(`Email commercial : ${doc.fournisseurEmail}`, 54, 745, 8.5, 'F1', [0.28, 0.33, 0.41]);

  // Titre Pro-forma & metadonnees
  drawText('DEVIS / PRO-FORMA FOURNISSEUR', 40, 692, 16, 'F2', [0.06, 0.09, 0.16]);
  drawRect(40, 608, 250, 70, [1, 1, 1], [0.85, 0.88, 0.92]);
  drawText(`N° Document : ${doc.numeroDevis}`, 50, 660, 9.5, 'F2');
  drawText(`Date d'émission : ${doc.dateEmission}`, 50, 644, 9, 'F1');
  drawText(`Date de validité : ${doc.dateValidite}`, 50, 628, 9, 'F2', [0.05, 0.45, 0.42]);
  drawText(`Délai livraison : ${doc.delaiLivraisonJours} jours`, 50, 614, 9, 'F1');

  drawRect(305, 608, 250, 70, [1, 1, 1], [0.85, 0.88, 0.92]);
  drawText('Client : Société ApproFlow', 315, 660, 9.5, 'F2');
  drawText(`Réf. Demande d'achat : ${doc.daNumero || 'Sans DA liée'}`, 315, 644, 9, 'F2', [0.05, 0.45, 0.42]);
  drawText(`Département : ${truncateText(doc.departementNom || 'Direction Achats', 34)}`, 315, 628, 9, 'F1');
  drawText(
    `Conditions paiement : ${doc.creditPaiementJours > 0 ? `Crédit ${doc.creditPaiementJours} jours` : 'Comptant'}`,
    315,
    614,
    9,
    'F1'
  );

  // Tableau des lignes
  let y = 576;
  drawRect(40, y, 515, 22, [0.06, 0.09, 0.16]);
  drawText('SKU', 48, y + 7, 8.5, 'F2', [1, 1, 1]);
  drawText('Désignation article', 112, y + 7, 8.5, 'F2', [1, 1, 1]);
  drawText('Qté', 332, y + 7, 8.5, 'F2', [1, 1, 1]);
  drawText('PU HT (Ar)', 386, y + 7, 8.5, 'F2', [1, 1, 1]);
  drawText('Montant HT (Ar)', 468, y + 7, 8.5, 'F2', [1, 1, 1]);

  let totalHt = 0;
  y -= 24;
  for (let i = 0; i < doc.lignes.length; i++) {
    const l = doc.lignes[i];
    const lineHt = Math.round(l.quantite * l.prixUnitaireHt);
    totalHt += lineHt;

    if (i % 2 === 1) {
      drawRect(40, y - 4, 515, 22, [0.97, 0.98, 0.99]);
    }
    drawText(l.sku, 48, y + 3, 9, 'F2');
    drawText(truncateText(l.designation, 36), 112, y + 3, 9, 'F1');
    drawText(`${l.quantite} ${truncateText(l.unite, 7)}`, 332, y + 3, 9, 'F1');
    drawText(formatNumberSpaces(l.prixUnitaireHt), 386, y + 3, 9, 'F1');
    drawText(formatNumberSpaces(lineHt), 468, y + 3, 9, 'F2');
    drawLine(40, y - 4, 555, y - 4, [0.89, 0.91, 0.94]);
    y -= 24;
    if (y < 160) break;
  }

  const totalTva = Math.round(totalHt * doc.tauxTva);
  const totalTtc = totalHt + totalTva;

  // Bloc totaux
  const totY = Math.max(115, y - 45);
  drawRect(320, totY, 235, 68, [0.96, 0.98, 0.98], [0.8, 0.85, 0.88]);
  drawText('Total HT :', 332, totY + 48, 9.5, 'F1');
  drawText(`${formatNumberSpaces(totalHt)} Ar`, 445, totY + 48, 9.5, 'F2');

  drawText(`TVA (${Math.round(doc.tauxTva * 100)}%) :`, 332, totY + 30, 9.5, 'F1');
  drawText(`${formatNumberSpaces(totalTva)} Ar`, 445, totY + 30, 9.5, 'F1');

  drawLine(330, totY + 22, 545, totY + 22, [0.75, 0.8, 0.84]);
  drawText('Total TTC :', 332, totY + 7, 10.5, 'F2', [0.05, 0.45, 0.42]);
  drawText(`${formatNumberSpaces(totalTtc)} Ar`, 445, totY + 7, 10.5, 'F2', [0.05, 0.45, 0.42]);

  // Pied de page
  drawLine(40, 74, 555, 74, [0.85, 0.88, 0.92]);
  drawText(
    `Offre commerciale établie sur demande d'achat ${doc.daNumero || 'interne'} - Valable jusqu'au ${doc.dateValidite}.`,
    40,
    58,
    8,
    'F1',
    [0.42, 0.46, 0.53]
  );
  drawText(
    'Document pro-forma prêt pour import et extraction automatique IA dans ApproFlow.',
    40,
    45,
    8,
    'F1',
    [0.42, 0.46, 0.53]
  );

  const streamContent = cmds.join('\n') + '\n';
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamContent);

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const parts: Uint8Array[] = [encoder.encode(header)];
  const offsets: number[] = [0];
  let currentOffset = parts[0].length;

  for (const obj of objects) {
    offsets.push(currentOffset);
    const bytes = encoder.encode(obj);
    parts.push(bytes);
    currentOffset += bytes.length;
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(encoder.encode(xref));

  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}
