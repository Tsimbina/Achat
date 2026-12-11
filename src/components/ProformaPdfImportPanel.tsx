import React, { useEffect, useState } from 'react';
import { Download, FileUp, Sparkles, FileText, AlertTriangle } from 'lucide-react';
import { ProcurementState } from '../domain/types';
import { postIaJson } from '../services/iaClient';
import {
  buildProformaPdfInputFromDa,
  ExtractedProformaPayload,
  MappedProformaDraft,
  mapExtractionToProformaDraft,
} from '../domain/proformaImport';
import { generateProformaPdfBytes } from '../utils/pdfProformaGenerator';

interface SamplePdfItem {
  filename: string;
  label: string;
  daNumero: string;
  fournisseur: string;
  note: string;
}

export const SAMPLE_PROFORMA_PDFS: SamplePdfItem[] = [
  {
    filename: 'proforma_DA-2026-00003_OITech.pdf',
    label: 'DA-2026-00003 · Océan Indien Tech',
    daNumero: 'DA-2026-00003',
    fournisseur: 'FRN-C (Exonéré TVA)',
    note: 'DA APPROUVEE — Prêt à importer (2 lignes : ART-012 + ART-011)',
  },
  {
    filename: 'proforma_DA-2026-00003_TanaBureau.pdf',
    label: 'DA-2026-00003 · Tana Bureau SARL',
    daNumero: 'DA-2026-00003',
    fournisseur: 'FRN-A (TVA 20%)',
    note: 'DA APPROUVEE — 2e offre pour comparatif pondéré',
  },
  {
    filename: 'proforma_DA-2026-00002_MadaPapeterie.pdf',
    label: 'DA-2026-00002 · Mada Papeterie SA',
    daNumero: 'DA-2026-00002',
    fournisseur: 'FRN-B (TVA 20%)',
    note: 'DA SOUMISE — Approuver DA-2 avant liaison ou importer sans DA',
  },
  {
    filename: 'proforma_DA-2026-00005_TanaBureau.pdf',
    label: 'DA-2026-00005 · Tana Bureau SARL',
    daNumero: 'DA-2026-00005',
    fournisseur: 'FRN-A (TVA 20%)',
    note: 'DA SOUMISE — Approuver DA-5 avant liaison ou importer sans DA',
  },
];

interface Props {
  state: ProcurementState;
  onError: (msg: string) => void;
  onExtracted: (payload: {
    draft: MappedProformaDraft;
    fileName: string;
    warnings: string[];
    aVerifier: boolean;
    totalHtRecalcule: number;
    rawExtraction: ExtractedProformaPayload;
  }) => void;
}

