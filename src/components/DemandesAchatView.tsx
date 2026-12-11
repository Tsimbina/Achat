import React, { useEffect, useState } from 'react';
import { Plus, Search, Trash2, Check, X, RotateCcw } from 'lucide-react';
import { DaType, ProcurementState, Utilisateur } from '../domain/types';
import {
  annulerDemandeAchat,
  calculerColorationStock,
  creerDemandeAchat,
  deciderDemandeAchat,
  formatAr,
  formatDateFr,
  getArticlesAutorises,
  retirerDemandeAchat,
  soumettreDemandeAchat,
  utilisateurPeutToutDemander,
} from '../domain/engine';
import { StatusLabel } from './StatusText';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
}

interface DraftLine {
  sku: string;
  quantiteDemandee: number;
  uniteSaisie: string;
  quantiteServieStock: number;
  prixEstimeHt: number;
}

export const DemandesAchatView: React.FC<Props> = ({ state, currentUser, onStateChange, onError }) => {
  const [filtreStatut, setFiltreStatut] = useState('TOUS');
  const [recherche, setRecherche] = useState('');
  const [showForm, setShowForm] = useState(false);

  const todayStr = new Date().toISOString().slice(0, 10);
  const defaultFutureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const [typeDa, setTypeDa] = useState<DaType>('DEPARTEMENT');
  const [departementId, setDepartementId] = useState(currentUser.departementId || 'DEP-1');
  const [dateSouhaitee, setDateSouhaitee] = useState(defaultFutureDate);
  const [justification, setJustification] = useState('');

  const canRequestAllProducts = utilisateurPeutToutDemander(state, currentUser);
  const effectiveDeptId =
    typeDa === 'STOCK'
      ? 'DEP-STOCK'
      : canRequestAllProducts
        ? departementId
        : currentUser.departementId || departementId;
  const allowedArticles = getArticlesAutorises(state, currentUser.id, effectiveDeptId, typeDa);
  const firstArt = allowedArticles[0] || state.articles[0];

  const [lignes, setLignes] = useState<DraftLine[]>([
    {
      sku: firstArt?.sku || 'ART-001',
      quantiteDemandee: 10,
      uniteSaisie: firstArt?.uniteBase || 'rame',
      quantiteServieStock: Math.min(10, state.stock[firstArt?.sku || 'ART-001']?.disponible ?? 0),
      prixEstimeHt: firstArt?.dernierPrixHt || 18000,
    },
  ]);

  useEffect(() => {
    if (!canRequestAllProducts && currentUser.departementId && departementId !== currentUser.departementId) {
      setDepartementId(currentUser.departementId);
    }
  }, [canRequestAllProducts, currentUser.departementId, departementId]);

  useEffect(() => {
    const allowedSet = new Set(allowedArticles.map((a) => a.sku));
    const fallback = allowedArticles[0];
    if (!fallback) return;
    setLignes((prev) =>
      prev.map((l) => {
        if (allowedSet.has(l.sku)) return l;
        const dispo = state.stock[fallback.sku]?.disponible ?? 0;
        return {
          ...l,
          sku: fallback.sku,
          uniteSaisie: fallback.uniteBase,
          quantiteServieStock: typeDa === 'STOCK' ? 0 : Math.min(l.quantiteDemandee, dispo),
          prixEstimeHt: fallback.dernierPrixHt || 10000,
        };
      })
    );
  }, [currentUser.id, effectiveDeptId, typeDa, state.articles]);

  const [motifAction, setMotifAction] = useState<Record<string, string>>({});

  const canSeePrices = !currentUser.roles.every((r) => r === 'DEMANDEUR');
  const canCreateStock = currentUser.roles.some((r) => ['ACHAT', 'MAGASINIER', 'ADMIN'].includes(r));

  const visibleDas = state.demandesAchat.filter((da) => {
    // RG 5.3 Visibilité des DA
    const canSeeAll = currentUser.roles.some((r) => ['ACHAT', 'ADMIN', 'FINANCE', 'MAGASINIER'].includes(r));
    if (!canSeeAll && da.departementId !== currentUser.departementId && da.demandeurId !== currentUser.id) {
      return false;
    }
    if (filtreStatut !== 'TOUS' && da.statut !== filtreStatut) return false;
    if (recherche.trim()) {
      const q = recherche.toLowerCase();
      return da.numero.toLowerCase().includes(q) || da.justification.toLowerCase().includes(q);
    }
    return true;
  });

  const handleArticleChange = (idx: number, sku: string) => {
    const art = state.articles.find((a) => a.sku === sku);
    if (!art) return;
    const dispo = state.stock[sku]?.disponible ?? 0;
    setLignes((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              sku,
              uniteSaisie: art.uniteBase,
              quantiteServieStock: typeDa === 'STOCK' ? 0 : Math.min(l.quantiteDemandee, dispo),
              prixEstimeHt: art.dernierPrixHt || 10000,
            }
          : l
      )
    );
  };

  const handleQtyChange = (idx: number, qty: number) => {
    setLignes((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const dispo = state.stock[l.sku]?.disponible ?? 0;
        const safeQty = Math.max(1, qty);
        return {
          ...l,
          quantiteDemandee: safeQty,
          quantiteServieStock: typeDa === 'STOCK' ? 0 : Math.min(safeQty, dispo),
        };
      })
    );
  };

  const handleCreate = (e: React.FormEvent, submitImmediately: boolean) => {
    e.preventDefault();
    try {
      const created = creerDemandeAchat(state, {
        type: typeDa,
        departementId: effectiveDeptId,
        demandeurId: currentUser.id,
        dateSouhaitee,
        justification,
        lignes,
        operationId: `da-create-${Date.now()}`,
      });
      let nextState = created.state;
      let msg = `Demande ${created.da.numero} créée en brouillon.`;
      if (submitImmediately) {
        const submitted = soumettreDemandeAchat(nextState, {
          daId: created.da.id,
          utilisateurId: currentUser.id,
          version: created.da.version,
          operationId: `da-sub-${Date.now()}`,
        });
        nextState = submitted.state;
        msg = `Demande ${submitted.da.numero} créée et soumise pour approbation.`;
      }
      onStateChange(nextState, msg);
      setShowForm(false);
      setJustification('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur création DA.');
    }
  };

  const runAction = (fn: () => { state: ProcurementState; message: string }) => {
    try {
      const res = fn();
      onStateChange(res.state, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Opération refusée.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Demandes d’achat</h1>
          <p className="text-sm text-slate-600 mt-1">
            Saisie avec coloration de stock, répartition servi/à acheter et circuit d’approbation budgétaire
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{showForm ? 'Fermer le formulaire' : 'Créer une demande d’achat'}</span>
        </button>
      </div>

      {/* Formulaire de création */}
      {showForm && (
        <form
          onSubmit={(e) => handleCreate(e, true)}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <h2 className="text-base font-semibold text-slate-900">Nouvelle demande d’achat</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="min-w-0">
              <label htmlFor="da-type" className="block text-xs font-medium text-slate-700 mb-1">
                Type de demande
              </label>
              <select
                id="da-type"
                value={typeDa}
                onChange={(e) => setTypeDa(e.target.value as DaType)}
                className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="DEPARTEMENT">Département</option>
                {canCreateStock && <option value="STOCK">Stock central (réapprovisionnement)</option>}
              </select>
            </div>

            <div className="min-w-0">
              <label htmlFor="da-dept" className="block text-xs font-medium text-slate-700 mb-1">
                Département imputé
              </label>
              <select
                id="da-dept"
                value={effectiveDeptId}
                disabled={typeDa === 'STOCK' || (!canRequestAllProducts && Boolean(currentUser.departementId))}
                onChange={(e) => setDepartementId(e.target.value)}
                className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
              >
                {state.departements
                  .filter((d) => (typeDa === 'STOCK' ? d.id === 'DEP-STOCK' : d.id !== 'DEP-STOCK'))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nom}
                    </option>
                  ))}
              </select>
            </div>

            <div className="min-w-0">
              <label htmlFor="da-date" className="block text-xs font-medium text-slate-700 mb-1">
                Date souhaitée
              </label>
              <input
                id="da-date"
                type="date"
                required
                min={todayStr}
                value={dateSouhaitee}
                onChange={(e) => setDateSouhaitee(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="da-justif" className="block text-xs font-medium text-slate-700 mb-1">
              Justification métier (obligatoire)
            </label>
            <input
              id="da-justif"
              type="text"
              required
              placeholder="Ex. Besoin trimestriel pour le service opérations"
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium text-slate-900">Lignes d’articles</h3>
                <p className="text-xs text-slate-500">
                  {canRequestAllProducts
                    ? `Département Achats / Admin : accès à tous les produits (${allowedArticles.length} articles disponibles).`
                    : `Produits autorisés pour ${effectiveDeptId} (${allowedArticles.length} articles) — seul le département Achats peut tout demander.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setLignes((prev) => [
                    ...prev,
                    {
                      sku: firstArt?.sku || 'ART-001',
                      quantiteDemandee: 1,
                      uniteSaisie: firstArt?.uniteBase || 'rame',
                      quantiteServieStock: 0,
                      prixEstimeHt: firstArt?.dernierPrixHt || 10000,
                    },
                  ])
                }
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                + Ajouter une ligne
              </button>
            </div>

            {lignes.map((l, idx) => {
              const art = state.articles.find((a) => a.sku === l.sku);
              const dispo = state.stock[l.sku]?.disponible ?? 0;
              const col = calculerColorationStock(dispo, l.quantiteDemandee);
              const colorClass =
                col.couleur === 'VERT'
                  ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  : col.couleur === 'ORANGE'
                    ? 'text-amber-800 bg-amber-50 border-amber-200'
                    : 'text-slate-600 bg-slate-50 border-slate-200';

              return (
                <div key={idx} className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                    <div className="sm:col-span-2 min-w-0">
                      <label className="block text-xs text-slate-600 mb-1">Article</label>
                      <select
                        aria-label={`Article ligne ${idx + 1}`}
                        value={l.sku}
                        onChange={(e) => handleArticleChange(idx, e.target.value)}
                        className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {allowedArticles.map((a) => (
                          <option key={a.sku} value={a.sku}>
                            {a.sku} — {a.libelle} ({a.uniteBase})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Demandé ({art?.uniteBase})</label>
                      <input
                        aria-label={`Quantité demandée ligne ${idx + 1}`}
                        type="number"
                        min={1}
                        value={l.quantiteDemandee}
                        onChange={(e) => handleQtyChange(idx, Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Servi depuis stock</label>
                      <input
                        aria-label={`Quantité servie stock ligne ${idx + 1}`}
                        type="number"
                        min={0}
                        max={Math.min(dispo, l.quantiteDemandee)}
                        disabled={typeDa === 'STOCK'}
                        value={l.quantiteServieStock}
                        onChange={(e) =>
                          setLignes((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, quantiteServieStock: Number(e.target.value) } : x
                            )
                          )
                        }
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg disabled:bg-slate-100"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <label className="block text-xs text-slate-600 mb-1">Prix estimé HT</label>
                        <input
                          aria-label={`Prix estimé HT ligne ${idx + 1}`}
                          type="number"
                          min={1}
                          value={l.prixEstimeHt}
                          onChange={(e) =>
                            setLignes((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, prixEstimeHt: Number(e.target.value) } : x
                              )
                            )
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                        />
                      </div>
                      {lignes.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Supprimer ligne ${idx + 1}`}
                          onClick={() => setLignes((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 text-slate-400 hover:text-rose-700"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* RG-DA-04 Coloration stock */}
                  <div className={`px-3 py-2 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${colorClass}`}>
                    <span className="font-medium">{col.libelle}</span>
                    <span className="font-mono tabular-nums">
                      À acheter : {Math.max(0, l.quantiteDemandee - l.quantiteServieStock)} {art?.uniteBase}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={(e) => handleCreate(e, false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Enregistrer en brouillon
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              Créer et soumettre
            </button>
          </div>
        </form>
      )}

      {/* Barre de recherche et filtres */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
          <input
            type="search"
            aria-label="Rechercher une demande d'achat"
            placeholder="Rechercher par numéro ou justification..."
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div className="flex flex-wrap gap-1 bg-slate-100 p-1 rounded-lg">
          {['TOUS', 'BROUILLON', 'SOUMISE', 'APPROUVEE', 'EN_TRAITEMENT', 'CLOTUREE'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFiltreStatut(st)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filtreStatut === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'TOUS' ? 'Toutes' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Liste des DA */}
      <div className="space-y-4">
        {visibleDas.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Aucune demande d’achat correspondante.
          </div>
        ) : (
          visibleDas.map((da) => {
            const dept = state.departements.find((d) => d.id === da.departementId);
            const demandeur = state.utilisateurs.find((u) => u.id === da.demandeurId);
            const etapeCourante = da.etapes.find((e) => e.decision === 'EN_ATTENTE');

            return (
              <div key={da.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900">{da.numero}</span>
                      <StatusLabel statut={da.statut} />
                      <span className="text-xs text-slate-500">
                        {da.type} · {dept?.nom || da.departementId} · Demandeur : {demandeur?.nom} · Souhaitée le{' '}
                        {formatDateFr(da.dateSouhaitee)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700">{da.justification}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-slate-500">Total estimé HT</p>
                    <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                      {canSeePrices ? formatAr(da.montantTotalHt) : 'Confidentiel'}
                    </p>
                  </div>
                </div>

                {/* Lignes de la DA */}
                <div className="overflow-x-auto border-t border-slate-100 pt-3">
                  <table className="w-full min-w-[540px] text-xs text-left">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-100 whitespace-nowrap">
                        <th className="py-1.5 pr-3 font-medium">Article</th>
                        <th className="py-1.5 px-2 font-medium text-right">Demandée</th>
                        <th className="py-1.5 px-2 font-medium text-right">Servie stock</th>
                        <th className="py-1.5 px-2 font-medium text-right">À acheter</th>
                        <th className="py-1.5 px-2 font-medium text-right">Commandée</th>
                        <th className="py-1.5 pl-2 font-medium text-right">Distribuée</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {da.lignes.map((l) => {
                        const art = state.articles.find((a) => a.sku === l.sku);
                        return (
                          <tr key={l.id}>
                            <td className="py-2 pr-3 font-sans text-slate-800 whitespace-nowrap">
                              {l.sku} · {art?.libelle}
                            </td>
                            <td className="py-2 px-2 text-right whitespace-nowrap">{l.quantiteDemandee}</td>
                            <td className="py-2 px-2 text-right text-emerald-700 whitespace-nowrap">{l.quantiteServieStock}</td>
                            <td className="py-2 px-2 text-right text-amber-700 whitespace-nowrap">{l.quantiteAAcheter}</td>
                            <td className="py-2 px-2 text-right whitespace-nowrap">{l.quantiteCommandee}</td>
                            <td className="py-2 pl-2 text-right whitespace-nowrap">{l.quantiteDistribuee}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Étapes d'approbation & Actions */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="text-xs text-slate-600 space-y-1">
                    {da.etapes.map((et) => (
                      <div key={et.etape}>
                        Étape {et.etape} : {et.libelle} —{' '}
                        <span className="font-semibold">
                          {et.decision === 'EN_ATTENTE' ? 'En attente' : et.decision}
                        </span>
                      </div>
                    ))}
                    {da.motifRejetOuAnnulation && (
                      <div className="text-rose-700">Motif : {da.motifRejetOuAnnulation}</div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {da.statut === 'BROUILLON' && da.demandeurId === currentUser.id && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() => {
                            const r = soumettreDemandeAchat(state, {
                              daId: da.id,
                              utilisateurId: currentUser.id,
                              version: da.version,
                              operationId: `sub-${da.id}-${Date.now()}`,
                            });
                            return { state: r.state, message: `${da.numero} soumise pour approbation.` };
                          })
                        }
                        className="px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg whitespace-nowrap"
                      >
                        Soumettre
                      </button>
                    )}

                    {da.statut === 'SOUMISE' &&
                      (da.demandeurId === currentUser.id || currentUser.roles.includes('ADMIN')) && (
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => {
                              const r = retirerDemandeAchat(state, {
                                daId: da.id,
                                utilisateurId: currentUser.id,
                                version: da.version,
                                motif: motifAction[da.id],
                              });
                              return { state: r.state, message: `${da.numero} retirée en brouillon.` };
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retirer</span>
                        </button>
                      )}

                    {da.statut === 'SOUMISE' && etapeCourante && (
                      <>
                        <input
                          type="text"
                          aria-label={`Motif décision ${da.numero}`}
                          placeholder="Motif (rejet, dépassement, 2e étape ou retrait ADMIN)"
                          value={motifAction[da.id] || ''}
                          onChange={(e) => setMotifAction((m) => ({ ...m, [da.id]: e.target.value }))}
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-60 max-w-full"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => {
                              const r = deciderDemandeAchat(state, {
                                daId: da.id,
                                utilisateurId: currentUser.id,
                                decision: 'APPROUVEE',
                                motif: motifAction[da.id],
                                version: da.version,
                                operationId: `app-${da.id}-${etapeCourante.etape}-${Date.now()}`,
                              });
                              return {
                                state: r.state,
                                message: `${da.numero} : étape ${etapeCourante.etape} approuvée${r.bdCree ? ` (BD ${r.bdCree.numero} créé)` : ''}.`,
                              };
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Approuver</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => {
                              const r = deciderDemandeAchat(state, {
                                daId: da.id,
                                utilisateurId: currentUser.id,
                                decision: 'REJETEE',
                                motif: motifAction[da.id] || '',
                                version: da.version,
                                operationId: `rej-${da.id}-${Date.now()}`,
                              });
                              return { state: r.state, message: `${da.numero} rejetée.` };
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-rose-700 hover:bg-rose-800 text-white rounded-lg whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Rejeter</span>
                        </button>
                      </>
                    )}

                    {['BROUILLON', 'APPROUVEE'].includes(da.statut) &&
                      (da.demandeurId === currentUser.id ||
                        currentUser.roles.some((r) => ['ACHAT', 'ADMIN'].includes(r))) && (
                        <>
                          <input
                            type="text"
                            aria-label={`Motif annulation ${da.numero}`}
                            placeholder="Motif d’annulation obligatoire"
                            value={motifAction[da.id] || ''}
                            onChange={(e) => setMotifAction((m) => ({ ...m, [da.id]: e.target.value }))}
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-52 max-w-full"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              runAction(() => {
                                const r = annulerDemandeAchat(state, {
                                  daId: da.id,
                                  utilisateurId: currentUser.id,
                                  motif: motifAction[da.id] || '',
                                });
                                return { state: r.state, message: `${da.numero} annulée.` };
                              })
                            }
                            className="px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 whitespace-nowrap"
                          >
                            Annuler la DA
                          </button>
                        </>
                      )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
