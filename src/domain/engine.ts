import {
  ApprobationEtape,
  Article,
  Avoir,
  BonCommande,
  Budget,
  Comparatif,
  DaType,
  Delegation,
  DemandeAchat,
  DemandeAchatLigne,
  Distribution,
  DocTypeSeq,
  Facture,
  FactureLigne,
  Fournisseur,
  Inventaire,
  JournalAuditEntry,
  ModePaiement,
  MouvementStock,
  MouvementType,
  NotificationItem,
  Paiement,
  ParametresSysteme,
  ProcurementState,
  Proforma,
  ProformaLigne,
  Quarantaine,
  RapprochementLigneResultat,
  Reception,
  RetourFournisseur,
  RoleCode,
  ScoreProforma,
  SourceAction,
  Utilisateur,
} from './types';

// ============================================================================
// Utilitaires de formatage, arrondis et dates (RG-GEN-05, RG-GEN-06, RG-PAI-07)
// ============================================================================

export function arrondirAr(montant: number): number {
  return Math.round(montant);
}

export function arrondirDeuxDecimales(valeur: number): number {
  return Math.round(valeur * 100) / 100;
}

export function formatAr(montant: number): string {
  return `${Math.round(montant).toLocaleString('fr-FR')} Ar`;
}

export function formatDateFr(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate.includes('T') ? isoOrDate : `${isoOrDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Indian/Antananarivo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function calculerTvaLigne(montantHt: number, tauxTva: number): number {
  // RG-GEN-05 : TVA calculée par ligne et arrondie à l'Ar (demi vers le haut)
  return Math.round(montantHt * tauxTva);
}

export function cloneState(state: ProcurementState): ProcurementState {
  return structuredClone(state);
}

// ============================================================================
// Helpers de sécurité, rôles, délégations et séparation des tâches (5.1, 5.2, RG-APP)
// ============================================================================

export function getUserOrThrow(state: ProcurementState, userId: string): Utilisateur {
  const user = state.utilisateurs.find((u) => u.id === userId && u.actif);
  if (!user) throw new Error('Utilisateur introuvable ou désactivé.');
  return user;
}

export function getRolesEffectifs(
  state: ProcurementState,
  user: Utilisateur,
  dateRef = new Date().toISOString().slice(0, 10)
): { roles: RoleCode[]; departementsChef: string[] } {
  const roles = new Set<RoleCode>(user.roles);
  const departementsChef = new Set<string>();
  if (user.roles.includes('CHEF_SERVICE') && user.departementId) {
    departementsChef.add(user.departementId);
  }
  for (const del of state.delegations) {
    if (
      !del.revoquee &&
      del.delegataireId === user.id &&
      del.dateDebut <= dateRef &&
      dateRef <= del.dateFin
    ) {
      roles.add(del.role);
      if (del.role === 'CHEF_SERVICE' && del.departementId) {
        departementsChef.add(del.departementId);
      }
    }
  }
  return { roles: Array.from(roles), departementsChef: Array.from(departementsChef) };
}

export function hasAnyRole(state: ProcurementState, userId: string, allowed: RoleCode[]): RoleCode {
  const user = getUserOrThrow(state, userId);
  const { roles } = getRolesEffectifs(state, user);
  const matched = allowed.find((r) => roles.includes(r));
  if (!matched) {
    throw new Error(`Action refusée : rôle requis (${allowed.join(' ou ')}).`);
  }
  return matched;
}

export function utilisateurPeutToutDemander(state: ProcurementState, user: Utilisateur): boolean {
  const { roles } = getRolesEffectifs(state, user);
  return roles.includes('ACHAT') || roles.includes('ADMIN') || user.departementId === 'DEP-ACHAT';
}

export function getArticlesAutorises(
  state: ProcurementState,
  utilisateurId: string,
  targetDepartementId?: string,
  daType: DaType = 'DEPARTEMENT'
): Article[] {
  const user = getUserOrThrow(state, utilisateurId);
  const actifs = state.articles.filter((a) => a.actif);
  if (utilisateurPeutToutDemander(state, user)) {
    return actifs;
  }
  if (daType === 'STOCK') {
    const { roles } = getRolesEffectifs(state, user);
    if (roles.includes('MAGASINIER')) {
      return actifs;
    }
  }
  const deptEffectif = user.departementId || targetDepartementId;
  if (!deptEffectif) return [];
  return actifs.filter((a) => Array.isArray(a.departementsAutorises) && a.departementsAutorises.includes(deptEffectif));
}

// RG-GEN-01 : Numérotation TYPE-AAAA-NNNNN dans transaction
export function nextNumero(state: ProcurementState, type: DocTypeSeq, exercice = state.exercice): string {
  const key = `${type}_${exercice}`;
  const nextVal = (state.sequences[key] ?? 0) + 1;
  state.sequences[key] = nextVal;
  return `${type}-${exercice}-${String(nextVal).padStart(5, '0')}`;
}

// RG-GEN-13 : Journal d'audit immuable (ajout seul)
export function appendAudit(
  state: ProcurementState,
  entry: Omit<JournalAuditEntry, 'id' | 'horodatage'> & { horodatage?: string }
): void {
  state.journalAudit.unshift({
    id: `AUD-${state.journalAudit.length + 1}-${Date.now().toString(36)}`,
    horodatage: entry.horodatage ?? new Date().toISOString(),
    utilisateurId: entry.utilisateurId,
    roleUtilise: entry.roleUtilise,
    source: entry.source,
    action: entry.action,
    entite: entry.entite,
    numero: entry.numero,
    valeurAvant: entry.valeurAvant,
    valeurApres: entry.valeurApres,
    motif: entry.motif,
    operationId: entry.operationId,
  });
}

export function pushNotification(
  state: ProcurementState,
  notif: Omit<NotificationItem, 'id' | 'lu' | 'date'>
): void {
  state.notifications.unshift({
    id: `NOTIF-${state.notifications.length + 1}-${Date.now().toString(36)}`,
    lu: false,
    date: new Date().toISOString(),
    ...notif,
  });
}

// RG-GEN-08 : Idempotence par operationId
function checkIdempotence<T>(state: ProcurementState, operationId: string | undefined): T | null {
  if (!operationId) return null;
  const existing = state.operations[operationId];
  return existing ? (existing.resultat as T) : null;
}

function recordOperation(
  state: ProcurementState,
  operationId: string | undefined,
  action: string,
  resultat: unknown,
  resultatId?: string
): void {
  if (!operationId) return;
  state.operations[operationId] = {
    operationId,
    action,
    resultatId,
    resultat,
    date: new Date().toISOString(),
  };
}

// ============================================================================
// Conversions d'unités & Coloration Stock (RG-REF-01, RG-DA-04, RG-REC-06)
// ============================================================================

export function convertirVersUniteBase(
  article: Article,
  quantiteSaisie: number,
  uniteSaisie: string
): number {
  if (quantiteSaisie <= 0) {
    throw new Error('La quantité doit être strictement positive.');
  }
  let facteur = 1;
  if (uniteSaisie !== article.uniteBase) {
    const conv = article.conversions.find((c) => c.unite === uniteSaisie);
    if (!conv) {
      throw new Error(`Unité de conversion inconnue (${uniteSaisie}) pour ${article.sku}.`);
    }
    facteur = conv.facteurVersBase;
  }
  const brut = quantiteSaisie * facteur;
  const arrondi = Math.round(brut);
  if (Math.abs(brut - arrondi) > 1e-6) {
    throw new Error(
      `Conversion invalide (RG-REC-06) : ${quantiteSaisie} ${uniteSaisie} donne ${brut.toFixed(2)} ${article.uniteBase} (non entier).`
    );
  }
  return arrondi;
}

export interface ColorationStockResult {
  couleur: 'VERT' | 'ORANGE' | 'NEUTRE';
  libelle: string;
  disponible: number;
  serviPropose: number;
  aAcheterPropose: number;
}

export function calculerColorationStock(
  disponible: number,
  demande: number
): ColorationStockResult {
  // RG-DA-04 & T-01
  const serviPropose = Math.min(Math.max(disponible, 0), demande);
  const aAcheterPropose = Math.max(0, demande - serviPropose);
  const couleur =
    disponible >= demande ? 'VERT' : disponible > 0 ? 'ORANGE' : 'NEUTRE';
  return {
    couleur,
    libelle: `Disponible : ${disponible} sur ${demande} demandées`,
    disponible,
    serviPropose,
    aAcheterPropose,
  };
}

// ============================================================================
// Stock & CUMP (RG-STK-01 à RG-STK-06)
// ============================================================================

export function calculerCumpEntree(
  stockPhysiqueTotal: number,
  cumpAncien: number,
  quantiteEntree: number,
  prixUnitaire: number
): number {
  if (stockPhysiqueTotal + quantiteEntree <= 0) return cumpAncien;
  const nouveau =
    (stockPhysiqueTotal * cumpAncien + quantiteEntree * prixUnitaire) /
    (stockPhysiqueTotal + quantiteEntree);
  return arrondirDeuxDecimales(nouveau);
}

function enregistrerMouvement(
  state: ProcurementState,
  params: {
    idDeterministe: string;
    type: MouvementType;
    sku: string;
    quantiteSignee: number;
    deltaDisponible: number;
    deltaReserve: number;
    deltaQuarantaine: number;
    prixUnitaireEntree?: number;
    documentSourceId: string;
    documentSourceNumero: string;
    ligneSourceId: string;
    operationId: string;
    utilisateurId: string;
    motif?: string;
  }
): MouvementStock {
  // RG-REC-08 : identifiant déterministe anti-doublon
  const dejaExistant = state.mouvementsStock.find((m) => m.id === params.idDeterministe);
  if (dejaExistant) return dejaExistant;

  const stk = state.stock[params.sku] ?? {
    sku: params.sku,
    disponible: 0,
    reserve: 0,
    quarantaine: 0,
    cump: 0,
    emplacement: 'Zone A',
    version: 1,
  };

  const avant = {
    disponible: stk.disponible,
    reserve: stk.reserve,
    quarantaine: stk.quarantaine,
  };
  const apres = {
    disponible: stk.disponible + params.deltaDisponible,
    reserve: stk.reserve + params.deltaReserve,
    quarantaine: stk.quarantaine + params.deltaQuarantaine,
  };

  // RG-STK-06 : Aucun compartiment négatif
  if (apres.disponible < 0 || apres.reserve < 0 || apres.quarantaine < 0) {
    throw new Error(
      `Stock insuffisant (RG-STK-06) pour ${params.sku} : disponible=${apres.disponible}, réservé=${apres.reserve}, quarantaine=${apres.quarantaine}.`
    );
  }

  let nouveauCump = stk.cump;
  if (
    (params.type === 'ENTREE_RECEPTION' ||
      params.type === 'ENTREE_QUARANTAINE' ||
      params.type === 'STOCK_INITIAL') &&
    params.prixUnitaireEntree !== undefined &&
    params.quantiteSignee > 0
  ) {
    const physiqueAvant = avant.disponible + avant.reserve + avant.quarantaine;
    nouveauCump = calculerCumpEntree(
      physiqueAvant,
      stk.cump,
      params.quantiteSignee,
      params.prixUnitaireEntree
    );
  }

  const valeur = arrondirAr(Math.abs(params.quantiteSignee) * (params.prixUnitaireEntree ?? nouveauCump));

  state.stock[params.sku] = {
    ...stk,
    disponible: apres.disponible,
    reserve: apres.reserve,
    quarantaine: apres.quarantaine,
    cump: nouveauCump,
    version: stk.version + 1,
  };

  const mvt: MouvementStock = {
    id: params.idDeterministe,
    type: params.type,
    sku: params.sku,
    quantiteSignee: params.quantiteSignee,
    compartimentAvant: avant,
    compartimentApres: apres,
    valeur,
    cump: nouveauCump,
    documentSourceId: params.documentSourceId,
    documentSourceNumero: params.documentSourceNumero,
    ligneSourceId: params.ligneSourceId,
    operationId: params.operationId,
    utilisateurId: params.utilisateurId,
    horodatage: new Date().toISOString(),
    motif: params.motif,
  };
  state.mouvementsStock.unshift(mvt);

  // RG-STK-07 : Alerte seuil minimum
  const art = state.articles.find((a) => a.sku === params.sku);
  if (art && apres.disponible <= art.seuilMinimum && params.deltaDisponible < 0) {
    pushNotification(state, {
      roleCible: 'ACHAT',
      type: 'ALERTE_STOCK',
      message: `Alerte stock minimum sur ${art.sku} (${art.libelle}) : ${apres.disponible} ≤ ${art.seuilMinimum}.`,
      lienModule: 'stock',
      documentNumero: art.sku,
    });
  }

  return mvt;
}

// ============================================================================
// Budgets & Matrice d'approbation (RG-APP-01 à RG-APP-08)
// ============================================================================

export function calculerBudgetRestant(budget: Budget): number {
  return budget.montantAnnuelHt - budget.engage - budget.reserve;
}

export function construireEtapesApprobationDa(
  state: ProcurementState,
  da: DemandeAchat,
  montantTotalHt: number
): ApprobationEtape[] {
  const etapes: ApprobationEtape[] = [];
  const s1 = state.parametres.seuilS1;

  if (da.type === 'STOCK') {
    etapes.push({
      etape: 1,
      type: 'STANDARD',
      libelle: 'Approbation DA de stock (Achat ou Admin)',
      rolesAutorises: ['ACHAT', 'ADMIN'],
      decision: 'EN_ATTENTE',
    });
  } else if (montantTotalHt <= s1) {
    etapes.push({
      etape: 1,
      type: 'STANDARD',
      libelle: `Approbation DA ≤ ${formatAr(s1)} (Achat ou Admin)`,
      rolesAutorises: ['ACHAT', 'ADMIN'],
      decision: 'EN_ATTENTE',
    });
  } else {
    etapes.push({
      etape: 1,
      type: 'STANDARD',
      libelle: `Approbation DA > ${formatAr(s1)} (Chef de Service, Achat ou Admin)`,
      rolesAutorises: ['CHEF_SERVICE', 'ACHAT', 'ADMIN'],
      departementId: da.departementId,
      decision: 'EN_ATTENTE',
    });
  }

  // RG-APP-06 : Contrôle budgétaire sur la part à acheter (hors stock central)
  if (da.type === 'DEPARTEMENT') {
    const budget = state.budgets.find(
      (b) => b.departementId === da.departementId && b.exercice === state.exercice
    );
    const montantAchete = da.lignes.reduce(
      (sum, l) => sum + arrondirAr(l.quantiteAAcheter * l.prixEstimeHt),
      0
    );
    if (budget && montantAchete > calculerBudgetRestant(budget)) {
      etapes.push({
        etape: etapes.length + 1,
        type: 'DEPASSEMENT_BUDGET',
        libelle: `Dépassement budgétaire (${formatAr(montantAchete - calculerBudgetRestant(budget))}) — Admin ou Finance`,
        rolesAutorises: ['ADMIN', 'FINANCE'],
        decision: 'EN_ATTENTE',
      });
    }
  }
  return etapes;
}

function verifierApprobateurEtape(
  state: ProcurementState,
  approbateurId: string,
  auteurId: string,
  etape: ApprobationEtape,
  etapesPrecedentes: ApprobationEtape[],
  motif?: string
): RoleCode {
  const user = getUserOrThrow(state, approbateurId);
  const { roles, departementsChef } = getRolesEffectifs(state, user);

  // RG-APP-04 : L'auteur ou le soumetteur ne peut pas approuver,
  // sauf s'il dispose du rôle ADMIN ou ACHAT (auto-validation autorisée)
  const canSelfApprove = roles.some((r) => r === 'ADMIN' || r === 'ACHAT');
  if (approbateurId === auteurId && !canSelfApprove) {
    throw new Error('Séparation des tâches (RG-APP-04) : le créateur ne peut pas approuver son propre document.');
  }
  // RG-APP-03 : Une personne ne satisfait qu'une seule étape sur un document (sauf ADMIN avec motif tracé)
  const dejaValideParUtilisateur = etapesPrecedentes.some(
    (e) => e.decision === 'APPROUVEE' && e.decideParId === approbateurId
  );
  if (dejaValideParUtilisateur) {
    if (!roles.includes('ADMIN')) {
      throw new Error('Séparation des tâches (RG-APP-03) : une même personne ne peut pas valider deux étapes du même document.');
    }
    if (!motif?.trim()) {
      throw new Error('Motif obligatoire (ADMIN) : une justification écrite est requise pour valider une deuxième étape sur le même document.');
    }
  }

  // Vérification par rôle autorisé sur l'étape
  for (const r of etape.rolesAutorises) {
    if (!roles.includes(r)) continue;
    if (r === 'CHEF_SERVICE' && etape.departementId) {
      if (!departementsChef.includes(etape.departementId)) {
        continue; // Ce Chef de Service appartient à un autre département
      }
    }
    return r;
  }

  throw new Error(
    `Approbation refusée (RG-APP-01) : rôle ou département non autorisé pour cette étape (${etape.rolesAutorises.join(', ')}).`
  );
}

// ============================================================================
// Demandes d'achat (RG-DA-01 à RG-DA-12)
// ============================================================================

export interface CreerDaInput {
  type: DaType;
  departementId: string;
  demandeurId: string;
  dateSouhaitee: string;
  justification: string;
  lignes: {
    sku: string;
    quantiteDemandee: number;
    uniteSaisie?: string;
    quantiteServieStock?: number;
    prixEstimeHt?: number;
  }[];
  source?: SourceAction;
  operationId?: string;
}

export function creerDemandeAchat(
  stateInput: ProcurementState,
  input: CreerDaInput
): { state: ProcurementState; da: DemandeAchat } {
  const cached = checkIdempotence<DemandeAchat>(stateInput, input.operationId);
  if (cached) return { state: stateInput, da: cached };

  const state = cloneState(stateInput);
  const demandeur = getUserOrThrow(state, input.demandeurId);
  const canRequestAll = utilisateurPeutToutDemander(state, demandeur);
  if (input.type === 'STOCK') {
    hasAnyRole(state, demandeur.id, ['ACHAT', 'MAGASINIER', 'ADMIN']);
  }
  const effectiveDeptId = input.type === 'STOCK' ? 'DEP-STOCK' : input.departementId;
  if (
    input.type === 'DEPARTEMENT' &&
    !canRequestAll &&
    demandeur.departementId &&
    input.departementId !== demandeur.departementId
  ) {
    throw new Error(
      `Action refusée : vous ne pouvez créer une demande que pour votre département (${demandeur.departementId}).`
    );
  }
  if (!input.justification.trim()) {
    throw new Error('La justification est obligatoire (RG-DA-02).');
  }
  if (!input.dateSouhaitee) {
    throw new Error('La date souhaitée est obligatoire (RG-DA-02).');
  }
  const today = new Date().toISOString().slice(0, 10);
  if (input.dateSouhaitee < today) {
    throw new Error(`Date souhaitée invalide (DA-02) : ${input.dateSouhaitee} est antérieure à aujourd’hui (${today}).`);
  }
  if (!input.lignes.length) {
    throw new Error('La demande d’achat doit contenir au moins une ligne (RG-DA-02).');
  }

  const numero = nextNumero(state, 'DA');
  const daId = `DA-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  const lignes: DemandeAchatLigne[] = input.lignes.map((l, idx) => {
    const art = state.articles.find((a) => a.sku === l.sku && a.actif);
    if (!art) throw new Error(`Article inconnu ou inactif (${l.sku}) — RG-DA-03.`);
    if (!canRequestAll && input.type !== 'STOCK') {
      const autorises = art.departementsAutorises ?? [];
      if (!autorises.includes(effectiveDeptId)) {
        throw new Error(
          `Article non autorisé pour le département ${effectiveDeptId} (${art.sku} — ${art.libelle}). Seul le département Achats peut demander tous les produits.`
        );
      }
    }
    const unite = l.uniteSaisie ?? art.uniteBase;
    const qtyBase = convertirVersUniteBase(art, l.quantiteDemandee, unite);
    const dispo = state.stock[art.sku]?.disponible ?? 0;
    const servi =
      input.type === 'STOCK'
        ? 0
        : Math.min(l.quantiteServieStock ?? Math.min(dispo, qtyBase), dispo, qtyBase);
    if (servi > dispo) {
      throw new Error(`Quantité servie depuis stock (${servi}) supérieure au disponible (${dispo}).`);
    }
    const prix = l.prixEstimeHt ?? art.dernierPrixHt;
    if (prix === undefined || prix <= 0) {
      throw new Error(`Prix estimé obligatoire pour ${art.sku} (RG-DA-02).`);
    }
    return {
      id: `${daId}-L${idx + 1}`,
      sku: art.sku,
      quantiteDemandee: qtyBase,
      uniteSaisie: unite,
      quantiteServieStock: servi,
      quantiteAAcheter: qtyBase - servi,
      quantiteCommandee: 0,
      quantiteRecueAcceptee: 0,
      quantiteDistribuee: 0,
      quantiteAnnulee: 0,
      prixEstimeHt: arrondirAr(prix),
    };
  });

  // RG-APP-06 / 8.1 : Montant référence DA = achats estimés + stock servi valorisé au CUMP
  const montantTotalHt = lignes.reduce((sum, l) => {
    const cump = state.stock[l.sku]?.cump ?? l.prixEstimeHt;
    return sum + arrondirAr(l.quantiteAAcheter * l.prixEstimeHt + l.quantiteServieStock * cump);
  }, 0);

  const da: DemandeAchat = {
    id: daId,
    numero,
    type: input.type,
    departementId: input.type === 'STOCK' ? 'DEP-STOCK' : input.departementId,
    demandeurId: demandeur.id,
    dateSouhaitee: input.dateSouhaitee,
    justification: input.justification.trim(),
    statut: 'BROUILLON',
    lignes,
    montantTotalHt,
    etapes: [],
    version: 1,
    creeLe: now,
    creePar: demandeur.id,
    modifieLe: now,
    modifiePar: demandeur.id,
  };

  state.demandesAchat.unshift(da);
  recordOperation(state, input.operationId, 'CREER_DA', da, da.id);
  return { state, da };
}

