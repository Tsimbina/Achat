import { ProcurementState } from './types';
import { getQuantiteDisponiblePourProformaDaLigne } from './engine';
import type { ProformaPdfInput } from '../utils/pdfProformaGenerator';

export interface ExtractedProformaPayload {
  fournisseurNom?: string;
  numeroDocument?: string;
  dateDocument?: string;
  dateValidite?: string;
  daNumero?: string;
  totalHtIndique?: number;
  delaiJours?: number;
  lignes?: {
    skuSuggere?: string;
    designation?: string;
    quantite?: number;
    prixUnitaireHt?: number;
  }[];
}

export interface ProformaDraftLine {
  sku: string;
  quantite: number;
  prixUnitaireHt: number;
}

export interface MappedProformaDraft {
  fournisseurId: string;
  daId: string;
  numeroFournisseur: string;
  dateValidite: string;
  delaiLivraisonJours: number;
  lignes: ProformaDraftLine[];
  warnings: string[];
}

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeIsoDate(raw?: string, fallbackDays = 45): string {
  if (raw) {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const frMatch = trimmed.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
    if (frMatch) {
      return `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
    }
  }
  return new Date(Date.now() + fallbackDays * 86400000).toISOString().slice(0, 10);
}

export function matchFournisseurId(state: ProcurementState, fournisseurNom?: string): string | undefined {
  const actifs = state.fournisseurs.filter((f) => f.statut === 'ACTIF');
  if (!fournisseurNom || !fournisseurNom.trim()) return undefined;
  const query = normalizeToken(fournisseurNom);
  if (!query) return undefined;

  const exact = actifs.find(
    (f) =>
      normalizeToken(f.raisonSociale) === query ||
      normalizeToken(f.code) === query ||
      normalizeToken(f.id) === query
  );
  if (exact) return exact.id;

  const partial = actifs.find((f) => {
    const rs = normalizeToken(f.raisonSociale);
    return rs.includes(query) || query.includes(rs);
  });
  if (partial) return partial.id;

  // Token overlap matching (e.g. "Tana Bureau SARL" vs "Fournisseur A — Tana Bureau SARL")
  const qWords = query.split(' ').filter((w) => w.length >= 4 && w !== 'fournisseur' && w !== 'sarl');
  if (qWords.length > 0) {
    let bestId: string | undefined;
    let bestHits = 0;
    for (const f of actifs) {
      const rs = normalizeToken(f.raisonSociale);
      const hits = qWords.filter((w) => rs.includes(w)).length;
      if (hits > bestHits) {
        bestHits = hits;
        bestId = f.id;
      }
    }
    if (bestHits > 0) return bestId;
  }

  return undefined;
}

export function mapExtractionToProformaDraft(
  state: ProcurementState,
  extraction: ExtractedProformaPayload
): MappedProformaDraft {
  const warnings: string[] = [];
  const activeSuppliers = state.fournisseurs.filter((f) => f.statut === 'ACTIF');
  const matchedFrnId = matchFournisseurId(state, extraction.fournisseurNom);
  if (!matchedFrnId && extraction.fournisseurNom) {
    warnings.push(
      `Fournisseur détecté ("${extraction.fournisseurNom}") non apparié automatiquement : vérifiez le fournisseur sélectionné.`
    );
  }
  const fournisseurId = matchedFrnId || activeSuppliers[0]?.id || '';

  let daId = '';
  if (extraction.daNumero) {
    const cleanDa = extraction.daNumero.trim().toUpperCase();
    const foundDa = state.demandesAchat.find((d) => d.numero.toUpperCase() === cleanDa);
    if (!foundDa) {
      warnings.push(`DA référencée (${cleanDa}) introuvable dans l'application.`);
    } else if (!['APPROUVEE', 'EN_TRAITEMENT'].includes(foundDa.statut)) {
      warnings.push(
        `La DA ${foundDa.numero} est au statut ${foundDa.statut} : approuvez-la d'abord ou importez sans DA liée.`
      );
    } else {
      daId = foundDa.id;
    }
  }

  const rawLines = Array.isArray(extraction.lignes) ? extraction.lignes : [];
  const mappedLines: ProformaDraftLine[] = [];

  for (const rl of rawLines) {
    const skuNorm = (rl.skuSuggere || '').trim().toUpperCase();
    let article = state.articles.find((a) => a.sku.toUpperCase() === skuNorm);
    if (!article && rl.designation) {
      const desNorm = normalizeToken(rl.designation);
      article = state.articles.find((a) => {
        const libNorm = normalizeToken(a.libelle);
        return libNorm.includes(desNorm) || desNorm.includes(libNorm);
      });
    }
    if (!article) {
      if (rl.designation || rl.skuSuggere) {
        warnings.push(
          `Ligne ignorée ou à réassocier : "${rl.skuSuggere || rl.designation}" non trouvé dans le référentiel articles.`
        );
      }
      continue;
    }
    const qte = Math.max(1, Math.round(Number(rl.quantite) || 1));
    const pu = Math.max(1, Math.round(Number(rl.prixUnitaireHt) || article.dernierPrixHt || 1000));
    mappedLines.push({ sku: article.sku, quantite: qte, prixUnitaireHt: pu });
  }

  if (mappedLines.length === 0 && state.articles[0]) {
    warnings.push('Aucune ligne article reconnue automatiquement : une ligne par défaut a été préremplie.');
    mappedLines.push({
      sku: state.articles[0].sku,
      quantite: 1,
      prixUnitaireHt: state.articles[0].dernierPrixHt || 10000,
    });
  }

  return {
    fournisseurId,
    daId,
    numeroFournisseur: (extraction.numeroDocument || '').trim(),
    dateValidite: normalizeIsoDate(extraction.dateValidite, 45),
    delaiLivraisonJours: Math.max(1, Math.round(Number(extraction.delaiJours) || 7)),
    lignes: mappedLines,
    warnings,
  };
}

