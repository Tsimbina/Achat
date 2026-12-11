export type RoleCode =
  | 'DEMANDEUR'
  | 'CHEF_SERVICE'
  | 'ACHAT'
  | 'ADMIN'
  | 'FINANCE'
  | 'MAGASINIER'
  | 'CONTROLEUR_QUALITE'
  | 'COMPTABLE';

export const ROLE_LABELS: Record<RoleCode, string> = {
  DEMANDEUR: 'Demandeur',
  CHEF_SERVICE: 'Chef de service',
  ACHAT: 'Acheteur',
  ADMIN: 'Administration',
  FINANCE: 'Responsable financier',
  MAGASINIER: 'Magasinier',
  CONTROLEUR_QUALITE: 'Contrôleur qualité',
  COMPTABLE: 'Comptable fournisseurs',
};

export type DaType = 'DEPARTEMENT' | 'STOCK';
export type DaStatut =
  | 'BROUILLON'
  | 'SOUMISE'
  | 'APPROUVEE'
  | 'EN_TRAITEMENT'
  | 'CLOTUREE'
  | 'REJETEE'
  | 'ANNULEE';

export type PfStatut = 'DEMANDE' | 'RECU' | 'RETENU' | 'NON_RETENU' | 'EXPIRE';
export type BcStatut =
  | 'BROUILLON'
  | 'SOUMIS'
  | 'APPROUVE'
  | 'PARTIELLEMENT_RECU'
  | 'SOLDE'
  | 'REJETE'
  | 'ANNULE';

export type RecStatut = 'BROUILLON' | 'VALIDEE' | 'ANNULEE';
export type QuarantaineStatut =
  | 'EN_ATTENTE'
  | 'LIBEREE'
  | 'RETOURNEE'
  | 'REBUT_A_APPROUVER'
  | 'REBUTEE'
  | 'ANNULEE';

export type RetourStatut = 'A_EXPEDIER' | 'EXPEDIE' | 'AVOIR_ATTENDU' | 'SOLDE' | 'ANNULE';
export type DistStatut =
  | 'EN_ATTENTE_APPROBATION'
  | 'APPROUVE'
  | 'PARTIELLEMENT_SERVI'
  | 'SERVI'
  | 'ANNULE';

export type FacStatut =
  | 'SAISIE'
  | 'EN_CONTROLE'
  | 'VALIDEE'
  | 'PARTIELLEMENT_VALIDEE'
  | 'BLOQUEE'
  | 'PARTIELLEMENT_PAYEE'
  | 'SOLDEE'
  | 'ANNULEE';

export type PaiementStatut = 'PREPARE' | 'VALIDE' | 'REJETE' | 'ANNULE';
export type InventaireStatut =
  | 'PLANIFIE'
  | 'EN_COURS'
  | 'COMPTE'
  | 'RAPPROCHE'
  | 'APPROUVE'
  | 'CLOTURE'
  | 'ANNULE';

export type MouvementType =
  | 'ENTREE_RECEPTION'
  | 'ENTREE_QUARANTAINE'
  | 'LIBERATION_QUARANTAINE'
  | 'SORTIE_RETOUR'
  | 'SORTIE_REBUT'
  | 'SORTIE_DISTRIBUTION'
  | 'RESERVATION'
  | 'LIBERATION_RESERVATION'
  | 'AJUSTEMENT_POSITIF'
  | 'AJUSTEMENT_NEGATIF'
  | 'STOCK_INITIAL'
  | 'CONTRE_PASSATION';

export type DocTypeSeq = 'DA' | 'PF' | 'BC' | 'BR' | 'BD' | 'RF' | 'FAC' | 'PAI' | 'INV';

export type SourceAction = 'INTERFACE' | 'ASSISTANT_IA' | 'EMAIL';

export interface Delegation {
  id: string;
  delegantId: string;
  delegataireId: string;
  role: RoleCode;
  departementId?: string;
  dateDebut: string;
  dateFin: string;
  revoquee: boolean;
}

export interface Utilisateur {
  id: string;
  nom: string;
  email: string;
  departementId: string | null;
  roles: RoleCode[];
  actif: boolean;
  doitChangerMdp?: boolean;
}

export interface Departement {
  id: string;
  code: string;
  nom: string;
  chefServiceId: string | null;
  actif: boolean;
}

export interface Budget {
  id: string;
  departementId: string;
  exercice: number;
  montantAnnuelHt: number;
  engage: number;
  reserve: number;
}

export interface ConversionUnite {
  unite: string;
  facteurVersBase: number;
}