export function soumettreDemandeAchat(
  stateInput: ProcurementState,
  params: { daId: string; utilisateurId: string; version: number; source?: SourceAction; operationId?: string }
): { state: ProcurementState; da: DemandeAchat } {
  const cached = checkIdempotence<DemandeAchat>(stateInput, params.operationId);
  if (cached) return { state: stateInput, da: cached };

  const state = cloneState(stateInput);
  const da = state.demandesAchat.find((d) => d.id === params.daId);
  if (!da) throw new Error('Demande d’achat introuvable.');
  if (da.version !== params.version) throw new Error('Document modifié par un autre utilisateur (RG-GEN-09).');
  if (da.statut !== 'BROUILLON') throw new Error(`Transition interdite : DA en statut ${da.statut}.`);
  if (da.demandeurId !== params.utilisateurId && !getUserOrThrow(state, params.utilisateurId).roles.includes('ADMIN')) {
    throw new Error('Seul l’auteur peut soumettre cette demande.');
  }

  da.montantTotalHt = da.lignes.reduce((sum, l) => {
    const cump = state.stock[l.sku]?.cump ?? l.prixEstimeHt;
    return sum + arrondirAr(l.quantiteAAcheter * l.prixEstimeHt + l.quantiteServieStock * cump);
  }, 0);
  da.etapes = construireEtapesApprobationDa(state, da, da.montantTotalHt);
  da.statut = 'SOUMISE';
  da.version += 1;
  da.modifieLe = new Date().toISOString();
  da.modifiePar = params.utilisateurId;

  const roleUtilise = getUserOrThrow(state, params.utilisateurId).roles[0] ?? 'DEMANDEUR';
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: params.source ?? 'INTERFACE',
    action: 'SOUMISSION_DA',
    entite: 'DEMANDE_ACHAT',
    numero: da.numero,
    valeurAvant: { statut: 'BROUILLON' },
    valeurApres: { statut: 'SOUMISE', montantTotalHt: da.montantTotalHt },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  pushNotification(state, {
    roleCible: da.etapes[0]?.rolesAutorises[0] ?? 'ACHAT',
    type: 'APPROBATION_DA',
    message: `${da.numero} (${formatAr(da.montantTotalHt)}) soumise pour approbation.`,
    lienModule: 'demandes',
    documentNumero: da.numero,
  });

  recordOperation(state, params.operationId, 'SOUMETTRE_DA', da, da.id);
  return { state, da };
}

export function retirerDemandeAchat(
  stateInput: ProcurementState,
  params: { daId: string; utilisateurId: string; version: number; motif?: string; source?: SourceAction; operationId?: string }
): { state: ProcurementState; da: DemandeAchat } {
  const state = cloneState(stateInput);
  const da = state.demandesAchat.find((d) => d.id === params.daId);
  if (!da) throw new Error('DA introuvable.');
  if (da.version !== params.version) throw new Error('Document modifié par un autre utilisateur.');
  if (da.statut !== 'SOUMISE') throw new Error('Seule une DA SOUMISE peut être retirée.');
  const user = getUserOrThrow(state, params.utilisateurId);
  const { roles } = getRolesEffectifs(state, user);
  const estAuteur = da.demandeurId === params.utilisateurId;
  const estAdmin = roles.includes('ADMIN');
  if (!estAuteur && !estAdmin) {
    throw new Error('Seul l’auteur ou un administrateur peut retirer cette DA.');
  }
  if (!estAuteur && estAdmin && !params.motif?.trim()) {
    throw new Error('Motif obligatoire (ADMIN) pour retirer la DA d’un autre utilisateur.');
  }
  if (da.etapes.some((e) => e.decision !== 'EN_ATTENTE')) {
    throw new Error('Retrait refusé : une décision d’approbation a déjà été prise.');
  }
  da.statut = 'BROUILLON';
  da.etapes = [];
  da.version += 1;
  da.modifieLe = new Date().toISOString();
  da.modifiePar = params.utilisateurId;

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise: !estAuteur && estAdmin ? 'ADMIN' : (user.roles[0] ?? 'DEMANDEUR'),
    source: params.source ?? 'INTERFACE',
    action: 'RETRAIT_DA',
    entite: 'DEMANDE_ACHAT',
    numero: da.numero,
    valeurAvant: { statut: 'SOUMISE' },
    valeurApres: { statut: 'BROUILLON', retraitAdminPourAutrui: !estAuteur },
    motif: params.motif?.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, da };
}

