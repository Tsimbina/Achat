import React, { useState } from 'react';
import { Sparkles, Printer, Send, Check, X, Mail, FileEdit, FileUp, Plus, Trash2 } from 'lucide-react';
import { ProcurementState, Utilisateur } from '../domain/types';
import {
  annulerReliquatOuBc,
  calculerScoresProformas,
  creerAvenantBonCommande,
  creerBonCommandeDepuisProforma,
  creerProforma,
  deciderBonCommande,
  formatAr,
  formatDateFr,
  getQuantiteDisponiblePourProformaDaLigne,
  marquerBcEnvoye,
  selectionnerProforma,
  soumettreBonCommande,
} from '../domain/engine';
import type { ProformaDraftLine } from '../domain/proformaImport';
import { StatusLabel } from './StatusText';
import { postIaJson } from '../services/iaClient';
import { ProformaPdfImportPanel } from './ProformaPdfImportPanel';
import type { EmailComposePrefill } from './EmailsGmailView';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
  onComposeEmail?: (prefill: EmailComposePrefill) => void;
}

export const ProformasBcView: React.FC<Props> = ({
  state,
  currentUser,
  onStateChange,
  onError,
  onComposeEmail,
}) => {
  const [subTab, setSubTab] = useState<'proformas' | 'bc'>('proformas');
  const [showNewPf, setShowNewPf] = useState(false);
  const [showImportPdf, setShowImportPdf] = useState(false);

  const activeFournisseurs = state.fournisseurs.filter((f) => f.statut === 'ACTIF');
  const [pfFrnId, setPfFrnId] = useState(activeFournisseurs[0]?.id || 'FRN-A');
  const effectivePfFrnId = activeFournisseurs.some((f) => f.id === pfFrnId)
    ? pfFrnId
    : activeFournisseurs[0]?.id || '';

  const eligibleDas = state.demandesAchat.filter((d) => ['APPROUVEE', 'EN_TRAITEMENT'].includes(d.statut));
  const defaultDa = eligibleDas.find((d) => d.statut === 'APPROUVEE') || eligibleDas[0];
  const [pfDaId, setPfDaId] = useState(defaultDa?.id || '');
  const effectivePfDaId = eligibleDas.some((d) => d.id === pfDaId) ? pfDaId : '';
  const selectedPfDa = eligibleDas.find((d) => d.id === effectivePfDaId);

  const buildLinesFromDa = (daId: string): ProformaDraftLine[] => {
    const daObj = eligibleDas.find((d) => d.id === daId);
    if (!daObj) {
      return [
        {
          sku: state.articles[0]?.sku || 'ART-001',
          quantite: 10,
          prixUnitaireHt: state.articles[0]?.dernierPrixHt || 10000,
        },
      ];
    }
    const openLines = daObj.lignes
      .map((dl) => {
        const disp = getQuantiteDisponiblePourProformaDaLigne(state, daObj.id, dl.id);
        const art = state.articles.find((a) => a.sku === dl.sku);
        return {
          sku: dl.sku,
          quantite: disp > 0 ? disp : Math.max(1, dl.quantiteAAcheter - dl.quantiteAnnulee),
          prixUnitaireHt: art?.dernierPrixHt || dl.prixEstimeHt || 10000,
          disp,
        };
      })
      .filter((x) => x.disp > 0);
    if (openLines.length > 0) {
      return openLines.map(({ sku, quantite, prixUnitaireHt }) => ({ sku, quantite, prixUnitaireHt }));
    }
    const first = daObj.lignes[0];
    if (first) {
      return [
        {
          sku: first.sku,
          quantite: Math.max(1, first.quantiteAAcheter),
          prixUnitaireHt: first.prixEstimeHt || 10000,
        },
      ];
    }
    return [{ sku: state.articles[0]?.sku || 'ART-001', quantite: 10, prixUnitaireHt: 10000 }];
  };

  const [pfLignes, setPfLignes] = useState<ProformaDraftLine[]>(() => buildLinesFromDa(defaultDa?.id || ''));
  const [pfDelai, setPfDelai] = useState(7);
  const [pfValidite, setPfValidite] = useState(() =>
    new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10)
  );
  const [pfNumFrn, setPfNumFrn] = useState('');
  const [pfSource, setPfSource] = useState<'SAISIE' | 'IA'>('SAISIE');
  const [pfAttachmentName, setPfAttachmentName] = useState<string | undefined>(undefined);

  const [selectedForCompare, setSelectedForCompare] = useState<string[]>([]);
  const [justifSelection, setJustifSelection] = useState('');
  const [iaSynthese, setIaSynthese] = useState<string | null>(null);
  const [iaLoading, setIaLoading] = useState(false);
  const [bcMotif, setBcMotif] = useState<Record<string, string>>({});
  const [avenantOpenId, setAvenantOpenId] = useState<string | null>(null);
  const [avenantDraft, setAvenantDraft] = useState<{
    delai: number;
    lieu: string;
    motif: string;
    lignes: Record<string, { qte: number; pu: number }>;
  } | null>(null);

  const canSeePrices = !currentUser.roles.every((r) => r === 'DEMANDEUR');
  if (!canSeePrices) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Accès restreint (RG 5.3) : les prix fournisseurs, pro-formas et bons de commande ne sont pas visibles pour le rôle Demandeur.
      </div>
    );
  }

  const pond = {
    prix: state.parametres.ponderationPrix,
    delai: state.parametres.ponderationDelai,
    paiement: state.parametres.ponderationPaiement,
  };

  const pfsCompares = state.proformas.filter((p) => selectedForCompare.includes(p.id));
  const scoresLive = pfsCompares.length > 0 ? calculerScoresProformas(pfsCompares, pond) : [];

  const handleCreatePf = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = creerProforma(state, {
        fournisseurId: effectivePfFrnId,
        numeroFournisseur: pfNumFrn,
        dateValidite: pfValidite,
        delaiLivraisonJours: pfDelai,
        lignes: pfLignes,
        daIds: effectivePfDaId ? [effectivePfDaId] : [],
        utilisateurId: currentUser.id,
        source: pfSource,
        pieceJointeNom: pfAttachmentName,
      });
      onStateChange(
        res.state,
        `Pro-forma ${res.proforma.numero} enregistré et verrouillé (${pfSource === 'IA' ? 'import PDF IA' : 'RG-PF-03'}).`
      );
      setShowNewPf(false);
      setShowImportPdf(false);
      setPfSource('SAISIE');
      setPfAttachmentName(undefined);
      setPfNumFrn('');
      setSelectedForCompare((prev) => [...prev, res.proforma.id]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur création pro-forma.');
    }
  };

  const handleIaCompare = async () => {
    if (scoresLive.length === 0) return;
    setIaLoading(true);
    try {
      const data = await postIaJson<{ synthese: string }>('/api/ia/compare', {
        scores: scoresLive,
        proformas: pfsCompares,
        ponderations: pond,
      });
      setIaSynthese(data.synthese);
      setJustifSelection(data.synthese);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur comparaison IA.');
    } finally {
      setIaLoading(false);
    }
  };

  const handleSelectPf = (pfId: string) => {
    try {
      const ids = selectedForCompare.includes(pfId) ? selectedForCompare : [pfId];
      const res = selectionnerProforma(state, {
        proformaRetenuId: pfId,
        proformasComparesIds: ids,
        ponderations: pond,
        justification: justifSelection,
        justificationIA: iaSynthese || undefined,
        utilisateurId: currentUser.id,
      });
      onStateChange(res.state, 'Pro-forma retenu et comparatif figé.');
      setJustifSelection('');
      setIaSynthese(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Sélection refusée.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pro-formas &amp; Bons de commande</h1>
          <p className="text-sm text-slate-600 mt-1">
            Notation pondérée déterministe ({pond.prix}% prix · {pond.delai}% délai · {pond.paiement}% paiement) et circuit BC
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('proformas')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              subTab === 'proformas' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Pro-formas &amp; Comparatif ({state.proformas.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('bc')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              subTab === 'bc' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Bons de commande ({state.bonsCommande.length})
          </button>
        </div>
      </div>

      {subTab === 'proformas' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowImportPdf((v) => !v);
                if (showImportPdf) {
                  setPfSource('SAISIE');
                  setPfAttachmentName(undefined);
                }
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap border ${
                showImportPdf
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <FileUp className="w-4 h-4" aria-hidden="true" />
              <span>{showImportPdf ? 'Fermer l’import PDF' : 'Importer un pro-forma PDF (IA)'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewPf((v) => !v);
                if (!showNewPf) {
                  setPfSource('SAISIE');
                  setPfAttachmentName(undefined);
                }
              }}
              className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg whitespace-nowrap"
            >
              {showNewPf ? 'Fermer la saisie' : 'Saisir un pro-forma'}
            </button>
          </div>

          {showImportPdf && (
            <ProformaPdfImportPanel
              state={state}
              onError={onError}
              onExtracted={({ draft, fileName }) => {
                if (draft.fournisseurId) setPfFrnId(draft.fournisseurId);
                setPfDaId(draft.daId);
                setPfNumFrn(draft.numeroFournisseur);
                setPfValidite(draft.dateValidite);
                setPfDelai(draft.delaiLivraisonJours);
                setPfLignes(draft.lignes);
                setPfSource('IA');
                setPfAttachmentName(fileName);
                setShowNewPf(true);
              }}
            />
          )}

          {showNewPf && (
            <form onSubmit={handleCreatePf} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  {pfSource === 'IA'
                    ? `Validation du pro-forma importé (${pfAttachmentName || 'PDF'})`
                    : 'Nouveau pro-forma fournisseur'}
                </h2>
                {pfSource === 'IA' && (
                  <span className="px-2.5 py-1 text-[11px] font-medium bg-teal-50 text-teal-800 border border-teal-200 rounded">
                    Pré-rempli par IA · Modifiable avant verrouillage
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fournisseur</label>
                  <select
                    value={effectivePfFrnId}
                    onChange={(e) => setPfFrnId(e.target.value)}
                    className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {state.fournisseurs
                      .filter((f) => f.statut === 'ACTIF')
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.raisonSociale} (Crédit {f.creditPaiementJours} j)
                        </option>
                      ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">DA liée (optionnel)</label>
                  <select
                    value={effectivePfDaId}
                    onChange={(e) => {
                      const nextDaId = e.target.value;
                      setPfDaId(nextDaId);
                      if (nextDaId) {
                        setPfLignes(buildLinesFromDa(nextDaId));
                      }
                    }}
                    className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Aucune DA</option>
                    {eligibleDas.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.numero} ({d.statut})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">N° devis fournisseur</label>
                  <input
                    type="text"
                    placeholder="Ex. DEV-2026-019"
                    value={pfNumFrn}
                    onChange={(e) => setPfNumFrn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Délai livraison (jours)</label>
                  <input
                    type="number"
                    min={1}
                    value={pfDelai}
                    onChange={(e) => setPfDelai(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date de validité</label>
                  <input
                    type="date"
                    value={pfValidite}
                    onChange={(e) => setPfValidite(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-800">
                    Lignes du pro-forma ({pfLignes.length})
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setPfLignes((prev) => [
                        ...prev,
                        {
                          sku: state.articles[0]?.sku || 'ART-001',
                          quantite: 1,
                          prixUnitaireHt: state.articles[0]?.dernierPrixHt || 10000,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 border border-teal-300 rounded-lg hover:bg-teal-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ajouter une ligne</span>
                  </button>
                </div>

                {pfLignes.map((ligne, idx) => {
                  const dal = selectedPfDa?.lignes.find(
                    (dl) => dl.sku === ligne.sku && dl.quantiteAAcheter - dl.quantiteAnnulee > 0
                  );
                  const reste =
                    selectedPfDa && dal
                      ? getQuantiteDisponiblePourProformaDaLigne(state, selectedPfDa.id, dal.id)
                      : null;

                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-slate-50/70 p-3 rounded-lg border border-slate-200"
                    >
                      <div className="sm:col-span-5 min-w-0">
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">Article</label>
                        <select
                          value={ligne.sku}
                          onChange={(e) => {
                            const nextSku = e.target.value;
                            const art = state.articles.find((a) => a.sku === nextSku);
                            setPfLignes((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      sku: nextSku,
                                      prixUnitaireHt: art?.dernierPrixHt || item.prixUnitaireHt,
                                    }
                                  : item
                              )
                            );
                          }}
                          className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {state.articles.map((a) => (
                            <option key={a.sku} value={a.sku}>
                              {a.sku} — {a.libelle}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3 min-w-0">
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Quantité{reste !== null ? ` (Max DA : ${reste})` : ''}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={ligne.quantite}
                          onChange={(e) => {
                            const q = Number(e.target.value);
                            setPfLignes((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, quantite: q } : item))
                            );
                          }}
                          className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div className="sm:col-span-3 min-w-0">
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Prix unitaire HT (Ar)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={ligne.prixUnitaireHt}
                          onChange={(e) => {
                            const pu = Number(e.target.value);
                            setPfLignes((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, prixUnitaireHt: pu } : item))
                            );
                          }}
                          className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div className="sm:col-span-1 flex justify-end">
                        {pfLignes.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Supprimer ligne ${idx + 1}`}
                            onClick={() => setPfLignes((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <p className="text-xs font-mono text-slate-700">
                  Total HT calculé :{' '}
                  {formatAr(pfLignes.reduce((s, l) => s + Math.round(l.quantite * l.prixUnitaireHt), 0))}
                </p>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                >
                  Enregistrer et verrouiller
                </button>
              </div>
            </form>
          )}

          {/* Tableau comparatif live */}
          {scoresLive.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Comparatif pondéré (RG-PF-06)</h2>
                  <p className="text-xs text-slate-500">
                    Scores déterministes calculés sur les {scoresLive.length} offres cochées
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleIaCompare}
                  disabled={iaLoading}
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{iaLoading ? 'Analyse IA-02...' : 'Synthèse IA-02'}</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">Fournisseur</th>
                      <th className="py-2 px-2 font-medium text-right">Total HT</th>
                      <th className="py-2 px-2 font-medium text-right">Délai</th>
                      <th className="py-2 px-2 font-medium text-right">Crédit</th>
                      <th className="py-2 px-2 font-medium text-right">Score Prix</th>
                      <th className="py-2 px-2 font-medium text-right">Score Délai</th>
                      <th className="py-2 px-2 font-medium text-right">Score Total</th>
                      <th className="py-2 pl-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {scoresLive.map((s, idx) => {
                      const frn = state.fournisseurs.find((f) => f.id === s.fournisseurId);
                      return (
                        <tr key={s.proformaId} className={idx === 0 ? 'bg-emerald-50/40' : ''}>
                          <td className="py-2.5 pr-3 font-sans font-medium text-slate-900">
                            {frn?.raisonSociale} {idx === 0 ? '· Meilleur score' : ''}
                          </td>
                          <td className="py-2.5 px-2 text-right">{formatAr(s.totalHt)}</td>
                          <td className="py-2.5 px-2 text-right">{s.delaiJours} j</td>
                          <td className="py-2.5 px-2 text-right">{s.creditJours} j</td>
                          <td className="py-2.5 px-2 text-right">{s.scorePrix}</td>
                          <td className="py-2.5 px-2 text-right">{s.scoreDelai}</td>
                          <td className="py-2.5 px-2 text-right font-bold text-teal-800">{s.scoreTotal}</td>
                          <td className="py-2.5 pl-2 text-right font-sans">
                            <button
                              type="button"
                              onClick={() => handleSelectPf(s.proformaId)}
                              className="px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-md text-xs font-medium"
                            >
                              Retenir
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Justification de sélection (obligatoire si moins de 3 offres &gt; S2 ou hors meilleur score)
                </label>
                <textarea
                  rows={2}
                  value={justifSelection}
                  onChange={(e) => setJustifSelection(e.target.value)}
                  placeholder="Rédigez ou modifiez la justification..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Liste des pro-formas */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Offres enregistrées</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-2 font-medium">Comparer</th>
                    <th className="py-2 px-3 font-medium">Numéro</th>
                    <th className="py-2 px-3 font-medium">Fournisseur</th>
                    <th className="py-2 px-3 font-medium">Validité</th>
                    <th className="py-2 px-3 font-medium text-right">Total HT</th>
                    <th className="py-2 px-3 font-medium">Statut</th>
                    <th className="py-2 pl-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.proformas.map((pf) => {
                    const frn = state.fournisseurs.find((f) => f.id === pf.fournisseurId);
                    const checked = selectedForCompare.includes(pf.id);
                    return (
                      <tr key={pf.id} className="hover:bg-slate-50">
                        <td className="py-3 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Comparer ${pf.numero}`}
                            checked={checked}
                            onChange={(e) =>
                              setSelectedForCompare((prev) =>
                                e.target.checked ? [...prev, pf.id] : prev.filter((id) => id !== pf.id)
                              )
                            }
                          />
                        </td>
                        <td className="py-3 px-3 font-mono text-xs font-semibold text-slate-900">
                          <div>{pf.numero}</div>
                          {pf.source === 'IA' && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-sans font-medium bg-teal-50 text-teal-800 border border-teal-200 rounded">
                              PDF IA{pf.pieceJointeNom ? ` · ${pf.pieceJointeNom}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-700">{frn?.raisonSociale}</td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-600 tabular-nums">
                          {formatDateFr(pf.dateValidite)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                          {formatAr(pf.totalHt)}
                        </td>
                        <td className="py-3 px-3">
                          <StatusLabel statut={pf.statut} />
                        </td>
                        <td className="py-3 pl-3 text-right">
                          {pf.statut === 'RETENU' ? (
                            (() => {
                              const bcActif = state.bonsCommande.find(
                                (b) => b.proformaId === pf.id && !['ANNULE', 'REJETE'].includes(b.statut)
                              );
                              if (bcActif) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setSubTab('bc')}
                                    className="text-xs font-mono font-medium text-slate-700 hover:text-teal-700 hover:underline whitespace-nowrap"
                                  >
                                    BC créé : {bcActif.numero}
                                  </button>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    try {
                                      const res = creerBonCommandeDepuisProforma(state, {
                                        proformaId: pf.id,
                                        utilisateurId: currentUser.id,
                                      });
                                      onStateChange(res.state, `Bon de commande ${res.bc.numero} créé.`);
                                      setSubTab('bc');
                                    } catch (err) {
                                      onError(err instanceof Error ? err.message : 'Erreur création BC.');
                                    }
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg whitespace-nowrap"
                                >
                                  Créer le BC
                                </button>
                              );
                            })()
                          ) : pf.statut === 'RECU' ? (
                            <button
                              type="button"
                              onClick={() => handleSelectPf(pf.id)}
                              className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                            >
                              Sélectionner
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Onglet Bons de Commande */
        <div className="space-y-4">
          {state.bonsCommande.map((bc) => {
            const frn = state.fournisseurs.find((f) => f.id === bc.fournisseurId);
            const etapeAtt = bc.etapes.find((e) => e.decision === 'EN_ATTENTE');
            return (
              <div key={bc.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900">{bc.numero}</span>
                      <StatusLabel statut={bc.statut} />
                      <span className="text-xs text-slate-500">
                        {frn?.raisonSociale} · Délai {bc.delaiLivraisonJours} j · Crédit {bc.creditPaiementJours} j
                        {bc.envoyeLe ? ` · Envoyé le ${formatDateFr(bc.envoyeLe)}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-base font-bold tabular-nums text-slate-900">
                      {formatAr(bc.totalHt)} HT
                    </p>
                    <p className="font-mono text-xs tabular-nums text-slate-500">
                      {formatAr(bc.totalTtc)} TTC
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-slate-100 pt-3">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-100">
                        <th className="py-1.5 pr-3 font-medium">Article</th>
                        <th className="py-1.5 px-2 font-medium text-right">Commandée</th>
                        <th className="py-1.5 px-2 font-medium text-right">Acceptée</th>
                        <th className="py-1.5 px-2 font-medium text-right">Reliquat</th>
                        <th className="py-1.5 pl-2 font-medium text-right">PU HT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {bc.lignes.map((l) => {
                        const reliquat = Math.max(0, l.quantiteCommandee - l.quantiteAccepteeCumulee - l.quantiteAnnulee);
                        return (
                          <tr key={l.id}>
                            <td className="py-2 pr-3 font-sans text-slate-800">{l.sku}</td>
                            <td className="py-2 px-2 text-right">{l.quantiteCommandee}</td>
                            <td className="py-2 px-2 text-right text-emerald-700">{l.quantiteAccepteeCumulee}</td>
                            <td className="py-2 px-2 text-right text-amber-700">{reliquat}</td>
                            <td className="py-2 pl-2 text-right">{formatAr(l.prixUnitaireHt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {bc.avenants.length > 0 && (
                  <div className="border-t border-slate-100 pt-3 space-y-1 text-xs text-slate-600">
                    <p className="font-semibold text-slate-700">
                      Historique des avenants ({bc.avenants.length}) · v{bc.version}
                    </p>
                    {bc.avenants.map((av, idx) => (
                      <div key={idx} className="font-mono text-[11px]">
                        v{av.version} ({formatDateFr(av.date)}) — {av.motif}
                      </div>
                    ))}
                  </div>
                )}

                {avenantOpenId === bc.id && avenantDraft && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      try {
                        const r = creerAvenantBonCommande(state, {
                          bcId: bc.id,
                          lignes: bc.lignes.map((l) => ({
                            bcLigneId: l.id,
                            quantiteCommandee: avenantDraft.lignes[l.id]?.qte ?? l.quantiteCommandee,
                            prixUnitaireHt: avenantDraft.lignes[l.id]?.pu ?? l.prixUnitaireHt,
                          })),
                          delaiLivraisonJours: avenantDraft.delai,
                          lieuLivraison: avenantDraft.lieu,
                          motif: avenantDraft.motif,
                          utilisateurId: currentUser.id,
                          version: bc.version,
                        });
                        setAvenantOpenId(null);
                        setAvenantDraft(null);
                        onStateChange(
                          r.state,
                          r.revalidationRequise
                            ? `Avenant enregistré sur ${bc.numero} : revalidation soumise (montant en hausse).`
                            : `Avenant enregistré sur ${bc.numero} (v${r.bc.version}).`
                        );
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Erreur avenant BC.');
                      }
                    }}
                    className="border border-slate-200 bg-slate-50 rounded-lg p-4 space-y-3 no-print"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-900">
                        Émettre un avenant sur {bc.numero} (BC-05)
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAvenantOpenId(null);
                          setAvenantDraft(null);
                        }}
                        className="text-xs text-slate-500 hover:underline"
                      >
                        Fermer
                      </button>
                    </div>
                    <div className="space-y-2">
                      {bc.lignes.map((l) => {
                        const minQte = Math.max(1, l.quantiteAccepteeCumulee + l.quantiteAnnulee);
                        const cur = avenantDraft.lignes[l.id] || { qte: l.quantiteCommandee, pu: l.prixUnitaireHt };
                        return (
                          <div key={l.id} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center text-xs">
                            <span className="font-mono font-semibold text-slate-800">{l.sku}</span>
                            <div>
                              <label className="block text-[11px] text-slate-600 mb-0.5">
                                Quantité (min {minQte})
                              </label>
                              <input
                                type="number"
                                min={minQte}
                                value={cur.qte}
                                onChange={(e) =>
                                  setAvenantDraft((d) =>
                                    d
                                      ? {
                                          ...d,
                                          lignes: {
                                            ...d.lignes,
                                            [l.id]: { ...cur, qte: Number(e.target.value) },
                                          },
                                        }
                                      : d
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-600 mb-0.5">PU HT (Ar)</label>
                              <input
                                type="number"
                                min={1}
                                value={cur.pu}
                                onChange={(e) =>
                                  setAvenantDraft((d) =>
                                    d
                                      ? {
                                          ...d,
                                          lignes: {
                                            ...d.lignes,
                                            [l.id]: { ...cur, pu: Number(e.target.value) },
                                          },
                                        }
                                      : d
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-0.5">Délai (jours)</label>
                        <input
                          type="number"
                          min={1}
                          value={avenantDraft.delai}
                          onChange={(e) =>
                            setAvenantDraft((d) => (d ? { ...d, delai: Number(e.target.value) } : d))
                          }
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-0.5">Lieu de livraison</label>
                        <input
                          type="text"
                          value={avenantDraft.lieu}
                          onChange={(e) =>
                            setAvenantDraft((d) => (d ? { ...d, lieu: e.target.value } : d))
                          }
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-0.5">Motif avenant (obligatoire)</label>
                        <input
                          type="text"
                          required
                          placeholder="Ex. Ajustement tarifaire / délai"
                          value={avenantDraft.motif}
                          onChange={(e) =>
                            setAvenantDraft((d) => (d ? { ...d, motif: e.target.value } : d))
                          }
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg"
                      >
                        Valider l’avenant
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 no-print">
                  {bc.statut === 'BROUILLON' && (
                    <>
                      <input
                        type="text"
                        aria-label={`Motif annulation ${bc.numero}`}
                        placeholder="Motif annulation (obligatoire)"
                        value={bcMotif[bc.id] || ''}
                        onChange={(e) => setBcMotif((m) => ({ ...m, [bc.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = annulerReliquatOuBc(state, {
                              bcId: bc.id,
                              utilisateurId: currentUser.id,
                              motif: bcMotif[bc.id] || '',
                            });
                            onStateChange(r.state, `${bc.numero} annulé.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Annulation impossible.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                      >
                        Annuler le BC
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = soumettreBonCommande(state, {
                              bcId: bc.id,
                              utilisateurId: currentUser.id,
                              version: bc.version,
                            });
                            onStateChange(r.state, `${bc.numero} soumis pour approbation.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Erreur soumission BC.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800"
                      >
                        Soumettre le BC
                      </button>
                    </>
                  )}

                  {bc.statut === 'SOUMIS' && etapeAtt && (
                    <>
                      <input
                        type="text"
                        aria-label={`Motif décision ${bc.numero}`}
                        placeholder="Motif (rejet, annulation ou 2e étape ADMIN)"
                        value={bcMotif[bc.id] || ''}
                        onChange={(e) => setBcMotif((m) => ({ ...m, [bc.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      {!bc.avenantEnAttente && (
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              const r = annulerReliquatOuBc(state, {
                                bcId: bc.id,
                                utilisateurId: currentUser.id,
                                motif: bcMotif[bc.id] || '',
                              });
                              onStateChange(r.state, `${bc.numero} annulé.`);
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Annulation impossible.');
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                        >
                          Annuler le BC
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = deciderBonCommande(state, {
                              bcId: bc.id,
                              utilisateurId: currentUser.id,
                              decision: 'APPROUVE',
                              motif: bcMotif[bc.id],
                              version: bc.version,
                            });
                            onStateChange(r.state, `${bc.numero} approuvé.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Approbation refusée.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Approuver</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = deciderBonCommande(state, {
                              bcId: bc.id,
                              utilisateurId: currentUser.id,
                              decision: 'REJETE',
                              motif: bcMotif[bc.id] || '',
                              version: bc.version,
                            });
                            onStateChange(r.state, `${bc.numero} rejeté.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Rejet refusé.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-rose-700 text-white rounded-lg"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Rejeter</span>
                      </button>
                    </>
                  )}

                  {['APPROUVE', 'PARTIELLEMENT_RECU'].includes(bc.statut) && (
                    <>
                      {onComposeEmail && (
                        <button
                          type="button"
                          onClick={() => {
                            const lignesTxt = bc.lignes
                              .map((l) => `- ${l.sku} : ${l.quantiteCommandee} unités (${formatAr(l.prixUnitaireHt)} HT/u)`)
                              .join('\n');
                            onComposeEmail({
                              to: frn?.email || '',
                              subject: `Bon de commande ${bc.numero} — ${frn?.raisonSociale || 'Fournisseur'}`,
                              body: `Bonjour ${frn?.raisonSociale || ''},\n\nVeuillez trouver ci-dessous le récapitulatif de notre bon de commande ${bc.numero} d’un montant total de ${formatAr(bc.totalTtc)} TTC (délai convenu : ${bc.delaiLivraisonJours} jours) :\n\n${lignesTxt}\n\nMerci de bien vouloir nous confirmer la prise en charge et la date de livraison.\n\nCordialement,\nService Achats — ApproFlow`,
                              bcId: bc.id,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                        >
                          <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Envoyer par Gmail</span>
                        </button>
                      )}
                      {!bc.envoyeLe && (
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              const r = marquerBcEnvoye(state, { bcId: bc.id, utilisateurId: currentUser.id });
                              onStateChange(r.state, `${bc.numero} marqué envoyé au fournisseur.`);
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Erreur envoi.');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Tracer envoi</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setAvenantOpenId(bc.id);
                          setAvenantDraft({
                            delai: bc.delaiLivraisonJours,
                            lieu: bc.lieuLivraison,
                            motif: '',
                            lignes: Object.fromEntries(
                              bc.lignes.map((l) => [l.id, { qte: l.quantiteCommandee, pu: l.prixUnitaireHt }])
                            ),
                          });
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                      >
                        <FileEdit className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Émettre un avenant</span>
                      </button>
                      <input
                        type="text"
                        aria-label={`Motif annulation ${bc.numero}`}
                        placeholder="Motif annulation / reliquat"
                        value={bcMotif[bc.id] || ''}
                        onChange={(e) => setBcMotif((m) => ({ ...m, [bc.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = annulerReliquatOuBc(state, {
                              bcId: bc.id,
                              utilisateurId: currentUser.id,
                              motif: bcMotif[bc.id] || '',
                            });
                            onStateChange(r.state, `${bc.numero} mis à jour (${r.bc.statut}).`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Annulation impossible.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                      >
                        {bc.statut === 'APPROUVE' ? 'Annuler le BC' : 'Annuler le reliquat'}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Imprimer</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