export const ProformaPdfImportPanel: React.FC<Props> = ({ state, onError, onExtracted }) => {
  const [loading, setLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('application/pdf');
  const [fileName, setFileName] = useState<string | null>(null);
  const [lastWarnings, setLastWarnings] = useState<string[]>([]);
  const [lastTotalRecalcule, setLastTotalRecalcule] = useState<number | null>(null);
  const [lastAVerifier, setLastAVerifier] = useState(false);

  const dasAvecLignes = state.demandesAchat.filter((d) =>
    d.lignes.some((l) => l.quantiteAAcheter - l.quantiteAnnulee > 0)
  );
  const activeFournisseurs = state.fournisseurs.filter((f) => f.statut === 'ACTIF');

  const [genDaId, setGenDaId] = useState(
    dasAvecLignes.find((d) => d.statut === 'APPROUVEE')?.id || dasAvecLignes[0]?.id || ''
  );
  const [genFrnId, setGenFrnId] = useState(activeFournisseurs[0]?.id || '');

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > state.parametres.tailleMaxFichierIaMo * 1024 * 1024) {
      onError(`Fichier trop volumineux (> ${state.parametres.tailleMaxFichierIaMo} Mo).`);
      return;
    }

    const mimeType =
      file.type ||
      (file.name.toLowerCase().endsWith('.pdf')
        ? 'application/pdf'
        : file.name.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/jpeg');

    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    setPreviewMime(mimeType);
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const base64Data = dataUrl.split(',')[1] || '';
      setLoading(true);
      try {
        const res = await postIaJson<{
          extraction: ExtractedProformaPayload;
          totalHtRecalcule: number;
          incoherenceTotal: boolean;
          aVerifier: boolean;
        }>('/api/ia/extract', {
          docType: 'PROFORMA',
          mimeType,
          base64Data,
          validSkus: state.articles.map((a) => a.sku),
          validSuppliers: activeFournisseurs.map((f) => f.raisonSociale),
        });

        const draft = mapExtractionToProformaDraft(state, res.extraction);
        const allWarnings = [...draft.warnings];
        if (res.incoherenceTotal) {
          allWarnings.unshift(
            'Écart détecté entre le total HT lu sur le document et la somme des lignes recalculée.'
          );
        }

        setLastWarnings(allWarnings);
        setLastTotalRecalcule(res.totalHtRecalcule);
        setLastAVerifier(res.aVerifier || allWarnings.length > 0);

        onExtracted({
          draft,
          fileName: file.name,
          warnings: allWarnings,
          aVerifier: res.aVerifier,
          totalHtRecalcule: res.totalHtRecalcule,
          rawExtraction: res.extraction,
        });
      } catch (err) {
        onError(
          err instanceof Error
            ? err.message
            : 'Extraction PDF échouée — utilisez la saisie manuelle ci-dessous.'
        );
      } finally {
        setLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateCustomPdf = () => {
    try {
      const effectiveDa = dasAvecLignes.some((d) => d.id === genDaId)
        ? genDaId
        : dasAvecLignes[0]?.id || '';
      const effectiveFrn = activeFournisseurs.some((f) => f.id === genFrnId)
        ? genFrnId
        : activeFournisseurs[0]?.id || '';
      if (!effectiveDa || !effectiveFrn) {
        onError('Sélectionnez une demande d’achat et un fournisseur actif.');
        return;
      }
      const pdfInput = buildProformaPdfInputFromDa(state, {
        daId: effectiveDa,
        fournisseurId: effectiveFrn,
        remisePct: 3,
      });
      const bytes = generateProformaPdfBytes(pdfInput);
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const blob = new Blob([buffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `proforma_${pdfInput.daNumero || 'DA'}_${pdfInput.fournisseurCode}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur génération PDF.');
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <span>Importer un pro-forma fournisseur (PDF / Image)</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            L’extraction IA lit le PDF fournisseur (fournisseur, N° devis, référence DA, articles, quantités et prix) et pré-remplit le formulaire de validation ci-dessous.
          </p>
        </div>

        <label
          htmlFor="pf-pdf-upload"
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer whitespace-nowrap self-start"
        >
          <FileUp className="w-4 h-4" aria-hidden="true" />
          <span>{loading ? 'Extraction IA en cours...' : 'Choisir un PDF à importer'}</span>
          <input
            id="pf-pdf-upload"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            onChange={handleFileChange}
            disabled={loading}
            className="hidden"
          />
        </label>
      </div>

      {previewUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-lg bg-slate-50 p-3 space-y-2">
            <p className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Aperçu du document : {fileName}</span>
            </p>
            {previewMime.startsWith('image/') ? (
              <img
                src={previewUrl}
                alt="Aperçu pro-forma importé"
                className="max-h-72 w-full object-contain rounded bg-white border border-slate-200"
                referrerPolicy="no-referrer"
              />
            ) : (
              <iframe
                src={previewUrl}
                title="Aperçu PDF pro-forma"
                className="w-full h-72 rounded border border-slate-200 bg-white"
              />
            )}
          </div>

          <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/50">
            <p className="text-xs font-semibold text-slate-800">Contrôle d’extraction IA (RG-IA-01)</p>
            {loading ? (
              <p className="text-xs text-slate-600">Lecture du document par Gemini en cours...</p>
            ) : (
              <>
                {lastAVerifier && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-semibold">Vérification humaine requise avant verrouillage :</p>
                      {lastWarnings.map((w, i) => (
                        <p key={i}>{w}</p>
                      ))}
                    </div>
                  </div>
                )}
                {!lastAVerifier && lastTotalRecalcule !== null && (
                  <p className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                    Document extrait avec succès. Vérifiez les champs pré-remplis ci-dessous puis cliquez sur « Enregistrer et verrouiller ».
                  </p>
                )}
                {lastTotalRecalcule !== null && (
                  <p className="text-xs font-mono text-slate-700">
                    Total HT extrait et recalculé : {lastTotalRecalcule.toLocaleString('fr-FR')} Ar
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Exemples PDF générés depuis les DA + Générateur rapide */}
      <div className="border border-slate-200 rounded-lg bg-slate-50/70 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-900">
              Exemples PDF pro-forma créés à partir des Demandes d’achat (pour tester l’import)
            </p>
            <p className="text-[11px] text-slate-600">
              Téléchargez un PDF ci-dessous puis sélectionnez-le avec « Choisir un PDF à importer ».
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {SAMPLE_PROFORMA_PDFS.map((item) => (
            <a
              key={item.filename}
              href={`/exemples-proformas/${item.filename}`}
              download={item.filename}
              className="flex items-center justify-between gap-3 p-2.5 bg-white border border-slate-200 hover:border-teal-400 rounded-lg text-left transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">{item.label}</p>
                <p className="text-[11px] text-slate-500 truncate">{item.note}</p>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded shrink-0">
                <Download className="w-3 h-3" aria-hidden="true" />
                PDF
              </span>
            </a>
          ))}
        </div>

        {dasAvecLignes.length > 0 && activeFournisseurs.length > 0 && (
          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-end gap-2">
            <div className="min-w-44 flex-1">
              <label htmlFor="gen-pdf-da" className="block text-[11px] font-medium text-slate-700 mb-1">
                Générer un PDF depuis une DA
              </label>
              <select
                id="gen-pdf-da"
                value={genDaId}
                onChange={(e) => setGenDaId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {dasAvecLignes.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.numero} ({d.statut}) — {d.lignes.length} ligne(s)
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-44 flex-1">
              <label htmlFor="gen-pdf-frn" className="block text-[11px] font-medium text-slate-700 mb-1">
                Fournisseur émetteur
              </label>
              <select
                id="gen-pdf-frn"
                value={genFrnId}
                onChange={(e) => setGenFrnId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {activeFournisseurs.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.raisonSociale}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleGenerateCustomPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Télécharger un PDF pro-forma</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