export function deciderDemandeAchat(
  stateInput: ProcurementState,
  params: {
    daId: string;
    utilisateurId: string;
    decision: 'APPROUVEE' | 'REJETEE';
    motif?: string;
    version: number;
    operationId?: string;
  }
): { state: ProcurementState; da: DemandeAchat; bdCree?: Distribution } {
  const cached = checkIdempotence<{ da: DemandeAchat; bdCree?: Distribution }>(stateInput, params.operationId);
  if (cached) return { state: stateInput, ...cached };

  const state = cloneState(stateInput);
  const da = state.demandesAchat.find((d) => d.id === params.daId);
  if (!da) throw new Error('Demande d’achat introuvable.');
  if (da.version !== params.version) throw new Error('Document modifié par un autre utilisateur (RG-GEN-09).');
  if (da.statut !== 'SOUMISE') throw new Error(`Impossible de décider : DA au statut ${da.statut}.`);

  const idxEtape = da.etapes.findIndex((e) => e.decision === 'EN_ATTENTE');
  if (idxEtape === -1) throw new Error('Aucune étape en attente.');
  const etape = da.etapes[idxEtape];
  const roleUtilise = verifierApprobateurEtape(
    state,
    params.utilisateurId,
    da.demandeurId,
    etape,
    da.etapes.slice(0, idxEtape),
    params.motif
  );

  if (params.decision === 'REJETEE') {
    if (!params.motif?.trim()) throw new Error('Le motif de rejet est obligatoire (RG-APP-08).');
    etape.decision = 'REJETEE';
    etape.decideParId = params.utilisateurId;
    etape.decideLe = new Date().toISOString();
    etape.motif = params.motif.trim();
    da.statut = 'REJETEE';
    da.motifRejetOuAnnulation = params.motif.trim();
    da.version += 1;
    da.modifieLe = etape.decideLe;
    da.modifiePar = params.utilisateurId;

    appendAudit(state, {
      utilisateurId: params.utilisateurId,
      roleUtilise,
      source: 'INTERFACE',
      action: 'REJET_DA',
      entite: 'DEMANDE_ACHAT',
      numero: da.numero,
      valeurAvant: { statut: 'SOUMISE' },
      valeurApres: { statut: 'REJETEE' },
      motif: params.motif.trim(),
      operationId: params.operationId ?? `op-${Date.now()}`,
    });
    pushNotification(state, {
      utilisateurId: da.demandeurId,
      type: 'DECISION_DA',
      message: `Votre demande ${da.numero} a été rejetée : ${params.motif.trim()}.`,
      lienModule: 'demandes',
      documentNumero: da.numero,
    });
    recordOperation(state, params.operationId, 'DECIDER_DA', { da }, da.id);
    return { state, da };
  }

  if (etape.type === 'DEPASSEMENT_BUDGET' && !params.motif?.trim()) {
    throw new Error('Le motif est obligatoire pour approuver un dépassement budgétaire (RG-APP-07).');
  }

  etape.decision = 'APPROUVEE';
  etape.decideParId = params.utilisateurId;
  etape.decideLe = new Date().toISOString();
  etape.motif = params.motif?.trim();

  let bdCree: Distribution | undefined;
  const toutesApprouvees = da.etapes.every((e) => e.decision === 'APPROUVEE');
  if (toutesApprouvees) {
    da.statut = 'APPROUVEE';
    const opId = params.operationId ?? `op-app-da-${da.id}`;

    // RG-DA-06 : Réservation à l'approbation (bascule en achat si stock insuffisant)
    const lignesDistribution: { id: string; sku: string; quantitePrevue: number; quantiteServie: number; daLigneId: string }[] = [];
    for (const ligne of da.lignes) {
      if (ligne.quantiteServieStock > 0) {
        const dispo = state.stock[ligne.sku]?.disponible ?? 0;
        const reserveEffectif = Math.min(ligne.quantiteServieStock, dispo);
        const manquant = ligne.quantiteServieStock - reserveEffectif;
        if (manquant > 0) {
          ligne.quantiteServieStock = reserveEffectif;
          ligne.quantiteAAcheter += manquant;
          pushNotification(state, {
            utilisateurId: da.demandeurId,
            type: 'BASCULE_ACHAT',
            message: `${da.numero} (${ligne.sku}) : stock insuffisant à l'approbation, ${manquant} unités basculées en achat.`,
            lienModule: 'demandes',
            documentNumero: da.numero,
          });
        }
        if (reserveEffectif > 0) {
          enregistrerMouvement(state, {
            idDeterministe: `${da.id}_${ligne.id}_RESERVATION`,
            type: 'RESERVATION',
            sku: ligne.sku,
            quantiteSignee: reserveEffectif,
            deltaDisponible: -reserveEffectif,
            deltaReserve: reserveEffectif,
            deltaQuarantaine: 0,
            documentSourceId: da.id,
            documentSourceNumero: da.numero,
            ligneSourceId: ligne.id,
            operationId: opId,
            utilisateurId: params.utilisateurId,
            motif: `Réservation suite approbation ${da.numero}`,
          });
          lignesDistribution.push({
            id: `BDL-${lignesDistribution.length + 1}-${Date.now().toString(36)}`,
            sku: ligne.sku,
            quantitePrevue: reserveEffectif,
            quantiteServie: 0,
            daLigneId: ligne.id,
          });
        }
      }
    }

    // Budget réservé (RG-APP-06)
    if (da.type === 'DEPARTEMENT') {
      const budget = state.budgets.find(
        (b) => b.departementId === da.departementId && b.exercice === state.exercice
      );
      if (budget) {
        const montantAchete = da.lignes.reduce(
          (s, l) => s + arrondirAr(l.quantiteAAcheter * l.prixEstimeHt),
          0
        );
        budget.reserve += montantAchete;
      }
    }

    // Création automatique du BD pour les quantités servies depuis le stock (RG-DIST-01)
    if (lignesDistribution.length > 0 && da.type === 'DEPARTEMENT') {
      const demandeur = getUserOrThrow(state, da.demandeurId);
      const bdNum = nextNumero(state, 'BD');
      bdCree = {
        id: `BD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        numero: bdNum,
        source: 'DA',
        daId: da.id,
        departementId: da.departementId,
        demandeurId: da.demandeurId,
        destinataireNom: demandeur.nom,
        statut: 'APPROUVE',
        lignes: lignesDistribution,
        etapes: [],
        version: 1,
        creeLe: new Date().toISOString(),
        creePar: params.utilisateurId,
      };
      state.distributions.unshift(bdCree);
      pushNotification(state, {
        roleCible: 'MAGASINIER',
        type: 'DISTRIBUTION_A_SERVIR',
        message: `Nouveau bon de distribution ${bdNum} généré depuis ${da.numero}.`,
        lienModule: 'distributions',
        documentNumero: bdNum,
      });
    }
  }

  da.version += 1;
  da.modifieLe = etape.decideLe;
  da.modifiePar = params.utilisateurId;

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: toutesApprouvees ? 'APPROBATION_DA' : 'ETAPE_APPROBATION_DA',
    entite: 'DEMANDE_ACHAT',
    numero: da.numero,
    valeurAvant: { statut: 'SOUMISE' },
    valeurApres: { statut: da.statut, etape: etape.etape },
    motif: params.motif,
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, params.operationId, 'DECIDER_DA', { da, bdCree }, da.id);
  return { state, da, bdCree };
}

export function annulerDemandeAchat(
  stateInput: ProcurementState,
  params: { daId: string; utilisateurId: string; motif: string; operationId?: string }
): { state: ProcurementState; da: DemandeAchat } {
  const state = cloneState(stateInput);
  const da = state.demandesAchat.find((d) => d.id === params.daId);
  if (!da) throw new Error('DA introuvable.');
  const user = getUserOrThrow(state, params.utilisateurId);
  const { roles } = getRolesEffectifs(state, user);
  const estAutorise =
    da.demandeurId === params.utilisateurId || roles.includes('ACHAT') || roles.includes('ADMIN');
  if (!estAutorise) {
    throw new Error(
      'Action refusée (DA-11) : seul l’auteur, un acheteur (ACHAT) ou un administrateur (ADMIN) peut annuler cette DA.'
    );
  }
  if (!params.motif.trim()) throw new Error('Motif obligatoire pour annuler une DA.');

  const aDesBc = state.bonsCommande.some(
    (bc) => bc.statut !== 'ANNULE' && bc.lignes.some((l) => l.daId === da.id)
  );
  const aDesBdServis = state.distributions.some(
    (bd) => bd.daId === da.id && (bd.statut === 'PARTIELLEMENT_SERVI' || bd.statut === 'SERVI')
  );
  if (da.statut === 'APPROUVEE' && (aDesBc || aDesBdServis)) {
    throw new Error('Annulation globale impossible : un BC ou BD actif existe déjà (RG-DA-09).');
  }
  if (!['BROUILLON', 'APPROUVEE'].includes(da.statut)) {
    throw new Error(`Transition interdite depuis ${da.statut}.`);
  }

  if (da.statut === 'APPROUVEE') {
    for (const ligne of da.lignes) {
      if (ligne.quantiteServieStock > 0) {
        enregistrerMouvement(state, {
          idDeterministe: `${da.id}_${ligne.id}_LIBERATION_RESERVATION`,
          type: 'LIBERATION_RESERVATION',
          sku: ligne.sku,
          quantiteSignee: -ligne.quantiteServieStock,
          deltaDisponible: ligne.quantiteServieStock,
          deltaReserve: -ligne.quantiteServieStock,
          deltaQuarantaine: 0,
          documentSourceId: da.id,
          documentSourceNumero: da.numero,
          ligneSourceId: ligne.id,
          operationId: params.operationId ?? `op-ann-da-${da.id}`,
          utilisateurId: params.utilisateurId,
          motif: params.motif,
        });
      }
    }
    if (da.type === 'DEPARTEMENT') {
      const budget = state.budgets.find(
        (b) => b.departementId === da.departementId && b.exercice === state.exercice
      );
      if (budget) {
        const montantAchete = da.lignes.reduce(
          (s, l) => s + arrondirAr(l.quantiteAAcheter * l.prixEstimeHt),
          0
        );
        budget.reserve = Math.max(0, budget.reserve - montantAchete);
      }
    }
    for (const bd of state.distributions) {
      if (bd.daId === da.id && bd.statut === 'APPROUVE') {
        bd.statut = 'ANNULE';
        bd.motifAnnulation = params.motif;
      }
    }
  }

  da.statut = 'ANNULEE';
  da.motifRejetOuAnnulation = params.motif;
  da.version += 1;
  da.modifieLe = new Date().toISOString();
  da.modifiePar = params.utilisateurId;

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise: roles.includes('ADMIN') ? 'ADMIN' : roles.includes('ACHAT') ? 'ACHAT' : (user.roles[0] ?? 'DEMANDEUR'),
    source: 'INTERFACE',
    action: 'ANNULATION_DA',
    entite: 'DEMANDE_ACHAT',
    numero: da.numero,
    motif: params.motif.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, da };
}

// ============================================================================
// Pro-formas & Notation pondérée (RG-PF-01 à RG-PF-10)
// ============================================================================

export function calculerScoresProformas(
  proformas: Proforma[],
  ponderations = { prix: 50, delai: 30, paiement: 20 }
): ScoreProforma[] {
  if (proformas.length === 0) return [];
  const totalP = ponderations.prix + ponderations.delai + ponderations.paiement;
  if (totalP !== 100) {
    throw new Error('La somme des pondérations doit être égale à 100 % (RG-PF-06).');
  }

  const minPrix = Math.min(...proformas.map((p) => p.totalHt));
  const minDelai = Math.min(...proformas.map((p) => Math.max(1, p.delaiLivraisonJours)));
  const credits = proformas.map((p) => p.creditPaiementJours);
  const minCredit = Math.min(...credits);
  const maxCredit = Math.max(...credits);

  const scores: ScoreProforma[] = proformas.map((p) => {
    const delai = Math.max(1, p.delaiLivraisonJours);
    const scorePrix = (100 * minPrix) / p.totalHt;
    const scoreDelai = (100 * minDelai) / delai;
    const scorePaiement =
      maxCredit === minCredit
        ? 100
        : (100 * (p.creditPaiementJours - minCredit)) / (maxCredit - minCredit);
    const scoreTotal =
      (ponderations.prix * scorePrix +
        ponderations.delai * scoreDelai +
        ponderations.paiement * scorePaiement) /
      100;

    return {
      proformaId: p.id,
      fournisseurId: p.fournisseurId,
      totalHt: p.totalHt,
      delaiJours: delai,
      creditJours: p.creditPaiementJours,
      scorePrix: arrondirDeuxDecimales(scorePrix),
      scoreDelai: arrondirDeuxDecimales(scoreDelai),
      scorePaiement: arrondirDeuxDecimales(scorePaiement),
      scoreTotal: arrondirDeuxDecimales(scoreTotal),
    };
  });

  // Tri déterministe : meilleur score, puis prix total le plus bas, puis délai le plus court (RG-PF-07)
  return scores.sort((a, b) => {
    if (b.scoreTotal !== a.scoreTotal) return b.scoreTotal - a.scoreTotal;
    if (a.totalHt !== b.totalHt) return a.totalHt - b.totalHt;
    return a.delaiJours - b.delaiJours;
  });
}

export function getQuantiteDisponiblePourProformaDaLigne(
  state: ProcurementState,
  daId: string,
  daLigneId: string,
  excludeProformaId?: string
): number {
  const da = state.demandesAchat.find((d) => d.id === daId);
  const dal = da?.lignes.find((dl) => dl.id === daLigneId);
  if (!da || !dal) return 0;

  const besoinNet = Math.max(0, dal.quantiteAAcheter - dal.quantiteAnnulee);
  if (besoinNet <= 0) return 0;

  const qteCommandeeActive = state.bonsCommande
    .filter((bc) => !['ANNULE', 'REJETE'].includes(bc.statut))
    .flatMap((bc) => bc.lignes)
    .filter((bl) => bl.daLigneId === dal.id)
    .reduce((s, bl) => s + Math.max(0, bl.quantiteCommandee - bl.quantiteAnnulee), 0);

  const pfAvecBcActif = new Set(
    state.bonsCommande
      .filter((bc) => !['ANNULE', 'REJETE'].includes(bc.statut))
      .map((bc) => bc.proformaId)
  );

  const qteRetenueSansBc = state.proformas
    .filter(
      (p) =>
        p.id !== excludeProformaId &&
        p.statut === 'RETENU' &&
        !pfAvecBcActif.has(p.id)
    )
    .flatMap((p) => p.lignes.map((pl) => ({ p, pl })))
    .filter(
      ({ p, pl }) =>
        pl.daLigneId === dal.id || (!pl.daLigneId && p.daIds.includes(da.id) && pl.sku === dal.sku)
    )
    .reduce((s, { pl }) => s + pl.quantite, 0);

  return Math.max(0, besoinNet - qteCommandeeActive - qteRetenueSansBc);
}

export function creerProforma(
  stateInput: ProcurementState,
  input: {
    fournisseurId: string;
    numeroFournisseur?: string;
    dateValidite: string;
    delaiLivraisonJours: number;
    creditPaiementJours?: number;
    acomptePct?: number;
    lignes: { sku: string; quantite: number; prixUnitaireHt: number; daLigneId?: string }[];
    daIds: string[];
    utilisateurId: string;
    source?: 'SAISIE' | 'IA' | 'EMAIL';
    pieceJointeNom?: string;
    operationId?: string;
  }
): { state: ProcurementState; proforma: Proforma } {
  const cached = checkIdempotence<Proforma>(stateInput, input.operationId);
  if (cached) return { state: stateInput, proforma: cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, input.utilisateurId, ['ACHAT', 'ADMIN']);
  const frn = state.fournisseurs.find((f) => f.id === input.fournisseurId);
  if (!frn || frn.statut !== 'ACTIF') {
    throw new Error('Fournisseur introuvable ou non actif (RG-REF-02).');
  }
  if (!input.lignes.length) throw new Error('Le pro-forma doit contenir au moins une ligne.');

  // B1 (BC-08) : Vérifier que toutes les DA liées sont APPROUVEE ou EN_TRAITEMENT
  const dasLiees: DemandeAchat[] = [];
  for (const daId of input.daIds) {
    const da = state.demandesAchat.find((d) => d.id === daId);
    if (!da) {
      throw new Error(`Demande d’achat liée introuvable (${daId}).`);
    }
    if (!['APPROUVEE', 'EN_TRAITEMENT'].includes(da.statut)) {
      throw new Error(
        `Pro-forma refusé (BC-08) : la DA ${da.numero} est au statut ${da.statut} (seules les DA APPROUVEE ou EN_TRAITEMENT sont éligibles).`
      );
    }
    dasLiees.push(da);
  }

  const pfId = `PF-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const numero = nextNumero(state, 'PF');
  const tauxTva = frn.exonereTva ? 0 : frn.tauxTva;

  // B3 (BC-06 & BC-10) : Lier et plafonner les quantités par ligne de DA
  const cumulParDaLigne = new Map<string, { da: DemandeAchat; dal: DemandeAchatLigne; qte: number }>();
  const lignes: ProformaLigne[] = input.lignes.map((l, idx) => {
    if (l.quantite <= 0 || l.prixUnitaireHt <= 0) {
      throw new Error('Quantité et prix unitaire HT doivent être positifs.');
    }
    let resolvedDaLigneId = l.daLigneId;
    if (dasLiees.length > 0) {
      let matchDa: DemandeAchat | undefined;
      let matchDal: DemandeAchatLigne | undefined;
      if (l.daLigneId) {
        for (const da of dasLiees) {
          const found = da.lignes.find((dl) => dl.id === l.daLigneId);
          if (found) {
            matchDa = da;
            matchDal = found;
            break;
          }
        }
        if (!matchDal) {
          throw new Error(`Ligne de DA (${l.daLigneId}) introuvable dans les DA liées.`);
        }
        if (matchDal.sku !== l.sku) {
          throw new Error(`Article ${l.sku} incohérent avec la ligne de DA (${matchDal.sku}).`);
        }
      } else {
        for (const da of dasLiees) {
          const candidates = da.lignes.filter(
            (dl) => dl.sku === l.sku && dl.quantiteAAcheter - dl.quantiteAnnulee > 0
          );
          const found =
            candidates.find(
              (dl) => getQuantiteDisponiblePourProformaDaLigne(state, da.id, dl.id) > 0
            ) ?? candidates[0];
          if (found) {
            matchDa = da;
            matchDal = found;
            resolvedDaLigneId = found.id;
            break;
          }
        }
        if (!matchDal) {
          throw new Error(
            `Pro-forma refusé (BC-10) : aucune ligne à acheter pour ${l.sku} dans les DA sélectionnées.`
          );
        }
      }

      if (matchDa && matchDal) {
        const prev = cumulParDaLigne.get(matchDal.id);
        cumulParDaLigne.set(matchDal.id, {
          da: matchDa,
          dal: matchDal,
          qte: (prev?.qte ?? 0) + l.quantite,
        });
      }
    }

    return {
      id: `${pfId}-L${idx + 1}`,
      sku: l.sku,
      quantite: l.quantite,
      prixUnitaireHt: arrondirAr(l.prixUnitaireHt),
      daLigneId: resolvedDaLigneId,
    };
  });

  for (const { da, dal, qte } of cumulParDaLigne.values()) {
    const disponible = getQuantiteDisponiblePourProformaDaLigne(state, da.id, dal.id);
    if (disponible <= 0) {
      throw new Error(
        `Pro-forma refusé (BC-06) : le besoin pour ${dal.sku} sur ${da.numero} est déjà entièrement couvert.`
      );
    }
    if (qte > disponible) {
      throw new Error(
        `Quantité excessive (BC-10) : ${qte} demandées sur le pro-forma pour ${dal.sku}, reliquat disponible sur ${da.numero} = ${disponible}.`
      );
    }
  }

  const totalHt = lignes.reduce((s, l) => s + arrondirAr(l.quantite * l.prixUnitaireHt), 0);
  const totalTva = lignes.reduce((s, l) => s + calculerTvaLigne(l.quantite * l.prixUnitaireHt, tauxTva), 0);
  const totalTtc = totalHt + totalTva;
  const today = new Date().toISOString().slice(0, 10);
  const estExpire = input.dateValidite < today;

  const pf: Proforma = {
    id: pfId,
    numero,
    numeroFournisseur: input.numeroFournisseur || numero,
    fournisseurId: frn.id,
    date: today,
    dateValidite: input.dateValidite,
    delaiLivraisonJours: Math.max(1, input.delaiLivraisonJours),
    creditPaiementJours: input.creditPaiementJours ?? frn.creditPaiementJours,
    acomptePct: input.acomptePct ?? 0,
    tauxTva,
    statut: estExpire ? 'EXPIRE' : 'RECU',
    source: input.source ?? 'SAISIE',
    verrouille: true, // RG-PF-03 : Verrouillé dès RECU
    lignes,
    totalHt,
    totalTva,
    totalTtc,
    daIds: input.daIds,
    pieceJointeNom: input.pieceJointeNom,
    version: 1,
    creeLe: new Date().toISOString(),
    creePar: input.utilisateurId,
  };

  // RG-REF-07 : Ajout à l'historique de prix
  for (const l of lignes) {
    state.tarifsHistorique.unshift({
      id: `TH-${Date.now().toString(36)}-${l.sku}`,
      sku: l.sku,
      fournisseurId: frn.id,
      prixUnitaireHt: l.prixUnitaireHt,
      date: today,
      source: pf.numero,
    });
  }

  // RG-DA-11 : Passage de la DA liée à EN_TRAITEMENT
  for (const daId of input.daIds) {
    const da = state.demandesAchat.find((d) => d.id === daId);
    if (da && da.statut === 'APPROUVEE') {
      da.statut = 'EN_TRAITEMENT';
    }
  }

  state.proformas.unshift(pf);
  appendAudit(state, {
    utilisateurId: input.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'CREATION_PROFORMA',
    entite: 'PROFORMA',
    numero: pf.numero,
    valeurApres: { fournisseurId: frn.id, totalHt, statut: pf.statut },
    operationId: input.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, input.operationId, 'CREER_PF', pf, pf.id);
  return { state, proforma: pf };
}

export function modifierProforma(
  stateInput: ProcurementState,
  params: { proformaId: string; prixUnitaireHt?: number; quantite?: number; utilisateurId: string }
): ProcurementState {
  const pf = stateInput.proformas.find((p) => p.id === params.proformaId);
  if (!pf) throw new Error('Pro-forma introuvable.');
  if (pf.verrouille || pf.statut !== 'DEMANDE') {
    throw new Error(
      'Modification refusée (RG-PF-03) : un pro-forma RECU est verrouillé. Créez un nouveau pro-forma lié.'
    );
  }
  return stateInput;
}

export function selectionnerProforma(
  stateInput: ProcurementState,
  params: {
    proformaRetenuId: string;
    proformasComparesIds: string[];
    ponderations?: { prix: number; delai: number; paiement: number };
    justification?: string;
    justificationIA?: string;
    utilisateurId: string;
    operationId?: string;
  }
): { state: ProcurementState; comparatif: Comparatif } {
  const cached = checkIdempotence<Comparatif>(stateInput, params.operationId);
  if (cached) return { state: stateInput, comparatif: cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'ADMIN']);
  const pond = params.ponderations ?? {
    prix: state.parametres.ponderationPrix,
    delai: state.parametres.ponderationDelai,
    paiement: state.parametres.ponderationPaiement,
  };

  const today = new Date().toISOString().slice(0, 10);
  const compares = state.proformas.filter((p) => params.proformasComparesIds.includes(p.id));
  if (compares.length === 0) throw new Error('Aucun pro-forma à comparer.');

  for (const p of compares) {
    if (p.dateValidite < today || p.statut === 'EXPIRE') {
      p.statut = 'EXPIRE';
      if (p.id === params.proformaRetenuId) {
        throw new Error(`Le pro-forma ${p.numero} est expiré (RG-PF-04).`);
      }
    }
  }

  const eligibles = compares.filter((p) => p.statut !== 'EXPIRE');
  const scores = calculerScoresProformas(eligibles, pond);
  const meilleur = scores[0];
  const retenu = eligibles.find((p) => p.id === params.proformaRetenuId);
  if (!retenu) throw new Error('Pro-forma retenu invalide ou expiré.');

  // B1 & B3 : Contrôler les DA liées et le reliquat disponible au moment de retenir le pro-forma
  for (const daId of retenu.daIds) {
    const da = state.demandesAchat.find((d) => d.id === daId);
    if (!da || !['APPROUVEE', 'EN_TRAITEMENT'].includes(da.statut)) {
      throw new Error(`Sélection refusée : la DA liée (${da?.numero ?? daId}) n’est plus active.`);
    }
  }
  if (retenu.daIds.length > 0) {
    const cumulParDaLigne = new Map<string, { da: DemandeAchat; dal: DemandeAchatLigne; qte: number }>();
    for (const pl of retenu.lignes) {
      let matchDa: DemandeAchat | undefined;
      let matchDal: DemandeAchatLigne | undefined;
      for (const daId of retenu.daIds) {
        const da = state.demandesAchat.find((d) => d.id === daId);
        const found = pl.daLigneId
          ? da?.lignes.find((dl) => dl.id === pl.daLigneId)
          : da?.lignes.find((dl) => dl.sku === pl.sku && dl.quantiteAAcheter - dl.quantiteAnnulee > 0);
        if (da && found) {
          matchDa = da;
          matchDal = found;
          break;
        }
      }
      if (matchDa && matchDal) {
        const prev = cumulParDaLigne.get(matchDal.id);
        cumulParDaLigne.set(matchDal.id, {
          da: matchDa,
          dal: matchDal,
          qte: (prev?.qte ?? 0) + pl.quantite,
        });
      }
    }
    for (const { da, dal, qte } of cumulParDaLigne.values()) {
      const disponible = getQuantiteDisponiblePourProformaDaLigne(state, da.id, dal.id, retenu.id);
      if (qte > disponible) {
        throw new Error(
          `Sélection refusée (BC-06 / BC-10) : ${qte} unités sur ${retenu.numero} dépassent le reliquat disponible (${disponible}) de ${da.numero}.`
        );
      }
    }
  }

  const montantRef = retenu.totalHt;
  const moinsDeTroisOffres =
    montantRef > state.parametres.seuilS2Concurrence && eligibles.length < 3;
  const pasMeilleurScore = meilleur && meilleur.proformaId !== retenu.id;

  if ((pasMeilleurScore || moinsDeTroisOffres) && !params.justification?.trim()) {
    throw new Error(
      pasMeilleurScore
        ? 'Justification écrite obligatoire : le pro-forma retenu n’a pas le meilleur score (RG-PF-07).'
        : `Justification écrite obligatoire : moins de 3 offres reçues au-dessus de ${formatAr(state.parametres.seuilS2Concurrence)} (RG-PF-01).`
    );
  }

  for (const p of eligibles) {
    p.statut = p.id === retenu.id ? 'RETENU' : 'NON_RETENU';
  }

  const comparatif: Comparatif = {
    id: `CMP-${Date.now().toString(36)}`,
    daIds: Array.from(new Set(eligibles.flatMap((p) => p.daIds))),
    ponderations: pond,
    scores,
    proformaRetenuId: retenu.id,
    justification: params.justification?.trim(),
    justificationIA: params.justificationIA?.trim(),
    auteurId: params.utilisateurId,
    date: new Date().toISOString(),
  };

  state.comparatifs.unshift(comparatif);
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'SELECTION_PROFORMA',
    entite: 'PROFORMA',
    numero: retenu.numero,
    valeurApres: { comparatifId: comparatif.id, scores },
    motif: params.justification?.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, params.operationId, 'SELECTIONNER_PF', comparatif, comparatif.id);
  return { state, comparatif };
}

// ============================================================================
// Bons de commande (RG-BC-01 à RG-BC-09)
// ============================================================================

export function creerBonCommandeDepuisProforma(
  stateInput: ProcurementState,
  params: { proformaId: string; utilisateurId: string; operationId?: string }
): { state: ProcurementState; bc: BonCommande } {
  const cached = checkIdempotence<BonCommande>(stateInput, params.operationId);
  if (cached) return { state: stateInput, bc: cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'ADMIN']);
  const pf = state.proformas.find((p) => p.id === params.proformaId);
  if (!pf) throw new Error('Pro-forma introuvable.');
  if (pf.statut !== 'RETENU') throw new Error('Un BC ne peut être créé que depuis un pro-forma RETENU (RG-BC-01).');

  // B2 (BC-09) : Empêcher la création de plusieurs BC actifs depuis un même pro-forma
  const bcActifExistant = state.bonsCommande.find(
    (b) => b.proformaId === pf.id && !['ANNULE', 'REJETE'].includes(b.statut)
  );
  if (bcActifExistant) {
    throw new Error(
      `Création refusée (BC-09) : le bon de commande actif ${bcActifExistant.numero} (${bcActifExistant.statut}) existe déjà pour le pro-forma ${pf.numero}.`
    );
  }

  const frn = state.fournisseurs.find((f) => f.id === pf.fournisseurId);
  if (!frn || frn.statut === 'BLOQUE' || frn.statut === 'INACTIF') {
    throw new Error('Fournisseur bloqué ou inactif : commande impossible (RG-REF-02).');
  }

  const bcId = `BC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const numero = nextNumero(state, 'BC');
  const now = new Date().toISOString();
  const daIdPrincipal = pf.daIds[0];

  const lignes = pf.lignes.map((pl, idx) => {
    const art = state.articles.find((a) => a.sku === pl.sku);
    const daPourLigne = pl.daLigneId
      ? state.demandesAchat.find((d) => d.lignes.some((dl) => dl.id === pl.daLigneId))
      : state.demandesAchat.find((d) => d.id === daIdPrincipal);
    const dalPourLigne =
      pl.daLigneId
        ? daPourLigne?.lignes.find((dl) => dl.id === pl.daLigneId)
        : daPourLigne?.lignes.find((dl) => dl.sku === pl.sku && dl.quantiteAAcheter - dl.quantiteAnnulee > 0);
    return {
      id: `${bcId}-L${idx + 1}`,
      sku: pl.sku,
      quantiteCommandee: pl.quantite,
      quantiteAccepteeCumulee: 0,
      quantiteAnnulee: 0,
      unite: art?.uniteBase ?? 'unité',
      prixUnitaireHt: pl.prixUnitaireHt,
      tauxTva: pf.tauxTva,
      daId: daPourLigne?.id ?? daIdPrincipal,
      daLigneId: pl.daLigneId ?? dalPourLigne?.id,
      departementId: daPourLigne?.departementId,
    };
  });

  const bc: BonCommande = {
    id: bcId,
    numero,
    fournisseurId: pf.fournisseurId,
    proformaId: pf.id,
    statut: 'BROUILLON',
    lignes,
    totalHt: pf.totalHt,
    totalTva: pf.totalTva,
    totalTtc: pf.totalTtc,
    delaiLivraisonJours: pf.delaiLivraisonJours,
    creditPaiementJours: pf.creditPaiementJours,
    lieuLivraison: 'Dépôt central — Antananarivo',
    etapes: [],
    version: 1,
    creeLe: now,
    creePar: params.utilisateurId,
    modifieLe: now,
    avenants: [],
  };

  state.bonsCommande.unshift(bc);
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'CREATION_BC',
    entite: 'BON_COMMANDE',
    numero: bc.numero,
    valeurApres: { proforma: pf.numero, totalHt: bc.totalHt },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, params.operationId, 'CREER_BC', bc, bc.id);
  return { state, bc };
}

export function soumettreBonCommande(
  stateInput: ProcurementState,
  params: { bcId: string; utilisateurId: string; version: number; operationId?: string }
): { state: ProcurementState; bc: BonCommande } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'ADMIN']);
  const bc = state.bonsCommande.find((b) => b.id === params.bcId);
  if (!bc) throw new Error('Bon de commande introuvable.');
  if (bc.version !== params.version) throw new Error('Document modifié par un autre utilisateur.');
  if (bc.statut !== 'BROUILLON') throw new Error(`Transition interdite depuis ${bc.statut}.`);

  const depts = Array.from(new Set(bc.lignes.map((l) => l.departementId).filter(Boolean))) as string[];
  const monoDept = depts.length === 1 && depts[0] !== 'DEP-STOCK' ? depts[0] : undefined;
  const s1 = state.parametres.seuilS1;

  const etapes: ApprobationEtape[] = [
    {
      etape: 1,
      type: 'STANDARD',
      libelle:
        bc.totalHt > s1 && monoDept
          ? `Approbation BC > ${formatAr(s1)} (Chef de Service, Achat ou Admin)`
          : `Approbation BC (Achat ou Admin)`,
      rolesAutorises: bc.totalHt > s1 && monoDept ? ['CHEF_SERVICE', 'ACHAT', 'ADMIN'] : ['ACHAT', 'ADMIN'],
      departementId: monoDept,
      decision: 'EN_ATTENTE',
    },
  ];

  // Contrôle budgétaire (RG-APP-06) en retirant le réservé des lignes de DA couvertes
  if (monoDept) {
    const budget = state.budgets.find((b) => b.departementId === monoDept && b.exercice === state.exercice);
    if (budget) {
      let reserveCouvert = 0;
      for (const l of bc.lignes) {
        if (l.daId && l.daLigneId) {
          const da = state.demandesAchat.find((d) => d.id === l.daId);
          const dal = da?.lignes.find((dl) => dl.id === l.daLigneId);
          if (dal) reserveCouvert += arrondirAr(Math.min(l.quantiteCommandee, dal.quantiteAAcheter) * dal.prixEstimeHt);
        }
      }
      const restantAjuste = calculerBudgetRestant(budget) + reserveCouvert;
      if (bc.totalHt > restantAjuste) {
        etapes.push({
          etape: 2,
          type: 'DEPASSEMENT_BUDGET',
          libelle: `Dépassement budgétaire BC (${formatAr(bc.totalHt - restantAjuste)})`,
          rolesAutorises: ['ADMIN', 'FINANCE'],
          decision: 'EN_ATTENTE',
        });
      }
    }
  }

  bc.etapes = etapes;
  bc.statut = 'SOUMIS';
  bc.version += 1;
  bc.modifieLe = new Date().toISOString();

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'SOUMISSION_BC',
    entite: 'BON_COMMANDE',
    numero: bc.numero,
    valeurAvant: { statut: 'BROUILLON' },
    valeurApres: { statut: 'SOUMIS', totalHt: bc.totalHt },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, bc };
}

export function deciderBonCommande(
  stateInput: ProcurementState,
  params: {
    bcId: string;
    utilisateurId: string;
    decision: 'APPROUVE' | 'REJETE';
    motif?: string;
    version: number;
    operationId?: string;
  }
): { state: ProcurementState; bc: BonCommande } {
  const cached = checkIdempotence<BonCommande>(stateInput, params.operationId);
  if (cached) return { state: stateInput, bc: cached };

  const state = cloneState(stateInput);
  const bc = state.bonsCommande.find((b) => b.id === params.bcId);
  if (!bc) throw new Error('Bon de commande introuvable.');
  if (bc.version !== params.version) throw new Error('Document modifié par un autre utilisateur.');
  if (bc.statut !== 'SOUMIS') throw new Error(`Décision impossible sur BC au statut ${bc.statut}.`);

  const idx = bc.etapes.findIndex((e) => e.decision === 'EN_ATTENTE');
  if (idx === -1) throw new Error('Aucune étape en attente.');
  const etape = bc.etapes[idx];
  const roleUtilise = verifierApprobateurEtape(
    state,
    params.utilisateurId,
    bc.creePar,
    etape,
    bc.etapes.slice(0, idx),
    params.motif
  );

  if (params.decision === 'REJETE') {
    if (!params.motif?.trim()) throw new Error('Motif obligatoire lors d’un rejet (RG-APP-08).');
    etape.decision = 'REJETEE';
    etape.decideParId = params.utilisateurId;
    etape.decideLe = new Date().toISOString();
    etape.motif = params.motif.trim();

    if (bc.avenantEnAttente) {
      // Rejet d'un avenant : restaurer les valeurs précédemment approuvées
      for (const prev of bc.avenantEnAttente.lignesPrecedentes) {
        const l = bc.lignes.find((bl) => bl.id === prev.bcLigneId);
        if (l) {
          l.quantiteCommandee = prev.quantiteCommandee;
          l.prixUnitaireHt = prev.prixUnitaireHt;
        }
      }
      bc.delaiLivraisonJours = bc.avenantEnAttente.ancienDelaiLivraisonJours;
      bc.lieuLivraison = bc.avenantEnAttente.ancienLieuLivraison;
      bc.totalHt = bc.lignes.reduce((s, l) => s + arrondirAr(l.quantiteCommandee * l.prixUnitaireHt), 0);
      bc.totalTva = bc.lignes.reduce((s, l) => s + calculerTvaLigne(arrondirAr(l.quantiteCommandee * l.prixUnitaireHt), l.tauxTva), 0);
      bc.totalTtc = bc.totalHt + bc.totalTva;
      bc.statut = bc.avenantEnAttente.precedentStatut;
      bc.etapes = [];
      delete bc.avenantEnAttente;
    } else {
      bc.statut = 'REJETE';
      bc.motifAnnulation = params.motif.trim();
      // RG-APP-08 : son pro-forma repasse à RECU
      const pf = state.proformas.find((p) => p.id === bc.proformaId);
      if (pf) pf.statut = 'RECU';
    }
    bc.version += 1;
    bc.modifieLe = etape.decideLe;

    appendAudit(state, {
      utilisateurId: params.utilisateurId,
      roleUtilise,
      source: 'INTERFACE',
      action: 'REJET_BC',
      entite: 'BON_COMMANDE',
      numero: bc.numero,
      motif: params.motif.trim(),
      operationId: params.operationId ?? `op-${Date.now()}`,
    });
    recordOperation(state, params.operationId, 'DECIDER_BC', bc, bc.id);
    return { state, bc };
  }

  etape.decision = 'APPROUVEE';
  etape.decideParId = params.utilisateurId;
  etape.decideLe = new Date().toISOString();
  etape.motif = params.motif?.trim();

  if (bc.etapes.every((e) => e.decision === 'APPROUVEE')) {
    if (bc.avenantEnAttente) {
      for (const l of bc.lignes) {
        const prev = bc.avenantEnAttente.lignesPrecedentes.find((p) => p.bcLigneId === l.id);
        const oldQte = prev?.quantiteCommandee ?? 0;
        const oldHt = arrondirAr(oldQte * (prev?.prixUnitaireHt ?? l.prixUnitaireHt));
        const newHt = arrondirAr(l.quantiteCommandee * l.prixUnitaireHt);
        const deltaQte = l.quantiteCommandee - oldQte;
        const deltaHt = newHt - oldHt;
        if (l.daId && l.daLigneId && deltaQte !== 0) {
          const da = state.demandesAchat.find((d) => d.id === l.daId);
          const dal = da?.lignes.find((dl) => dl.id === l.daLigneId);
          if (dal) dal.quantiteCommandee = Math.max(0, dal.quantiteCommandee + deltaQte);
        }
        if (l.departementId && l.departementId !== 'DEP-STOCK' && deltaHt !== 0) {
          const budget = state.budgets.find((b) => b.departementId === l.departementId && b.exercice === state.exercice);
          if (budget) {
            budget.engage = Math.max(0, budget.engage + deltaHt);
          }
        }
      }
      const toutSolde = bc.lignes.every(
        (bl) => bl.quantiteAccepteeCumulee + bl.quantiteAnnulee >= bl.quantiteCommandee
      );
      const anyAcc = bc.lignes.some((bl) => bl.quantiteAccepteeCumulee > 0);
      bc.statut = toutSolde ? 'SOLDE' : anyAcc ? 'PARTIELLEMENT_RECU' : 'APPROUVE';
      delete bc.avenantEnAttente;
      for (const fac of state.factures) {
        if (fac.bcIds.includes(bc.id) && ['SAISIE', 'EN_CONTROLE', 'BLOQUEE', 'PARTIELLEMENT_VALIDEE'].includes(fac.statut)) {
          recontrolerFactureEnPlace(state, fac);
        }
      }
    } else {
      bc.statut = 'APPROUVE';
      // Mise à jour DA commandée + transfert réservé -> engagé (RG-APP-06)
      for (const l of bc.lignes) {
        if (l.daId && l.daLigneId) {
          const da = state.demandesAchat.find((d) => d.id === l.daId);
          const dal = da?.lignes.find((dl) => dl.id === l.daLigneId);
          if (da && dal) {
            dal.quantiteCommandee += l.quantiteCommandee;
            if (da.statut === 'APPROUVEE') da.statut = 'EN_TRAITEMENT';
            if (l.departementId && l.departementId !== 'DEP-STOCK') {
              const budget = state.budgets.find((b) => b.departementId === l.departementId && b.exercice === state.exercice);
              if (budget) {
                const reserveARetirer = arrondirAr(Math.min(l.quantiteCommandee, dal.quantiteAAcheter) * dal.prixEstimeHt);
                budget.reserve = Math.max(0, budget.reserve - reserveARetirer);
              }
            }
          }
        }
        if (l.departementId && l.departementId !== 'DEP-STOCK') {
          const budget = state.budgets.find((b) => b.departementId === l.departementId && b.exercice === state.exercice);
          if (budget) {
            budget.engage += arrondirAr(l.quantiteCommandee * l.prixUnitaireHt);
          }
        }
      }
      pushNotification(state, {
        roleCible: 'MAGASINIER',
        type: 'BC_APPROUVE',
        message: `${bc.numero} approuvé (${formatAr(bc.totalHt)} HT) — prêt pour réception.`,
        lienModule: 'receptions',
        documentNumero: bc.numero,
      });
    }
  }

  bc.version += 1;
  bc.modifieLe = new Date().toISOString();
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'APPROBATION_BC',
    entite: 'BON_COMMANDE',
    numero: bc.numero,
    valeurApres: { statut: bc.statut },
    motif: params.motif?.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, params.operationId, 'DECIDER_BC', bc, bc.id);
  return { state, bc };
}

export function marquerBcEnvoye(
  stateInput: ProcurementState,
  params: { bcId: string; utilisateurId: string; source?: SourceAction; operationId?: string }
): { state: ProcurementState; bc: BonCommande } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'ADMIN']);
  const bc = state.bonsCommande.find((b) => b.id === params.bcId);
  if (!bc) throw new Error('BC introuvable.');
  if (!['APPROUVE', 'PARTIELLEMENT_RECU'].includes(bc.statut)) {
    throw new Error('Seul un BC approuvé peut être envoyé.');
  }
  bc.envoyeLe = new Date().toISOString();
  bc.envoyePar = params.utilisateurId;
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: params.source ?? 'INTERFACE',
    action: 'ENVOI_BC_FOURNISSEUR',
    entite: 'BON_COMMANDE',
    numero: bc.numero,
    valeurApres: { envoyeLe: bc.envoyeLe },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });
  return { state, bc };
}

export function creerAvenantBonCommande(
  stateInput: ProcurementState,
  params: {
    bcId: string;
    lignes: { bcLigneId: string; quantiteCommandee: number; prixUnitaireHt: number }[];
    delaiLivraisonJours?: number;
    lieuLivraison?: string;
    motif: string;
    utilisateurId: string;
    version: number;
    operationId?: string;
  }
): { state: ProcurementState; bc: BonCommande; revalidationRequise: boolean } {
  const cached = checkIdempotence<{ bc: BonCommande; revalidationRequise: boolean }>(stateInput, params.operationId);
  if (cached) return { state: stateInput, ...cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'ADMIN']);
  if (!params.motif.trim()) {
    throw new Error('Le motif est obligatoire pour émettre un avenant sur un bon de commande (BC-05).');
  }
  const bc = state.bonsCommande.find((b) => b.id === params.bcId);
  if (!bc) throw new Error('Bon de commande introuvable.');
  if (bc.version !== params.version) throw new Error('Document modifié par un autre utilisateur (RG-GEN-09).');
  if (!['APPROUVE', 'PARTIELLEMENT_RECU'].includes(bc.statut)) {
    throw new Error(`Avenant impossible sur un BC au statut ${bc.statut} (doit être APPROUVE ou PARTIELLEMENT_RECU).`);
  }

  const precedentStatut = bc.statut as 'APPROUVE' | 'PARTIELLEMENT_RECU';
  const oldTotalHt = bc.totalHt;
  const ancienDelaiLivraisonJours = bc.delaiLivraisonJours;
  const ancienLieuLivraison = bc.lieuLivraison;
  const lignesPrecedentes = bc.lignes.map((l) => ({
    bcLigneId: l.id,
    quantiteCommandee: l.quantiteCommandee,
    prixUnitaireHt: l.prixUnitaireHt,
  }));

  for (const edit of params.lignes) {
    const l = bc.lignes.find((bl) => bl.id === edit.bcLigneId);
    if (!l) throw new Error(`Ligne de BC introuvable (${edit.bcLigneId}).`);
    if (edit.quantiteCommandee <= 0 || edit.prixUnitaireHt <= 0) {
      throw new Error(`Quantité et prix unitaire HT doivent être positifs sur ${l.sku}.`);
    }
    const minAutorise = l.quantiteAccepteeCumulee + l.quantiteAnnulee;
    if (edit.quantiteCommandee < minAutorise) {
      throw new Error(
        `Avenant refusé sur ${l.sku} : quantité (${edit.quantiteCommandee}) inférieure au cumul déjà réceptionné/annulé (${minAutorise}).`
      );
    }
    const deltaQte = edit.quantiteCommandee - l.quantiteCommandee;
    if (deltaQte > 0 && l.daId && l.daLigneId) {
      const da = state.demandesAchat.find((d) => d.id === l.daId);
      const dal = da?.lignes.find((dl) => dl.id === l.daLigneId);
      if (da && dal) {
        const restantDa = Math.max(0, dal.quantiteAAcheter - dal.quantiteAnnulee - dal.quantiteCommandee);
        if (deltaQte > restantDa) {
          throw new Error(
            `Avenant refusé (BC-06) : augmentation de +${deltaQte} sur ${l.sku} dépasse le reliquat disponible de ${da.numero} (${restantDa}).`
          );
        }
      }
    }
    l.quantiteCommandee = edit.quantiteCommandee;
    l.prixUnitaireHt = arrondirAr(edit.prixUnitaireHt);
  }

  if (params.delaiLivraisonJours !== undefined) {
    bc.delaiLivraisonJours = Math.max(1, params.delaiLivraisonJours);
  }
  if (params.lieuLivraison?.trim()) {
    bc.lieuLivraison = params.lieuLivraison.trim();
  }

  bc.totalHt = bc.lignes.reduce((s, l) => s + arrondirAr(l.quantiteCommandee * l.prixUnitaireHt), 0);
  bc.totalTva = bc.lignes.reduce(
    (s, l) => s + calculerTvaLigne(arrondirAr(l.quantiteCommandee * l.prixUnitaireHt), l.tauxTva),
    0
  );
  bc.totalTtc = bc.totalHt + bc.totalTva;

  const now = new Date().toISOString();
  const nextVersion = bc.version + 1;
  bc.avenants.push({
    version: nextVersion,
    date: now,
    auteurId: params.utilisateurId,
    motif: params.motif.trim(),
  });

  const revalidationRequise = bc.totalHt > oldTotalHt;
  if (revalidationRequise) {
    const depts = Array.from(new Set(bc.lignes.map((l) => l.departementId).filter(Boolean))) as string[];
    const monoDept = depts.length === 1 && depts[0] !== 'DEP-STOCK' ? depts[0] : undefined;
    const s1 = state.parametres.seuilS1;
    const etapes: ApprobationEtape[] = [
      {
        etape: 1,
        type: 'STANDARD',
        libelle:
          bc.totalHt > s1 && monoDept
            ? `Revalidation avenant BC > ${formatAr(s1)} (Chef de Service, Achat ou Admin)`
            : `Revalidation avenant BC (Achat ou Admin)`,
        rolesAutorises: bc.totalHt > s1 && monoDept ? ['CHEF_SERVICE', 'ACHAT', 'ADMIN'] : ['ACHAT', 'ADMIN'],
        departementId: monoDept,
        decision: 'EN_ATTENTE',
      },
    ];
    if (monoDept) {
      const budget = state.budgets.find((b) => b.departementId === monoDept && b.exercice === state.exercice);
      if (budget) {
        const deltaHt = bc.totalHt - oldTotalHt;
        const restant = calculerBudgetRestant(budget);
        if (deltaHt > restant) {
          etapes.push({
            etape: 2,
            type: 'DEPASSEMENT_BUDGET',
            libelle: `Dépassement budgétaire avenant BC (${formatAr(deltaHt - restant)})`,
            rolesAutorises: ['ADMIN', 'FINANCE'],
            decision: 'EN_ATTENTE',
          });
        }
      }
    }
    bc.etapes = etapes;
    bc.statut = 'SOUMIS';
    bc.avenantEnAttente = {
      precedentStatut,
      ancienDelaiLivraisonJours,
      ancienLieuLivraison,
      lignesPrecedentes,
    };
  } else {
    for (const l of bc.lignes) {
      const prev = lignesPrecedentes.find((p) => p.bcLigneId === l.id);
      const oldQte = prev?.quantiteCommandee ?? l.quantiteCommandee;
      const oldHt = arrondirAr(oldQte * (prev?.prixUnitaireHt ?? l.prixUnitaireHt));
      const newHt = arrondirAr(l.quantiteCommandee * l.prixUnitaireHt);
      const deltaQte = l.quantiteCommandee - oldQte;
      const deltaHt = newHt - oldHt;
      if (l.daId && l.daLigneId && deltaQte !== 0) {
        const da = state.demandesAchat.find((d) => d.id === l.daId);
        const dal = da?.lignes.find((dl) => dl.id === l.daLigneId);
        if (dal) dal.quantiteCommandee = Math.max(0, dal.quantiteCommandee + deltaQte);
      }
      if (l.departementId && l.departementId !== 'DEP-STOCK' && deltaHt !== 0) {
        const budget = state.budgets.find((b) => b.departementId === l.departementId && b.exercice === state.exercice);
        if (budget) {
          budget.engage = Math.max(0, budget.engage + deltaHt);
        }
      }
    }
    const toutSolde = bc.lignes.every(
      (bl) => bl.quantiteAccepteeCumulee + bl.quantiteAnnulee >= bl.quantiteCommandee
    );
    bc.statut = toutSolde ? 'SOLDE' : precedentStatut;
    for (const fac of state.factures) {
      if (fac.bcIds.includes(bc.id) && ['SAISIE', 'EN_CONTROLE', 'BLOQUEE', 'PARTIELLEMENT_VALIDEE'].includes(fac.statut)) {
        recontrolerFactureEnPlace(state, fac);
      }
    }
  }

  bc.version = nextVersion;
  bc.modifieLe = now;

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'AVENANT_BC',
    entite: 'BON_COMMANDE',
    numero: bc.numero,
    valeurAvant: { totalHt: oldTotalHt, statut: precedentStatut },
    valeurApres: { totalHt: bc.totalHt, statut: bc.statut, version: bc.version, revalidationRequise },
    motif: params.motif.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  const res = { bc, revalidationRequise };
  recordOperation(state, params.operationId, 'AVENANT_BC', res, bc.id);
  return { state, ...res };
}

export function annulerReliquatOuBc(
  stateInput: ProcurementState,
  params: { bcId: string; utilisateurId: string; motif: string; operationId?: string }
): { state: ProcurementState; bc: BonCommande } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'ADMIN']);
  if (!params.motif.trim()) throw new Error('Le motif est obligatoire (RG-BC-06, RG-BC-07).');
  const bc = state.bonsCommande.find((b) => b.id === params.bcId);
  if (!bc) throw new Error('BC introuvable.');

  if (bc.statut === 'BROUILLON' || bc.statut === 'SOUMIS') {
    if (bc.avenantEnAttente) {
      throw new Error('Ce BC contient des lignes déjà approuvées en attente de revalidation : rejetez l’avenant ou annulez le reliquat.');
    }
    const pf = state.proformas.find((p) => p.id === bc.proformaId);
    if (pf && pf.statut === 'RETENU') {
      pf.statut = 'RECU';
    }
    bc.statut = 'ANNULE';
    bc.motifAnnulation = params.motif.trim();
  } else if (bc.statut === 'APPROUVE') {
    const recValidee = state.receptions.some((r) => r.bcId === bc.id && r.statut === 'VALIDEE');
    if (recValidee) throw new Error('Une réception validée existe : annulez le reliquat.');
    for (const l of bc.lignes) {
      if (l.departementId && l.departementId !== 'DEP-STOCK') {
        const b = state.budgets.find((bg) => bg.departementId === l.departementId && bg.exercice === state.exercice);
        if (b) b.engage = Math.max(0, b.engage - arrondirAr(l.quantiteCommandee * l.prixUnitaireHt));
      }
      if (l.daId && l.daLigneId) {
        const da = state.demandesAchat.find((d) => d.id === l.daId);
        const dal = da?.lignes.find((dl) => dl.id === l.daLigneId);
        if (dal) dal.quantiteCommandee = Math.max(0, dal.quantiteCommandee - l.quantiteCommandee);
      }
    }
    bc.statut = 'ANNULE';
    bc.motifAnnulation = params.motif.trim();
  } else if (bc.statut === 'PARTIELLEMENT_RECU') {
    for (const l of bc.lignes) {
      const reliquat = l.quantiteCommandee - l.quantiteAccepteeCumulee - l.quantiteAnnulee;
      if (reliquat > 0) {
        l.quantiteAnnulee += reliquat;
        if (l.departementId && l.departementId !== 'DEP-STOCK') {
          const b = state.budgets.find((bg) => bg.departementId === l.departementId && bg.exercice === state.exercice);
          if (b) b.engage = Math.max(0, b.engage - arrondirAr(reliquat * l.prixUnitaireHt));
        }
      }
    }
    bc.statut = 'SOLDE';
    bc.motifAnnulation = params.motif.trim();
  } else {
    throw new Error(`Annulation impossible au statut ${bc.statut}.`);
  }

  bc.version += 1;
  bc.modifieLe = new Date().toISOString();
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: bc.statut === 'ANNULE' ? 'ANNULATION_BC' : 'ANNULATION_RELIQUAT_BC',
    entite: 'BON_COMMANDE',
    numero: bc.numero,
    motif: params.motif.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, bc };
}

// ============================================================================
// Réceptions, Quarantaine & Retours fournisseur (RG-REC, RG-QUA, RG-RET)
// ============================================================================

export function validerReception(
  stateInput: ProcurementState,
  input: {
    bcId: string;
    numeroBlFournisseur: string;
    dateLivraison: string;
    receptionnaireId: string;
    lignes: {
      bcLigneId: string;
      uniteSaisie?: string;
      quantiteRecueSaisie: number;
      quantiteAccepteeSaisie: number;
      quantiteNonConformeSaisie: number;
      quantiteRefuseeSaisie: number;
      motifNonConformite?: string;
      derogationAccordeePar?: string;
      derogationMotif?: string;
    }[];
    reprisALaLivraison?: boolean;
    operationId?: string;
  }
): { state: ProcurementState; reception: Reception; quarantainesCreees: Quarantaine[]; retoursCrees: RetourFournisseur[] } {
  // T-10 / RG-REC-08 : Idempotence
  const cached = checkIdempotence<{
    reception: Reception;
    quarantainesCreees: Quarantaine[];
    retoursCrees: RetourFournisseur[];
  }>(stateInput, input.operationId);
  if (cached) return { state: stateInput, ...cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, input.receptionnaireId, ['MAGASINIER', 'ADMIN']);
  if (!input.numeroBlFournisseur.trim()) throw new Error('Le numéro du BL fournisseur est obligatoire (RG-REC-02).');

  const bc = state.bonsCommande.find((b) => b.id === input.bcId);
  if (!bc) throw new Error('Bon de commande introuvable.');
  if (!['APPROUVE', 'PARTIELLEMENT_RECU'].includes(bc.statut)) {
    throw new Error(`Réception impossible : le BC ${bc.numero} est au statut ${bc.statut} (RG-BC-08).`);
  }

  // B4 (REC-03 / REC-10) : Unicité du numéro BL fournisseur par fournisseur
  const blNorm = input.numeroBlFournisseur.trim().toUpperCase();
  const blDoublon = state.receptions.some((r) => {
    if (r.statut === 'ANNULEE') return false;
    if (r.numeroBlFournisseur.trim().toUpperCase() !== blNorm) return false;
    const rBc = state.bonsCommande.find((b) => b.id === r.bcId);
    return rBc?.fournisseurId === bc.fournisseurId;
  });
  if (blDoublon) {
    throw new Error(
      `Doublon de BL refusé (RG-REC-02 / REC-10) : le BL ${input.numeroBlFournisseur.trim()} existe déjà pour ce fournisseur.`
    );
  }

  const recId = `BR-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const numero = nextNumero(state, 'BR');
  const now = new Date().toISOString();
  const opId = input.operationId ?? `op-rec-${recId}`;

  const lignesValidees: Reception['lignes'] = [];
  const quarantainesCreees: Quarantaine[] = [];
  const retoursLignes: { sku: string; quantite: number; prixUnitaireHt: number; motif: string }[] = [];

  for (let i = 0; i < input.lignes.length; i++) {
    const il = input.lignes[i];
    const bcLigne = bc.lignes.find((bl) => bl.id === il.bcLigneId);
    if (!bcLigne) throw new Error(`Ligne de BC introuvable (${il.bcLigneId}).`);
    const art = state.articles.find((a) => a.sku === bcLigne.sku);
    if (!art) throw new Error(`Article introuvable (${bcLigne.sku}).`);

    const unite = il.uniteSaisie ?? art.uniteBase;
    const qRecue = il.quantiteRecueSaisie > 0 ? convertirVersUniteBase(art, il.quantiteRecueSaisie, unite) : 0;
    const qAcceptee = il.quantiteAccepteeSaisie > 0 ? convertirVersUniteBase(art, il.quantiteAccepteeSaisie, unite) : 0;
    const qNc = il.quantiteNonConformeSaisie > 0 ? convertirVersUniteBase(art, il.quantiteNonConformeSaisie, unite) : 0;
    const qRefusee = il.quantiteRefuseeSaisie > 0 ? convertirVersUniteBase(art, il.quantiteRefuseeSaisie, unite) : 0;

    // RG-REC-03 : Somme exacte
    if (qRecue !== qAcceptee + qNc + qRefusee) {
      throw new Error(
        `Somme inexacte pour ${art.sku} (RG-REC-03) : reçue (${qRecue}) ≠ acceptée (${qAcceptee}) + non conforme (${qNc}) + refusée (${qRefusee}).`
      );
    }
    if ((qNc > 0 || qRefusee > 0) && !il.motifNonConformite?.trim()) {
      throw new Error(`Motif obligatoire pour les quantités non conformes ou refusées sur ${art.sku} (RG-REC-04).`);
    }

    // RG-REC-05 : Plafond de quantité commandée (sauf dérogation écrite ACHAT ou ADMIN)
    const reliquat = bcLigne.quantiteCommandee - bcLigne.quantiteAccepteeCumulee - bcLigne.quantiteAnnulee;
    if (qAcceptee > reliquat) {
      if (!il.derogationAccordeePar || !il.derogationMotif?.trim()) {
        throw new Error(
          `Surplus refusé sur ${art.sku} (RG-REC-05) : reliquat de ${reliquat}, saisi ${qAcceptee}. Dérogation écrite ACHAT/ADMIN requise.`
        );
      }
      hasAnyRole(state, il.derogationAccordeePar, ['ACHAT', 'ADMIN']);
    }

    const recLigneId = `${recId}_L${i + 1}`;

    if (qAcceptee > 0) {
      enregistrerMouvement(state, {
        idDeterministe: `${recId}_${bcLigne.id}_ENTREE_RECEPTION`,
        type: 'ENTREE_RECEPTION',
        sku: art.sku,
        quantiteSignee: qAcceptee,
        deltaDisponible: qAcceptee,
        deltaReserve: 0,
        deltaQuarantaine: 0,
        prixUnitaireEntree: bcLigne.prixUnitaireHt,
        documentSourceId: recId,
        documentSourceNumero: numero,
        ligneSourceId: recLigneId,
        operationId: opId,
        utilisateurId: input.receptionnaireId,
        motif: il.derogationMotif ? `Dérogation surplus : ${il.derogationMotif}` : undefined,
      });
      bcLigne.quantiteAccepteeCumulee += qAcceptee;
      if (bcLigne.daId && bcLigne.daLigneId) {
        const da = state.demandesAchat.find((d) => d.id === bcLigne.daId);
        const dal = da?.lignes.find((dl) => dl.id === bcLigne.daLigneId);
        if (da && dal) {
          dal.quantiteRecueAcceptee += qAcceptee;
          if (
            da.lignes.every(
              (dl) =>
                dl.quantiteDistribuee >= dl.quantiteServieStock &&
                dl.quantiteRecueAcceptee + dl.quantiteAnnulee >= dl.quantiteAAcheter
            )
          ) {
            da.statut = 'CLOTUREE';
          }
        }
      }
    }

    if (qNc > 0) {
      const mvtQ = enregistrerMouvement(state, {
        idDeterministe: `${recId}_${bcLigne.id}_ENTREE_QUARANTAINE`,
        type: 'ENTREE_QUARANTAINE',
        sku: art.sku,
        quantiteSignee: qNc,
        deltaDisponible: 0,
        deltaReserve: 0,
        deltaQuarantaine: qNc,
        prixUnitaireEntree: bcLigne.prixUnitaireHt,
        documentSourceId: recId,
        documentSourceNumero: numero,
        ligneSourceId: recLigneId,
        operationId: opId,
        utilisateurId: input.receptionnaireId,
        motif: il.motifNonConformite,
      });
      const qObj: Quarantaine = {
        id: `QUA-${Date.now().toString(36)}-${i + 1}`,
        sku: art.sku,
        quantite: qNc,
        valeurCump: arrondirAr(qNc * mvtQ.cump),
        motif: il.motifNonConformite!,
        receptionId: recId,
        receptionNumero: numero,
        bcId: bc.id,
        bcLigneId: bcLigne.id,
        statut: 'EN_ATTENTE',
        creeLe: now,
        creePar: input.receptionnaireId,
      };
      state.quarantaines.unshift(qObj);
      quarantainesCreees.push(qObj);
      pushNotification(state, {
        roleCible: 'CONTROLEUR_QUALITE',
        type: 'QUARANTAINE_EN_ATTENTE',
        message: `${qNc} × ${art.sku} placés en quarantaine (${numero} — ${il.motifNonConformite}).`,
        lienModule: 'quarantaine',
        documentNumero: numero,
      });
    }

    if (qRefusee > 0) {
      // RG-RET-02 : Une quantité refusée n'entre jamais en stock
      retoursLignes.push({
        sku: art.sku,
        quantite: qRefusee,
        prixUnitaireHt: bcLigne.prixUnitaireHt,
        motif: il.motifNonConformite!,
      });
    }

    lignesValidees.push({
      id: recLigneId,
      bcLigneId: bcLigne.id,
      sku: art.sku,
      uniteSaisie: unite,
      quantiteSaisie: il.quantiteRecueSaisie,
      quantiteRecue: qRecue,
      quantiteAcceptee: qAcceptee,
      quantiteNonConforme: qNc,
      quantiteRefusee: qRefusee,
      motifNonConformite: il.motifNonConformite,
      derogationAccordeePar: il.derogationAccordeePar,
      derogationMotif: il.derogationMotif,
    });
  }

  const retoursCrees: RetourFournisseur[] = [];
  if (retoursLignes.length > 0) {
    const rfNum = nextNumero(state, 'RF');
    const repr = Boolean(input.reprisALaLivraison);
    const rf: RetourFournisseur = {
      id: `RF-${Date.now().toString(36)}`,
      numero: rfNum,
      fournisseurId: bc.fournisseurId,
      bcId: bc.id,
      origineType: 'RECEPTION',
      origineId: recId,
      statut: repr ? 'SOLDE' : 'A_EXPEDIER',
      lignes: retoursLignes,
      creeLe: now,
      expedieLe: repr ? now : undefined,
      reprisALaLivraison: repr || undefined,
    };
    state.retoursFournisseur.unshift(rf);
    retoursCrees.push(rf);
  }

  // Mise à jour statut BC
  const toutSolde = bc.lignes.every(
    (bl) => bl.quantiteAccepteeCumulee + bl.quantiteAnnulee >= bl.quantiteCommandee
  );
  bc.statut = toutSolde ? 'SOLDE' : 'PARTIELLEMENT_RECU';
  bc.version += 1;
  bc.modifieLe = now;

  const reception: Reception = {
    id: recId,
    numero,
    bcId: bc.id,
    numeroBlFournisseur: input.numeroBlFournisseur.trim(),
    dateLivraison: input.dateLivraison,
    receptionnaireId: input.receptionnaireId,
    statut: 'VALIDEE',
    lignes: lignesValidees,
    version: 1,
    creeLe: now,
    valideLe: now,
  };
  state.receptions.unshift(reception);

  appendAudit(state, {
    utilisateurId: input.receptionnaireId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'VALIDATION_RECEPTION',
    entite: 'RECEPTION',
    numero: reception.numero,
    valeurApres: { bc: bc.numero, statutBc: bc.statut, lignes: lignesValidees.length },
    operationId: opId,
  });

  // RG-FAC-11 : Re-contrôle automatique des factures liées à ce BC
  for (const fac of state.factures) {
    if (fac.bcIds.includes(bc.id) && ['SAISIE', 'EN_CONTROLE', 'BLOQUEE', 'PARTIELLEMENT_VALIDEE'].includes(fac.statut)) {
      recontrolerFactureEnPlace(state, fac);
    }
  }

  const res = { reception, quarantainesCreees, retoursCrees };
  recordOperation(state, input.operationId, 'VALIDER_RECEPTION', res, reception.id);
  return { state, ...res };
}

export function contrepasserReception(
  stateInput: ProcurementState,
  params: { receptionId: string; utilisateurId: string; motif: string; operationId?: string }
): { state: ProcurementState; reception: Reception } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ADMIN']);
  if (!params.motif.trim()) throw new Error('Motif obligatoire pour une contre-passation (RG-REC-09).');
  const rec = state.receptions.find((r) => r.id === params.receptionId);
  if (!rec || rec.statut !== 'VALIDEE') throw new Error('Réception introuvable ou non validée.');
  const bc = state.bonsCommande.find((b) => b.id === rec.bcId);
  if (!bc) throw new Error('BC lié introuvable.');

  // B13 (REC-14) : Vérifier qu'aucune quarantaine issue de la réception n'a déjà été soldée ni aucun retour lié à un avoir
  const quarantainesRec = state.quarantaines.filter((q) => q.receptionId === rec.id);
  const quaTraitee = quarantainesRec.find(
    (q) =>
      ['LIBEREE', 'RETOURNEE', 'REBUTEE'].includes(q.statut) ||
      (q.quantiteInitiale !== undefined && q.quantiteInitiale !== q.quantite)
  );
  if (quaTraitee) {
    throw new Error(
      `Contre-passation impossible (REC-14) : la quarantaine ${quaTraitee.id} (${quaTraitee.sku}) liée à cette réception a déjà été traitée (${quaTraitee.statut}).`
    );
  }
  const retoursRec = state.retoursFournisseur.filter(
    (rf) => rf.origineType === 'RECEPTION' && rf.origineId === rec.id
  );
  const retourAvecAvoir = retoursRec.find((rf) => rf.avoirId || rf.statut === 'AVOIR_ATTENDU');
  if (retourAvecAvoir) {
    throw new Error(
      `Contre-passation impossible (REC-14) : le retour fournisseur ${retourAvecAvoir.numero} est déjà lié à un avoir ou en attente d’avoir.`
    );
  }

  for (const l of rec.lignes) {
    if (l.quantiteAcceptee > 0) {
      const dispo = state.stock[l.sku]?.disponible ?? 0;
      if (dispo < l.quantiteAcceptee) {
        throw new Error(
          `Contre-passation impossible (RG-REC-09) : ${l.quantiteAcceptee} unités acceptées de ${l.sku} ne sont plus disponibles (${dispo}).`
        );
      }
      enregistrerMouvement(state, {
        idDeterministe: `${rec.id}_${l.id}_CONTRE_PASSATION`,
        type: 'CONTRE_PASSATION',
        sku: l.sku,
        quantiteSignee: -l.quantiteAcceptee,
        deltaDisponible: -l.quantiteAcceptee,
        deltaReserve: 0,
        deltaQuarantaine: 0,
        documentSourceId: rec.id,
        documentSourceNumero: rec.numero,
        ligneSourceId: l.id,
        operationId: params.operationId ?? `op-cp-${rec.id}`,
        utilisateurId: params.utilisateurId,
        motif: params.motif.trim(),
      });
      const bcL = bc.lignes.find((bl) => bl.id === l.bcLigneId);
      if (bcL) {
        bcL.quantiteAccepteeCumulee = Math.max(0, bcL.quantiteAccepteeCumulee - l.quantiteAcceptee);
        if (bcL.daId && bcL.daLigneId) {
          const da = state.demandesAchat.find((d) => d.id === bcL.daId);
          const dal = da?.lignes.find((dl) => dl.id === bcL.daLigneId);
          if (da && dal) {
            dal.quantiteRecueAcceptee = Math.max(0, dal.quantiteRecueAcceptee - l.quantiteAcceptee);
            if (da.statut === 'CLOTUREE') {
              da.statut = 'EN_TRAITEMENT';
            }
          }
        }
      }
    }
  }

  for (const q of quarantainesRec) {
    if (q.statut === 'EN_ATTENTE' || q.statut === 'REBUT_A_APPROUVER') {
      const qStock = state.stock[q.sku]?.quarantaine ?? 0;
      if (qStock < q.quantite) {
        throw new Error(
          `Contre-passation impossible (REC-14) : stock quarantaine insuffisant pour ${q.sku} (${qStock} < ${q.quantite}).`
        );
      }
      enregistrerMouvement(state, {
        idDeterministe: `${rec.id}_${q.id}_CONTRE_PASSATION_QUA`,
        type: 'CONTRE_PASSATION',
        sku: q.sku,
        quantiteSignee: -q.quantite,
        deltaDisponible: 0,
        deltaReserve: 0,
        deltaQuarantaine: -q.quantite,
        documentSourceId: rec.id,
        documentSourceNumero: rec.numero,
        ligneSourceId: q.bcLigneId,
        operationId: params.operationId ?? `op-cp-${rec.id}`,
        utilisateurId: params.utilisateurId,
        motif: `Contre-passation ${rec.numero} : ${params.motif.trim()}`,
      });
      q.statut = 'ANNULEE';
      q.decisionMotif = params.motif.trim();
    }
  }

  for (const rf of retoursRec) {
    if (rf.statut !== 'ANNULE') {
      rf.statut = 'ANNULE';
    }
  }

  rec.statut = 'ANNULEE';
  rec.motifAnnulation = params.motif.trim();
  const anyAcc = bc.lignes.some((bl) => bl.quantiteAccepteeCumulee > 0);
  bc.statut = anyAcc ? 'PARTIELLEMENT_RECU' : 'APPROUVE';
  bc.version += 1;

  for (const fac of state.factures) {
    if (fac.bcIds.includes(bc.id) && ['SAISIE', 'EN_CONTROLE', 'BLOQUEE', 'PARTIELLEMENT_VALIDEE', 'VALIDEE'].includes(fac.statut) && fac.montantPayeTtc === 0) {
      recontrolerFactureEnPlace(state, fac);
    }
  }

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'CONTRE_PASSATION_RECEPTION',
    entite: 'RECEPTION',
    numero: rec.numero,
    motif: params.motif.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, reception: rec };
}