export interface Article {
  sku: string;
  libelle: string;
  famille: string;
  uniteBase: string;
  conversions: ConversionUnite[];
  codeBarres?: string;
  suiviLot: boolean;
  suiviSerie: boolean;
  seuilMinimum: number;
  seuilMaximum: number;
  actif: boolean;
  dernierPrixHt?: number;
  departementsAutorises?: string[];
}

export interface Fournisseur {
  id: string;
  code: string;
  raisonSociale: string;
  nifStat: string;
  email: string;
  creditPaiementJours: number;
  tauxTva: number; // ex: 0.20 ou 0
  exonereTva: boolean;
  statut: 'ACTIF' | 'BLOQUE' | 'INACTIF';
}

export interface TarifHistorique {
  id: string;
  sku: string;
  fournisseurId: string;
  prixUnitaireHt: number;
  date: string;
  source: string;
}

export interface StockArticle {
  sku: string;
  disponible: number;
  reserve: number;
  quarantaine: number;
  cump: number; // 2 décimales
  emplacement: string;
  version: number;
}

export interface MouvementStock {
  id: string;
  type: MouvementType;
  sku: string;
  quantiteSignee: number;
  compartimentAvant: { disponible: number; reserve: number; quarantaine: number };
  compartimentApres: { disponible: number; reserve: number; quarantaine: number };
  valeur: number;
  cump: number;
  documentSourceId: string;
  documentSourceNumero: string;
  ligneSourceId: string;
  operationId: string;
  utilisateurId: string;
  horodatage: string;
  motif?: string;
}

export interface ApprobationEtape {
  etape: number;
  type: 'STANDARD' | 'DEPASSEMENT_BUDGET';
  libelle: string;
  rolesAutorises: RoleCode[];
  departementId?: string;
  decision: 'EN_ATTENTE' | 'APPROUVEE' | 'REJETEE';
  decideParId?: string;
  decideLe?: string;
  motif?: string;
}

export interface DemandeAchatLigne {
  id: string;
  sku: string;
  quantiteDemandee: number;
  uniteSaisie: string;
  quantiteServieStock: number;
  quantiteAAcheter: number;
  quantiteCommandee: number;
  quantiteRecueAcceptee: number;
  quantiteDistribuee: number;
  quantiteAnnulee: number;
  prixEstimeHt: number;
}

export interface DemandeAchat {
  id: string;
  numero: string;
  type: DaType;
  departementId: string;
  demandeurId: string;
  dateSouhaitee: string;
  justification: string;
  statut: DaStatut;
  lignes: DemandeAchatLigne[];
  montantTotalHt: number;
  etapes: ApprobationEtape[];
  version: number;
  creeLe: string;
  creePar: string;
  modifieLe: string;
  modifiePar: string;
  motifRejetOuAnnulation?: string;
}

export interface ProformaLigne {
  id: string;
  sku: string;
  quantite: number;
  prixUnitaireHt: number;
  daLigneId?: string;
}

export interface Proforma {
  id: string;
  numero: string;
  numeroFournisseur: string;
  fournisseurId: string;
  date: string;
  dateValidite: string;
  delaiLivraisonJours: number;
  creditPaiementJours: number;
  acomptePct: number;
  tauxTva: number;
  statut: PfStatut;
  source: 'SAISIE' | 'IA' | 'EMAIL';
  verrouille: boolean;
  versionPrecedenteId?: string;
  lignes: ProformaLigne[];
  totalHt: number;
  totalTva: number;
  totalTtc: number;
  daIds: string[];
  pieceJointeNom?: string;
  version: number;
  creeLe: string;
  creePar: string;
}

export interface ScoreProforma {
  proformaId: string;
  fournisseurId: string;
  totalHt: number;
  delaiJours: number;
  creditJours: number;
  scorePrix: number;
  scoreDelai: number;
  scorePaiement: number;
  scoreTotal: number;
}

export interface Comparatif {
  id: string;
  daIds: string[];
  ponderations: { prix: number; delai: number; paiement: number };
  scores: ScoreProforma[];
  proformaRetenuId: string;
  justification?: string;
  justificationIA?: string;
  auteurId: string;
  date: string;
}

export interface BonCommandeLigne {
  id: string;
  sku: string;
  quantiteCommandee: number;
  quantiteAccepteeCumulee: number;
  quantiteAnnulee: number;
  unite: string;
  prixUnitaireHt: number;
  tauxTva: number;
  daId?: string;
  daLigneId?: string;
  departementId?: string;
}

