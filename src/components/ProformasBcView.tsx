import React, { useState } from 'react';
import { Sparkles, Printer, Send, Check, X, Mail } from 'lucide-react';
import { ProcurementState, Utilisateur } from '../domain/types';
import {
  annulerReliquatOuBc,
  calculerScoresProformas,
  creerBonCommandeDepuisProforma,
  creerProforma,
  deciderBonCommande,
  formatAr,
  formatDateFr,
  marquerBcEnvoye,
  selectionnerProforma,
  soumettreBonCommande,
} from '../domain/engine';
import { StatusLabel } from './StatusText';
import { postIaJson } from '../services/iaClient';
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

  const activeFournisseurs = state.fournisseurs.filter((f) => f.statut === 'ACTIF');
  const [pfFrnId, setPfFrnId] = useState(activeFournisseurs[0]?.id || 'FRN-A');
  const effectivePfFrnId = activeFournisseurs.some((f) => f.id === pfFrnId)
    ? pfFrnId
    : activeFournisseurs[0]?.id || '';

  const [pfDaId, setPfDaId] = useState(
    state.demandesAchat.find((d) => ['APPROUVEE', 'EN_TRAITEMENT'].includes(d.statut))?.id || ''
  );
  const effectivePfDaId = state.demandesAchat.some((d) => d.id === pfDaId) ? pfDaId : '';

  const [pfSku, setPfSku] = useState(state.articles[0]?.sku || 'ART-001');
  const [pfQty, setPfQty] = useState(50);
  const [pfPrix, setPfPrix] = useState(10000);
  const [pfDelai, setPfDelai] = useState(7);
  const [pfValidite, setPfValidite] = useState('2027-02-15');
  const [pfNumFrn, setPfNumFrn] = useState('');

  const [selectedForCompare, setSelectedForCompare] = useState<string[]>([]);
  const [justifSelection, setJustifSelection] = useState('');
  const [iaSynthese, setIaSynthese] = useState<string | null>(null);
  const [iaLoading, setIaLoading] = useState(false);
  const [bcMotif, setBcMotif] = useState<Record<string, string>>({});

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
        lignes: [{ sku: pfSku, quantite: pfQty, prixUnitaireHt: pfPrix }],
        daIds: effectivePfDaId ? [effectivePfDaId] : [],
        utilisateurId: currentUser.id,
      });
      onStateChange(res.state, `Pro-forma ${res.proforma.numero} enregistré et verrouillé (RG-PF-03).`);
      setShowNewPf(false);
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
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewPf((v) => !v)}
              className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg whitespace-nowrap"
            >
              {showNewPf ? 'Fermer' : 'Saisir un pro-forma'}
            </button>
          </div>

          {showNewPf && (
            <form onSubmit={handleCreatePf} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Nouveau pro-forma fournisseur</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fournisseur</label>
                  <select
                    value={pfFrnId}
                    onChange={(e) => setPfFrnId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">DA liée (optionnel)</label>
                  <select
                    value={pfDaId}
                    onChange={(e) => setPfDaId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Aucune DA</option>
                    {state.demandesAchat.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.numero} ({d.statut})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Article</label>
                  <select
                    value={pfSku}
                    onChange={(e) => setPfSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {state.articles.map((a) => (
                      <option key={a.sku} value={a.sku}>
                        {a.sku} — {a.libelle}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantité</label>
                  <input
                    type="number"
                    min={1}
                    value={pfQty}
                    onChange={(e) => setPfQty(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prix unitaire HT (Ar)</label>
                  <input
                    type="number"
                    min={1}
                    value={pfPrix}
                    onChange={(e) => setPfPrix(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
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
              <div className="flex justify-end">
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
                          {pf.numero}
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

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 no-print">
                  {bc.statut === 'BROUILLON' && (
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
                  )}

                  {bc.statut === 'SOUMIS' && etapeAtt && (
                    <>
                      <input
                        type="text"
                        aria-label={`Motif décision ${bc.numero}`}
                        placeholder="Motif (si rejet)"
                        value={bcMotif[bc.id] || ''}
                        onChange={(e) => setBcMotif((m) => ({ ...m, [bc.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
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
                          try {
                            const r = annulerReliquatOuBc(state, {
                              bcId: bc.id,
                              utilisateurId: currentUser.id,
                              motif: bcMotif[bc.id] || 'Clôture du reliquat par Achat',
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