export function deciderQuarantaine(
  stateInput: ProcurementState,
  params: {
    quarantaineId: string;
    decision?: 'LIBERER' | 'RETOURNER' | 'REBUT';
    repartition?: { liberer?: number; retourner?: number; rebut?: number };
    motif: string;
    utilisateurId: string;
    derogationMotif?: string;
    operationId?: string;
  }
): {
  state: ProcurementState;
  quarantaine: Quarantaine;
  quarantainesCreees?: Quarantaine[];
  retourCree?: RetourFournisseur;
} {
  const state = cloneState(stateInput);
  const user = getUserOrThrow(state, params.utilisateurId);
  const { roles } = getRolesEffectifs(state, user);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['CONTROLEUR_QUALITE', 'ADMIN']);
  if (!params.motif.trim()) throw new Error('Le motif de décision est obligatoire (RG-QUA-02).');
  const q = state.quarantaines.find((item) => item.id === params.quarantaineId);
  if (!q || q.statut !== 'EN_ATTENTE') throw new Error('Quarantaine introuvable ou déjà traitée.');

  // A1 (REC-12) : Exempter ADMIN de la séparation des tâches avec motif obligatoire et audit
  const bypassAdmin = q.creePar === params.utilisateurId;
  if (bypassAdmin && !roles.includes('ADMIN')) {
    throw new Error('Séparation des tâches (5.1) : le créateur de la quarantaine ne peut pas en décider.');
  }

  let qLib = 0;
  let qRet = 0;
  let qReb = 0;
  if (params.repartition) {
    qLib = params.repartition.liberer ?? 0;
    qRet = params.repartition.retourner ?? 0;
    qReb = params.repartition.rebut ?? 0;
    if (
      qLib < 0 ||
      qRet < 0 ||
      qReb < 0 ||
      !Number.isInteger(qLib) ||
      !Number.isInteger(qRet) ||
      !Number.isInteger(qReb)
    ) {
      throw new Error('Les quantités de répartition en quarantaine doivent être des entiers positifs ou nuls.');
    }
    if (qLib + qRet + qReb <= 0) {
      throw new Error('Indiquez au moins une quantité supérieure à 0 pour la décision de quarantaine.');
    }
    if (qLib + qRet + qReb > q.quantite) {
      throw new Error(
        `La somme des quantités décidées (${qLib + qRet + qReb}) dépasse la quantité en quarantaine (${q.quantite}).`
      );
    }
  } else if (params.decision) {
    if (params.decision === 'LIBERER') qLib = q.quantite;
    else if (params.decision === 'RETOURNER') qRet = q.quantite;
    else qReb = q.quantite;
  } else {
    throw new Error('Décision ou répartition de quarantaine requise.');
  }

  const totalDecide = qLib + qRet + qReb;
  const resteEnAttente = q.quantite - totalDecide;
  const bucketsCount = (qLib > 0 ? 1 : 0) + (qRet > 0 ? 1 : 0) + (qReb > 0 ? 1 : 0);
  const estDecisionSimpleTotale = resteEnAttente === 0 && bucketsCount === 1;

  const bc = state.bonsCommande.find((b) => b.id === q.bcId);
  const bcLigne = bc?.lignes.find((bl) => bl.id === q.bcLigneId);
  const opId = params.operationId ?? `op-qua-${q.id}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const unitCump = q.quantite > 0 ? q.valeurCump / q.quantite : state.stock[q.sku]?.cump ?? 0;
  const quarantainesCreees: Quarantaine[] = [];
  let retourCree: RetourFournisseur | undefined;

  if (qLib > 0 && bcLigne) {
    const reliquat = bcLigne.quantiteCommandee - bcLigne.quantiteAccepteeCumulee - bcLigne.quantiteAnnulee;
    if (qLib > reliquat && !params.derogationMotif?.trim()) {
      throw new Error('La libération dépasse le reliquat du BC : dérogation écrite requise (RG-QUA-02).');
    }
  }

  const executerBucket = (
    targetStatut: 'LIBEREE' | 'RETOURNEE' | 'REBUT_A_APPROUVER',
    qte: number,
    useExistingLot: boolean
  ): Quarantaine => {
    let lot: Quarantaine;
    if (useExistingLot) {
      q.quantiteInitiale = q.quantiteInitiale ?? q.quantite;
      q.quantite = qte;
      q.valeurCump = arrondirAr(qte * unitCump);
      q.statut = targetStatut;
      q.decidePar = params.utilisateurId;
      q.decideLe = now;
      q.decisionMotif = params.motif.trim();
      lot = q;
    } else {
      lot = {
        id: `QUA-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        sku: q.sku,
        quantite: qte,
        valeurCump: arrondirAr(qte * unitCump),
        motif: q.motif,
        receptionId: q.receptionId,
        receptionNumero: q.receptionNumero,
        bcId: q.bcId,
        bcLigneId: q.bcLigneId,
        statut: targetStatut,
        creeLe: q.creeLe,
        creePar: q.creePar,
        decidePar: params.utilisateurId,
        decideLe: now,
        decisionMotif: params.motif.trim(),
        lotParentId: q.id,
      };
      state.quarantaines.unshift(lot);
      quarantainesCreees.push(lot);
    }

    if (targetStatut === 'LIBEREE') {
      if (bcLigne) {
        bcLigne.quantiteAccepteeCumulee += qte;
        if (bc) {
          bc.statut = bc.lignes.every((bl) => bl.quantiteAccepteeCumulee + bl.quantiteAnnulee >= bl.quantiteCommandee)
            ? 'SOLDE'
            : 'PARTIELLEMENT_RECU';
        }
        // B11 (REC-04) : Mettre à jour quantiteRecueAcceptee sur la DA liée + clôturer si complète
        if (bcLigne.daId && bcLigne.daLigneId) {
          const da = state.demandesAchat.find((d) => d.id === bcLigne.daId);
          const dal = da?.lignes.find((dl) => dl.id === bcLigne.daLigneId);
          if (da && dal) {
            dal.quantiteRecueAcceptee += qte;
            if (
              da.lignes.every(
                (dl) =>
                  dl.quantiteDistribuee >= dl.quantiteServieStock &&
                  dl.quantiteRecueAcceptee + dl.quantiteAnnulee >= dl.quantiteAAcheter
              )
            ) {
              da.statut = 'CLOTUREE';
            }
          }
        }
      }
      enregistrerMouvement(state, {
        idDeterministe: `${lot.id}_LIBERATION_QUARANTAINE`,
        type: 'LIBERATION_QUARANTAINE',
        sku: q.sku,
        quantiteSignee: qte,
        deltaDisponible: qte,
        deltaReserve: 0,
        deltaQuarantaine: -qte,
        documentSourceId: lot.id,
        documentSourceNumero: q.receptionNumero,
        ligneSourceId: q.bcLigneId,
        operationId: opId,
        utilisateurId: params.utilisateurId,
        motif: params.motif.trim(),
      });
      // B11 (REC-04) : Re-contrôler automatiquement les factures liées au BC
      if (bc) {
        for (const fac of state.factures) {
          if (
            fac.bcIds.includes(bc.id) &&
            ['SAISIE', 'EN_CONTROLE', 'BLOQUEE', 'PARTIELLEMENT_VALIDEE'].includes(fac.statut)
          ) {
            recontrolerFactureEnPlace(state, fac);
          }
        }
      }
    } else if (targetStatut === 'RETOURNEE') {
      enregistrerMouvement(state, {
        idDeterministe: `${lot.id}_SORTIE_RETOUR`,
        type: 'SORTIE_RETOUR',
        sku: q.sku,
        quantiteSignee: -qte,
        deltaDisponible: 0,
        deltaReserve: 0,
        deltaQuarantaine: -qte,
        documentSourceId: lot.id,
        documentSourceNumero: q.receptionNumero,
        ligneSourceId: q.bcLigneId,
        operationId: opId,
        utilisateurId: params.utilisateurId,
        motif: params.motif.trim(),
      });
      const rfNum = nextNumero(state, 'RF');
      retourCree = {
        id: `RF-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
        numero: rfNum,
        fournisseurId: bc?.fournisseurId ?? '',
        bcId: q.bcId,
        origineType: 'QUARANTAINE',
        origineId: lot.id,
        statut: 'A_EXPEDIER',
        lignes: [
          {
            sku: q.sku,
            quantite: qte,
            prixUnitaireHt: bcLigne?.prixUnitaireHt ?? state.stock[q.sku]?.cump ?? 0,
            motif: params.motif.trim(),
          },
        ],
        creeLe: now,
      };
      state.retoursFournisseur.unshift(retourCree);
    } else {
      pushNotification(state, {
        roleCible: 'ADMIN',
        type: 'REBUT_A_APPROUVER',
        message: `Mise au rebut demandée pour ${qte} × ${q.sku} (${formatAr(lot.valeurCump)}).`,
        lienModule: 'quarantaine',
        documentNumero: q.receptionNumero,
      });
    }
    return lot;
  };

  let primaryConsumed = false;
  const assignExisting = (): boolean => {
    if (resteEnAttente === 0 && !primaryConsumed) {
      primaryConsumed = true;
      return true;
    }
    return false;
  };

  if (qLib > 0) executerBucket('LIBEREE', qLib, assignExisting());
  if (qRet > 0) executerBucket('RETOURNEE', qRet, assignExisting());
  if (qReb > 0) executerBucket('REBUT_A_APPROUVER', qReb, assignExisting());

  if (resteEnAttente > 0) {
    q.quantiteInitiale = q.quantiteInitiale ?? q.quantite;
    q.quantite = resteEnAttente;
    q.valeurCump = arrondirAr(resteEnAttente * unitCump);
  }

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: estDecisionSimpleTotale
      ? `QUARANTAINE_${params.decision ?? (qLib > 0 ? 'LIBERER' : qRet > 0 ? 'RETOURNER' : 'REBUT')}`
      : 'QUARANTAINE_DECISION_PARTIELLE',
    entite: 'QUARANTAINE',
    numero: q.receptionNumero,
    valeurApres: {
      statut: q.statut,
      liberer: qLib,
      retourner: qRet,
      rebut: qReb,
      resteEnAttente,
      autoDecisionAdmin: bypassAdmin || undefined,
    },
    motif: params.motif.trim(),
    operationId: opId,
  });

  return { state, quarantaine: q, quarantainesCreees, retourCree };
}

export function approuverRebutQuarantaine(
  stateInput: ProcurementState,
  params: { quarantaineId: string; utilisateurId: string; motif: string; operationId?: string }
): { state: ProcurementState; quarantaine: Quarantaine } {
  const state = cloneState(stateInput);
  const user = getUserOrThrow(state, params.utilisateurId);
  const { roles } = getRolesEffectifs(state, user);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ADMIN']);
  const q = state.quarantaines.find((item) => item.id === params.quarantaineId);
  if (!q || q.statut !== 'REBUT_A_APPROUVER') {
    throw new Error('Quarantaine introuvable ou non en attente d’approbation de rebut.');
  }

  // A2 : Exempter ADMIN avec motif obligatoire et audit
  const bypassAdmin = q.decidePar === params.utilisateurId;
  if (bypassAdmin) {
    if (!roles.includes('ADMIN')) {
      throw new Error('Séparation des tâches (5.2) : le demandeur du rebut ne peut pas l’approuver.');
    }
    if (!params.motif?.trim()) {
      throw new Error('Motif obligatoire (ADMIN) pour approuver un rebut que vous avez demandé.');
    }
  }

  enregistrerMouvement(state, {
    idDeterministe: `${q.id}_SORTIE_REBUT`,
    type: 'SORTIE_REBUT',
    sku: q.sku,
    quantiteSignee: -q.quantite,
    deltaDisponible: 0,
    deltaReserve: 0,
    deltaQuarantaine: -q.quantite,
    documentSourceId: q.id,
    documentSourceNumero: q.receptionNumero,
    ligneSourceId: q.bcLigneId,
    operationId: params.operationId ?? `op-rebut-${q.id}`,
    utilisateurId: params.utilisateurId,
    motif: params.motif.trim() || q.decisionMotif,
  });

  q.statut = 'REBUTEE';
  q.rebutApprouvePar = params.utilisateurId;

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'APPROBATION_REBUT',
    entite: 'QUARANTAINE',
    numero: q.receptionNumero,
    valeurApres: { statut: 'REBUTEE', valeurPerte: q.valeurCump, autoApprobationAdmin: bypassAdmin || undefined },
    motif: params.motif.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, quarantaine: q };
}

export function expedierRetourFournisseur(
  stateInput: ProcurementState,
  params: { retourId: string; utilisateurId: string; operationId?: string }
): { state: ProcurementState; retour: RetourFournisseur } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['MAGASINIER', 'ACHAT', 'ADMIN']);
  const rf = state.retoursFournisseur.find((r) => r.id === params.retourId);
  if (!rf || rf.statut !== 'A_EXPEDIER') throw new Error('Retour introuvable ou déjà expédié.');

  const factureExiste = state.factures.some(
    (f) => f.bcIds.includes(rf.bcId) && f.statut !== 'ANNULEE'
  );
  rf.statut = factureExiste ? 'AVOIR_ATTENDU' : 'SOLDE';
  rf.expedieLe = new Date().toISOString();

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'EXPEDITION_RETOUR_FOURNISSEUR',
    entite: 'RETOUR_FOURNISSEUR',
    numero: rf.numero,
    valeurApres: { statut: rf.statut },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });
  return { state, retour: rf };
}

// ============================================================================
// Distribution interne (RG-DIST-01 à RG-DIST-07)
// ============================================================================

export function creerDistributionDirecte(
  stateInput: ProcurementState,
  params: {
    departementId: string;
    demandeurId: string;
    destinataireNom: string;
    lignes: { sku: string; quantite: number }[];
    operationId?: string;
  }
): { state: ProcurementState; distribution: Distribution } {
  const state = cloneState(stateInput);
  const demandeur = getUserOrThrow(state, params.demandeurId);
  const canRequestAll = utilisateurPeutToutDemander(state, demandeur);
  if (!canRequestAll && demandeur.departementId && params.departementId !== demandeur.departementId) {
    throw new Error(
      `Action refusée : vous ne pouvez demander une distribution que pour votre département (${demandeur.departementId}).`
    );
  }
  if (!params.lignes.length) throw new Error('Au moins une ligne est requise.');

  // B7 (STK-03 / STK-10) : Contrôler quantité positive et stock disponible dès la création
  const cumulParSku = new Map<string, number>();
  for (const l of params.lignes) {
    if (!l.quantite || l.quantite <= 0) {
      throw new Error(`Quantité invalide pour ${l.sku} : doit être strictement positive.`);
    }
    const art = state.articles.find((a) => a.sku === l.sku && a.actif);
    if (!art) throw new Error(`Article inconnu ou inactif (${l.sku}).`);
    if (!canRequestAll) {
      const autorises = art.departementsAutorises ?? [];
      if (!autorises.includes(params.departementId)) {
        throw new Error(
          `Article non autorisé pour le département ${params.departementId} (${art.sku} — ${art.libelle}). Seul le département Achats peut demander tous les produits.`
        );
      }
    }
    cumulParSku.set(l.sku, (cumulParSku.get(l.sku) ?? 0) + l.quantite);
  }
  for (const [sku, qteTotale] of cumulParSku.entries()) {
    const dispo = state.stock[sku]?.disponible ?? 0;
    if (qteTotale > dispo) {
      throw new Error(
        `Stock insuffisant (STK-03 / STK-10) pour ${sku} : quantité demandée (${qteTotale}) supérieure au disponible (${dispo}).`
      );
    }
  }

  const numero = nextNumero(state, 'BD');
  const bdId = `BD-${Date.now().toString(36)}`;
  const bd: Distribution = {
    id: bdId,
    numero,
    source: 'DIRECTE',
    departementId: params.departementId,
    demandeurId: params.demandeurId,
    destinataireNom: params.destinataireNom.trim(),
    statut: 'EN_ATTENTE_APPROBATION',
    lignes: params.lignes.map((l, idx) => ({
      id: `${bdId}-L${idx + 1}`,
      sku: l.sku,
      quantitePrevue: l.quantite,
      quantiteServie: 0,
    })),
    etapes: [
      {
        etape: 1,
        type: 'STANDARD',
        libelle: 'Approbation distribution directe (Chef de Service, Achat ou Admin)',
        rolesAutorises: ['CHEF_SERVICE', 'ACHAT', 'ADMIN'],
        departementId: params.departementId,
        decision: 'EN_ATTENTE',
      },
    ],
    version: 1,
    creeLe: new Date().toISOString(),
    creePar: params.demandeurId,
  };
  state.distributions.unshift(bd);
  return { state, distribution: bd };
}

export function approuverDistributionDirecte(
  stateInput: ProcurementState,
  params: { bdId: string; utilisateurId: string; operationId?: string }
): { state: ProcurementState; distribution: Distribution } {
  const state = cloneState(stateInput);
  const bd = state.distributions.find((d) => d.id === params.bdId);
  if (!bd || bd.statut !== 'EN_ATTENTE_APPROBATION') throw new Error('BD introuvable ou non en attente.');
  const etape = bd.etapes[0];
  const roleUtilise = verifierApprobateurEtape(state, params.utilisateurId, bd.demandeurId, etape, []);
  etape.decision = 'APPROUVEE';
  etape.decideParId = params.utilisateurId;
  etape.decideLe = new Date().toISOString();

  for (const l of bd.lignes) {
    enregistrerMouvement(state, {
      idDeterministe: `${bd.id}_${l.id}_RESERVATION`,
      type: 'RESERVATION',
      sku: l.sku,
      quantiteSignee: l.quantitePrevue,
      deltaDisponible: -l.quantitePrevue,
      deltaReserve: l.quantitePrevue,
      deltaQuarantaine: 0,
      documentSourceId: bd.id,
      documentSourceNumero: bd.numero,
      ligneSourceId: l.id,
      operationId: params.operationId ?? `op-app-bd-${bd.id}`,
      utilisateurId: params.utilisateurId,
      motif: `Réservation BD directe ${bd.numero}`,
    });
  }

  bd.statut = 'APPROUVE';
  bd.version += 1;
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'APPROBATION_DISTRIBUTION',
    entite: 'DISTRIBUTION',
    numero: bd.numero,
    operationId: params.operationId ?? `op-${Date.now()}`,
  });
  return { state, distribution: bd };
}

export function servirDistribution(
  stateInput: ProcurementState,
  params: {
    bdId: string;
    magasinierId: string;
    lignesServies: { bdLigneId: string; quantiteAServir: number }[];
    operationId?: string;
  }
): { state: ProcurementState; distribution: Distribution } {
  const cached = checkIdempotence<Distribution>(stateInput, params.operationId);
  if (cached) return { state: stateInput, distribution: cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.magasinierId, ['MAGASINIER', 'ADMIN']);
  const bd = state.distributions.find((d) => d.id === params.bdId);
  if (!bd) throw new Error('Bon de distribution introuvable.');
  if (!['APPROUVE', 'PARTIELLEMENT_SERVI'].includes(bd.statut)) {
    throw new Error(`Service impossible : BD au statut ${bd.statut}.`);
  }

  const opId = params.operationId ?? `op-serv-${bd.id}-${Date.now()}`;
  for (const ls of params.lignesServies) {
    const bdL = bd.lignes.find((l) => l.id === ls.bdLigneId);
    if (!bdL) throw new Error('Ligne BD introuvable.');
    if (ls.quantiteAServir <= 0) continue;
    const reliquatBD = bdL.quantitePrevue - bdL.quantiteServie;
    if (ls.quantiteAServir > reliquatBD) {
      throw new Error(`Quantité servie (${ls.quantiteAServir}) supérieure au reliquat du BD (${reliquatBD}).`);
    }

    const stk = state.stock[bdL.sku];
    // Si la ligne a une réservation suffisante (source DA ou directe approuvée), on consomme le réservé, sinon le disponible (RG-DIST-02 / RG-DIST-03)
    const depuisReserve = Math.min(stk?.reserve ?? 0, ls.quantiteAServir);
    const depuisDisponible = ls.quantiteAServir - depuisReserve;

    enregistrerMouvement(state, {
      idDeterministe: `${bd.id}_${bdL.id}_SORTIE_${bd.version}_${ls.quantiteAServir}`,
      type: 'SORTIE_DISTRIBUTION',
      sku: bdL.sku,
      quantiteSignee: -ls.quantiteAServir,
      deltaDisponible: -depuisDisponible,
      deltaReserve: -depuisReserve,
      deltaQuarantaine: 0,
      documentSourceId: bd.id,
      documentSourceNumero: bd.numero,
      ligneSourceId: bdL.id,
      operationId: opId,
      utilisateurId: params.magasinierId,
      motif: `Distribution interne vers ${bd.departementId}`,
    });

    bdL.quantiteServie += ls.quantiteAServir;
    if (bd.daId && bdL.daLigneId) {
      const da = state.demandesAchat.find((d) => d.id === bd.daId);
      const dal = da?.lignes.find((dl) => dl.id === bdL.daLigneId);
      if (dal) dal.quantiteDistribuee += ls.quantiteAServir;
    }
  }

  bd.statut = bd.lignes.every((l) => l.quantiteServie >= l.quantitePrevue)
    ? 'SERVI'
    : 'PARTIELLEMENT_SERVI';
  bd.version += 1;

  // Vérifier clôture automatique DA (RG-DA-11)
  if (bd.daId) {
    const da = state.demandesAchat.find((d) => d.id === bd.daId);
    if (
      da &&
      da.lignes.every(
        (dl) =>
          dl.quantiteDistribuee >= dl.quantiteServieStock &&
          dl.quantiteRecueAcceptee + dl.quantiteAnnulee >= dl.quantiteAAcheter
      )
    ) {
      da.statut = 'CLOTUREE';
    }
  }

  appendAudit(state, {
    utilisateurId: params.magasinierId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'SERVICE_DISTRIBUTION',
    entite: 'DISTRIBUTION',
    numero: bd.numero,
    valeurApres: { statut: bd.statut },
    operationId: opId,
  });

  recordOperation(state, params.operationId, 'SERVIR_DISTRIBUTION', bd, bd.id);
  return { state, distribution: bd };
}

export function accuserReceptionDistribution(
  stateInput: ProcurementState,
  params: { bdId: string; receptionnaireNom: string; utilisateurId: string }
): { state: ProcurementState; distribution: Distribution } {
  const state = cloneState(stateInput);
  if (!params.receptionnaireNom.trim()) throw new Error('Le nom du réceptionnaire est obligatoire (RG-DIST-04).');
  const bd = state.distributions.find((d) => d.id === params.bdId);
  if (!bd) throw new Error('BD introuvable.');
  bd.accuseReception = {
    receptionnaireNom: params.receptionnaireNom.trim(),
    date: new Date().toISOString(),
  };
  return { state, distribution: bd };
}

// ============================================================================
// Facturation, Rapprochement 3 voies, Avoirs & Paiements (RG-FAC, RG-PAI)
// ============================================================================

export function controlerRapprochementFactureEnPlace(state: ProcurementState, facture: Facture): void {
  const tolQ = state.parametres.toleranceQuantitePct; // 0%
  const tolP = state.parametres.tolerancePrixPct; // 2%

  let aEcartQuantite = false;
  let aEcartPrix = false;
  let attenteReception = false;

  for (const fl of facture.lignes) {
    const bc = state.bonsCommande.find((b) => b.id === fl.bcId);
    const bcLigne = bc?.lignes.find((bl) => bl.id === fl.bcLigneId);
    if (!bc || !bcLigne) continue;

    // Quantité facturée cumulée sur cette ligne de BC (factures non annulées)
    const qFactureeCumulee = state.factures
      .filter((f) => f.statut !== 'ANNULEE')
      .flatMap((f) => f.lignes)
      .filter((l) => l.bcLigneId === fl.bcLigneId)
      .reduce((s, l) => s + l.quantiteFacturee, 0);

    // RG-FAC-04 : Saisie anticipée si pas encore réceptionné et pas de dépassement commande
    if (bcLigne.quantiteAccepteeCumulee === 0 && qFactureeCumulee <= bcLigne.quantiteCommandee) {
      attenteReception = true;
    }

    const ecartQ = Math.max(
      0,
      qFactureeCumulee - bcLigne.quantiteAccepteeCumulee * (1 + tolQ),
      qFactureeCumulee - bcLigne.quantiteCommandee
    );
    const ecartPrixPct =
      bcLigne.prixUnitaireHt > 0
        ? (fl.prixUnitaireHt - bcLigne.prixUnitaireHt) / bcLigne.prixUnitaireHt
        : 0;

    const depasseQ = ecartQ > 0;
    const depasseP = Math.abs(ecartPrixPct) > tolP;

    fl.ecartQuantite = ecartQ;
    fl.ecartPrixPct = arrondirDeuxDecimales(ecartPrixPct * 100);

    if (fl.exceptionApprouvee) {
      fl.resultatRapprochement = 'OK';
      fl.quantiteValidee = fl.quantiteFacturee;
    } else if (depasseQ && depasseP) {
      fl.resultatRapprochement = 'ECART_QUANTITE_ET_PRIX';
      fl.quantiteValidee = 0;
      aEcartQuantite = true;
      aEcartPrix = true;
    } else if (depasseQ) {
      fl.resultatRapprochement = 'ECART_QUANTITE';
      // Si option (b) choisie sans écart prix, on valide la part conforme
      const partConforme = Math.max(0, fl.quantiteFacturee - ecartQ);
      fl.quantiteValidee = facture.optionEcart === 'b' ? partConforme : 0;
      aEcartQuantite = true;
    } else if (depasseP) {
      fl.resultatRapprochement = 'ECART_PRIX';
      fl.quantiteValidee = 0;
      aEcartPrix = true;
    } else {
      fl.resultatRapprochement = 'OK';
      fl.quantiteValidee = fl.quantiteFacturee;
    }
  }

  if (attenteReception && !aEcartPrix) {
    facture.statut = 'EN_CONTROLE';
    facture.montantValideTtc = 0;
    return;
  }

  if (aEcartPrix) {
    facture.statut = 'BLOQUEE';
    facture.montantValideTtc = 0;
  } else if (aEcartQuantite) {
    if (facture.optionEcart === 'b') {
      facture.statut = 'PARTIELLEMENT_VALIDEE';
      facture.montantValideTtc = facture.lignes.reduce((s, l) => {
        const ht = arrondirAr(l.quantiteValidee * l.prixUnitaireHt);
        const tva = calculerTvaLigne(ht, l.tauxTva);
        return s + ht + tva;
      }, 0);
    } else {
      facture.statut = 'BLOQUEE';
      facture.montantValideTtc = 0;
    }
  } else {
    facture.montantValideTtc = facture.totalTtc;
    const du = Math.max(0, facture.montantValideTtc - facture.montantAvoirsTtc);
    if (facture.montantPayeTtc >= du && du > 0) {
      facture.statut = 'SOLDEE';
    } else if (facture.montantPayeTtc > 0) {
      facture.statut = 'PARTIELLEMENT_PAYEE';
    } else {
      facture.statut = 'VALIDEE';
    }
  }
}

export function recontrolerFactureEnPlace(state: ProcurementState, facture: Facture): void {
  controlerRapprochementFactureEnPlace(state, facture);
}

export function saisirFacture(
  stateInput: ProcurementState,
  input: {
    fournisseurId: string;
    numeroFournisseur: string;
    dateFacture: string;
    lignes: { bcId: string; bcLigneId: string; quantiteFacturee: number; prixUnitaireHt: number }[];
    utilisateurId: string;
    source?: 'SAISIE' | 'IA';
    operationId?: string;
  }
): { state: ProcurementState; facture: Facture; alertesIA03: string[] } {
  const cached = checkIdempotence<{ facture: Facture; alertesIA03: string[] }>(stateInput, input.operationId);
  if (cached) return { state: stateInput, ...cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, input.utilisateurId, ['COMPTABLE', 'ADMIN']);
  const frn = state.fournisseurs.find((f) => f.id === input.fournisseurId);
  if (!frn) throw new Error('Fournisseur introuvable.');

  // RG-FAC-02 & T-17 : Unicité fournisseur + numéro facture
  const cleUnicite = `${frn.id}_${input.numeroFournisseur.trim().toUpperCase()}`;
  if (state.factures.some((f) => f.cleUnicite === cleUnicite && f.statut !== 'ANNULEE')) {
    throw new Error(`Doublon bloquant (RG-FAC-02) : la facture ${input.numeroFournisseur} existe déjà pour ${frn.raisonSociale}.`);
  }

  const facId = `FAC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const numero = nextNumero(state, 'FAC');
  const tauxTva = frn.exonereTva ? 0 : frn.tauxTva;

  const lignes: FactureLigne[] = input.lignes.map((il, idx) => {
    const bc = state.bonsCommande.find((b) => b.id === il.bcId);
    const bcL = bc?.lignes.find((bl) => bl.id === il.bcLigneId);
    if (!bc || !bcL) throw new Error(`Ligne de BC invalide (${il.bcLigneId}).`);
    // B9 (MAT-08) : Vérifier que le BC appartient au fournisseur facturé
    if (bc.fournisseurId !== frn.id) {
      throw new Error(
        `Fournisseur incohérent (MAT-08) : le BC ${bc.numero} appartient à un autre fournisseur que ${frn.raisonSociale}.`
      );
    }
    const ht = arrondirAr(il.quantiteFacturee * il.prixUnitaireHt);
    const tva = calculerTvaLigne(ht, tauxTva);
    return {
      id: `${facId}-L${idx + 1}`,
      bcId: bc.id,
      bcLigneId: bcL.id,
      sku: bcL.sku,
      quantiteFacturee: il.quantiteFacturee,
      quantiteValidee: 0,
      prixUnitaireHt: arrondirAr(il.prixUnitaireHt),
      tauxTva,
      montantHt: ht,
      montantTva: tva,
      montantTtc: ht + tva,
      resultatRapprochement: 'OK',
      ecartQuantite: 0,
      ecartPrixPct: 0,
    };
  });

  const totalHt = lignes.reduce((s, l) => s + l.montantHt, 0);
  const totalTva = lignes.reduce((s, l) => s + l.montantTva, 0);
  const totalTtc = totalHt + totalTva;

  const dateFacObj = new Date(`${input.dateFacture}T12:00:00Z`);
  dateFacObj.setUTCDate(dateFacObj.getUTCDate() + frn.creditPaiementJours);
  const dateEcheance = dateFacObj.toISOString().slice(0, 10);

  // IA-03 : Détection d'anomalies non bloquantes (même montant + date proche, fournisseur bloqué)
  const alertesIA03: string[] = [];
  if (frn.statut === 'BLOQUE') {
    alertesIA03.push(`Fournisseur ${frn.raisonSociale} est au statut BLOQUE.`);
  }
  const suspectDoublon = state.factures.find((f) => {
    if (f.fournisseurId !== frn.id || f.statut === 'ANNULEE') return false;
    const diffJours = Math.abs(
      (new Date(f.dateFacture).getTime() - new Date(input.dateFacture).getTime()) / 86400000
    );
    return f.totalTtc === totalTtc && diffJours <= 5;
  });
  if (suspectDoublon) {
    alertesIA03.push(
      `Alerte IA-03 : montant identique (${formatAr(totalTtc)}) et date proche de la facture ${suspectDoublon.numeroFournisseur}.`
    );
  }

  const facture: Facture = {
    id: facId,
    numero,
    numeroFournisseur: input.numeroFournisseur.trim(),
    fournisseurId: frn.id,
    cleUnicite,
    dateFacture: input.dateFacture,
    dateEcheance,
    bcIds: Array.from(new Set(lignes.map((l) => l.bcId))),
    statut: 'EN_CONTROLE',
    source: input.source ?? 'SAISIE',
    lignes,
    totalHt,
    totalTva,
    totalTtc,
    montantValideTtc: 0,
    montantAvoirsTtc: 0,
    montantPayeTtc: 0,
    version: 1,
    creeLe: new Date().toISOString(),
    creePar: input.utilisateurId,
  };

  state.factures.unshift(facture);
  controlerRapprochementFactureEnPlace(state, facture);

  if (facture.statut === 'BLOQUEE') {
    pushNotification(state, {
      roleCible: 'ACHAT',
      type: 'FACTURE_BLOQUEE',
      message: `Facture ${facture.numero} (${facture.numeroFournisseur}) bloquée suite au rapprochement à trois voies.`,
      lienModule: 'factures',
      documentNumero: facture.numero,
    });
  }

  appendAudit(state, {
    utilisateurId: input.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'SAISIE_FACTURE',
    entite: 'FACTURE',
    numero: facture.numero,
    valeurApres: { statut: facture.statut, totalTtc, alertesIA03 },
    operationId: input.operationId ?? `op-${Date.now()}`,
  });

  const res = { facture, alertesIA03 };
  recordOperation(state, input.operationId, 'SAISIR_FACTURE', res, facture.id);
  return { state, ...res };
}

export function resoudreEcartFacture(
  stateInput: ProcurementState,
  params: {
    factureId: string;
    option: 'a' | 'b' | 'c';
    motif: string;
    utilisateurId: string;
    approbateurExceptionId?: string;
    operationId?: string;
  }
): { state: ProcurementState; facture: Facture } {
  const state = cloneState(stateInput);
  if (!params.motif.trim()) throw new Error('Le motif est obligatoire (RG-FAC-07).');
  const fac = state.factures.find((f) => f.id === params.factureId);
  if (!fac) throw new Error('Facture introuvable.');

  const aEcartPrix = fac.lignes.some(
    (l) => l.resultatRapprochement === 'ECART_PRIX' || l.resultatRapprochement === 'ECART_QUANTITE_ET_PRIX'
  );
  if (params.option === 'b' && aEcartPrix) {
    throw new Error('Option (b) interdite en cas d’écart de prix (RG-FAC-08 / T-16).');
  }

  if (params.option === 'a' || params.option === 'b') {
    const roleUtilise = hasAnyRole(state, params.utilisateurId, ['ACHAT', 'COMPTABLE', 'ADMIN']);
    fac.optionEcart = params.option;
    fac.optionEcartMotif = params.motif.trim();
    controlerRapprochementFactureEnPlace(state, fac);
    fac.version += 1;
    appendAudit(state, {
      utilisateurId: params.utilisateurId,
      roleUtilise,
      source: 'INTERFACE',
      action: `RESOLUTION_ECART_OPTION_${params.option.toUpperCase()}`,
      entite: 'FACTURE',
      numero: fac.numero,
      motif: params.motif.trim(),
      valeurApres: { statut: fac.statut, montantValideTtc: fac.montantValideTtc },
      operationId: params.operationId ?? `op-${Date.now()}`,
    });
  } else {
    // Option (c) : exception par FINANCE ou ADMIN, jamais par le demandeur/saisisseur (sauf ADMIN avec motif)
    const approbateur = params.approbateurExceptionId ?? params.utilisateurId;
    const approbateurUser = getUserOrThrow(state, approbateur);
    const { roles: approbateurRoles } = getRolesEffectifs(state, approbateurUser);
    const autoApprobationAdmin = approbateur === fac.creePar;
    if (autoApprobationAdmin && !approbateurRoles.includes('ADMIN')) {
      throw new Error('Séparation des tâches (5.2) : celui qui saisit/demande l’exception ne peut pas l’approuver.');
    }
    const roleUtilise = hasAnyRole(state, approbateur, ['FINANCE', 'ADMIN']);
    fac.optionEcart = 'c';
    fac.optionEcartMotif = params.motif.trim();
    for (const l of fac.lignes) {
      l.exceptionApprouvee = true;
      l.exceptionDemandeePar = params.utilisateurId;
      l.exceptionApprouveePar = approbateur;
      l.exceptionMotif = params.motif.trim();
    }
    controlerRapprochementFactureEnPlace(state, fac);
    fac.version += 1;
    appendAudit(state, {
      utilisateurId: approbateur,
      roleUtilise,
      source: 'INTERFACE',
      action: 'APPROBATION_EXCEPTION_FACTURE',
      entite: 'FACTURE',
      numero: fac.numero,
      motif: params.motif.trim(),
      valeurApres: {
        statut: fac.statut,
        montantValideTtc: fac.montantValideTtc,
        autoApprobationAdmin: autoApprobationAdmin || undefined,
      },
      operationId: params.operationId ?? `op-${Date.now()}`,
    });
  }

  return { state, facture: fac };
}

export function enregistrerAvoir(
  stateInput: ProcurementState,
  params: {
    factureId: string;
    numeroFournisseur: string;
    montantHt: number;
    tauxTva?: number;
    retourId?: string;
    utilisateurId: string;
    operationId?: string;
  }
): { state: ProcurementState; avoir: Avoir; facture: Facture } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['COMPTABLE', 'ADMIN']);
  const fac = state.factures.find((f) => f.id === params.factureId);
  if (!fac) throw new Error('Facture introuvable.');
  if (fac.statut === 'ANNULEE') throw new Error('Impossible d’enregistrer un avoir sur une facture annulée.');
  // B10 (PAY-11) : Contrôle numéro, montant positif et plafond par rapport au total facture
  if (!params.numeroFournisseur.trim()) {
    throw new Error('Le numéro d’avoir fournisseur est obligatoire (PAY-11).');
  }
  if (!Number.isFinite(params.montantHt) || params.montantHt <= 0) {
    throw new Error('Le montant HT de l’avoir doit être strictement positif (PAY-11).');
  }
  const frn = state.fournisseurs.find((f) => f.id === fac.fournisseurId);
  const taux = params.tauxTva ?? (frn?.exonereTva ? 0 : frn?.tauxTva ?? 0.2);
  const montantTva = calculerTvaLigne(params.montantHt, taux);
  const montantTtc = arrondirAr(params.montantHt) + montantTva;
  if (fac.montantAvoirsTtc + montantTtc > fac.totalTtc) {
    throw new Error(
      `Montant d’avoir refusé (PAY-11) : le cumul des avoirs (${formatAr(fac.montantAvoirsTtc + montantTtc)}) dépasse le total TTC de la facture (${formatAr(fac.totalTtc)}).`
    );
  }

  const avoir: Avoir = {
    id: `AV-${Date.now().toString(36)}`,
    numeroFournisseur: params.numeroFournisseur.trim(),
    fournisseurId: fac.fournisseurId,
    factureId: fac.id,
    retourId: params.retourId,
    montantHt: arrondirAr(params.montantHt),
    montantTva,
    montantTtc,
    date: new Date().toISOString().slice(0, 10),
    creePar: params.utilisateurId,
  };
  state.avoirs.unshift(avoir);
  fac.montantAvoirsTtc += montantTtc;
  const du = Math.max(0, fac.montantValideTtc - fac.montantAvoirsTtc);
  if (fac.montantPayeTtc >= du && fac.montantValideTtc > 0) {
    fac.statut = 'SOLDEE';
  }
  if (params.retourId) {
    const rf = state.retoursFournisseur.find((r) => r.id === params.retourId);
    if (rf) {
      rf.avoirId = avoir.id;
      rf.statut = 'SOLDE';
    }
  }

  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'SAISIE_AVOIR',
    entite: 'AVOIR',
    numero: avoir.numeroFournisseur,
    valeurApres: { facture: fac.numero, montantTtc },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  return { state, avoir, facture: fac };
}