export function buildProformaPdfInputFromDa(
  state: ProcurementState,
  params: {
    daId: string;
    fournisseurId: string;
    numeroDevis?: string;
    dateEmission?: string;
    dateValidite?: string;
    delaiLivraisonJours?: number;
    remisePct?: number;
  }
): ProformaPdfInput {
  const da = state.demandesAchat.find((d) => d.id === params.daId);
  if (!da) throw new Error('Demande d’achat introuvable.');
  const frn = state.fournisseurs.find((f) => f.id === params.fournisseurId);
  if (!frn) throw new Error('Fournisseur introuvable.');
  const dept = state.departements.find((d) => d.id === da.departementId);

  const dateEmission = params.dateEmission || new Date().toISOString().slice(0, 10);
  const dateValidite =
    params.dateValidite || new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  const facteurPrix = 1 - (params.remisePct ?? 0) / 100;

  const lignes = da.lignes
    .filter((dl) => dl.quantiteAAcheter - dl.quantiteAnnulee > 0)
    .map((dl) => {
      const art = state.articles.find((a) => a.sku === dl.sku);
      const disp = getQuantiteDisponiblePourProformaDaLigne(state, da.id, dl.id);
      const qte = disp > 0 ? disp : Math.max(1, dl.quantiteAAcheter - dl.quantiteAnnulee);
      const basePu = art?.dernierPrixHt || dl.prixEstimeHt || 10000;
      const pu = Math.max(100, Math.round((basePu * facteurPrix) / 100) * 100);
      return {
        sku: dl.sku,
        designation: art?.libelle || dl.sku,
        quantite: qte,
        unite: art?.uniteBase || dl.uniteSaisie || 'unité',
        prixUnitaireHt: pu,
      };
    });

  if (lignes.length === 0) {
    throw new Error(`La DA ${da.numero} ne contient aucune ligne à acheter.`);
  }

  return {
    fournisseurNom: frn.raisonSociale,
    fournisseurCode: frn.code,
    fournisseurNifStat: frn.nifStat,
    fournisseurEmail: frn.email,
    numeroDevis:
      params.numeroDevis || `PF-${frn.code.replace(/[^A-Z0-9]/gi, '')}-${da.numero.slice(-5)}`,
    dateEmission,
    dateValidite,
    daNumero: da.numero,
    departementNom: dept?.nom || da.departementId,
    delaiLivraisonJours: Math.max(1, params.delaiLivraisonJours ?? 6),
    creditPaiementJours: frn.creditPaiementJours,
    tauxTva: frn.exonereTva ? 0 : frn.tauxTva,
    lignes,
  };
}