export interface BonCommande {
  id: string;
  numero: string;
  fournisseurId: string;
  proformaId: string;
  comparatifId?: string;
  statut: BcStatut;
  lignes: BonCommandeLigne[];
  totalHt: number;
  totalTva: number;
  totalTtc: number;
  delaiLivraisonJours: number;
  creditPaiementJours: number;
  lieuLivraison: string;
  etapes: ApprobationEtape[];
  envoyeLe?: string;
  envoyePar?: string;
  version: number;
  creeLe: string;
  creePar: string;
  modifieLe: string;
  motifAnnulation?: string;
  avenants: { version: number; date: string; auteurId: string; motif: string }[];
  avenantEnAttente?: {
    precedentStatut: 'APPROUVE' | 'PARTIELLEMENT_RECU';
    ancienDelaiLivraisonJours: number;
    ancienLieuLivraison: string;
    lignesPrecedentes: { bcLigneId: string; quantiteCommandee: number; prixUnitaireHt: number }[];
  };
}

export interface ReceptionLigne {
  id: string;
  bcLigneId: string;
  sku: string;
  uniteSaisie: string;
  quantiteSaisie: number;
  quantiteRecue: number; // en unité de base
  quantiteAcceptee: number;
  quantiteNonConforme: number;
  quantiteRefusee: number;
  motifNonConformite?: string;
  derogationAccordeePar?: string;
  derogationMotif?: string;
}

export interface Reception {
  id: string;
  numero: string;
  bcId: string;
  numeroBlFournisseur: string;
  dateLivraison: string;
  receptionnaireId: string;
  statut: RecStatut;
  lignes: ReceptionLigne[];
  pieceJointeNom?: string;
  version: number;
  creeLe: string;
  valideLe?: string;
  motifAnnulation?: string;
}

export interface Quarantaine {
  id: string;
  sku: string;
  quantite: number;
  valeurCump: number;
  motif: string;
  receptionId: string;
  receptionNumero: string;
  bcId: string;
  bcLigneId: string;
  statut: QuarantaineStatut;
  creeLe: string;
  creePar: string;
  decidePar?: string;
  decideLe?: string;
  decisionMotif?: string;
  rebutApprouvePar?: string;
  lotParentId?: string;
  quantiteInitiale?: number;
}

export interface RetourFournisseur {
  id: string;
  numero: string;
  fournisseurId: string;
  bcId: string;
  origineType: 'RECEPTION' | 'QUARANTAINE';
  origineId: string;
  statut: RetourStatut;
  lignes: { sku: string; quantite: number; prixUnitaireHt: number; motif: string }[];
  factureLieeId?: string;
  avoirId?: string;
  creeLe: string;
  expedieLe?: string;
  reprisALaLivraison?: boolean;
}

export interface DistributionLigne {
  id: string;
  sku: string;
  quantitePrevue: number;
  quantiteServie: number;
  daLigneId?: string;
}

export interface Distribution {
  id: string;
  numero: string;
  source: 'DA' | 'DIRECTE';
  daId?: string;
  departementId: string;
  demandeurId: string;
  destinataireNom: string;
  statut: DistStatut;
  lignes: DistributionLigne[];
  etapes: ApprobationEtape[];
  accuseReception?: { receptionnaireNom: string; date: string; photoNom?: string };
  version: number;
  creeLe: string;
  creePar: string;
  motifAnnulation?: string;
}

export type RapprochementLigneResultat = 'OK' | 'ECART_QUANTITE' | 'ECART_PRIX' | 'ECART_QUANTITE_ET_PRIX';

export interface FactureLigne {
  id: string;
  bcId: string;
  bcLigneId: string;
  sku: string;
  quantiteFacturee: number;
  quantiteValidee: number;
  prixUnitaireHt: number;
  tauxTva: number;
  montantHt: number;
  montantTva: number;
  montantTtc: number;
  resultatRapprochement: RapprochementLigneResultat;
  ecartQuantite: number;
  ecartPrixPct: number;
  exceptionApprouvee?: boolean;
  exceptionDemandeePar?: string;
  exceptionApprouveePar?: string;
  exceptionMotif?: string;
}

export interface Facture {
  id: string;
  numero: string;
  numeroFournisseur: string;
  fournisseurId: string;
  cleUnicite: string;
  dateFacture: string;
  dateEcheance: string;
  bcIds: string[];
  statut: FacStatut;
  source: 'SAISIE' | 'IA';
  lignes: FactureLigne[];
  totalHt: number;
  totalTva: number;
  totalTtc: number;
  montantValideTtc: number;
  montantAvoirsTtc: number;
  montantPayeTtc: number;
  optionEcart?: 'a' | 'b' | 'c';
  optionEcartMotif?: string;
  pieceJointeNom?: string;
  version: number;
  creeLe: string;
  creePar: string;
}

export interface Avoir {
  id: string;
  numeroFournisseur: string;
  fournisseurId: string;
  factureId: string;
  retourId?: string;
  montantHt: number;
  montantTva: number;
  montantTtc: number;
  date: string;
  creePar: string;
}