export function preparerPaiement(
  stateInput: ProcurementState,
  params: {
    fournisseurId: string;
    montantTotal: number;
    date: string;
    mode: ModePaiement;
    reference: string;
    affectations: { factureId: string; montant: number }[];
    preparateurId: string;
    operationId?: string;
  }
): { state: ProcurementState; paiement: Paiement } {
  const cached = checkIdempotence<Paiement>(stateInput, params.operationId);
  if (cached) return { state: stateInput, paiement: cached };

  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.preparateurId, ['COMPTABLE', 'ADMIN']);
  if (params.montantTotal <= 0) throw new Error('Le montant du paiement doit être positif.');

  let sommeAffectee = 0;
  for (const aff of params.affectations) {
    const fac = state.factures.find((f) => f.id === aff.factureId);
    if (!fac) throw new Error('Facture affectée introuvable.');
    if (!['VALIDEE', 'PARTIELLEMENT_VALIDEE', 'PARTIELLEMENT_PAYEE'].includes(fac.statut)) {
      throw new Error(`La facture ${fac.numero} n’est pas payable (statut ${fac.statut}).`);
    }
    const solde = Math.max(0, fac.montantValideTtc - fac.montantAvoirsTtc - fac.montantPayeTtc);
    if (aff.montant > solde) {
      throw new Error(
        `Affectation refusée (RG-PAI-02) : ${formatAr(aff.montant)} dépasse le solde dû (${formatAr(solde)}) de ${fac.numero}.`
      );
    }
    sommeAffectee += arrondirAr(aff.montant);
  }

  if (sommeAffectee > params.montantTotal) {
    throw new Error('La somme des affectations dépasse le montant total du paiement.');
  }

  const numero = nextNumero(state, 'PAI');
  const paiement: Paiement = {
    id: `PAI-${Date.now().toString(36)}`,
    numero,
    fournisseurId: params.fournisseurId,
    montantTotal: arrondirAr(params.montantTotal),
    date: params.date,
    mode: params.mode,
    reference: params.reference.trim(),
    statut: 'PREPARE',
    affectations: params.affectations,
    acompteNonAffecte: arrondirAr(params.montantTotal) - sommeAffectee,
    preparateurId: params.preparateurId,
  };

  state.paiements.unshift(paiement);
  pushNotification(state, {
    roleCible: 'FINANCE',
    type: 'PAIEMENT_A_VALIDER',
    message: `Paiement ${numero} (${formatAr(paiement.montantTotal)}) préparé et en attente de validation.`,
    lienModule: 'paiements',
    documentNumero: numero,
  });

  appendAudit(state, {
    utilisateurId: params.preparateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'PREPARATION_PAIEMENT',
    entite: 'PAIEMENT',
    numero: paiement.numero,
    valeurApres: { montantTotal: paiement.montantTotal },
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, params.operationId, 'PREPARER_PAIEMENT', paiement, paiement.id);
  return { state, paiement };
}

