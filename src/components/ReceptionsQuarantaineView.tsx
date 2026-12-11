import React, { useState } from 'react';
import { PackageCheck, ShieldAlert, RotateCcw } from 'lucide-react';
import { ProcurementState, Utilisateur } from '../domain/types';
import {
  approuverRebutQuarantaine,
  contrepasserReception,
  deciderQuarantaine,
  expedierRetourFournisseur,
  formatAr,
  formatDateFr,
  validerReception,
} from '../domain/engine';
import {
  canAccessNavTab,
  canApproveRebut,
  canDecideQuarantine,
  canReceiveGoods,
} from '../domain/permissions';
import { StatusLabel } from './StatusText';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
}

export const ReceptionsQuarantaineView: React.FC<Props> = ({
  state,
  currentUser,
  onStateChange,
  onError,
}) => {
  const bcsRecevables = state.bonsCommande.filter((b) =>
    ['APPROUVE', 'PARTIELLEMENT_RECU'].includes(b.statut)
  );
  const [selectedBcId, setSelectedBcId] = useState(bcsRecevables[0]?.id || '');
  const effectiveBcId = bcsRecevables.some((b) => b.id === selectedBcId)
    ? selectedBcId
    : bcsRecevables[0]?.id || '';
  const [numeroBl, setNumeroBl] = useState('');
  const [dateLiv, setDateLiv] = useState(() => new Date().toISOString().slice(0, 10));
  const [reprisALaLivraison, setReprisALaLivraison] = useState(false);
  const [ligneInputs, setLigneInputs] = useState<
    Record<
      string,
      {
        unite: string;
        recue: number;
        acceptee: number;
        nc: number;
        refusee: number;
        motif: string;
        derogationMotif: string;
      }
    >
  >({});
  const [quaMotif, setQuaMotif] = useState<Record<string, string>>({});
  const [splitOpen, setSplitOpen] = useState<Record<string, boolean>>({});
  const [splitQty, setSplitQty] = useState<
    Record<string, { liberer: number; retourner: number; rebut: number }>
  >({});
  const [cpMotif, setCpMotif] = useState<Record<string, string>>({});

  const selectedBc = bcsRecevables.find((b) => b.id === effectiveBcId);

  const handleValidateReception = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBc) return;
    try {
      const lignes = selectedBc.lignes.map((bl) => {
        const inp = ligneInputs[bl.id] || {
          unite: bl.unite,
          recue: bl.quantiteCommandee - bl.quantiteAccepteeCumulee - bl.quantiteAnnulee,
          acceptee: bl.quantiteCommandee - bl.quantiteAccepteeCumulee - bl.quantiteAnnulee,
          nc: 0,
          refusee: 0,
          motif: 'casse',
          derogationMotif: '',
        };
        return {
          bcLigneId: bl.id,
          uniteSaisie: inp.unite,
          quantiteRecueSaisie: inp.recue,
          quantiteAccepteeSaisie: inp.acceptee,
          quantiteNonConformeSaisie: inp.nc,
          quantiteRefuseeSaisie: inp.refusee,
          motifNonConformite: inp.motif,
          derogationAccordeePar: inp.derogationMotif.trim() ? currentUser.id : undefined,
          derogationMotif: inp.derogationMotif.trim() || undefined,
        };
      });

      const res = validerReception(state, {
        bcId: selectedBc.id,
        numeroBlFournisseur: numeroBl,
        dateLivraison: dateLiv,
        receptionnaireId: currentUser.id,
        lignes,
        reprisALaLivraison,
        operationId: `rec-${selectedBc.id}-${numeroBl}-${Date.now()}`,
      });
      onStateChange(
        res.state,
        `Réception ${res.reception.numero} validée (${res.quarantainesCreees.length} quarantaine(s), ${res.retoursCrees.length} retour(s)).`
      );
      setNumeroBl('');
      setReprisALaLivraison(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur validation réception.');
    }
  };

  const allowAccess = canAccessNavTab(state, currentUser, 'receptions');
  const allowReceive = canReceiveGoods(state, currentUser);
  const allowQuarantine = canDecideQuarantine(state, currentUser);
  const allowRebut = canApproveRebut(state, currentUser);

  if (!allowAccess) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Accès restreint : les réceptions et le contrôle qualité sont réservés aux rôles Magasinier, Contrôleur qualité, Achat et Administration.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {allowReceive ? 'Réceptions, Quarantaine & Retours' : 'Contrôle Qualité & Quarantaine'}
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          {allowReceive
            ? 'Contrôle atomique des livraisons (RG-REC-07), conversions d’unités, quarantaine et retours fournisseurs'
            : 'Traitement des lots en quarantaine (libération, retour fournisseur ou mise au rebut)'}
        </p>
      </div>

      {/* Formulaire nouvelle réception (Magasinier / Admin uniquement) */}
      {allowReceive && (
      <form
        onSubmit={handleValidateReception}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <PackageCheck className="w-5 h-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">Enregistrer une réception sur BC approuvé</h2>
        </div>

        {bcsRecevables.length === 0 ? (
          <p className="text-sm text-slate-500">
            Aucun bon de commande en attente de réception (APPROUVE ou PARTIELLEMENT_RECU).
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="min-w-0">
                <label htmlFor="rec-bc" className="block text-xs font-medium text-slate-700 mb-1">
                  Bon de commande
                </label>
                <select
                  id="rec-bc"
                  value={effectiveBcId}
                  onChange={(e) => setSelectedBcId(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {bcsRecevables.map((bc) => (
                    <option key={bc.id} value={bc.id}>
                      {bc.numero} ({bc.statut})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rec-bl" className="block text-xs font-medium text-slate-700 mb-1">
                  N° BL fournisseur (obligatoire)
                </label>
                <input
                  id="rec-bl"
                  type="text"
                  required
                  placeholder="Ex. BL-2026-884"
                  value={numeroBl}
                  onChange={(e) => setNumeroBl(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="rec-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Date de livraison
                </label>
                <input
                  id="rec-date"
                  type="date"
                  value={dateLiv}
                  onChange={(e) => setDateLiv(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {selectedBc && (
              <div className="space-y-3">
                {selectedBc.lignes.map((bl) => {
                  const art = state.articles.find((a) => a.sku === bl.sku);
                  const reliquat = Math.max(0, bl.quantiteCommandee - bl.quantiteAccepteeCumulee - bl.quantiteAnnulee);
                  const val = ligneInputs[bl.id] || {
                    unite: bl.unite,
                    recue: reliquat,
                    acceptee: reliquat,
                    nc: 0,
                    refusee: 0,
                    motif: 'casse',
                    derogationMotif: '',
                  };
                  const setField = (patch: Partial<typeof val>) =>
                    setLigneInputs((prev) => ({ ...prev, [bl.id]: { ...val, ...patch } }));

                  return (
                    <div key={bl.id} className="border border-slate-200 rounded-lg p-4 space-y-3">
                      <div className="flex flex-wrap justify-between text-xs">
                        <span className="font-semibold text-slate-900">
                          {bl.sku} · {art?.libelle}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          Reliquat : {reliquat} {art?.uniteBase}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                        <div className="min-w-0">
                          <label className="block text-xs text-slate-600 mb-1">Unité</label>
                          <select
                            value={val.unite}
                            onChange={(e) => setField({ unite: e.target.value })}
                            className="w-full min-w-0 max-w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            <option value={art?.uniteBase || 'unité'}>{art?.uniteBase || 'unité'}</option>
                            {art?.conversions.map((c) => (
                              <option key={c.unite} value={c.unite}>
                                {c.unite} (×{c.facteurVersBase})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 mb-1">Reçue</label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={val.recue}
                            onChange={(e) => setField({ recue: Number(e.target.value) })}
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 mb-1">Acceptée</label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={val.acceptee}
                            onChange={(e) => setField({ acceptee: Number(e.target.value) })}
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 mb-1">Non conforme</label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={val.nc}
                            onChange={(e) => setField({ nc: Number(e.target.value) })}
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 mb-1">Refusée</label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={val.refusee}
                            onChange={(e) => setField({ refusee: Number(e.target.value) })}
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-xs text-slate-600 mb-1">Motif NC/Refus</label>
                          <select
                            value={val.motif}
                            onChange={(e) => setField({ motif: e.target.value })}
                            className="w-full min-w-0 max-w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            {state.parametres.motifsNonConformite.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <input
                        type="text"
                        placeholder="Dérogation écrite si surplus (ACHAT/ADMIN uniquement)"
                        value={val.derogationMotif}
                        onChange={(e) => setField({ derogationMotif: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                  );
                })}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reprisALaLivraison}
                      onChange={(e) => setReprisALaLivraison(e.target.checked)}
                    />
                    <span>Quantité refusée reprise immédiatement par le livreur (solde le RF dès réception)</span>
                  </label>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg self-end sm:self-auto"
                  >
                    Valider la réception (atomique)
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </form>
      )}

      {/* Quarantaine (RG-QUA) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-amber-700" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">
            Quarantaine ({state.quarantaines.length})
          </h2>
        </div>

        {state.quarantaines.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun lot en quarantaine.</p>
        ) : (
          <div className="space-y-3">
            {state.quarantaines.map((q) => (
              <div key={q.id} className="border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-bold text-slate-900">{q.sku}</span>
                    <StatusLabel statut={q.statut} />
                    <span className="text-xs text-slate-500">
                      Origine : {q.receptionNumero} · Motif : {q.motif} · Valeur : {formatAr(q.valeurCump)}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-slate-700">Quantité bloquée : {q.quantite}</p>
                </div>

                {q.statut === 'EN_ATTENTE' && allowQuarantine && (
                  <div className="flex flex-col items-stretch lg:items-end gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        aria-label={`Motif décision quarantaine ${q.sku}`}
                        placeholder="Motif de décision"
                        value={quaMotif[q.id] || ''}
                        onChange={(e) => setQuaMotif((m) => ({ ...m, [q.id]: e.target.value }))}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = deciderQuarantaine(state, {
                              quarantaineId: q.id,
                              decision: 'LIBERER',
                              motif: quaMotif[q.id] || '',
                              utilisateurId: currentUser.id,
                            });
                            onStateChange(r.state, 'Quantité libérée vers stock disponible.');
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Erreur libération.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg"
                      >
                        Libérer
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = deciderQuarantaine(state, {
                              quarantaineId: q.id,
                              decision: 'RETOURNER',
                              motif: quaMotif[q.id] || '',
                              utilisateurId: currentUser.id,
                            });
                            onStateChange(r.state, `Retour fournisseur ${r.retourCree?.numero} créé.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Erreur retour.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-amber-700 text-white rounded-lg"
                      >
                        Retourner
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = deciderQuarantaine(state, {
                              quarantaineId: q.id,
                              decision: 'REBUT',
                              motif: quaMotif[q.id] || '',
                              utilisateurId: currentUser.id,
                            });
                            onStateChange(r.state, 'Mise au rebut soumise à approbation ADMIN.');
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Erreur rebut.');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-rose-700 text-white rounded-lg"
                      >
                        Rebut
                      </button>
                      {q.quantite > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSplitOpen((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
                            setSplitQty((prev) =>
                              prev[q.id]
                                ? prev
                                : { ...prev, [q.id]: { liberer: q.quantite, retourner: 0, rebut: 0 } }
                            );
                          }}
                          className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                        >
                          {splitOpen[q.id] ? 'Masquer répartition' : 'Répartir'}
                        </button>
                      )}
                    </div>

                    {splitOpen[q.id] && (
                      <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs">
                        <label className="flex items-center gap-1">
                          <span>Libérer :</span>
                          <input
                            type="number"
                            min={0}
                            max={q.quantite}
                            value={splitQty[q.id]?.liberer ?? 0}
                            onChange={(e) =>
                              setSplitQty((p) => ({
                                ...p,
                                [q.id]: {
                                  liberer: Number(e.target.value),
                                  retourner: p[q.id]?.retourner ?? 0,
                                  rebut: p[q.id]?.rebut ?? 0,
                                },
                              }))
                            }
                            className="w-16 px-1.5 py-1 border border-slate-300 rounded bg-white font-mono text-right"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          <span>Retourner :</span>
                          <input
                            type="number"
                            min={0}
                            max={q.quantite}
                            value={splitQty[q.id]?.retourner ?? 0}
                            onChange={(e) =>
                              setSplitQty((p) => ({
                                ...p,
                                [q.id]: {
                                  liberer: p[q.id]?.liberer ?? 0,
                                  retourner: Number(e.target.value),
                                  rebut: p[q.id]?.rebut ?? 0,
                                },
                              }))
                            }
                            className="w-16 px-1.5 py-1 border border-slate-300 rounded bg-white font-mono text-right"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          <span>Rebut :</span>
                          <input
                            type="number"
                            min={0}
                            max={q.quantite}
                            value={splitQty[q.id]?.rebut ?? 0}
                            onChange={(e) =>
                              setSplitQty((p) => ({
                                ...p,
                                [q.id]: {
                                  liberer: p[q.id]?.liberer ?? 0,
                                  retourner: p[q.id]?.retourner ?? 0,
                                  rebut: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-16 px-1.5 py-1 border border-slate-300 rounded bg-white font-mono text-right"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              const rep = splitQty[q.id] || { liberer: 0, retourner: 0, rebut: 0 };
                              const r = deciderQuarantaine(state, {
                                quarantaineId: q.id,
                                repartition: rep,
                                motif: quaMotif[q.id] || '',
                                utilisateurId: currentUser.id,
                              });
                              setSplitOpen((p) => ({ ...p, [q.id]: false }));
                              onStateChange(r.state, 'Répartition de quarantaine appliquée.');
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Erreur répartition.');
                            }
                          }}
                          className="px-3 py-1 bg-slate-900 text-white rounded-lg font-medium"
                        >
                          Appliquer répartition
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {q.statut === 'REBUT_A_APPROUVER' && allowRebut && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Motif approbation rebut ${q.sku}`}
                      placeholder="Motif approbation rebut"
                      value={quaMotif[q.id] || ''}
                      onChange={(e) => setQuaMotif((m) => ({ ...m, [q.id]: e.target.value }))}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const r = approuverRebutQuarantaine(state, {
                            quarantaineId: q.id,
                            utilisateurId: currentUser.id,
                            motif: quaMotif[q.id] || '',
                          });
                          onStateChange(r.state, 'Rebut approuvé et sorti du stock.');
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Approbation rebut refusée.');
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-rose-700 text-white rounded-lg"
                    >
                      Approuver le rebut (ADMIN)
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historique des réceptions et retours */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Réceptions enregistrées</h2>
          <div className="divide-y divide-slate-100">
            {state.receptions.map((rec) => {
              const recBc = state.bonsCommande.find((b) => b.id === rec.bcId);
              const recFrn = recBc ? state.fournisseurs.find((f) => f.id === recBc.fournisseurId) : undefined;
              return (
                <div key={rec.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{rec.numero}</span>
                      <StatusLabel statut={rec.statut} />
                      {recBc && (
                        <span className="font-mono text-xs text-teal-800 font-medium">
                          BC : {recBc.numero}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      BL {rec.numeroBlFournisseur} · {formatDateFr(rec.dateLivraison)}
                      {recFrn ? ` · ${recFrn.raisonSociale}` : ''}
                    </p>
                    <div className="text-[11px] font-mono text-slate-600 space-y-0.5">
                      {rec.lignes.map((l) => {
                        const bcL = recBc?.lignes.find((bl) => bl.id === l.bcLigneId);
                        const da = bcL?.daId ? state.demandesAchat.find((d) => d.id === bcL.daId) : undefined;
                        return (
                          <div key={l.id}>
                            {l.sku} : {l.quantiteAcceptee} acc.
                            {l.quantiteNonConforme > 0 ? ` · ${l.quantiteNonConforme} NC` : ''}
                            {l.quantiteRefusee > 0 ? ` · ${l.quantiteRefusee} ref.` : ''}
                            {da ? ` · DA ${da.numero}` : ''}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {rec.statut === 'VALIDEE' && currentUser.roles.includes('ADMIN') && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        aria-label={`Motif contre-passation ${rec.numero}`}
                        placeholder="Motif contre-passation"
                        value={cpMotif[rec.id] || ''}
                        onChange={(e) => setCpMotif((m) => ({ ...m, [rec.id]: e.target.value }))}
                        className="px-2 py-1 text-xs border border-slate-300 rounded-lg w-40"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const r = contrepasserReception(state, {
                              receptionId: rec.id,
                              utilisateurId: currentUser.id,
                              motif: cpMotif[rec.id] || '',
                            });
                            onStateChange(r.state, `Réception ${rec.numero} contre-passée.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Contre-passation impossible.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Contre-passer</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Retours fournisseurs (RF)</h2>
          {state.retoursFournisseur.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun retour fournisseur.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {state.retoursFournisseur.map((rf) => (
                <div key={rf.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{rf.numero}</span>
                      <StatusLabel statut={rf.statut} />
                      {rf.reprisALaLivraison && (
                        <span className="text-[11px] font-medium text-teal-700">Repris à la livraison</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {rf.lignes.map((l) => `${l.quantite} × ${l.sku} (${l.motif})`).join(', ')}
                    </p>
                  </div>
                  {rf.statut === 'A_EXPEDIER' && allowReceive && (
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const r = expedierRetourFournisseur(state, {
                            retourId: rf.id,
                            utilisateurId: currentUser.id,
                          });
                          onStateChange(r.state, `Retour ${rf.numero} expédié (${r.retour.statut}).`);
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Erreur expédition.');
                        }
                      }}
                      className="px-3 py-1 text-xs font-medium bg-slate-900 text-white rounded-lg"
                    >
                      Expédier
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