export type ModePaiement = 'VIREMENT' | 'CHEQUE' | 'ESPECES' | 'MOBILE_MONEY' | 'AUTRE';

export interface Paiement {
  id: string;
  numero: string;
  fournisseurId: string;
  montantTotal: number;
  date: string;
  mode: ModePaiement;
  reference: string;
  statut: PaiementStatut;
  affectations: { factureId: string; montant: number }[];
  acompteNonAffecte: number;
  preparateurId: string;
  validateurId?: string;
  valideLe?: string;
  motifRejetOuAnnulation?: string;
}

export interface InventaireLigne {
  id: string;
  sku: string;
  theoriqueInitial: number;
  theoriqueAuComptage: number;
  quarantaineTheorique: number;
  quantiteComptee: number | null;
  quarantaineComptee: number | null;
  prixUnitaireInitial?: number;
  ecart: number;
  valeurEcart: number;
  cumpCourant: number;
  motifEcart?: string;
}

export interface Inventaire {
  id: string;
  numero: string;
  type: 'COMPLET' | 'PARTIEL' | 'OUVERTURE';
  perimetre: string;
  statut: InventaireStatut;
  lignes: InventaireLigne[];
  compteurId?: string;
  approbateurId?: string;
  creeLe: string;
  creePar: string;
  clotureLe?: string;
}

export interface ParametresSysteme {
  seuilS1: number;
  seuilS2Concurrence: number;
  seuilEcartInventaireMontant: number;
  seuilEcartInventairePct: number; // 0.02
  toleranceQuantitePct: number; // 0
  tolerancePrixPct: number; // 0.02
  ponderationPrix: number;
  ponderationDelai: number;
  ponderationPaiement: number;
  delaiRappelApprobationJours: number;
  delaiAlertePfSansBcJours: number;
  delaiAlerteQuarantaineJours: number;
  seuilAnomaliePrixIaPct: number; // 0.10
  fenetreConsommationJours: number; // 90
  tailleMaxFichierIaMo: number; // 10
  quotaIaJourUtilisateur: number;
  longueurMinMotDePasse: number;
  exerciceCourant: number;
  motifsNonConformite: string[];
  version: number;
}

export interface ParametreHistorique {
  id: string;
  cle: string;
  valeurAvant: unknown;
  valeurApres: unknown;
  auteurId: string;
  date: string;
  version: number;
}

export interface NotificationItem {
  id: string;
  utilisateurId?: string;
  roleCible?: RoleCode;
  type: string;
  message: string;
  lienModule: string;
  documentNumero?: string;
  lu: boolean;
  date: string;
}

export interface JournalAuditEntry {
  id: string;
  horodatage: string;
  utilisateurId: string;
  roleUtilise: RoleCode;
  source: SourceAction;
  action: string;
  entite: string;
  numero?: string;
  valeurAvant?: unknown;
  valeurApres?: unknown;
  motif?: string;
  operationId: string;
}

export interface IaSuggestion {
  id: string;
  fonction: 'IA-01' | 'IA-02' | 'IA-03' | 'IA-04' | 'IA-05' | 'IA-06' | 'IA-07' | 'IA-08';
  documentSource?: string;
  modele: string;
  promptVersion: string;
  sortieJson: unknown;
  statut: 'PROPOSEE' | 'ACCEPTEE' | 'MODIFIEE' | 'REJETEE';
  auteurId: string;
  date: string;
  decisionPar?: string;
  decisionLe?: string;
}

export interface OperationRecord {
  operationId: string;
  action: string;
  resultatId?: string;
  resultat: unknown;
  date: string;
}

export interface ProcurementState {
  exercice: number;
  parametres: ParametresSysteme;
  parametresHistorique: ParametreHistorique[];
  sequences: Record<string, number>;
  operations: Record<string, OperationRecord>;
  utilisateurs: Utilisateur[];
  delegations: Delegation[];
  departements: Departement[];
  budgets: Budget[];
  articles: Article[];
  fournisseurs: Fournisseur[];
  tarifsHistorique: TarifHistorique[];
  stock: Record<string, StockArticle>;
  mouvementsStock: MouvementStock[];
  demandesAchat: DemandeAchat[];
  proformas: Proforma[];
  comparatifs: Comparatif[];
  bonsCommande: BonCommande[];
  receptions: Reception[];
  quarantaines: Quarantaine[];
  retoursFournisseur: RetourFournisseur[];
  distributions: Distribution[];
  factures: Facture[];
  avoirs: Avoir[];
  paiements: Paiement[];
  inventaires: Inventaire[];
  notifications: NotificationItem[];
  journalAudit: JournalAuditEntry[];
  iaSuggestions: IaSuggestion[];
}