export function validerPaiement(
  stateInput: ProcurementState,
  params: { paiementId: string; validateurId: string; decision: 'VALIDE' | 'REJETE'; motif?: string; operationId?: string }
): { state: ProcurementState; paiement: Paiement } {
  const cached = checkIdempotence<Paiement>(stateInput, params.operationId);
  if (cached) return { state: stateInput, paiement: cached };

  const state = cloneState(stateInput);
  const user = getUserOrThrow(state, params.validateurId);
  const { roles } = getRolesEffectifs(state, user);
  const roleUtilise = hasAnyRole(state, params.validateurId, ['FINANCE', 'ADMIN']);
  const pai = state.paiements.find((p) => p.id === params.paiementId);
  if (!pai || pai.statut !== 'PREPARE') throw new Error('Paiement introuvable ou non en attente de validation.');
  // A3 (PAY-10) : Exempter ADMIN avec motif obligatoire et audit
  const autoValidationAdmin = pai.preparateurId === params.validateurId;
  if (autoValidationAdmin) {
    if (!roles.includes('ADMIN')) {
      throw new Error('Séparation des tâches (RG-PAI-04) : le préparateur ne peut pas valider son propre paiement.');
    }
    if (!params.motif?.trim()) {
      throw new Error('Motif obligatoire (ADMIN) pour valider ou rejeter votre propre paiement.');
    }
  }

  if (params.decision === 'REJETE') {
    if (!params.motif?.trim()) throw new Error('Motif obligatoire lors du rejet.');
    pai.statut = 'REJETE';
    pai.motifRejetOuAnnulation = params.motif.trim();
    pai.validateurId = params.validateurId;
    pai.valideLe = new Date().toISOString();
    appendAudit(state, {
      utilisateurId: params.validateurId,
      roleUtilise,
      source: 'INTERFACE',
      action: 'REJET_PAIEMENT',
      entite: 'PAIEMENT',
      numero: pai.numero,
      motif: params.motif.trim(),
      valeurApres: { autoValidationAdmin: autoValidationAdmin || undefined },
      operationId: params.operationId ?? `op-${Date.now()}`,
    });
    recordOperation(state, params.operationId, 'VALIDER_PAIEMENT', pai, pai.id);
    return { state, paiement: pai };
  }

  for (const aff of pai.affectations) {
    const fac = state.factures.find((f) => f.id === aff.factureId);
    if (!fac) throw new Error('Facture introuvable.');
    const du = Math.max(0, fac.montantValideTtc - fac.montantAvoirsTtc);
    if (fac.montantPayeTtc + aff.montant > du) {
      throw new Error(`Le paiement dépasse le montant dû sur ${fac.numero}.`);
    }
    fac.montantPayeTtc += aff.montant;
    fac.statut = fac.montantPayeTtc >= du ? 'SOLDEE' : 'PARTIELLEMENT_PAYEE';
    fac.version += 1;
  }

  pai.statut = 'VALIDE';
  pai.validateurId = params.validateurId;
  pai.valideLe = new Date().toISOString();

  appendAudit(state, {
    utilisateurId: params.validateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'VALIDATION_PAIEMENT',
    entite: 'PAIEMENT',
    numero: pai.numero,
    valeurApres: {
      montantTotal: pai.montantTotal,
      affectations: pai.affectations,
      autoValidationAdmin: autoValidationAdmin || undefined,
    },
    motif: params.motif?.trim(),
    operationId: params.operationId ?? `op-${Date.now()}`,
  });

  recordOperation(state, params.operationId, 'VALIDER_PAIEMENT', pai, pai.id);
  return { state, paiement: pai };
}

