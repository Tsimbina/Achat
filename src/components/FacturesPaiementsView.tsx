import React, { useState } from 'react';
import { Download, Sparkles, Check, X } from 'lucide-react';
import { ModePaiement, ProcurementState, Utilisateur } from '../domain/types';
import {
  enregistrerAvoir,
  exportFacturesCsv,
  exportPaiementsCsv,
  formatAr,
  formatDateFr,
  preparerPaiement,
  resoudreEcartFacture,
  saisirFacture,
  validerPaiement,
} from '../domain/engine';
import { StatusLabel } from './StatusText';
import { postIaJson } from '../services/iaClient';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const FacturesPaiementsView: React.FC<Props> = ({
  state,
  currentUser,
  onStateChange,
  onError,
}) => {
  const [subTab, setSubTab] = useState<'factures' | 'paiements' | 'echeancier'>('factures');
  const [showNewFac, setShowNewFac] = useState(false);
  const [facBcId, setFacBcId] = useState(state.bonsCommande[0]?.id || '');
  const effectiveFacBcId = state.bonsCommande.some((b) => b.id === facBcId)
    ? facBcId
    : state.bonsCommande[0]?.id || '';
  const [facNumFrn, setFacNumFrn] = useState('');
  const [facDate, setFacDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [facQty, setFacQty] = useState(55);
  const [facPu, setFacPu] = useState(10000);
  const [motifEcart, setMotifEcart] = useState<Record<string, string>>({});
  const [payMotif, setPayMotif] = useState<Record<string, string>>({});
  const [iaAnomalie, setIaAnomalie] = useState<Record<string, string>>({});
  const [iaLoadingId, setIaLoadingId] = useState<string | null>(null);

  // Paiement
  const facturesPayables = state.factures.filter((f) =>
    ['VALIDEE', 'PARTIELLEMENT_VALIDEE', 'PARTIELLEMENT_PAYEE'].includes(f.statut)
  );
  const [payFacId, setPayFacId] = useState(facturesPayables[0]?.id || '');
  const effectivePayFacId = facturesPayables.some((f) => f.id === payFacId)
    ? payFacId
    : facturesPayables[0]?.id || '';
  const [payMontant, setPayMontant] = useState(300000);
  const [payMode, setPayMode] = useState<ModePaiement>('VIREMENT');
  const [payRef, setPayRef] = useState('VIR-2026-001');

  // Avoir
  const [avoirFacId, setAvoirFacId] = useState(state.factures[0]?.id || '');
  const effectiveAvoirFacId = state.factures.some((f) => f.id === avoirFacId)
    ? avoirFacId
    : state.factures[0]?.id || '';
  const [avoirNum, setAvoirNum] = useState('');
  const [avoirHt, setAvoirHt] = useState(50000);

  const authorized = currentUser.roles.some((r) => ['COMPTABLE', 'FINANCE', 'ACHAT', 'ADMIN'].includes(r));
  if (!authorized) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Accès restreint (RG 5.3) : la facturation et les paiements sont réservés aux rôles COMPTABLE, FINANCE, ACHAT et ADMIN.
      </div>
    );
  }

  const handleSaisirFacture = (e: React.FormEvent) => {
    e.preventDefault();
    const bc = state.bonsCommande.find((b) => b.id === effectiveFacBcId);
    if (!bc || !bc.lignes[0]) {
      onError('Aucun bon de commande valide sélectionné.');
      return;
    }
    try {
      const res = saisirFacture(state, {
        fournisseurId: bc.fournisseurId,
        numeroFournisseur: facNumFrn,
        dateFacture: facDate,
        lignes: [
          {
            bcId: bc.id,
            bcLigneId: bc.lignes[0].id,
            quantiteFacturee: facQty,
            prixUnitaireHt: facPu,
          },
        ],
        utilisateurId: currentUser.id,
      });
      const alerteMsg = res.alertesIA03.length ? ` · Alerte : ${res.alertesIA03.join(' ')}` : '';
      onStateChange(res.state, `Facture ${res.facture.numero} contrôlée (${res.facture.statut})${alerteMsg}`);
      setShowNewFac(false);
      setFacNumFrn('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur saisie facture.');
    }
  };

  const handleExplainAnomaly = async (facId: string) => {
    const fac = state.factures.find((f) => f.id === facId);
    if (!fac) return;
    const frn = state.fournisseurs.find((f) => f.id === fac.fournisseurId);
    setIaLoadingId(facId);
    try {
      const data = await postIaJson<{ explication: string }>('/api/ia/anomalies', {
        facture: fac,
        historiquePrix: state.tarifsHistorique,
        fournisseur: frn,
      });
      setIaAnomalie((p) => ({ ...p, [facId]: data.explication }));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur IA anomalies.');
    } finally {
      setIaLoadingId(null);
    }
  };

  const echeancier = [...facturesPayables].sort((a, b) => a.dateEcheance.localeCompare(b.dateEcheance));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Facturation &amp; Paiements</h1>
          <p className="text-sm text-slate-600 mt-1">
            Rapprochement à trois voies (tolérances 0 % qté · 2 % prix), avoirs et règlements séparés
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('factures')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'factures' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Factures ({state.factures.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('paiements')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'paiements' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Paiements &amp; Avoirs
            </button>
            <button
              type="button"
              onClick={() => setSubTab('echeancier')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'echeancier' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Échéancier
            </button>
          </div>
          <button
            type="button"
            onClick={() => downloadCsv('factures-approflow.csv', exportFacturesCsv(state))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV Factures</span>
          </button>
        </div>
      </div>

      {subTab === 'factures' && (
        <div className="space-y-6">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewFac((v) => !v)}
              className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
            >
              {showNewFac ? 'Fermer' : 'Saisir une facture fournisseur'}
            </button>
          </div>

          {showNewFac && (
            <form onSubmit={handleSaisirFacture} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Nouvelle facture (rapprochement à 3 voies)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
                <div className="sm:col-span-2 min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Bon de commande lié</label>
                  <select
                    value={effectiveFacBcId}
                    onChange={(e) => {
                      setFacBcId(e.target.value);
                      const b = state.bonsCommande.find((x) => x.id === e.target.value);
                      if (b?.lignes[0]) {
                        setFacQty(b.lignes[0].quantiteAccepteeCumulee || b.lignes[0].quantiteCommandee);
                        setFacPu(b.lignes[0].prixUnitaireHt);
                      }
                    }}
                    className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {state.bonsCommande.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.numero} ({b.statut})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">N° facture fournisseur</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex. FA-2026-991"
                    value={facNumFrn}
                    onChange={(e) => setFacNumFrn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantité facturée</label>
                  <input
                    type="number"
                    min={1}
                    value={facQty}
                    onChange={(e) => setFacQty(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">PU HT facturé (Ar)</label>
                  <input
                    type="number"
                    min={1}
                    value={facPu}
                    onChange={(e) => setFacPu(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2">
                <input
                  type="date"
                  aria-label="Date facture"
                  value={facDate}
                  onChange={(e) => setFacDate(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
                <button type="submit" className="px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg">
                  Contrôler et enregistrer
                </button>
              </div>
            </form>
          )}

          {state.factures.map((fac) => {
            const frn = state.fournisseurs.find((f) => f.id === fac.fournisseurId);
            const solde = Math.max(0, fac.montantValideTtc - fac.montantAvoirsTtc - fac.montantPayeTtc);
            const aEcartPrix = fac.lignes.some(
              (l) => l.resultatRapprochement === 'ECART_PRIX' || l.resultatRapprochement === 'ECART_QUANTITE_ET_PRIX'
            );

            return (
              <div key={fac.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900">{fac.numero}</span>
                      <StatusLabel statut={fac.statut} />
                      <span className="text-xs text-slate-500">
                        N° Frn : {fac.numeroFournisseur} · {frn?.raisonSociale} · Échéance :{' '}
                        {formatDateFr(fac.dateEcheance)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="text-base font-bold text-slate-900">{formatAr(fac.totalTtc)} TTC</p>
                    <p className="text-xs text-slate-500">
                      Validé : {formatAr(fac.montantValideTtc)} · Avoirs : {formatAr(fac.montantAvoirsTtc)} · Solde dû :{' '}
                      <span className="font-semibold text-teal-800">{formatAr(solde)}</span>
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-slate-100 pt-3">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-100">
                        <th className="py-1.5 pr-3 font-medium">SKU</th>
                        <th className="py-1.5 px-2 font-medium text-right">Facturée</th>
                        <th className="py-1.5 px-2 font-medium text-right">Validée</th>
                        <th className="py-1.5 px-2 font-medium text-right">PU HT</th>
                        <th className="py-1.5 pl-2 font-medium">Contrôle 3 voies</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {fac.lignes.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 pr-3 font-sans">{l.sku}</td>
                          <td className="py-2 px-2 text-right">{l.quantiteFacturee}</td>
                          <td className="py-2 px-2 text-right text-emerald-700">{l.quantiteValidee}</td>
                          <td className="py-2 px-2 text-right">{formatAr(l.prixUnitaireHt)}</td>
                          <td className="py-2 pl-2 font-sans">
                            <span
                              className={
                                l.resultatRapprochement === 'OK' ? 'text-emerald-700' : 'text-rose-700 font-medium'
                              }
                            >
                              {l.resultatRapprochement}
                              {l.ecartQuantite > 0 ? ` (Écart qté : ${l.ecartQuantite})` : ''}
                              {Math.abs(l.ecartPrixPct) > 2 ? ` (Écart prix : ${l.ecartPrixPct} %)` : ''}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {['BLOQUEE', 'PARTIELLEMENT_VALIDEE'].includes(fac.statut) && (
                  <div className="bg-amber-50/60 border border-amber-200 rounded-lg p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-amber-900">
                        Résolution d’écart (RG-FAC-07 / RG-FAC-08)
                      </p>
                      <button
                        type="button"
                        disabled={iaLoadingId === fac.id}
                        onClick={() => handleExplainAnomaly(fac.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-900 hover:underline disabled:opacity-60"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{iaLoadingId === fac.id ? 'Analyse IA-03...' : 'Expliquer l’anomalie (IA-03)'}</span>
                      </button>
                    </div>
                    {iaAnomalie[fac.id] && (
                      <p className="text-xs text-slate-700 bg-white border border-amber-200 rounded p-2.5">
                        {iaAnomalie[fac.id]}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Motif obligatoire pour traiter l’écart"
                        value={motifEcart[fac.id] || ''}
                        onChange={(e) => setMotifEcart((m) => ({ ...m, [fac.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white flex-1 min-w-48"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = resoudreEcartFacture(state, {
                              factureId: fac.id,
                              option: 'a',
                              motif: motifEcart[fac.id] || '',
                              utilisateurId: currentUser.id,
                            });
                            onStateChange(r.state, 'Option (a) : facture maintenue bloquée.');
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Action refusée.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                      >
                        (a) Bloquer
                      </button>
                      {!aEcartPrix && (
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              const r = resoudreEcartFacture(state, {
                                factureId: fac.id,
                                option: 'b',
                                motif: motifEcart[fac.id] || '',
                                utilisateurId: currentUser.id,
                              });
                              onStateChange(r.state, 'Option (b) : part conforme validée.');
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Action refusée.');
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-medium bg-amber-700 text-white rounded-lg"
                        >
                          (b) Valider part conforme
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = resoudreEcartFacture(state, {
                              factureId: fac.id,
                              option: 'c',
                              motif: motifEcart[fac.id] || '',
                              utilisateurId: currentUser.id,
                              approbateurExceptionId: currentUser.id,
                            });
                            onStateChange(r.state, 'Option (c) : exception approuvée.');
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Exception refusée.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg"
                      >
                        (c) Exception (Finance/Admin)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'paiements' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Préparer un paiement */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fac = state.factures.find((f) => f.id === effectivePayFacId);
                if (!fac) return;
                try {
                  const r = preparerPaiement(state, {
                    fournisseurId: fac.fournisseurId,
                    montantTotal: payMontant,
                    date: new Date().toISOString().slice(0, 10),
                    mode: payMode,
                    reference: payRef,
                    affectations: [{ factureId: fac.id, montant: payMontant }],
                    preparateurId: currentUser.id,
                  });
                  onStateChange(r.state, `Paiement ${r.paiement.numero} préparé (en attente validation FINANCE).`);
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Erreur préparation paiement.');
                }
              }}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 min-w-0"
            >
              <h2 className="text-base font-semibold text-slate-900">Préparer un paiement (Comptable)</h2>
              {facturesPayables.length === 0 ? (
                <p className="text-sm text-slate-500">Aucune facture payable actuellement.</p>
              ) : (
                <div className="space-y-3">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Facture à régler</label>
                    <select
                      value={effectivePayFacId}
                      onChange={(e) => setPayFacId(e.target.value)}
                      className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {facturesPayables.map((f) => {
                        const solde = Math.max(0, f.montantValideTtc - f.montantAvoirsTtc - f.montantPayeTtc);
                        return (
                          <option key={f.id} value={f.id}>
                            {f.numero} ({f.numeroFournisseur}) — Solde : {formatAr(solde)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Montant (Ar)</label>
                      <input
                        type="number"
                        min={1}
                        value={payMontant}
                        onChange={(e) => setPayMontant(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Mode</label>
                      <select
                        value={payMode}
                        onChange={(e) => setPayMode(e.target.value as ModePaiement)}
                        className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="VIREMENT">Virement</option>
                        <option value="CHEQUE">Chèque</option>
                        <option value="MOBILE_MONEY">Mobile Money</option>
                        <option value="ESPECES">Espèces</option>
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Référence</label>
                      <input
                        type="text"
                        required
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                  >
                    Préparer le paiement
                  </button>
                </div>
              )}
            </form>

            {/* Enregistrer un avoir */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  const r = enregistrerAvoir(state, {
                    factureId: effectiveAvoirFacId,
                    numeroFournisseur: avoirNum,
                    montantHt: avoirHt,
                    utilisateurId: currentUser.id,
                  });
                  onStateChange(r.state, `Avoir ${r.avoir.numeroFournisseur} (${formatAr(r.avoir.montantTtc)} TTC) enregistré.`);
                  setAvoirNum('');
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Erreur saisie avoir.');
                }
              }}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 min-w-0"
            >
              <h2 className="text-base font-semibold text-slate-900">Enregistrer un avoir fournisseur</h2>
              <div className="space-y-3">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Facture concernée</label>
                  <select
                    value={effectiveAvoirFacId}
                    onChange={(e) => setAvoirFacId(e.target.value)}
                    className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {state.factures.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.numero} ({f.numeroFournisseur})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">N° avoir fournisseur</label>
                    <input
                      type="text"
                      required
                      placeholder="Ex. AV-2026-01"
                      value={avoirNum}
                      onChange={(e) => setAvoirNum(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Montant HT (Ar)</label>
                    <input
                      type="number"
                      min={1}
                      value={avoirHt}
                      onChange={(e) => setAvoirHt(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg"
                >
                  Enregistrer l’avoir
                </button>
              </div>
            </form>
          </div>

          {/* Liste des paiements */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Paiements ({state.paiements.length})</h2>
              <button
                type="button"
                onClick={() => downloadCsv('paiements-approflow.csv', exportPaiementsCsv(state))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>CSV Paiements</span>
              </button>
            </div>
            {state.paiements.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {state.paiements.map((p) => (
                  <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">{p.numero}</span>
                        <StatusLabel statut={p.statut} />
                      </div>
                      <p className="text-xs text-slate-500">
                        {p.mode} · Réf. {p.reference} · {formatDateFr(p.date)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {formatAr(p.montantTotal)}
                      </span>
                      {p.statut === 'PREPARE' && (
                        <>
                          <input
                            type="text"
                            aria-label={`Motif décision paiement ${p.numero}`}
                            placeholder="Motif (rejet ou auto-validation ADMIN)"
                            value={payMotif[p.id] || ''}
                            onChange={(e) => setPayMotif((m) => ({ ...m, [p.id]: e.target.value }))}
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg w-52 max-w-full"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                const r = validerPaiement(state, {
                                  paiementId: p.id,
                                  validateurId: currentUser.id,
                                  decision: 'VALIDE',
                                  motif: payMotif[p.id],
                                });
                                onStateChange(r.state, `Paiement ${p.numero} validé.`);
                              } catch (err) {
                                onError(err instanceof Error ? err.message : 'Validation refusée.');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium bg-emerald-700 text-white rounded-lg"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Valider (Finance)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                const r = validerPaiement(state, {
                                  paiementId: p.id,
                                  validateurId: currentUser.id,
                                  decision: 'REJETE',
                                  motif: payMotif[p.id] || '',
                                });
                                onStateChange(r.state, `Paiement ${p.numero} rejeté.`);
                              } catch (err) {
                                onError(err instanceof Error ? err.message : 'Rejet refusé.');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium bg-rose-700 text-white rounded-lg"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Rejeter</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'echeancier' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Échéancier des factures à payer</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Échéance</th>
                  <th className="py-2 px-3 font-medium">Facture</th>
                  <th className="py-2 px-3 font-medium">Fournisseur</th>
                  <th className="py-2 px-3 font-medium text-right">Solde dû</th>
                  <th className="py-2 pl-3 font-medium">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {echeancier.map((f) => {
                  const frn = state.fournisseurs.find((x) => x.id === f.fournisseurId);
                  const solde = Math.max(0, f.montantValideTtc - f.montantAvoirsTtc - f.montantPayeTtc);
                  const retard = f.dateEcheance < today;
                  return (
                    <tr key={f.id}>
                      <td className={`py-3 pr-3 font-mono text-xs tabular-nums ${retard ? 'text-rose-700 font-bold' : 'text-slate-700'}`}>
                        {formatDateFr(f.dateEcheance)} {retard ? '(En retard)' : ''}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs font-semibold">{f.numero}</td>
                      <td className="py-3 px-3 text-slate-700">{frn?.raisonSociale}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">{formatAr(solde)}</td>
                      <td className="py-3 pl-3">
                        <StatusLabel statut={f.statut} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
