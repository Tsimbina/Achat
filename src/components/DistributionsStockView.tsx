import React, { useEffect, useState } from 'react';
import { ProcurementState, Utilisateur } from '../domain/types';
import {
  accuserReceptionDistribution,
  approuverDistributionDirecte,
  approuverEtCloturerInventaire,
  creerDistributionDirecte,
  formatAr,
  formatDateFr,
  getArticlesAutorises,
  ouvrirInventaire,
  saisirComptageInventaire,
  servirDistribution,
  utilisateurPeutToutDemander,
} from '../domain/engine';
import {
  canApproveDistribution,
  canCreateDa,
  canServeDistribution,
  getAllowedStockSubTabs,
  type StockSubTab,
} from '../domain/permissions';
import { StatusLabel } from './StatusText';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
}

export const DistributionsStockView: React.FC<Props> = ({
  state,
  currentUser,
  onStateChange,
  onError,
}) => {
  const [subTab, setSubTab] = useState<'distributions' | 'stock' | 'inventaires'>('distributions');

  const canRequestAllProducts = utilisateurPeutToutDemander(state, currentUser);
  const bdDeptId = currentUser.departementId || 'DEP-1';
  const allowedBdArticles = getArticlesAutorises(state, currentUser.id, bdDeptId, 'DEPARTEMENT');

  // Distribution directe
  const [bdSku, setBdSku] = useState(allowedBdArticles[0]?.sku || state.articles[0]?.sku || 'ART-001');
  const [bdQty, setBdQty] = useState(5);
  const [bdDest, setBdDest] = useState(currentUser.nom);
  const [serviceInputs, setServiceInputs] = useState<Record<string, number>>({});
  const [accuseNames, setAccuseNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (allowedBdArticles.length > 0 && !allowedBdArticles.some((a) => a.sku === bdSku)) {
      setBdSku(allowedBdArticles[0].sku);
    }
  }, [currentUser.id, bdDeptId, state.articles]);

  // Inventaire
  const [invType, setInvType] = useState<'COMPLET' | 'PARTIEL' | 'OUVERTURE'>('COMPLET');
  const [comptages, setComptages] = useState<Record<string, { qte: number; prix?: number; motif?: string }>>({});
  const [invMotif, setInvMotif] = useState<Record<string, string>>({});

  const canSeePrices = !currentUser.roles.every((r) => r === 'DEMANDEUR');
  const allowedSubTabs = getAllowedStockSubTabs(state, currentUser);
  const effectiveSubTab: StockSubTab = allowedSubTabs.includes(subTab)
    ? subTab
    : allowedSubTabs[0] || 'stock';
  const allowRequestDistribution = canCreateDa(state, currentUser);
  const allowApproveDistribution = canApproveDistribution(state, currentUser);
  const allowServeDistribution = canServeDistribution(state, currentUser);

  if (allowedSubTabs.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Accès restreint : votre rôle n’a pas accès aux distributions ni au stock.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Distributions, Stock &amp; Inventaires</h1>
          <p className="text-sm text-slate-600 mt-1">
            Sorties internes, valorisation CUMP en trois compartiments et inventaires rapprochés
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          {[
            { id: 'distributions' as const, label: `Distributions (${state.distributions.length})` },
            { id: 'stock' as const, label: 'Stock & Mouvements' },
            { id: 'inventaires' as const, label: `Inventaires (${state.inventaires.length})` },
          ]
            .filter((t) => allowedSubTabs.includes(t.id))
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  effectiveSubTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>
      </div>

      {effectiveSubTab === 'distributions' && (
        <div className="space-y-6">
          {/* Demande directe */}
          {allowRequestDistribution && (
            <form
              onSubmit={(e) => {
              e.preventDefault();
              try {
                const res = creerDistributionDirecte(state, {
                  departementId: currentUser.departementId || 'DEP-1',
                  demandeurId: currentUser.id,
                  destinataireNom: bdDest,
                  lignes: [{ sku: bdSku, quantite: bdQty }],
                });
                onStateChange(res.state, `Demande de distribution directe ${res.distribution.numero} créée.`);
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Erreur création BD.');
              }
            }}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">Nouvelle demande de distribution directe</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {canRequestAllProducts
                  ? `Département Achats / Admin : accès à tous les produits (${allowedBdArticles.length}).`
                  : `Catalogue limité au département ${bdDeptId} (${allowedBdArticles.length} articles).`}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">Article</label>
                <select
                  value={bdSku}
                  onChange={(e) => setBdSku(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {allowedBdArticles.map((a) => (
                    <option key={a.sku} value={a.sku}>
                      {a.sku} — {a.libelle} (Dispo : {state.stock[a.sku]?.disponible ?? 0})
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Quantité (Dispo : {state.stock[bdSku]?.disponible ?? 0})
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, state.stock[bdSku]?.disponible ?? 0)}
                  value={bdQty}
                  onChange={(e) => setBdQty(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Destinataire</label>
                <input
                  type="text"
                  required
                  value={bdDest}
                  onChange={(e) => setBdDest(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
              >
                Demander la distribution
              </button>
            </div>
          </form>
          )}

          {/* Liste BD */}
          <div className="space-y-4">
            {state.distributions.map((bd) => (
              <div key={bd.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-slate-900">{bd.numero}</span>
                    <StatusLabel statut={bd.statut} />
                    <span className="text-xs text-slate-500">
                      Source : {bd.source} · {bd.departementId} · Destinataire : {bd.destinataireNom}
                    </span>
                  </div>
                  {bd.accuseReception && (
                    <span className="text-xs text-emerald-700">
                      Réceptionné par {bd.accuseReception.receptionnaireNom} le{' '}
                      {formatDateFr(bd.accuseReception.date)}
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500">
                        <th className="py-1.5 pr-3 font-medium">Article</th>
                        <th className="py-1.5 px-2 font-medium text-right">Prévue</th>
                        <th className="py-1.5 px-2 font-medium text-right">Déjà servie</th>
                        <th className="py-1.5 pl-2 font-medium text-right">Quantité à servir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {bd.lignes.map((l) => {
                        const rel = Math.max(0, l.quantitePrevue - l.quantiteServie);
                        return (
                          <tr key={l.id}>
                            <td className="py-2 pr-3 font-sans text-slate-800">{l.sku}</td>
                            <td className="py-2 px-2 text-right">{l.quantitePrevue}</td>
                            <td className="py-2 px-2 text-right text-emerald-700">{l.quantiteServie}</td>
                            <td className="py-2 pl-2 text-right">
                              {['APPROUVE', 'PARTIELLEMENT_SERVI'].includes(bd.statut) ? (
                                <input
                                  type="number"
                                  min={0}
                                  max={rel}
                                  value={serviceInputs[l.id] ?? rel}
                                  onChange={(e) =>
                                    setServiceInputs((p) => ({ ...p, [l.id]: Number(e.target.value) }))
                                  }
                                  className="w-20 px-2 py-1 text-xs border border-slate-300 rounded text-right"
                                />
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
                  {bd.statut === 'EN_ATTENTE_APPROBATION' && allowApproveDistribution && (
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const r = approuverDistributionDirecte(state, {
                            bdId: bd.id,
                            utilisateurId: currentUser.id,
                          });
                          onStateChange(r.state, `${bd.numero} approuvé et réservé en stock.`);
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Approbation refusée.');
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg"
                    >
                      Approuver la distribution
                    </button>
                  )}

                  {['APPROUVE', 'PARTIELLEMENT_SERVI'].includes(bd.statut) && allowServeDistribution && (
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const r = servirDistribution(state, {
                            bdId: bd.id,
                            magasinierId: currentUser.id,
                            lignesServies: bd.lignes.map((l) => ({
                              bdLigneId: l.id,
                              quantiteAServir:
                                serviceInputs[l.id] ?? Math.max(0, l.quantitePrevue - l.quantiteServie),
                            })),
                          });
                          onStateChange(r.state, `${bd.numero} servi (${r.distribution.statut}).`);
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Service impossible.');
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg"
                    >
                      Valider la sortie (Magasinier)
                    </button>
                  )}

                  {['PARTIELLEMENT_SERVI', 'SERVI'].includes(bd.statut) && !bd.accuseReception && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Nom du réceptionnaire"
                        value={accuseNames[bd.id] || ''}
                        onChange={(e) => setAccuseNames((p) => ({ ...p, [bd.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = accuserReceptionDistribution(state, {
                              bdId: bd.id,
                              receptionnaireNom: accuseNames[bd.id] || currentUser.nom,
                              utilisateurId: currentUser.id,
                            });
                            onStateChange(r.state, `Accusé de réception enregistré pour ${bd.numero}.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Erreur accusé.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                      >
                        Confirmer réception
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {effectiveSubTab === 'stock' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">État du stock (dépôt central)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3 font-medium">SKU &amp; Libellé</th>
                    <th className="py-2 px-2 font-medium">Emplacement</th>
                    <th className="py-2 px-2 font-medium text-right">Disponible</th>
                    <th className="py-2 px-2 font-medium text-right">Réservé</th>
                    <th className="py-2 px-2 font-medium text-right">Quarantaine</th>
                    <th className="py-2 px-2 font-medium text-right">CUMP</th>
                    <th className="py-2 pl-2 font-medium text-right">Valeur totale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {state.articles.map((art) => {
                    const stk = state.stock[art.sku] || {
                      disponible: 0,
                      reserve: 0,
                      quarantaine: 0,
                      cump: 0,
                      emplacement: '—',
                    };
                    const totalPhy = stk.disponible + stk.reserve + stk.quarantaine;
                    return (
                      <tr key={art.sku} className="hover:bg-slate-50">
                        <td className="py-3 pr-3 font-sans">
                          <span className="font-mono text-xs font-bold text-slate-900 mr-2">{art.sku}</span>
                          <span className="text-slate-700">{art.libelle}</span>
                        </td>
                        <td className="py-3 px-2 font-sans text-xs text-slate-500">{stk.emplacement}</td>
                        <td
                          className={`py-3 px-2 text-right font-semibold ${
                            stk.disponible <= art.seuilMinimum ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {stk.disponible}
                        </td>
                        <td className="py-3 px-2 text-right text-amber-700">{stk.reserve}</td>
                        <td className="py-3 px-2 text-right text-rose-700">{stk.quarantaine}</td>
                        <td className="py-3 px-2 text-right text-slate-800">
                          {canSeePrices ? formatAr(stk.cump) : '—'}
                        </td>
                        <td className="py-3 pl-2 text-right font-semibold text-slate-900">
                          {canSeePrices ? formatAr(totalPhy * stk.cump) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Mouvements de stock (journal en ajout seul — {state.mouvementsStock.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 px-2 font-medium">Type</th>
                    <th className="py-2 px-2 font-medium">SKU</th>
                    <th className="py-2 px-2 font-medium text-right">Qté</th>
                    <th className="py-2 px-2 font-medium text-right">CUMP</th>
                    <th className="py-2 px-2 font-medium">Source</th>
                    <th className="py-2 pl-2 font-medium">Motif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {state.mouvementsStock.slice(0, 30).map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 pr-3 text-slate-600">{formatDateFr(m.horodatage)}</td>
                      <td className="py-2 px-2 text-slate-800">{m.type}</td>
                      <td className="py-2 px-2 font-semibold">{m.sku}</td>
                      <td className={`py-2 px-2 text-right ${m.quantiteSignee >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {m.quantiteSignee > 0 ? `+${m.quantiteSignee}` : m.quantiteSignee}
                      </td>
                      <td className="py-2 px-2 text-right">{canSeePrices ? formatAr(m.cump) : '—'}</td>
                      <td className="py-2 px-2 text-slate-600">{m.documentSourceNumero}</td>
                      <td className="py-2 pl-2 font-sans text-slate-500">{m.motif || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {effectiveSubTab === 'inventaires' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4 w-full sm:w-auto min-w-0">
              <div className="w-full sm:w-auto min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">Type d’inventaire</label>
                <select
                  value={invType}
                  onChange={(e) => setInvType(e.target.value as 'COMPLET' | 'PARTIEL' | 'OUVERTURE')}
                  className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="COMPLET">Inventaire complet</option>
                  <option value="PARTIEL">Inventaire partiel</option>
                  <option value="OUVERTURE">Inventaire d’ouverture (stock initial)</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  try {
                    const r = ouvrirInventaire(state, {
                      type: invType,
                      perimetre: 'Dépôt central',
                      utilisateurId: currentUser.id,
                    });
                    onStateChange(r.state, `Inventaire ${r.inventaire.numero} ouvert.`);
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Ouverture refusée.');
                  }
                }}
                className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
              >
                Ouvrir un inventaire
              </button>
            </div>
          </div>

          {state.inventaires.map((inv) => (
            <div key={inv.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-bold text-slate-900">{inv.numero}</span>
                  <StatusLabel statut={inv.statut} />
                  <span className="text-xs text-slate-500">
                    {inv.type} · {inv.perimetre}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">SKU</th>
                      <th className="py-2 px-2 font-medium text-right">Théorique</th>
                      <th className="py-2 px-2 font-medium text-right">Compté</th>
                      <th className="py-2 px-2 font-medium text-right">Écart</th>
                      <th className="py-2 pl-2 font-medium">Motif écart</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {inv.lignes.map((l) => {
                      const entry = comptages[l.id] || {
                        qte: l.quantiteComptee ?? l.theoriqueAuComptage,
                        motif: l.motifEcart || 'erreur de comptage',
                      };
                      return (
                        <tr key={l.id}>
                          <td className="py-2 pr-3 font-semibold">{l.sku}</td>
                          <td className="py-2 px-2 text-right">{l.theoriqueAuComptage}</td>
                          <td className="py-2 px-2 text-right">
                            {inv.statut === 'EN_COURS' ? (
                              <input
                                type="number"
                                min={0}
                                value={entry.qte}
                                onChange={(e) =>
                                  setComptages((p) => ({
                                    ...p,
                                    [l.id]: { ...entry, qte: Number(e.target.value) },
                                  }))
                                }
                                className="w-20 px-2 py-1 border border-slate-300 rounded text-right"
                              />
                            ) : (
                              l.quantiteComptee
                            )}
                          </td>
                          <td className={`py-2 px-2 text-right ${l.ecart !== 0 ? 'text-amber-700 font-semibold' : ''}`}>
                            {l.ecart}
                          </td>
                          <td className="py-2 pl-2 font-sans">
                            {inv.statut === 'EN_COURS' ? (
                              <input
                                type="text"
                                value={entry.motif}
                                onChange={(e) =>
                                  setComptages((p) => ({
                                    ...p,
                                    [l.id]: { ...entry, motif: e.target.value },
                                  }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded w-full"
                              />
                            ) : (
                              l.motifEcart || '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
                {inv.statut === 'EN_COURS' && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const r = saisirComptageInventaire(state, {
                          inventaireId: inv.id,
                          compteurId: currentUser.id,
                          saisies: inv.lignes.map((l) => ({
                            sku: l.sku,
                            quantiteComptee: comptages[l.id]?.qte ?? l.theoriqueAuComptage,
                            motifEcart: comptages[l.id]?.motif || 'erreur de comptage',
                          })),
                        });
                        onStateChange(r.state, `Comptage ${inv.numero} rapproché.`);
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Erreur comptage.');
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg"
                  >
                    Valider le comptage et rapprocher
                  </button>
                )}

                {inv.statut === 'RAPPROCHE' && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <input
                      type="text"
                      placeholder="Motif (obligatoire si ADMIN approuve son comptage)"
                      value={invMotif[inv.id] || ''}
                      onChange={(e) => setInvMotif((p) => ({ ...p, [inv.id]: e.target.value }))}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg min-w-[240px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const r = approuverEtCloturerInventaire(state, {
                            inventaireId: inv.id,
                            approbateurId: currentUser.id,
                            motif: invMotif[inv.id],
                          });
                          onStateChange(r.state, `Inventaire ${inv.numero} approuvé et clôturé.`);
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Approbation inventaire refusée.');
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg"
                    >
                      Approuver et ajuster le stock
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