// ============================================================================
// Inventaires & Inventaire d'ouverture (RG-INV-01 à RG-INV-07)
// ============================================================================

export function ouvrirInventaire(
  stateInput: ProcurementState,
  params: {
    type: 'COMPLET' | 'PARTIEL' | 'OUVERTURE';
    perimetre: string;
    skus?: string[];
    utilisateurId: string;
  }
): { state: ProcurementState; inventaire: Inventaire } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.utilisateurId, ['MAGASINIER', 'ADMIN']);
  const articlesCibles = state.articles.filter(
    (a) => a.actif && (!params.skus || params.skus.includes(a.sku))
  );
  if (!articlesCibles.length) throw new Error('Aucun article dans le périmètre.');

  const numero = nextNumero(state, 'INV');
  const invId = `INV-${Date.now().toString(36)}`;
  const inv: Inventaire = {
    id: invId,
    numero,
    type: params.type,
    perimetre: params.perimetre || 'Dépôt central',
    statut: 'EN_COURS',
    lignes: articlesCibles.map((a, idx) => {
      const stk = state.stock[a.sku];
      const theo = (stk?.disponible ?? 0) + (stk?.reserve ?? 0);
      return {
        id: `${invId}-L${idx + 1}`,
        sku: a.sku,
        theoriqueInitial: theo,
        theoriqueAuComptage: theo,
        quarantaineTheorique: stk?.quarantaine ?? 0,
        quantiteComptee: null,
        quarantaineComptee: null,
        prixUnitaireInitial: a.dernierPrixHt ?? stk?.cump ?? 0,
        ecart: 0,
        valeurEcart: 0,
        cumpCourant: stk?.cump ?? 0,
      };
    }),
    creeLe: new Date().toISOString(),
    creePar: params.utilisateurId,
  };
  state.inventaires.unshift(inv);
  appendAudit(state, {
    utilisateurId: params.utilisateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'OUVERTURE_INVENTAIRE',
    entite: 'INVENTAIRE',
    numero: inv.numero,
    operationId: `op-${Date.now()}`,
  });
  return { state, inventaire: inv };
}

