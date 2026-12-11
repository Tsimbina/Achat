import React, { useEffect, useState } from 'react';
import { Shield, Users, Sliders, ScrollText, Plus } from 'lucide-react';
import { Article, Fournisseur, ProcurementState, ROLE_LABELS, RoleCode, Utilisateur } from '../domain/types';
import {
  appendAudit,
  calculerBudgetRestant,
  cloneState,
  creerDelegation,
  formatAr,
  formatDateFr,
  hasAnyRole,
  mettreAJourParametres,
} from '../domain/engine';
import { canAccessNavTab } from '../domain/permissions';
import { StatusLabel } from './StatusText';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
}

export const AdminAuditView: React.FC<Props> = ({ state, currentUser, onStateChange, onError }) => {
  const [subTab, setSubTab] = useState<'referentiels' | 'utilisateurs' | 'parametres' | 'audit'>('referentiels');
  const isAdmin = currentUser.roles.includes('ADMIN');

  // Nouvel article
  const [newSku, setNewSku] = useState('');
  const [newLibelle, setNewLibelle] = useState('');
  const [newFamille, setNewFamille] = useState('Fournitures');
  const [newUnite, setNewUnite] = useState('Unité');
  const [newMin, setNewMin] = useState(5);
  const [newMax, setNewMax] = useState(50);
  const [newDeptScope, setNewDeptScope] = useState('DEP-1');

  // Nouveau fournisseur
  const [newFrnCode, setNewFrnCode] = useState('');
  const [newFrnNom, setNewFrnNom] = useState('');
  const [newFrnEmail, setNewFrnEmail] = useState('');
  const [newFrnTva, setNewFrnTva] = useState(0.2);

  // Délégation (RG-APP-05)
  const [delDelegantId, setDelDelegantId] = useState(state.utilisateurs[1]?.id || 'u-chef-dep1');
  const [delDelegataireId, setDelDelegataireId] = useState(state.utilisateurs[2]?.id || 'u-achat');
  const [delRole, setDelRole] = useState<RoleCode>('CHEF_SERVICE');
  const [delDebut, setDelDebut] = useState(() => new Date().toISOString().slice(0, 10));
  const [delFin, setDelFin] = useState(() => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));

  // Paramètres
  const [seuilS1, setSeuilS1] = useState(state.parametres.seuilS1);
  const [seuilS2, setSeuilS2] = useState(state.parametres.seuilS2Concurrence);
  const [tolPrixPct, setTolPrixPct] = useState(Math.round(state.parametres.tolerancePrixPct * 100));
  const [pondPrix, setPondPrix] = useState(state.parametres.ponderationPrix);
  const [pondDelai, setPondDelai] = useState(state.parametres.ponderationDelai);
  const [pondPaiement, setPondPaiement] = useState(state.parametres.ponderationPaiement);

  useEffect(() => {
    setSeuilS1(state.parametres.seuilS1);
    setSeuilS2(state.parametres.seuilS2Concurrence);
    setTolPrixPct(Math.round(state.parametres.tolerancePrixPct * 100));
    setPondPrix(state.parametres.ponderationPrix);
    setPondDelai(state.parametres.ponderationDelai);
    setPondPaiement(state.parametres.ponderationPaiement);
  }, [state.parametres]);

  // Filtre journal d'audit
  const [auditSearch, setAuditSearch] = useState('');

  const handleAddArticle = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const next = cloneState(state);
      const roleUtilise = hasAnyRole(next, currentUser.id, ['ADMIN']);
      const skuClean = newSku.trim().toUpperCase();
      if (!skuClean || !newLibelle.trim()) throw new Error('SKU et libellé obligatoires.');
      if (next.articles.some((a) => a.sku === skuClean)) {
        throw new Error(`Le SKU ${skuClean} existe déjà (RG-REF-01 : identifiant immuable).`);
      }
      const departementsAutorises =
        newDeptScope === 'ACHAT_ONLY'
          ? []
          : newDeptScope === 'ALL_DEPTS'
            ? next.departements.filter((d) => d.id !== 'DEP-STOCK').map((d) => d.id)
            : [newDeptScope];
      const art: Article = {
        sku: skuClean,
        libelle: newLibelle.trim(),
        famille: newFamille.trim() || 'Général',
        uniteBase: newUnite.trim() || 'Unité',
        conversions: [],
        suiviLot: false,
        suiviSerie: false,
        seuilMinimum: newMin,
        seuilMaximum: newMax,
        actif: true,
        departementsAutorises,
      };
      next.articles.push(art);
      next.stock[skuClean] = {
        sku: skuClean,
        disponible: 0,
        reserve: 0,
        quarantaine: 0,
        cump: 0,
        emplacement: 'MAG-CENTRAL',
        version: 1,
      };
      appendAudit(next, {
        utilisateurId: currentUser.id,
        roleUtilise,
        source: 'INTERFACE',
        action: 'CREATION_ARTICLE',
        entite: 'ARTICLE',
        numero: skuClean,
        valeurApres: art,
        operationId: `op-art-${Date.now()}`,
      });
      setNewSku('');
      setNewLibelle('');
      onStateChange(next, `Article ${skuClean} ajouté au référentiel.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur création article.');
    }
  };

  const handleAddFournisseur = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const next = cloneState(state);
      const roleUtilise = hasAnyRole(next, currentUser.id, ['ADMIN']);
      if (!newFrnCode.trim() || !newFrnNom.trim()) throw new Error('Code et raison sociale requis.');
      const id = newFrnCode.trim().toUpperCase();
      if (next.fournisseurs.some((f) => f.id === id || f.code === id)) {
        throw new Error('Code fournisseur déjà existant.');
      }
      const frn: Fournisseur = {
        id,
        code: id,
        raisonSociale: newFrnNom.trim(),
        nifStat: 'NIF-A-COMPLETER',
        email: newFrnEmail.trim() || 'contact@fournisseur.mg',
        creditPaiementJours: 30,
        tauxTva: newFrnTva,
        exonereTva: newFrnTva === 0,
        statut: 'ACTIF',
      };
      next.fournisseurs.push(frn);
      appendAudit(next, {
        utilisateurId: currentUser.id,
        roleUtilise,
        source: 'INTERFACE',
        action: 'CREATION_FOURNISSEUR',
        entite: 'FOURNISSEUR',
        numero: id,
        valeurApres: frn,
        operationId: `op-frn-${Date.now()}`,
      });
      setNewFrnCode('');
      setNewFrnNom('');
      setNewFrnEmail('');
      onStateChange(next, `Fournisseur ${frn.raisonSociale} ajouté.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur création fournisseur.');
    }
  };

  const handleToggleFournisseurStatut = (frnId: string, statut: 'ACTIF' | 'BLOQUE' | 'INACTIF') => {
    try {
      const next = cloneState(state);
      const roleUtilise = hasAnyRole(next, currentUser.id, ['ADMIN']);
      const frn = next.fournisseurs.find((f) => f.id === frnId);
      if (!frn) return;
      const avant = frn.statut;
      frn.statut = statut;
      appendAudit(next, {
        utilisateurId: currentUser.id,
        roleUtilise,
        source: 'INTERFACE',
        action: 'STATUT_FOURNISSEUR',
        entite: 'FOURNISSEUR',
        numero: frn.code,
        valeurAvant: avant,
        valeurApres: statut,
        operationId: `op-frn-st-${Date.now()}`,
      });
      onStateChange(next, `Fournisseur ${frn.raisonSociale} passé au statut ${statut}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Modification impossible.');
    }
  };

  const handleCreateDelegation = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const delegant = state.utilisateurs.find((u) => u.id === delDelegantId);
      const res = creerDelegation(state, {
        delegantId: delDelegantId,
        delegataireId: delDelegataireId,
        role: delRole,
        departementId: delegant?.departementId ?? undefined,
        dateDebut: delDebut,
        dateFin: delFin,
        auteurId: currentUser.id,
      });
      onStateChange(res.state, 'Délégation de pouvoir enregistrée.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur création délégation.');
    }
  };

  const handleSaveParametres = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (pondPrix + pondDelai + pondPaiement !== 100) {
        throw new Error('La somme des pondérations (Prix + Délai + Paiement) doit valoir 100 %.');
      }
      const next = mettreAJourParametres(state, {
        auteurId: currentUser.id,
        updates: {
          seuilS1,
          seuilS2Concurrence: seuilS2,
          tolerancePrixPct: tolPrixPct / 100,
          ponderationPrix: pondPrix,
          ponderationDelai: pondDelai,
          ponderationPaiement: pondPaiement,
        },
      });
      onStateChange(next, `Paramètres mis à jour (version ${next.parametres.version}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Modification réservée au rôle ADMIN.');
    }
  };

  const filteredAudit = state.journalAudit.filter((entry) => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.entite.toLowerCase().includes(q) ||
      (entry.numero || '').toLowerCase().includes(q) ||
      entry.utilisateurId.toLowerCase().includes(q) ||
      (entry.motif || '').toLowerCase().includes(q)
    );
  });

  if (!canAccessNavTab(state, currentUser, 'admin')) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Accès restreint : l’administration, les référentiels et le journal d’audit sont réservés aux rôles Administration, Finance et Achats.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Administration &amp; Journal d’audit</h1>
          <p className="text-sm text-slate-600 mt-1">
            Référentiels, habilitations (8 rôles), paramètres versionnés et piste d’audit immuable
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'referentiels', label: 'Référentiels', Icon: Shield },
            { id: 'utilisateurs', label: 'Utilisateurs & Délégations', Icon: Users },
            { id: 'parametres', label: `Paramètres (v${state.parametres.version})`, Icon: Sliders },
            { id: 'audit', label: `Journal (${state.journalAudit.length})`, Icon: ScrollText },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <t.Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {subTab === 'referentiels' && (
        <div className="space-y-6">
          {/* Articles */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Référentiel Articles</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4 font-medium">SKU</th>
                    <th className="py-2 px-3 font-medium">Libellé</th>
                    <th className="py-2 px-3 font-medium">Département autorisé</th>
                    <th className="py-2 px-3 font-medium">Unité &amp; Conversions</th>
                    <th className="py-2 px-3 font-medium text-right">Seuils Min / Max</th>
                    <th className="py-2 pl-3 font-medium">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.articles.map((a) => {
                    const scopeLabel = !a.departementsAutorises || a.departementsAutorises.length === 0
                      ? 'Achats uniquement'
                      : a.departementsAutorises
                          .map((id) => state.departements.find((d) => d.id === id)?.code || id)
                          .join(', ');
                    return (
                    <tr key={a.sku} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900">{a.sku}</td>
                      <td className="py-3 px-3 text-slate-800">{a.libelle}</td>
                      <td className="py-3 px-3 text-xs text-slate-700 font-medium">{scopeLabel}</td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {a.uniteBase}
                        {a.conversions.length > 0 &&
                          ` · ${a.conversions.map((c) => `1 ${c.unite} = ${c.facteurVersBase}`).join(', ')}`}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                        {a.seuilMinimum} / {a.seuilMaximum}
                      </td>
                      <td className="py-3 pl-3 text-xs font-medium text-emerald-700">
                        {a.actif ? 'Actif' : 'Désactivé'}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {isAdmin && (
              <form onSubmit={handleAddArticle} className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-7 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU</label>
                  <input
                    type="text"
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="ART-018"
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Libellé</label>
                  <input
                    type="text"
                    value={newLibelle}
                    onChange={(e) => setNewLibelle(e.target.value)}
                    placeholder="Nouvel article métier"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Département</label>
                  <select
                    value={newDeptScope}
                    onChange={(e) => setNewDeptScope(e.target.value)}
                    className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {state.departements
                      .filter((d) => d.id !== 'DEP-STOCK' && d.id !== 'DEP-ACHAT')
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nom}
                        </option>
                      ))}
                    <option value="ACHAT_ONLY">Achats uniquement</option>
                    <option value="ALL_DEPTS">Tous les départements</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unité de base</label>
                  <input
                    type="text"
                    value={newUnite}
                    onChange={(e) => {
                      setNewUnite(e.target.value);
                      setNewFamille('Fournitures');
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Min / Max</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={0}
                      value={newMin}
                      onChange={(e) => setNewMin(Number(e.target.value))}
                      className="w-1/2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                    <input
                      type="number"
                      min={1}
                      value={newMax}
                      onChange={(e) => setNewMax(Number(e.target.value))}
                      className="w-1/2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ajouter</span>
                </button>
              </form>
            )}
          </div>

          {/* Fournisseurs */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Fournisseurs référencés</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4 font-medium">Code</th>
                    <th className="py-2 px-3 font-medium">Raison sociale</th>
                    <th className="py-2 px-3 font-medium">Email</th>
                    <th className="py-2 px-3 font-medium text-right">TVA / Crédit</th>
                    <th className="py-2 px-3 font-medium">Statut</th>
                    {isAdmin && <th className="py-2 pl-3 font-medium text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.fournisseurs.map((f) => (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900">{f.code}</td>
                      <td className="py-3 px-3 text-slate-800">{f.raisonSociale}</td>
                      <td className="py-3 px-3 text-xs text-slate-600">{f.email}</td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                        {Math.round(f.tauxTva * 100)} % · {f.creditPaiementJours} j
                      </td>
                      <td className="py-3 px-3">
                        <StatusLabel statut={f.statut} />
                      </td>
                      {isAdmin && (
                        <td className="py-3 pl-3 text-right space-x-2">
                          {f.statut !== 'ACTIF' && (
                            <button
                              type="button"
                              onClick={() => handleToggleFournisseurStatut(f.id, 'ACTIF')}
                              className="text-xs font-medium text-emerald-700 hover:underline"
                            >
                              Activer
                            </button>
                          )}
                          {f.statut !== 'BLOQUE' && (
                            <button
                              type="button"
                              onClick={() => handleToggleFournisseurStatut(f.id, 'BLOQUE')}
                              className="text-xs font-medium text-rose-700 hover:underline"
                            >
                              Bloquer
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {isAdmin && (
              <form onSubmit={handleAddFournisseur} className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input
                    type="text"
                    value={newFrnCode}
                    onChange={(e) => setNewFrnCode(e.target.value)}
                    placeholder="FRN-D"
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Raison sociale</label>
                  <input
                    type="text"
                    value={newFrnNom}
                    onChange={(e) => setNewFrnNom(e.target.value)}
                    placeholder="Madagascar Bureau SARL"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={newFrnEmail}
                    onChange={(e) => setNewFrnEmail(e.target.value)}
                    placeholder="devis@exemple.mg"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">TVA</label>
                  <select
                    value={newFrnTva}
                    onChange={(e) => setNewFrnTva(Number(e.target.value))}
                    className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value={0.2}>20 %</option>
                    <option value={0}>0 % (Exonéré)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ajouter</span>
                </button>
              </form>
            )}
          </div>

          {/* Budgets */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Départements &amp; Enveloppes budgétaires</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4 font-medium">Département</th>
                    <th className="py-2 px-3 font-medium text-right">Budget annuel HT</th>
                    <th className="py-2 px-3 font-medium text-right">Engagé</th>
                    <th className="py-2 px-3 font-medium text-right">Réservé</th>
                    <th className="py-2 pl-3 font-medium text-right">Solde restant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.budgets.map((b) => {
                    const dep = state.departements.find((d) => d.id === b.departementId);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="py-3 pr-4 font-medium text-slate-900">
                          {dep?.nom || b.departementId} ({b.exercice})
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{formatAr(b.montantAnnuelHt)}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{formatAr(b.engage)}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">{formatAr(b.reserve)}</td>
                        <td className="py-3 pl-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {formatAr(calculerBudgetRestant(b))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'utilisateurs' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Comptes utilisateurs &amp; Rôles (Section 5.1)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4 font-medium">Nom</th>
                    <th className="py-2 px-3 font-medium">Email</th>
                    <th className="py-2 px-3 font-medium">Département</th>
                    <th className="py-2 px-3 font-medium">Rôles</th>
                    <th className="py-2 pl-3 font-medium">État</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.utilisateurs.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 font-medium text-slate-900">{u.nom}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600">{u.email}</td>
                      <td className="py-3 px-3 text-xs text-slate-600">{u.departementId || 'Transverse'}</td>
                      <td className="py-3 px-3 text-xs text-slate-800">
                        {u.roles.map((r) => ROLE_LABELS[r]).join(' · ')}
                      </td>
                      <td className="py-3 pl-3 text-xs font-medium text-emerald-700">
                        {u.actif ? 'Actif' : 'Désactivé'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Délégations temporaires (RG-APP-05)</h2>
            <form onSubmit={handleCreateDelegation} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">Délégant</label>
                <select
                  value={delDelegantId}
                  onChange={(e) => setDelDelegantId(e.target.value)}
                  className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {state.utilisateurs.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nom}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">Délégataire</label>
                <select
                  value={delDelegataireId}
                  onChange={(e) => setDelDelegataireId(e.target.value)}
                  className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {state.utilisateurs.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nom}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">Rôle délégué</label>
                <select
                  value={delRole}
                  onChange={(e) => setDelRole(e.target.value as RoleCode)}
                  className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {Object.entries(ROLE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Du</label>
                <input
                  type="date"
                  value={delDebut}
                  onChange={(e) => setDelDebut(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Au</label>
                <input
                  type="date"
                  value={delFin}
                  onChange={(e) => setDelFin(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
              >
                Créer délégation
              </button>
            </form>

            {state.delegations.length > 0 && (
              <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                {state.delegations.map((d) => {
                  const u1 = state.utilisateurs.find((u) => u.id === d.delegantId)?.nom || d.delegantId;
                  const u2 = state.utilisateurs.find((u) => u.id === d.delegataireId)?.nom || d.delegataireId;
                  return (
                    <div key={d.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>
                        <strong className="text-slate-900">{u1}</strong> → <strong className="text-slate-900">{u2}</strong> ·{' '}
                        {ROLE_LABELS[d.role]} · {formatDateFr(d.dateDebut)} au {formatDateFr(d.dateFin)}
                      </span>
                      {d.revoquee ? (
                        <span className="text-rose-700 font-medium">Révoquée</span>
                      ) : (
                        isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = cloneState(state);
                              const target = next.delegations.find((x) => x.id === d.id);
                              if (target) target.revoquee = true;
                              onStateChange(next, 'Délégation révoquée.');
                            }}
                            className="text-rose-700 hover:underline font-medium"
                          >
                            Révoquer
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'parametres' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveParametres} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Paramètres système versionnés (RG-REF-06 · Version {state.parametres.version})
              </h2>
              {isAdmin && (
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                >
                  Enregistrer une nouvelle version
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Seuil S1 validation DG/Finance (Ar HT)</label>
                <input
                  type="number"
                  value={seuilS1}
                  onChange={(e) => setSeuilS1(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Seuil S2 mise en concurrence (Ar HT)</label>
                <input
                  type="number"
                  value={seuilS2}
                  onChange={(e) => setSeuilS2(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tolérance prix facture (%)</label>
                <input
                  type="number"
                  value={tolPrixPct}
                  onChange={(e) => setTolPrixPct(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pondération Prix (%)</label>
                <input
                  type="number"
                  value={pondPrix}
                  onChange={(e) => setPondPrix(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pondération Délai (%)</label>
                <input
                  type="number"
                  value={pondDelai}
                  onChange={(e) => setPondDelai(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pondération Paiement (%)</label>
                <input
                  type="number"
                  value={pondPaiement}
                  onChange={(e) => setPondPaiement(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </form>

          {state.parametresHistorique.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Historique des versions de paramètres</h3>
              <div className="divide-y divide-slate-100 text-xs">
                {state.parametresHistorique.map((h) => (
                  <div key={h.id} className="py-2 flex flex-wrap justify-between gap-2">
                    <span className="font-mono">
                      v{h.version} · Clés : {h.cle}
                    </span>
                    <span className="text-slate-500">
                      {formatDateFr(h.date)} · Auteur : {h.auteurId}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              Journal d’audit immuable (RG-GEN-13 · Ajout seul)
            </h2>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filtrer par action, entité, numéro..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg max-w-xs w-full"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 px-3 font-medium">Utilisateur &amp; Rôle</th>
                  <th className="py-2 px-3 font-medium">Source</th>
                  <th className="py-2 px-3 font-medium">Action</th>
                  <th className="py-2 px-3 font-medium">Entité / N°</th>
                  <th className="py-2 pl-3 font-medium">Motif / Opération</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAudit.slice(0, 60).map((entry) => {
                  const uNom = state.utilisateurs.find((u) => u.id === entry.utilisateurId)?.nom || entry.utilisateurId;
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateFr(entry.horodatage)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                        {uNom} · <span className="font-mono text-slate-500">{entry.roleUtilise}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{entry.source}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{entry.action}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {entry.entite} {entry.numero ? `· ${entry.numero}` : ''}
                      </td>
                      <td className="py-2.5 pl-3 text-slate-600 max-w-xs truncate">
                        {entry.motif || entry.operationId}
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
