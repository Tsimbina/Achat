import React, { useState } from 'react';
import { Sparkles, ArrowRight, Bell, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ProcurementState, Utilisateur } from '../domain/types';
import { calculerIndicateurs, calculerSuggestionsReappro, formatAr, formatDateFr } from '../domain/engine';
import {
  canAccessNavTab,
  canCreateDa,
  getAllowedIaSubTabs,
  getWorkspaceTitleForUser,
  type NavTab,
} from '../domain/permissions';
import { StatusLabel } from './StatusText';
import { postIaJson } from '../services/iaClient';

interface DashboardViewProps {
  state: ProcurementState;
  currentUser: Utilisateur;
  onNavigate: (tab: string) => void;
  onMarkNotifRead: (id: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  currentUser,
  onNavigate,
  onMarkNotifRead,
}) => {
  const ind = calculerIndicateurs(state);
  const reappro = calculerSuggestionsReappro(state);
  const canSeePrices = !currentUser.roles.every((r) => r === 'DEMANDEUR');
  const workspaceTitle = getWorkspaceTitleForUser(state, currentUser);
  const allowCreateDa = canCreateDa(state, currentUser);
  const allowAdmin = canAccessNavTab(state, currentUser, 'admin');
  const allowReapproIa = getAllowedIaSubTabs(state, currentUser).includes('reappro');
  const allowDemandes = canAccessNavTab(state, currentUser, 'demandes');

  const [iaSummary, setIaSummary] = useState<string | null>(null);
  const [iaLoading, setIaLoading] = useState(false);
  const [iaError, setIaError] = useState<string | null>(null);

  const handleGenerateSummary = async () => {
    setIaLoading(true);
    setIaError(null);
    try {
      const data = await postIaJson<{ synthese: string }>('/api/ia/executive-summary', {
        indicateurs: ind,
      });
      setIaSummary(data.synthese);
    } catch (err) {
      setIaError(err instanceof Error ? err.message : 'Service IA indisponible.');
    } finally {
      setIaLoading(false);
    }
  };

  const unreadNotifs = state.notifications.filter((n) => !n.lu).slice(0, 6);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tableau de bord — {workspaceTitle}</h1>
          <p className="text-sm text-slate-600 mt-1">
            Exercice {state.exercice} · Vue consolidée adaptée à votre rôle
          </p>
        </div>
        {allowCreateDa && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('demandes')}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Nouvelle demande d’achat
            </button>
          </div>
        )}
      </div>

      {/* Grille KPIs (sans cartes imbriquées, bordures 1px) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">Valeur du stock (CUMP)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {canSeePrices ? formatAr(ind.valeurStock) : 'Confidentiel'}
          </p>
          <p className="text-xs text-slate-500">
            {Object.keys(state.stock).length} articles suivis · {ind.quarantainesEnAttente} en quarantaine
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">Demandes &amp; Commandes</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {ind.daEnAttente} DA · {ind.bcEnCours} BC
          </p>
          <p className="text-xs text-slate-500">
            DA en attente d’approbation · BC en cours de réception
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">Factures à payer</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {canSeePrices ? formatAr(ind.montantAPayer) : `${ind.facturesAPayerCount} factures`}
          </p>
          <p className="text-xs text-slate-500">
            {ind.facturesAPayerCount} validées · {ind.facturesEnRetard} en retard d’échéance
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500">Qualité &amp; Délais</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {ind.tauxRefusPct} % · {ind.delaiMoyenFournisseurJours} j
          </p>
          <p className="text-xs text-slate-500">Taux de non-conformité · Délai fournisseur moyen</p>
        </div>
      </div>

      {/* Synthèse IA-08 (lecture seule) */}
      {canSeePrices && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Synthèse commentée (IA-08)</h2>
              <p className="text-xs text-slate-500">
                Lecture seule sur les indicateurs calculés par le serveur — aucune écriture automatique
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateSummary}
              disabled={iaLoading}
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{iaLoading ? 'Analyse en cours...' : 'Générer la synthèse IA'}</span>
            </button>
          </div>
          {iaError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">
              {iaError}
            </p>
          )}
          {iaSummary && (
            <div className="text-sm text-slate-700 whitespace-pre-line leading-relaxed border-t border-slate-100 pt-4">
              {iaSummary}
            </div>
          )}
        </div>
      )}

      {/* Suivi budgétaire par centre de coût & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Budgets par département</h2>
            {allowAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
              >
                Gérer les budgets
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 whitespace-nowrap">
                  <th className="py-2 pr-4 font-medium">Département</th>
                  <th className="py-2 px-3 font-medium text-right">Budget HT</th>
                  <th className="py-2 px-3 font-medium text-right">Engagé</th>
                  <th className="py-2 px-3 font-medium text-right">Réservé</th>
                  <th className="py-2 pl-3 font-medium text-right">Restant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ind.depensesParDepartement.map((d) => (
                  <tr key={d.departementId} className="hover:bg-slate-50">
                    <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">{d.nom}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {canSeePrices ? formatAr(d.budgetAnnuel) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {canSeePrices ? formatAr(d.engage) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                      {canSeePrices ? formatAr(d.reserve) : '—'}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                      {canSeePrices ? formatAr(d.restant) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {reappro.length > 0 && (
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Articles sous seuil minimum ({reappro.length})</span>
                </p>
                {allowReapproIa && (
                  <button
                    type="button"
                    onClick={() => onNavigate('ia')}
                    className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1"
                  >
                    <span>Propositions IA-06</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {reappro.map((r) => (
                  <p key={r.sku} className="text-xs text-slate-600 font-mono tabular-nums">
                    {r.sku} · {r.libelle} · Dispo {r.disponible} ≤ Min {r.seuilMinimum} (Suggestion : +{r.qteSuggeree})
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>Notifications récentes</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {unreadNotifs.length} non lues
            </span>
          </div>

          {unreadNotifs.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Aucune notification en attente.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {unreadNotifs.map((n) => (
                <li key={n.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-slate-800 leading-snug">{n.message}</p>
                    <p className="text-xs text-slate-500">
                      {formatDateFr(n.date)} · {n.roleCible || 'Personnel'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canAccessNavTab(state, currentUser, n.lienModule as NavTab) && (
                      <button
                        type="button"
                        onClick={() => onNavigate(n.lienModule)}
                        className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                      >
                        Ouvrir
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Marquer la notification ${n.documentNumero || n.id} comme lue`}
                      onClick={() => onMarkNotifRead(n.id)}
                      className="text-slate-400 hover:text-emerald-700 p-1"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Dernières demandes d'achat */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Dernières demandes d’achat</h2>
          {allowDemandes && (
            <button
              type="button"
              onClick={() => onNavigate('demandes')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Voir toutes les DA
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-4 font-medium">Numéro</th>
                <th className="py-2 px-3 font-medium">Type &amp; Département</th>
                <th className="py-2 px-3 font-medium">Date souhaitée</th>
                <th className="py-2 px-3 font-medium text-right">Montant HT</th>
                <th className="py-2 pl-3 font-medium">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.demandesAchat.slice(0, 5).map((da) => (
                <tr key={da.id} className="hover:bg-slate-50">
                  <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900">
                    {da.numero}
                  </td>
                  <td className="py-3 px-3 text-slate-700">
                    {da.type} · {da.departementId}
                  </td>
                  <td className="py-3 px-3 font-mono text-xs text-slate-600 tabular-nums">
                    {formatDateFr(da.dateSouhaitee)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                    {canSeePrices ? formatAr(da.montantTotalHt) : 'Confidentiel'}
                  </td>
                  <td className="py-3 pl-3">
                    <StatusLabel statut={da.statut} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