export function saisirComptageInventaire(
  stateInput: ProcurementState,
  params: {
    inventaireId: string;
    compteurId: string;
    saisies: { sku: string; quantiteComptee: number; prixUnitaireInitial?: number; motifEcart?: string }[];
  }
): { state: ProcurementState; inventaire: Inventaire } {
  const state = cloneState(stateInput);
  hasAnyRole(state, params.compteurId, ['MAGASINIER', 'ADMIN']);
  const inv = state.inventaires.find((i) => i.id === params.inventaireId);
  if (!inv || !['EN_COURS', 'COMPTE'].includes(inv.statut)) {
    throw new Error('Inventaire introuvable ou déjà clôturé.');
  }

  for (const s of params.saisies) {
    // E1 (STK-12) : Refuser tout comptage négatif
    if (!Number.isFinite(s.quantiteComptee) || s.quantiteComptee < 0) {
      throw new Error(`Comptage négatif refusé (STK-12) pour ${s.sku} : ${s.quantiteComptee}.`);
    }
    const l = inv.lignes.find((il) => il.sku === s.sku);
    if (!l) continue;
    const stk = state.stock[s.sku];
    const theoActuel = (stk?.disponible ?? 0) + (stk?.reserve ?? 0);
    l.theoriqueAuComptage = theoActuel;
    l.quantiteComptee = s.quantiteComptee;
    if (inv.type === 'OUVERTURE' && s.prixUnitaireInitial !== undefined) {
      if (s.prixUnitaireInitial <= 0) throw new Error('Prix unitaire obligatoire pour un inventaire d’ouverture (RG-INV-07).');
      l.prixUnitaireInitial = s.prixUnitaireInitial;
    }
    l.ecart = s.quantiteComptee - theoActuel;
    l.cumpCourant = stk?.cump ?? l.prixUnitaireInitial ?? 0;
    l.valeurEcart = arrondirAr(Math.abs(l.ecart) * l.cumpCourant);
    l.motifEcart = s.motifEcart;
  }

  inv.compteurId = params.compteurId;
  inv.statut = 'RAPPROCHE';
  return { state, inventaire: inv };
}

export function approuverEtCloturerInventaire(
  stateInput: ProcurementState,
  params: { inventaireId: string; approbateurId: string; motif?: string; operationId?: string }
): { state: ProcurementState; inventaire: Inventaire } {
  const state = cloneState(stateInput);
  const inv = state.inventaires.find((i) => i.id === params.inventaireId);
  if (!inv || inv.statut !== 'RAPPROCHE') throw new Error('Inventaire non rapproché.');

  const approbateur = getUserOrThrow(state, params.approbateurId);
  const { roles } = getRolesEffectifs(state, approbateur);

  // A4 (STK-11) & RG-INV-04 : le compteur ne peut pas approuver son propre comptage sauf ADMIN avec motif obligatoire
  const autoApprobationAdmin = inv.compteurId === params.approbateurId;
  if (autoApprobationAdmin) {
    if (!roles.includes('ADMIN')) {
      throw new Error('Séparation des tâches (RG-INV-04) : le compteur ne peut pas approuver son propre inventaire.');
    }
    if (!params.motif?.trim()) {
      throw new Error('Motif obligatoire (ADMIN) pour approuver votre propre comptage d’inventaire.');
    }
  }

  // Vérifier si au moins une ligne dépasse 2% ou le seuil montant
  const depasseSeuil = inv.lignes.some((l) => {
    const pct = l.theoriqueAuComptage > 0 ? Math.abs(l.ecart) / l.theoriqueAuComptage : l.ecart !== 0 ? 1 : 0;
    return pct > state.parametres.seuilEcartInventairePct || l.valeurEcart > state.parametres.seuilEcartInventaireMontant;
  });

  const rolesAutorises: RoleCode[] = depasseSeuil ? ['ADMIN', 'FINANCE'] : ['MAGASINIER', 'ADMIN', 'FINANCE'];
  const roleUtilise = hasAnyRole(state, params.approbateurId, rolesAutorises);
  const opId = params.operationId ?? `op-inv-${inv.id}`;

  for (const l of inv.lignes) {
    if (inv.type === 'OUVERTURE' && (l.quantiteComptee ?? 0) > 0) {
      enregistrerMouvement(state, {
        idDeterministe: `${inv.id}_${l.id}_STOCK_INITIAL`,
        type: 'STOCK_INITIAL',
        sku: l.sku,
        quantiteSignee: l.quantiteComptee!,
        deltaDisponible: l.quantiteComptee!,
        deltaReserve: 0,
        deltaQuarantaine: 0,
        prixUnitaireEntree: l.prixUnitaireInitial,
        documentSourceId: inv.id,
        documentSourceNumero: inv.numero,
        ligneSourceId: l.id,
        operationId: opId,
        utilisateurId: params.approbateurId,
        motif: "Inventaire d'ouverture",
      });
    } else if (l.ecart > 0) {
      enregistrerMouvement(state, {
        idDeterministe: `${inv.id}_${l.id}_AJUSTEMENT_POSITIF`,
        type: 'AJUSTEMENT_POSITIF',
        sku: l.sku,
        quantiteSignee: l.ecart,
        deltaDisponible: l.ecart,
        deltaReserve: 0,
        deltaQuarantaine: 0,
        documentSourceId: inv.id,
        documentSourceNumero: inv.numero,
        ligneSourceId: l.id,
        operationId: opId,
        utilisateurId: params.approbateurId,
        motif: l.motifEcart || 'erreur de comptage',
      });
    } else if (l.ecart < 0) {
      enregistrerMouvement(state, {
        idDeterministe: `${inv.id}_${l.id}_AJUSTEMENT_NEGATIF`,
        type: 'AJUSTEMENT_NEGATIF',
        sku: l.sku,
        quantiteSignee: l.ecart,
        deltaDisponible: l.ecart,
        deltaReserve: 0,
        deltaQuarantaine: 0,
        documentSourceId: inv.id,
        documentSourceNumero: inv.numero,
        ligneSourceId: l.id,
        operationId: opId,
        utilisateurId: params.approbateurId,
        motif: l.motifEcart || 'erreur de comptage',
      });
    }
  }

  inv.approbateurId = params.approbateurId;
  inv.statut = 'CLOTURE';
  inv.clotureLe = new Date().toISOString();

  appendAudit(state, {
    utilisateurId: params.approbateurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'CLOTURE_INVENTAIRE',
    entite: 'INVENTAIRE',
    numero: inv.numero,
    valeurApres: {
      statut: 'CLOTURE',
      depasseSeuil,
      autoApprobationAdmin: autoApprobationAdmin || undefined,
    },
    motif: params.motif?.trim(),
    operationId: opId,
  });

  return { state, inventaire: inv };
}

export function creerDelegation(
  stateInput: ProcurementState,
  params: {
    delegantId: string;
    delegataireId: string;
    role: RoleCode;
    departementId?: string;
    dateDebut: string;
    dateFin: string;
    auteurId: string;
    operationId?: string;
  }
): { state: ProcurementState; delegation: Delegation } {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.auteurId, ['ADMIN']);
  getUserOrThrow(state, params.delegantId);
  getUserOrThrow(state, params.delegataireId);
  if (params.delegantId === params.delegataireId) {
    throw new Error('Le délégant et le délégataire doivent être différents.');
  }
  if (!params.dateDebut || !params.dateFin) {
    throw new Error('Les dates de début et de fin de délégation sont obligatoires.');
  }
  // E3 (REF-11) : Exiger fin >= début
  if (params.dateFin < params.dateDebut) {
    throw new Error(
      `Dates de délégation invalides (REF-11) : la date de fin (${params.dateFin}) est antérieure à la date de début (${params.dateDebut}).`
    );
  }
  const delegation: Delegation = {
    id: `DEL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    delegantId: params.delegantId,
    delegataireId: params.delegataireId,
    role: params.role,
    departementId: params.role === 'CHEF_SERVICE' ? params.departementId : undefined,
    dateDebut: params.dateDebut,
    dateFin: params.dateFin,
    revoquee: false,
  };
  state.delegations.unshift(delegation);
  appendAudit(state, {
    utilisateurId: params.auteurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'CREATION_DELEGATION',
    entite: 'DELEGATION',
    numero: delegation.id,
    valeurApres: delegation,
    operationId: params.operationId ?? `op-${Date.now()}`,
  });
  return { state, delegation };
}

// ============================================================================
// Paramètres versionnés, Exports CSV & Indicateurs (RG-REF-06, RG-PAI-07, T-080)
// ============================================================================

export function mettreAJourParametres(
  stateInput: ProcurementState,
  params: { updates: Partial<ParametresSysteme>; auteurId: string; operationId?: string }
): ProcurementState {
  const state = cloneState(stateInput);
  const roleUtilise = hasAnyRole(state, params.auteurId, ['ADMIN']);
  const avant = { ...state.parametres };
  const nextVer = state.parametres.version + 1;
  state.parametres = { ...state.parametres, ...params.updates, version: nextVer };

  state.parametresHistorique.unshift({
    id: `PH-${Date.now().toString(36)}`,
    cle: Object.keys(params.updates).join(', '),
    valeurAvant: avant,
    valeurApres: params.updates,
    auteurId: params.auteurId,
    date: new Date().toISOString(),
    version: nextVer,
  });

  appendAudit(state, {
    utilisateurId: params.auteurId,
    roleUtilise,
    source: 'INTERFACE',
    action: 'MODIFICATION_PARAMETRES',
    entite: 'PARAMETRES',
    valeurAvant: avant,
    valeurApres: params.updates,
    operationId: params.operationId ?? `op-${Date.now()}`,
  });
  return state;
}

export function exportFacturesCsv(state: ProcurementState): string {
  // RG-PAI-07 : séparateur point-virgule, UTF-8 avec BOM, dates JJ/MM/AAAA, montants Ar entiers
  const header = 'Numero;Numero Fournisseur;Fournisseur;Date Facture;Echeance;Statut;Total HT (Ar);TVA (Ar);Total TTC (Ar);Valide TTC (Ar);Avoirs (Ar);Paye (Ar);Solde Du (Ar)';
  const rows = state.factures.map((f) => {
    const frn = state.fournisseurs.find((x) => x.id === f.fournisseurId)?.raisonSociale ?? f.fournisseurId;
    const solde = Math.max(0, f.montantValideTtc - f.montantAvoirsTtc - f.montantPayeTtc);
    return [
      f.numero,
      f.numeroFournisseur,
      frn.replace(/;/g, ','),
      formatDateFr(f.dateFacture),
      formatDateFr(f.dateEcheance),
      f.statut,
      Math.round(f.totalHt),
      Math.round(f.totalTva),
      Math.round(f.totalTtc),
      Math.round(f.montantValideTtc),
      Math.round(f.montantAvoirsTtc),
      Math.round(f.montantPayeTtc),
      Math.round(solde),
    ].join(';');
  });
  return `\uFEFF${[header, ...rows].join('\n')}`;
}

export function exportPaiementsCsv(state: ProcurementState): string {
  const header = 'Numero;Fournisseur;Date;Mode;Reference;Statut;Montant Total (Ar);Acompte Non Affecte (Ar)';
  const rows = state.paiements.map((p) => {
    const frn = state.fournisseurs.find((x) => x.id === p.fournisseurId)?.raisonSociale ?? p.fournisseurId;
    return [
      p.numero,
      frn.replace(/;/g, ','),
      formatDateFr(p.date),
      p.mode,
      p.reference.replace(/;/g, ','),
      p.statut,
      Math.round(p.montantTotal),
      Math.round(p.acompteNonAffecte),
    ].join(';');
  });
  return `\uFEFF${[header, ...rows].join('\n')}`;
}

export function calculerSuggestionsReappro(state: ProcurementState) {
  return state.articles
    .filter((a) => a.actif)
    .map((a) => {
      const stk = state.stock[a.sku];
      const disponible = stk?.disponible ?? 0;
      const enCommande = state.bonsCommande
        .filter((bc) => ['APPROUVE', 'PARTIELLEMENT_RECU'].includes(bc.statut))
        .flatMap((bc) => bc.lignes)
        .filter((l) => l.sku === a.sku)
        .reduce((s, l) => s + Math.max(0, l.quantiteCommandee - l.quantiteAccepteeCumulee - l.quantiteAnnulee), 0);
      const qteSuggeree = Math.max(0, a.seuilMaximum - (disponible + enCommande));
      return {
        sku: a.sku,
        libelle: a.libelle,
        disponible,
        seuilMinimum: a.seuilMinimum,
        seuilMaximum: a.seuilMaximum,
        enCommande,
        qteSuggeree,
        declenche: disponible <= a.seuilMinimum && qteSuggeree > 0,
      };
    })
    .filter((s) => s.declenche);
}

export function calculerIndicateurs(state: ProcurementState) {
  const valeurStock = Object.values(state.stock).reduce((s, st) => {
    const physique = st.disponible + st.reserve + st.quarantaine;
    return s + arrondirAr(physique * st.cump);
  }, 0);

  const daEnAttente = state.demandesAchat.filter((d) => d.statut === 'SOUMISE').length;
  const bcEnCours = state.bonsCommande.filter((b) => ['APPROUVE', 'PARTIELLEMENT_RECU'].includes(b.statut)).length;
  const facturesAPayer = state.factures.filter((f) =>
    ['VALIDEE', 'PARTIELLEMENT_VALIDEE', 'PARTIELLEMENT_PAYEE'].includes(f.statut)
  );
  const montantAPayer = facturesAPayer.reduce(
    (s, f) => s + Math.max(0, f.montantValideTtc - f.montantAvoirsTtc - f.montantPayeTtc),
    0
  );
  const today = new Date().toISOString().slice(0, 10);
  const facturesEnRetard = facturesAPayer.filter((f) => f.dateEcheance < today).length;
  const quarantainesEnAttente = state.quarantaines.filter((q) => q.statut === 'EN_ATTENTE' || q.statut === 'REBUT_A_APPROUVER').length;

  const totalRecu = state.receptions.flatMap((r) => r.lignes).reduce((s, l) => s + l.quantiteRecue, 0);
  const totalRefuseOuNc = state.receptions
    .flatMap((r) => r.lignes)
    .reduce((s, l) => s + l.quantiteRefusee + l.quantiteNonConforme, 0);
  const tauxRefusPct = totalRecu > 0 ? arrondirDeuxDecimales((totalRefuseOuNc / totalRecu) * 100) : 0;

  const delaiMoyenFournisseurJours =
    state.bonsCommande.length > 0
      ? arrondirDeuxDecimales(
          state.bonsCommande.reduce((s, b) => s + b.delaiLivraisonJours, 0) / state.bonsCommande.length
        )
      : 0;

  const depensesParDepartement = state.departements
    .filter((d) => d.id !== 'DEP-STOCK')
    .map((d) => {
      const budget = state.budgets.find((b) => b.departementId === d.id && b.exercice === state.exercice);
      const consommationDist = state.mouvementsStock
        .filter((m) => m.type === 'SORTIE_DISTRIBUTION' && m.motif?.includes(d.id))
        .reduce((s, m) => s + m.valeur, 0);
      return {
        departementId: d.id,
        nom: d.nom,
        budgetAnnuel: budget?.montantAnnuelHt ?? 0,
        engage: budget?.engage ?? 0,
        reserve: budget?.reserve ?? 0,
        restant: budget ? calculerBudgetRestant(budget) : 0,
        consommationStock: consommationDist,
      };
    });

  return {
    valeurStock,
    daEnAttente,
    bcEnCours,
    facturesAPayerCount: facturesAPayer.length,
    montantAPayer,
    facturesEnRetard,
    quarantainesEnAttente,
    tauxRefusPct,
    delaiMoyenFournisseurJours,
    depensesParDepartement,
  };
}
