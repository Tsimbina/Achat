import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSeedState } from './seed';
import { buildProformaPdfInputFromDa, mapExtractionToProformaDraft } from './proformaImport';
import { generateProformaPdfBytes } from '../utils/pdfProformaGenerator';

test('PDF pro-forma generator creates valid PDF 1.4 bytes with xref and DA reference', () => {
  const state = createSeedState();
  const pdfInput = buildProformaPdfInputFromDa(state, {
    daId: 'DA-3',
    fournisseurId: 'FRN-C',
    numeroDevis: 'OIT-PF-2026-104',
    dateEmission: '2026-12-10',
    dateValidite: '2027-02-28',
    delaiLivraisonJours: 5,
    remisePct: 4,
  });

  const bytes = generateProformaPdfBytes(pdfInput);
  const ascii = Buffer.from(bytes).toString('latin1');

  assert.ok(ascii.startsWith('%PDF-1.4\n'), 'Must start with PDF-1.4 header');
  assert.ok(ascii.includes('\nxref\n'), 'Must include xref table');
  assert.ok(ascii.includes('%%EOF\n'), 'Must end with EOF marker');
  assert.ok(ascii.includes('DA-2026-00003'), 'Must include DA reference');
  assert.ok(ascii.includes('ART-012'), 'Must include first SKU');
  assert.ok(ascii.includes('ART-011'), 'Must include second SKU');
  assert.ok(ascii.includes('OIT-PF-2026-104'), 'Must include quote number');
});

test('Generated sample PDFs exist in public/exemples-proformas and are valid PDFs', () => {
  const expectedFiles = [
    'proforma_DA-2026-00003_OITech.pdf',
    'proforma_DA-2026-00003_TanaBureau.pdf',
    'proforma_DA-2026-00002_MadaPapeterie.pdf',
    'proforma_DA-2026-00005_TanaBureau.pdf',
  ];
  for (const fname of expectedFiles) {
    const full = path.join(process.cwd(), 'public', 'exemples-proformas', fname);
    assert.ok(fs.existsSync(full), `Missing sample PDF: ${fname}`);
    const content = fs.readFileSync(full, 'latin1');
    assert.ok(content.startsWith('%PDF-1.4\n'), `${fname} must be valid PDF 1.4`);
    assert.ok(content.includes('%%EOF'), `${fname} must end with %%EOF`);
  }
});

test('mapExtractionToProformaDraft maps supplier, DA, and multiple SKUs accurately', () => {
  const state = createSeedState();
  const mapped = mapExtractionToProformaDraft(state, {
    fournisseurNom: 'Océan Indien Tech',
    numeroDocument: 'OIT-PF-2026-104',
    dateValidite: '28/02/2027',
    daNumero: 'DA-2026-00003',
    delaiJours: 5,
    lignes: [
      { skuSuggere: 'art-012', designation: 'Switch Gigabit', quantite: 2, prixUnitaireHt: 335000 },
      { skuSuggere: 'ART-011', designation: 'Câble RJ45', quantite: 20, prixUnitaireHt: 14000 },
    ],
  });

  assert.equal(mapped.fournisseurId, 'FRN-C');
  assert.equal(mapped.daId, 'DA-3');
  assert.equal(mapped.numeroFournisseur, 'OIT-PF-2026-104');
  assert.equal(mapped.dateValidite, '2027-02-28');
  assert.equal(mapped.delaiLivraisonJours, 5);
  assert.equal(mapped.lignes.length, 2);
  assert.deepEqual(mapped.lignes[0], { sku: 'ART-012', quantite: 2, prixUnitaireHt: 335000 });
  assert.deepEqual(mapped.lignes[1], { sku: 'ART-011', quantite: 20, prixUnitaireHt: 14000 });
  assert.equal(mapped.warnings.length, 0);
});

test('mapExtractionToProformaDraft warns gracefully if referenced DA is not yet approved', () => {
  const state = createSeedState();
  const mapped = mapExtractionToProformaDraft(state, {
    fournisseurNom: 'Mada Papeterie SA',
    numeroDocument: 'MP-PF-2026-309',
    dateValidite: '2027-02-15',
    daNumero: 'DA-2026-00002',
    delaiJours: 6,
    lignes: [{ skuSuggere: 'ART-003', quantite: 3, prixUnitaireHt: 215000 }],
  });

  assert.equal(mapped.fournisseurId, 'FRN-B');
  assert.equal(mapped.daId, '');
  assert.ok(mapped.warnings.some((w) => w.includes('DA-2026-00002') && w.includes('SOUMISE')));
});
