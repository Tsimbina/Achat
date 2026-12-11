import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from './seed';
import {
  annulerDemandeAchat,
  annulerReliquatOuBc,
  approuverDistributionDirecte,
  approuverEtCloturerInventaire,
  approuverRebutQuarantaine,
  calculerColorationStock,
  calculerCumpEntree,
  calculerScoresProformas,
  contrepasserReception,
  convertirVersUniteBase,
  creerAvenantBonCommande,
  creerBonCommandeDepuisProforma,
  creerDelegation,
  creerDemandeAchat,
  creerDistributionDirecte,
  creerProforma,
  deciderBonCommande,
  deciderDemandeAchat,
  deciderQuarantaine,
  enregistrerAvoir,
  exportFacturesCsv,
  getArticlesAutorises,
  getQuantiteDisponiblePourProformaDaLigne,
  modifierProforma,
  ouvrirInventaire,
  preparerPaiement,
  resoudreEcartFacture,
  retirerDemandeAchat,
  saisirComptageInventaire,
  saisirFacture,
  selectionnerProforma,
  servirDistribution,
  soumettreBonCommande,
  soumettreDemandeAchat,
  validerPaiement,
  validerReception,
} from './engine';

const futureDate = (days = 10) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const pastDate = (days = 5) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

test('T-01 : Coloration stock et répartition servi/à acheter', () => {
  const ramette = calculerColorationStock(40, 50);
  assert.equal(ramette.couleur, 'ORANGE');
  assert.equal(ramette.libelle, 'Disponible : 40 sur 50 demandées');
  assert.equal(ramette.serviPropose, 40);
  assert.equal(ramette.aAcheterPropose, 10);

  const stylo = calculerColorationStock(80, 50);
  assert.equal(stylo.couleur, 'VERT');
  assert.equal(stylo.serviPropose, 50);
  assert.equal(stylo.aAcheterPropose, 0);

  const artX = calculerColorationStock(0, 50);
  assert.equal(artX.couleur, 'NEUTRE');
  assert.equal(artX.serviPropose, 0);
  assert.equal(artX.aAcheterPropose, 50);
});

test('T-02 & T-03 : Notation des pro-formas, justification et verrouillage RECU', () => {
  const base = createSeedState();
  const pfA = creerProforma(base, {
    fournisseurId: 'FRN-A',
    dateValidite: '2027-02-01',
    delaiLivraisonJours: 7,
    creditPaiementJours: 30,
    lignes: [{ sku: 'ART-002', quantite: 100, prixUnitaireHt: 10000 }],
    daIds: [],
    utilisateurId: 'u-achat1',
  });
  const pfB = creerProforma(pfA.state, {
    fournisseurId: 'FRN-B',
    dateValidite: '2027-02-01',
    delaiLivraisonJours: 14,
    creditPaiementJours: 30,
    lignes: [{ sku: 'ART-002', quantite: 100, prixUnitaireHt: 9500 }],
    daIds: [],
    utilisateurId: 'u-achat1',
  });

  const scores = calculerScoresProformas([pfA.proforma, pfB.proforma], { prix: 50, delai: 30, paiement: 20 });
  const scoreA = scores.find((s) => s.proformaId === pfA.proforma.id)!;
  const scoreB = scores.find((s) => s.proformaId === pfB.proforma.id)!;
  assert.equal(scoreA.totalHt, 1000000);
  assert.equal(scoreB.totalHt, 950000);
  assert.equal(scoreA.scorePrix, 95);
  assert.equal(scoreB.scorePrix, 100);
  assert.equal(scoreA.scoreDelai, 100);
  assert.equal(scoreB.scoreDelai, 50);
  assert.equal(scoreA.scorePaiement, 100);
  assert.equal(scoreB.scorePaiement, 100);
  assert.equal(scoreA.scoreTotal, 97.5);
  assert.equal(scoreB.scoreTotal, 85);

  // T-03 : Verrouillage
  assert.throws(() =>
    modifierProforma(pfB.state, { proformaId: pfA.proforma.id, prixUnitaireHt: 9000, utilisateurId: 'u-achat1' })
  );

  // Sélection de B sans justification -> refusée (> S2 et pas meilleur score)
  assert.throws(() =>
    selectionnerProforma(pfB.state, {
      proformaRetenuId: pfB.proforma.id,
      proformasComparesIds: [pfA.proforma.id, pfB.proforma.id],
      utilisateurId: 'u-achat1',
    })
  );

  // Sélection avec justification -> acceptée
  const sel = selectionnerProforma(pfB.state, {
    proformaRetenuId: pfA.proforma.id,
    proformasComparesIds: [pfA.proforma.id, pfB.proforma.id],
    justification: 'Meilleur délai malgré seulement 2 offres disponibles',
    utilisateurId: 'u-achat1',
  });
  assert.equal(sel.comparatif.proformaRetenuId, pfA.proforma.id);
});

test('T-04, T-05 & T-21 : Approbation DA, seuils, départements, dépassement budgétaire et séparation des tâches', () => {
  const base = createSeedState();
  // T-04 a) DA de 250 000 Ar <= S1 (500 000)
  const c1 = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Achat urgent',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 25, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const s1 = soumettreDemandeAchat(c1.state, { daId: c1.da.id, utilisateurId: 'u-dem1', version: c1.da.version });

  // T-21 : DEMANDEUR ne peut approuver sa propre DA
  assert.throws(() =>
    deciderDemandeAchat(s1.state, { daId: s1.da.id, utilisateurId: 'u-dem1', decision: 'APPROUVEE', version: s1.da.version })
  );
  // T-04 a) : CHEF_SERVICE refusé sous le seuil S1
  assert.throws(() =>
    deciderDemandeAchat(s1.state, { daId: s1.da.id, utilisateurId: 'u-chef1', decision: 'APPROUVEE', version: s1.da.version })
  );
  // ACHAT approuve sous S1
  const app1 = deciderDemandeAchat(s1.state, { daId: s1.da.id, utilisateurId: 'u-achat1', decision: 'APPROUVEE', version: s1.da.version });
  assert.equal(app1.da.statut, 'APPROUVEE');

  // T-04 b) : DA > S1 (600 000 Ar) pour DEP-1 : CHEF_SERVICE DEP-2 refusé, CHEF_SERVICE DEP-1 accepté
  const c2 = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Fournitures > S1',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 60, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const s2 = soumettreDemandeAchat(c2.state, { daId: c2.da.id, utilisateurId: 'u-dem1', version: c2.da.version });
  assert.throws(() =>
    deciderDemandeAchat(s2.state, { daId: s2.da.id, utilisateurId: 'u-chef2', decision: 'APPROUVEE', version: s2.da.version })
  );
  const app2 = deciderDemandeAchat(s2.state, { daId: s2.da.id, utilisateurId: 'u-chef1', decision: 'APPROUVEE', version: s2.da.version });
  assert.equal(app2.da.statut, 'APPROUVEE');

  // T-05 & A7 : Dépassement budgétaire : Budget 1 500 000, Engagé 1 200 000, DA 400 000 -> reste 300 000, dépassement 100 000
  const stBudget = createSeedState();
  stBudget.budgets[0].montantAnnuelHt = 1500000;
  stBudget.budgets[0].engage = 1200000;
  stBudget.budgets[0].reserve = 0;
  const c3 = creerDemandeAchat(stBudget, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Dépassement test',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 40, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const s3 = soumettreDemandeAchat(c3.state, { daId: c3.da.id, utilisateurId: 'u-dem1', version: c3.da.version });
  assert.equal(s3.da.etapes.length, 2);
  assert.equal(s3.da.etapes[1].type, 'DEPASSEMENT_BUDGET');

  // Étape 1 par u-achat1 ayant délégation FINANCE pour tester RG-APP-03 non-ADMIN
  const stWithDel = creerDelegation(s3.state, {
    delegantId: 'u-finance',
    delegataireId: 'u-achat1',
    role: 'FINANCE',
    dateDebut: pastDate(1),
    dateFin: futureDate(15),
    auteurId: 'u-admin',
  }).state;
  const step1Achat = deciderDemandeAchat(stWithDel, {
    daId: s3.da.id,
    utilisateurId: 'u-achat1',
    decision: 'APPROUVEE',
    version: s3.da.version,
  });
  assert.throws(() =>
    deciderDemandeAchat(step1Achat.state, {
      daId: step1Achat.da.id,
      utilisateurId: 'u-achat1',
      decision: 'APPROUVEE',
      motif: 'Essai 2e étape non admin',
      version: step1Achat.da.version,
    })
  );

  // Étape 1 par ADMIN : ADMIN refusé à l'étape 2 sans motif, accepté avec motif (A7)
  const step1Admin = deciderDemandeAchat(s3.state, {
    daId: s3.da.id,
    utilisateurId: 'u-admin',
    decision: 'APPROUVEE',
    version: s3.da.version,
  });
  assert.equal(step1Admin.da.statut, 'SOUMISE');
  assert.throws(() =>
    deciderDemandeAchat(step1Admin.state, {
      daId: step1Admin.da.id,
      utilisateurId: 'u-admin',
      decision: 'APPROUVEE',
      version: step1Admin.da.version,
    })
  );
  const step2Admin = deciderDemandeAchat(step1Admin.state, {
    daId: step1Admin.da.id,
    utilisateurId: 'u-admin',
    decision: 'APPROUVEE',
    motif: 'Dérogation urgente direction',
    version: step1Admin.da.version,
  });
  assert.equal(step2Admin.da.statut, 'APPROUVEE');

  // FINANCE approuve étape 2 avec motif (cas nominal)
  const step2Fin = deciderDemandeAchat(step1Admin.state, {
    daId: step1Admin.da.id,
    utilisateurId: 'u-finance',
    decision: 'APPROUVEE',
    motif: 'Validation dépassement exceptionnelle',
    version: step1Admin.da.version,
  });
  assert.equal(step2Fin.da.statut, 'APPROUVEE');
});

test('T-06, T-07, T-08, T-09, T-10, T-25 : Réceptions, conversions, surplus, idempotence, quarantaine & rebut', () => {
  const base = createSeedState();
  // T-08 : Conversion d'unités (1 carton = 12 unités sur ART-002)
  const art2 = base.articles.find((a) => a.sku === 'ART-002')!;
  assert.equal(convertirVersUniteBase(art2, 5, 'carton'), 60);
  assert.equal(convertirVersUniteBase(art2, 2.5, 'carton'), 30);
  assert.throws(() => convertirVersUniteBase(art2, 0.1, 'carton'));

  // Préparer un BC de 100 stylos à 10 000 Ar avec stock initial 0
  base.stock['ART-002'].disponible = 0;
  const pf = creerProforma(base, {
    fournisseurId: 'FRN-A',
    dateValidite: '2027-02-01',
    delaiLivraisonJours: 5,
    lignes: [{ sku: 'ART-002', quantite: 100, prixUnitaireHt: 10000 }],
    daIds: [],
    utilisateurId: 'u-achat1',
  });
  const sel = selectionnerProforma(pf.state, {
    proformaRetenuId: pf.proforma.id,
    proformasComparesIds: [pf.proforma.id],
    justification: 'Fournisseur unique pour test',
    utilisateurId: 'u-achat1',
  });
  const bcRes = creerBonCommandeDepuisProforma(sel.state, { proformaId: pf.proforma.id, utilisateurId: 'u-achat1' });
  const bcSoumis = soumettreBonCommande(bcRes.state, { bcId: bcRes.bc.id, utilisateurId: 'u-achat1', version: bcRes.bc.version });
  const bcApp = deciderBonCommande(bcSoumis.state, { bcId: bcSoumis.bc.id, utilisateurId: 'u-achat2', decision: 'APPROUVE', version: bcSoumis.bc.version });
  const bcLigneId = bcApp.bc.lignes[0].id;

  // T-06 & T-10 : Réception partielle de 60 (55 acceptées, 5 refusées casse) + test idempotence
  const rec1 = validerReception(bcApp.state, {
    bcId: bcApp.bc.id,
    numeroBlFournisseur: 'BL-TEST-01',
    dateLivraison: '2026-12-08',
    receptionnaireId: 'u-mag1',
    lignes: [
      {
        bcLigneId,
        quantiteRecueSaisie: 60,
        quantiteAccepteeSaisie: 55,
        quantiteNonConformeSaisie: 0,
        quantiteRefuseeSaisie: 5,
        motifNonConformite: 'casse',
      },
    ],
    operationId: 'op-t10-unique',
  });
  assert.equal(rec1.state.stock['ART-002'].disponible, 55);
  assert.equal(rec1.state.stock['ART-002'].quarantaine, 0);
  assert.equal(rec1.state.stock['ART-002'].cump, 10000);
  assert.equal(rec1.retoursCrees.length, 1);
  assert.equal(rec1.state.bonsCommande.find((b) => b.id === bcApp.bc.id)!.statut, 'PARTIELLEMENT_RECU');

  // Rejeu T-10 avec même operationId -> renvoie le même résultat sans réincrémenter le stock
  const recReplay = validerReception(rec1.state, {
    bcId: bcApp.bc.id,
    numeroBlFournisseur: 'BL-TEST-01',
    dateLivraison: '2026-12-08',
    receptionnaireId: 'u-mag1',
    lignes: [
      {
        bcLigneId,
        quantiteRecueSaisie: 60,
        quantiteAccepteeSaisie: 55,
        quantiteNonConformeSaisie: 0,
        quantiteRefuseeSaisie: 5,
        motifNonConformite: 'casse',
      },
    ],
    operationId: 'op-t10-unique',
  });
  assert.equal(recReplay.state.stock['ART-002'].disponible, 55);

  // T-09 : Surplus refusé sans dérogation (reliquat 45, essai 50)
  assert.throws(() =>
    validerReception(rec1.state, {
      bcId: bcApp.bc.id,
      numeroBlFournisseur: 'BL-TEST-02',
      dateLivraison: '2026-12-08',
      receptionnaireId: 'u-mag1',
      lignes: [
        {
          bcLigneId,
          quantiteRecueSaisie: 50,
          quantiteAccepteeSaisie: 50,
          quantiteNonConformeSaisie: 0,
          quantiteRefuseeSaisie: 0,
        },
      ],
    })
  );

  // T-07 : Quarantaine de 5 puis libération
  const recQ = validerReception(bcApp.state, {
    bcId: bcApp.bc.id,
    numeroBlFournisseur: 'BL-TEST-Q',
    dateLivraison: '2026-12-08',
    receptionnaireId: 'u-mag1',
    lignes: [
      {
        bcLigneId,
        quantiteRecueSaisie: 60,
        quantiteAccepteeSaisie: 55,
        quantiteNonConformeSaisie: 5,
        quantiteRefuseeSaisie: 0,
        motifNonConformite: 'emballage',
      },
    ],
  });
  assert.equal(recQ.state.stock['ART-002'].disponible, 55);
  assert.equal(recQ.state.stock['ART-002'].quarantaine, 5);
  const libQ = deciderQuarantaine(recQ.state, {
    quarantaineId: recQ.quarantainesCreees[0].id,
    decision: 'LIBERER',
    motif: 'Vérifié OK',
    utilisateurId: 'u-qc',
  });
  assert.equal(libQ.state.stock['ART-002'].disponible, 60);
  assert.equal(libQ.state.stock['ART-002'].quarantaine, 0);

  // T-25 : Rebut nécessite approbation ADMIN
  const rebDec = deciderQuarantaine(recQ.state, {
    quarantaineId: recQ.quarantainesCreees[0].id,
    decision: 'REBUT',
    motif: 'Produit endommagé irrécupérable',
    utilisateurId: 'u-qc',
  });
  assert.equal(rebDec.quarantaine.statut, 'REBUT_A_APPROUVER');
  assert.equal(rebDec.state.stock['ART-002'].quarantaine, 5);
  const rebApp = approuverRebutQuarantaine(rebDec.state, {
    quarantaineId: rebDec.quarantaine.id,
    utilisateurId: 'u-admin',
    motif: 'Validation perte',
  });
  assert.equal(rebApp.quarantaine.statut, 'REBUTEE');
  assert.equal(rebApp.state.stock['ART-002'].quarantaine, 0);
});

test('T-11, T-12 & T-13 : CUMP, interdiction stock négatif, DA servie depuis le stock', () => {
  // T-11 : (100 * 10000 + 50 * 11000) / 150 = 10333.33
  assert.equal(calculerCumpEntree(100, 10000, 50, 11000), 10333.33);

  // T-13 : Ramette dispo 40, DA de 50 (40 servis, 10 à acheter)
  const base = createSeedState();
  const c = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Ramettes',
    lignes: [{ sku: 'ART-001', quantiteDemandee: 50, quantiteServieStock: 40, prixEstimeHt: 18000 }],
  });
  const soum = soumettreDemandeAchat(c.state, { daId: c.da.id, utilisateurId: 'u-dem1', version: c.da.version });
  const app = deciderDemandeAchat(soum.state, { daId: soum.da.id, utilisateurId: 'u-chef1', decision: 'APPROUVEE', version: soum.da.version });
  assert.equal(app.state.stock['ART-001'].disponible, 0);
  assert.equal(app.state.stock['ART-001'].reserve, 40);
  assert.ok(app.bdCree);
  assert.equal(app.bdCree!.lignes[0].quantitePrevue, 40);

  const serv = servirDistribution(app.state, {
    bdId: app.bdCree!.id,
    magasinierId: 'u-mag1',
    lignesServies: [{ bdLigneId: app.bdCree!.lignes[0].id, quantiteAServir: 40 }],
  });
  assert.equal(serv.state.stock['ART-001'].reserve, 0);
  assert.equal(serv.state.demandesAchat.find((d) => d.id === c.da.id)!.lignes[0].quantiteDistribuee, 40);

  // T-12 : Stock négatif refusé
  const st12 = createSeedState();
  st12.stock['ART-001'].disponible = 10;
  st12.distributions.push({
    id: 'BD-NEG',
    numero: 'BD-2026-00099',
    source: 'DIRECTE',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    destinataireNom: 'Test',
    statut: 'APPROUVE',
    lignes: [{ id: 'L-NEG', sku: 'ART-001', quantitePrevue: 12, quantiteServie: 0 }],
    etapes: [],
    version: 1,
    creeLe: '2026-12-08T00:00:00Z',
    creePar: 'u-dem1',
  });
  assert.throws(() =>
    servirDistribution(st12, {
      bdId: 'BD-NEG',
      magasinierId: 'u-mag1',
      lignesServies: [{ bdLigneId: 'L-NEG', quantiteAServir: 12 }],
    })
  );
});

test('T-14, T-15, T-16, T-17, T-18 & T-19 : Factures 3 voies, écarts (a/b/c), doublons, paiements partiels & avoirs', () => {
  const base = createSeedState();
  // Préparer un BC 100 x 10 000 avec 55 acceptées
  const pf = creerProforma(base, {
    fournisseurId: 'FRN-A',
    dateValidite: '2027-02-01',
    delaiLivraisonJours: 5,
    lignes: [{ sku: 'ART-002', quantite: 100, prixUnitaireHt: 10000 }],
    daIds: [],
    utilisateurId: 'u-achat1',
  });
  const sel = selectionnerProforma(pf.state, {
    proformaRetenuId: pf.proforma.id,
    proformasComparesIds: [pf.proforma.id],
    justification: 'Test facturation',
    utilisateurId: 'u-achat1',
  });
  const bcC = creerBonCommandeDepuisProforma(sel.state, { proformaId: pf.proforma.id, utilisateurId: 'u-achat1' });
  const bcS = soumettreBonCommande(bcC.state, { bcId: bcC.bc.id, utilisateurId: 'u-achat1', version: bcC.bc.version });
  const bcA = deciderBonCommande(bcS.state, { bcId: bcS.bc.id, utilisateurId: 'u-achat2', decision: 'APPROUVE', version: bcS.bc.version });
  const bcLigneId = bcA.bc.lignes[0].id;
  const rec = validerReception(bcA.state, {
    bcId: bcA.bc.id,
    numeroBlFournisseur: 'BL-F1',
    dateLivraison: '2026-12-08',
    receptionnaireId: 'u-mag1',
    lignes: [{ bcLigneId, quantiteRecueSaisie: 55, quantiteAccepteeSaisie: 55, quantiteNonConformeSaisie: 0, quantiteRefuseeSaisie: 0 }],
  });

  // T-14 : Facture conforme 55 x 10 000 = 550 000 HT / 110 000 TVA / 660 000 TTC
  const f14 = saisirFacture(rec.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'F-2026-T14',
    dateFacture: '2026-12-08',
    lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 55, prixUnitaireHt: 10000 }],
    utilisateurId: 'u-compta',
  });
  assert.equal(f14.facture.totalHt, 550000);
  assert.equal(f14.facture.totalTva, 110000);
  assert.equal(f14.facture.totalTtc, 660000);
  assert.equal(f14.facture.statut, 'VALIDEE');

  // T-17 : Doublon même fournisseur + même numéro -> refusé
  assert.throws(() =>
    saisirFacture(f14.state, {
      fournisseurId: 'FRN-A',
      numeroFournisseur: 'F-2026-T14',
      dateFacture: '2026-12-08',
      lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 1, prixUnitaireHt: 10000 }],
      utilisateurId: 'u-compta',
    })
  );

  // T-18 : Paiements partiels 300 000 puis 360 000 + rejet affectation 700 000
  assert.throws(() =>
    preparerPaiement(f14.state, {
      fournisseurId: 'FRN-A',
      montantTotal: 700000,
      date: '2026-12-08',
      mode: 'VIREMENT',
      reference: 'VIR-KO',
      affectations: [{ factureId: f14.facture.id, montant: 700000 }],
      preparateurId: 'u-compta',
    })
  );
  const p1 = preparerPaiement(f14.state, {
    fournisseurId: 'FRN-A',
    montantTotal: 300000,
    date: '2026-12-08',
    mode: 'VIREMENT',
    reference: 'VIR-01',
    affectations: [{ factureId: f14.facture.id, montant: 300000 }],
    preparateurId: 'u-compta',
  });
  const v1 = validerPaiement(p1.state, { paiementId: p1.paiement.id, validateurId: 'u-finance', decision: 'VALIDE' });
  assert.equal(v1.state.factures.find((f) => f.id === f14.facture.id)!.statut, 'PARTIELLEMENT_PAYEE');
  const p2 = preparerPaiement(v1.state, {
    fournisseurId: 'FRN-A',
    montantTotal: 360000,
    date: '2026-12-08',
    mode: 'VIREMENT',
    reference: 'VIR-02',
    affectations: [{ factureId: f14.facture.id, montant: 360000 }],
    preparateurId: 'u-compta',
  });
  const v2 = validerPaiement(p2.state, { paiementId: p2.paiement.id, validateurId: 'u-finance', decision: 'VALIDE' });
  assert.equal(v2.state.factures.find((f) => f.id === f14.facture.id)!.statut, 'SOLDEE');

  // T-19 : Avoir 60 000 TTC réduit solde à 600 000 TTC
  const av = enregistrerAvoir(f14.state, {
    factureId: f14.facture.id,
    numeroFournisseur: 'AV-01',
    montantHt: 50000,
    tauxTva: 0.2,
    utilisateurId: 'u-compta',
  });
  const pAv = preparerPaiement(av.state, {
    fournisseurId: 'FRN-A',
    montantTotal: 600000,
    date: '2026-12-08',
    mode: 'VIREMENT',
    reference: 'VIR-AV',
    affectations: [{ factureId: f14.facture.id, montant: 600000 }],
    preparateurId: 'u-compta',
  });
  const vAv = validerPaiement(pAv.state, { paiementId: pAv.paiement.id, validateurId: 'u-finance', decision: 'VALIDE' });
  assert.equal(vAv.state.factures.find((f) => f.id === f14.facture.id)!.statut, 'SOLDEE');

  // T-15 : Excédent de quantité 60 vs 55 -> BLOQUEE, puis (b) PARTIELLEMENT_VALIDEE (660 000 TTC)
  const f15 = saisirFacture(rec.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'F-2026-T15',
    dateFacture: '2026-12-08',
    lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 60, prixUnitaireHt: 10000 }],
    utilisateurId: 'u-compta',
  });
  assert.equal(f15.facture.statut, 'BLOQUEE');
  const optB = resoudreEcartFacture(f15.state, {
    factureId: f15.facture.id,
    option: 'b',
    motif: 'Validation partielle 55 unités reçues',
    utilisateurId: 'u-achat1',
  });
  assert.equal(optB.facture.statut, 'PARTIELLEMENT_VALIDEE');
  assert.equal(optB.facture.montantValideTtc, 660000);

  // T-16 : Écart de prix +10% (11 000 vs 10 000) -> option (b) interdite, BLOQUEE jusqu'à (c)
  const f16 = saisirFacture(rec.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'F-2026-T16',
    dateFacture: '2026-12-08',
    lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 55, prixUnitaireHt: 11000 }],
    utilisateurId: 'u-compta',
  });
  assert.equal(f16.facture.statut, 'BLOQUEE');
  assert.throws(() =>
    resoudreEcartFacture(f16.state, {
      factureId: f16.facture.id,
      option: 'b',
      motif: 'Tentative b interdite',
      utilisateurId: 'u-achat1',
    })
  );
  const optC = resoudreEcartFacture(f16.state, {
    factureId: f16.facture.id,
    option: 'c',
    motif: 'Hausse tarifaire validée par direction',
    utilisateurId: 'u-achat1',
    approbateurExceptionId: 'u-finance',
  });
  assert.equal(optC.facture.statut, 'VALIDEE');

  // Export CSV UTF-8 BOM + point-virgule (RG-PAI-07)
  const csv = exportFacturesCsv(f14.state);
  assert.ok(csv.startsWith('\uFEFFNumero;'));
  assert.ok(csv.includes('660000'));
});

test('T-20 : Inventaire, seuil 2% et séparation des tâches', () => {
  const base = createSeedState();
  base.stock['ART-001'].disponible = 200;
  base.stock['ART-002'].disponible = 200;

  // Cas 1 : écart -1% (198 vs 200) -> approvable par un autre magasinier (valeur 2*18000=36000 <= 100000)
  const inv1 = ouvrirInventaire(base, {
    type: 'PARTIEL',
    perimetre: 'ART-001',
    skus: ['ART-001'],
    utilisateurId: 'u-mag1',
  });
  const cmp1 = saisirComptageInventaire(inv1.state, {
    inventaireId: inv1.inventaire.id,
    compteurId: 'u-mag1',
    saisies: [{ sku: 'ART-001', quantiteComptee: 198, motifEcart: 'erreur de comptage' }],
  });
  // Compteur ne peut approuver son propre comptage
  assert.throws(() =>
    approuverEtCloturerInventaire(cmp1.state, { inventaireId: cmp1.inventaire.id, approbateurId: 'u-mag1' })
  );
  // Autre magasinier peut approuver (-1% <= 2% et sous seuil)
  const clo1 = approuverEtCloturerInventaire(cmp1.state, { inventaireId: cmp1.inventaire.id, approbateurId: 'u-mag2' });
  assert.equal(clo1.inventaire.statut, 'CLOTURE');
  assert.equal(clo1.state.stock['ART-001'].disponible, 198);

  // Cas 2 : écart -2.5% (195 vs 200) -> refusé à un autre magasinier, exige ADMIN ou FINANCE
  const inv2 = ouvrirInventaire(base, {
    type: 'PARTIEL',
    perimetre: 'ART-002',
    skus: ['ART-002'],
    utilisateurId: 'u-mag1',
  });
  const cmp2 = saisirComptageInventaire(inv2.state, {
    inventaireId: inv2.inventaire.id,
    compteurId: 'u-mag1',
    saisies: [{ sku: 'ART-002', quantiteComptee: 195, motifEcart: 'casse' }],
  });
  assert.throws(() =>
    approuverEtCloturerInventaire(cmp2.state, { inventaireId: cmp2.inventaire.id, approbateurId: 'u-mag2' })
  );
  const clo2 = approuverEtCloturerInventaire(cmp2.state, { inventaireId: cmp2.inventaire.id, approbateurId: 'u-finance' });
  assert.equal(clo2.inventaire.statut, 'CLOTURE');
  assert.equal(clo2.state.stock['ART-002'].disponible, 195);
});

test('T-26 : Auto-validation autorisée pour ADMIN et ACHAT, refusée aux autres rôles (RG-APP-04)', () => {
  const base = createSeedState();

  // 1) ACHAT (u-achat1) peut valider sa propre DA <= S1, > S1 et STOCK
  const daAchat = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-achat1',
    dateSouhaitee: futureDate(12),
    justification: 'Réassort fournitures Achat',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 20, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const daAchatSub = soumettreDemandeAchat(daAchat.state, {
    daId: daAchat.da.id,
    utilisateurId: 'u-achat1',
    version: daAchat.da.version,
  });
  const daAchatApp = deciderDemandeAchat(daAchatSub.state, {
    daId: daAchatSub.da.id,
    utilisateurId: 'u-achat1',
    decision: 'APPROUVEE',
    version: daAchatSub.da.version,
  });
  assert.equal(daAchatApp.da.statut, 'APPROUVEE');

  const daStockAchat = creerDemandeAchat(base, {
    type: 'STOCK',
    departementId: 'DEP-STOCK',
    demandeurId: 'u-achat1',
    dateSouhaitee: futureDate(12),
    justification: 'Réapprovisionnement stock central',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 30, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const daStockAchatSub = soumettreDemandeAchat(daStockAchat.state, {
    daId: daStockAchat.da.id,
    utilisateurId: 'u-achat1',
    version: daStockAchat.da.version,
  });
  const daStockAchatApp = deciderDemandeAchat(daStockAchatSub.state, {
    daId: daStockAchatSub.da.id,
    utilisateurId: 'u-achat1',
    decision: 'APPROUVEE',
    version: daStockAchatSub.da.version,
  });
  assert.equal(daStockAchatApp.da.statut, 'APPROUVEE');

  // 2) ADMIN (u-admin) peut valider sa propre DA > S1
  const daAdmin = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-admin',
    dateSouhaitee: futureDate(12),
    justification: 'Equipement administratif',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 70, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const daAdminSub = soumettreDemandeAchat(daAdmin.state, {
    daId: daAdmin.da.id,
    utilisateurId: 'u-admin',
    version: daAdmin.da.version,
  });
  const daAdminApp = deciderDemandeAchat(daAdminSub.state, {
    daId: daAdminSub.da.id,
    utilisateurId: 'u-admin',
    decision: 'APPROUVEE',
    version: daAdminSub.da.version,
  });
  assert.equal(daAdminApp.da.statut, 'APPROUVEE');

  // 3) ACHAT peut aussi valider sa propre distribution directe et son propre BC
  const bdAchat = creerDistributionDirecte(base, {
    departementId: 'DEP-1',
    demandeurId: 'u-achat1',
    destinataireNom: 'Acheteur Principal',
    lignes: [{ sku: 'ART-001', quantite: 2 }],
  });
  const bdAchatApp = approuverDistributionDirecte(bdAchat.state, {
    bdId: bdAchat.distribution.id,
    utilisateurId: 'u-achat1',
  });
  assert.equal(bdAchatApp.distribution.statut, 'APPROUVE');

  const pfAchat = creerProforma(daAchatApp.state, {
    fournisseurId: 'FRN-A',
    dateValidite: futureDate(60),
    delaiLivraisonJours: 3,
    creditPaiementJours: 30,
    lignes: [{ sku: 'ART-002', quantite: 20, prixUnitaireHt: 10000, daLigneId: daAchatApp.da.lignes[0].id }],
    daIds: [daAchatApp.da.id],
    utilisateurId: 'u-achat1',
  });
  const selAchat = selectionnerProforma(pfAchat.state, {
    proformaRetenuId: pfAchat.proforma.id,
    proformasComparesIds: [pfAchat.proforma.id],
    justification: 'Fournisseur retenu <= S2',
    utilisateurId: 'u-achat1',
  });
  const bcAchat = creerBonCommandeDepuisProforma(selAchat.state, {
    proformaId: pfAchat.proforma.id,
    utilisateurId: 'u-achat1',
  });
  const bcAchatSub = soumettreBonCommande(bcAchat.state, {
    bcId: bcAchat.bc.id,
    utilisateurId: 'u-achat1',
    version: bcAchat.bc.version,
  });
  const bcAchatApp = deciderBonCommande(bcAchatSub.state, {
    bcId: bcAchatSub.bc.id,
    utilisateurId: 'u-achat1',
    decision: 'APPROUVE',
    version: bcAchatSub.bc.version,
  });
  assert.equal(bcAchatApp.bc.statut, 'APPROUVE');

  // 4) CHEF_SERVICE (u-chef1) ne peut toujours pas approuver sa propre DA (> S1)
  const daChef = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-chef1',
    dateSouhaitee: futureDate(12),
    justification: 'Demande chef DEP-1',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 60, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const daChefSub = soumettreDemandeAchat(daChef.state, {
    daId: daChef.da.id,
    utilisateurId: 'u-chef1',
    version: daChef.da.version,
  });
  assert.throws(() =>
    deciderDemandeAchat(daChefSub.state, {
      daId: daChefSub.da.id,
      utilisateurId: 'u-chef1',
      decision: 'APPROUVEE',
      version: daChefSub.da.version,
    })
  );
});

test('T-27 : Rectifications Section A (Exemptions ADMIN avec motif obligatoire et traçabilité)', () => {
  const base = createSeedState();

  // Préparer un BC validé par u-admin
  const pf = creerProforma(base, {
    fournisseurId: 'FRN-A',
    dateValidite: futureDate(60),
    delaiLivraisonJours: 5,
    lignes: [{ sku: 'ART-002', quantite: 20, prixUnitaireHt: 10000 }],
    daIds: [],
    utilisateurId: 'u-admin',
  });
  const sel = selectionnerProforma(pf.state, {
    proformaRetenuId: pf.proforma.id,
    proformasComparesIds: [pf.proforma.id],
    justification: 'Test Section A',
    utilisateurId: 'u-admin',
  });
  const bcC = creerBonCommandeDepuisProforma(sel.state, { proformaId: pf.proforma.id, utilisateurId: 'u-admin' });
  const bcS = soumettreBonCommande(bcC.state, { bcId: bcC.bc.id, utilisateurId: 'u-admin', version: bcC.bc.version });
  const bcA = deciderBonCommande(bcS.state, { bcId: bcS.bc.id, utilisateurId: 'u-admin', decision: 'APPROUVE', version: bcS.bc.version });
  const bcLigneId = bcA.bc.lignes[0].id;

  // A1 & A2 : ADMIN crée la quarantaine en réceptionnant, décide lui-même (rebut), et approuve le rebut avec motif
  const recAdmin = validerReception(bcA.state, {
    bcId: bcA.bc.id,
    numeroBlFournisseur: 'BL-ADM-01',
    dateLivraison: futureDate(0),
    receptionnaireId: 'u-admin',
    lignes: [
      {
        bcLigneId,
        quantiteRecueSaisie: 20,
        quantiteAccepteeSaisie: 15,
        quantiteNonConformeSaisie: 5,
        quantiteRefuseeSaisie: 0,
        motifNonConformite: 'Lot abîmé',
      },
    ],
  });
  const qId = recAdmin.quarantainesCreees[0].id;
  // Non-admin créateur refusé (si u-mag1 crée, u-qc peut, pas u-mag1)
  assert.throws(() =>
    deciderQuarantaine(recAdmin.state, {
      quarantaineId: qId,
      decision: 'REBUT',
      motif: '',
      utilisateurId: 'u-admin',
    })
  );
  const decAdmin = deciderQuarantaine(recAdmin.state, {
    quarantaineId: qId,
    decision: 'REBUT',
    motif: 'Casse constatée par Admin',
    utilisateurId: 'u-admin',
  });
  assert.equal(decAdmin.quarantaine.statut, 'REBUT_A_APPROUVER');
  assert.throws(() =>
    approuverRebutQuarantaine(decAdmin.state, {
      quarantaineId: qId,
      utilisateurId: 'u-admin',
      motif: '',
    })
  );
  const appRebutAdmin = approuverRebutQuarantaine(decAdmin.state, {
    quarantaineId: qId,
    utilisateurId: 'u-admin',
    motif: 'Approbation exceptionnelle Admin',
  });
  assert.equal(appRebutAdmin.quarantaine.statut, 'REBUTEE');

  // A3 : ADMIN prépare et valide son propre paiement avec motif (refusé sans motif), FINANCE bloqué
  const facAdmin = saisirFacture(appRebutAdmin.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'FAC-ADM-01',
    dateFacture: futureDate(0),
    lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 15, prixUnitaireHt: 10000 }],
    utilisateurId: 'u-admin',
  });
  const paiAdmin = preparerPaiement(facAdmin.state, {
    fournisseurId: 'FRN-A',
    montantTotal: 180000,
    date: futureDate(0),
    mode: 'VIREMENT',
    reference: 'VIR-ADM-01',
    affectations: [{ factureId: facAdmin.facture.id, montant: 180000 }],
    preparateurId: 'u-admin',
  });
  assert.throws(() =>
    validerPaiement(paiAdmin.state, {
      paiementId: paiAdmin.paiement.id,
      validateurId: 'u-admin',
      decision: 'VALIDE',
    })
  );
  const valPaiAdmin = validerPaiement(paiAdmin.state, {
    paiementId: paiAdmin.paiement.id,
    validateurId: 'u-admin',
    decision: 'VALIDE',
    motif: 'Validation urgente trésorerie Admin',
  });
  assert.equal(valPaiAdmin.paiement.statut, 'VALIDE');

  // A4 : ADMIN compte et approuve son propre inventaire avec motif
  const invAdmin = ouvrirInventaire(valPaiAdmin.state, {
    type: 'PARTIEL',
    perimetre: 'ART-002',
    skus: ['ART-002'],
    utilisateurId: 'u-admin',
  });
  const cmpAdmin = saisirComptageInventaire(invAdmin.state, {
    inventaireId: invAdmin.inventaire.id,
    compteurId: 'u-admin',
    saisies: [{ sku: 'ART-002', quantiteComptee: invAdmin.inventaire.lignes[0].theoriqueAuComptage }],
  });
  assert.throws(() =>
    approuverEtCloturerInventaire(cmpAdmin.state, {
      inventaireId: cmpAdmin.inventaire.id,
      approbateurId: 'u-admin',
    })
  );
  const cloAdmin = approuverEtCloturerInventaire(cmpAdmin.state, {
    inventaireId: cmpAdmin.inventaire.id,
    approbateurId: 'u-admin',
    motif: 'Clôture inventaire Admin tracée',
  });
  assert.equal(cloAdmin.inventaire.statut, 'CLOTURE');

  // A5 : ADMIN approuve une exception facture (c) sur une facture qu'il a créée; FINANCE ne peut pas sur sa propre facture
  const facPrixAdmin = saisirFacture(recAdmin.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'FAC-EXC-ADM',
    dateFacture: futureDate(0),
    lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 15, prixUnitaireHt: 11500 }],
    utilisateurId: 'u-admin',
  });
  assert.equal(facPrixAdmin.facture.statut, 'BLOQUEE');
  const resExcAdmin = resoudreEcartFacture(facPrixAdmin.state, {
    factureId: facPrixAdmin.facture.id,
    option: 'c',
    motif: 'Tarif urgent validé par Admin',
    utilisateurId: 'u-admin',
    approbateurExceptionId: 'u-admin',
  });
  assert.equal(resExcAdmin.facture.statut, 'VALIDEE');

  // A6 & B14 : ADMIN retire la DA SOUMISE d'un autre utilisateur avec motif et log RETRAIT_DA
  const daDem = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Test retrait Admin',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 10, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const daDemSub = soumettreDemandeAchat(daDem.state, {
    daId: daDem.da.id,
    utilisateurId: 'u-dem1',
    version: daDem.da.version,
  });
  assert.throws(() =>
    retirerDemandeAchat(daDemSub.state, {
      daId: daDemSub.da.id,
      utilisateurId: 'u-achat1',
      version: daDemSub.da.version,
    })
  );
  assert.throws(() =>
    retirerDemandeAchat(daDemSub.state, {
      daId: daDemSub.da.id,
      utilisateurId: 'u-admin',
      version: daDemSub.da.version,
    })
  );
  const retAdmin = retirerDemandeAchat(daDemSub.state, {
    daId: daDemSub.da.id,
    utilisateurId: 'u-admin',
    version: daDemSub.da.version,
    motif: 'Correction demandée par le service',
  });
  assert.equal(retAdmin.da.statut, 'BROUILLON');
  assert.equal(retAdmin.state.journalAudit[0].action, 'RETRAIT_DA');
});

test('T-28 : Rectifications Section B & E (DA, Pro-forma/BC, Avenant BC-05, Réception/Quarantaine, Facture/Avoir, Inventaire, Délégation)', () => {
  const base = createSeedState();

  // B6 (DA-02) : Date souhaitée passée refusée
  assert.throws(() =>
    creerDemandeAchat(base, {
      type: 'DEPARTEMENT',
      departementId: 'DEP-1',
      demandeurId: 'u-dem1',
      dateSouhaitee: pastDate(2),
      justification: 'Date passée',
      lignes: [{ sku: 'ART-002', quantiteDemandee: 10, quantiteServieStock: 0, prixEstimeHt: 10000 }],
    })
  );

  // B5 (DA-11) : Annulation DA refusée pour non-auteur sans ACHAT/ADMIN
  const daB5 = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Test annulation B5',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 15, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  assert.throws(() =>
    annulerDemandeAchat(daB5.state, {
      daId: daB5.da.id,
      utilisateurId: 'u-finance',
      motif: 'Non autorisé',
    })
  );
  // B1 (BC-08) : Pro-forma lié à une DA BROUILLON refusé
  assert.throws(() =>
    creerProforma(daB5.state, {
      fournisseurId: 'FRN-A',
      dateValidite: futureDate(30),
      delaiLivraisonJours: 5,
      lignes: [{ sku: 'ART-002', quantite: 15, prixUnitaireHt: 10000 }],
      daIds: [daB5.da.id],
      utilisateurId: 'u-achat1',
    })
  );

  // Approuver la DA puis tester B3 (BC-06/BC-10), B2 (BC-09), E2 (BC-13), BC-05
  const daSub = soumettreDemandeAchat(daB5.state, { daId: daB5.da.id, utilisateurId: 'u-dem1', version: daB5.da.version });
  const daApp = deciderDemandeAchat(daSub.state, { daId: daSub.da.id, utilisateurId: 'u-achat1', decision: 'APPROUVEE', version: daSub.da.version });
  const daLigneId = daApp.da.lignes[0].id;
  assert.equal(getQuantiteDisponiblePourProformaDaLigne(daApp.state, daApp.da.id, daLigneId), 15);

  // B3 : Quantité excessive sur pro-forma (> 15) refusée
  assert.throws(() =>
    creerProforma(daApp.state, {
      fournisseurId: 'FRN-A',
      dateValidite: futureDate(30),
      delaiLivraisonJours: 5,
      lignes: [{ sku: 'ART-002', quantite: 20, prixUnitaireHt: 10000, daLigneId }],
      daIds: [daApp.da.id],
      utilisateurId: 'u-achat1',
    })
  );

  const pf1 = creerProforma(daApp.state, {
    fournisseurId: 'FRN-A',
    dateValidite: futureDate(30),
    delaiLivraisonJours: 5,
    lignes: [{ sku: 'ART-002', quantite: 10, prixUnitaireHt: 10000, daLigneId }],
    daIds: [daApp.da.id],
    utilisateurId: 'u-achat1',
  });
  const sel1 = selectionnerProforma(pf1.state, {
    proformaRetenuId: pf1.proforma.id,
    proformasComparesIds: [pf1.proforma.id],
    justification: 'Fournisseur A retenu',
    utilisateurId: 'u-achat1',
  });
  const bc1 = creerBonCommandeDepuisProforma(sel1.state, { proformaId: pf1.proforma.id, utilisateurId: 'u-achat1' });

  // B2 (BC-09) : Deuxième BC actif depuis le même pro-forma refusé
  assert.throws(() =>
    creerBonCommandeDepuisProforma(bc1.state, { proformaId: pf1.proforma.id, utilisateurId: 'u-achat1' })
  );

  // E2 (BC-13) : Annulation d'un BC BROUILLON restaure le PF en RECU
  const bcAnnBrouillon = annulerReliquatOuBc(bc1.state, {
    bcId: bc1.bc.id,
    utilisateurId: 'u-achat1',
    motif: 'Annulation brouillon test',
  });
  assert.equal(bcAnnBrouillon.bc.statut, 'ANNULE');
  assert.equal(bcAnnBrouillon.state.proformas.find((p) => p.id === pf1.proforma.id)!.statut, 'RECU');

  // Re-sélectionner et approuver BC pour tester BC-05, B4, REC-06, B11, B12, B13, B9, B10
  const sel2 = selectionnerProforma(bcAnnBrouillon.state, {
    proformaRetenuId: pf1.proforma.id,
    proformasComparesIds: [pf1.proforma.id],
    justification: 'Re-sélection après annulation brouillon',
    utilisateurId: 'u-achat1',
  });
  const bcC = creerBonCommandeDepuisProforma(sel2.state, { proformaId: pf1.proforma.id, utilisateurId: 'u-achat1' });
  const bcS = soumettreBonCommande(bcC.state, { bcId: bcC.bc.id, utilisateurId: 'u-achat1', version: bcC.bc.version });
  const bcA = deciderBonCommande(bcS.state, { bcId: bcS.bc.id, utilisateurId: 'u-achat2', decision: 'APPROUVE', version: bcS.bc.version });
  const bcLigneId = bcA.bc.lignes[0].id;

  // BC-05 : Avenant à la hausse déclenche SOUMIS, rejet restaure l'état antérieur
  const avHausse = creerAvenantBonCommande(bcA.state, {
    bcId: bcA.bc.id,
    lignes: [{ bcLigneId, quantiteCommandee: 12, prixUnitaireHt: 10500 }],
    motif: 'Ajustement volume +2',
    utilisateurId: 'u-achat1',
    version: bcA.bc.version,
  });
  assert.equal(avHausse.revalidationRequise, true);
  assert.equal(avHausse.bc.statut, 'SOUMIS');
  const avRejet = deciderBonCommande(avHausse.state, {
    bcId: avHausse.bc.id,
    utilisateurId: 'u-achat2',
    decision: 'REJETE',
    motif: 'Hausse non justifiée',
    version: avHausse.bc.version,
  });
  assert.equal(avRejet.bc.statut, 'APPROUVE');
  assert.equal(avRejet.bc.lignes[0].quantiteCommandee, 10);

  // Réception avec 4 acceptées, 5 quarantaine, 1 refusée reprise à la livraison (REC-06)
  const rec = validerReception(avRejet.state, {
    bcId: bcA.bc.id,
    numeroBlFournisseur: 'BL-UNIQ-01',
    dateLivraison: futureDate(0),
    receptionnaireId: 'u-mag1',
    reprisALaLivraison: true,
    lignes: [
      {
        bcLigneId,
        quantiteRecueSaisie: 10,
        quantiteAccepteeSaisie: 4,
        quantiteNonConformeSaisie: 5,
        quantiteRefuseeSaisie: 1,
        motifNonConformite: 'Lot mixte',
      },
    ],
  });
  assert.equal(rec.retoursCrees[0].statut, 'SOLDE');
  assert.equal(rec.retoursCrees[0].reprisALaLivraison, true);

  // B4 (REC-03/REC-10) : Même numéro BL sur même fournisseur refusé
  assert.throws(() =>
    validerReception(rec.state, {
      bcId: bcA.bc.id,
      numeroBlFournisseur: 'bl-uniq-01',
      dateLivraison: futureDate(0),
      receptionnaireId: 'u-mag1',
      lignes: [{ bcLigneId, quantiteRecueSaisie: 1, quantiteAccepteeSaisie: 1, quantiteNonConformeSaisie: 0, quantiteRefuseeSaisie: 0 }],
    })
  );

  // B11 & B12 (REC-04) : Décision partielle/mixte sur quarantaine (libérer 2, retourner 2, laisser 1 en attente)
  const qId = rec.quarantainesCreees[0].id;
  const facAtt = saisirFacture(rec.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'FAC-Q-01',
    dateFacture: futureDate(0),
    lignes: [{ bcId: bcA.bc.id, bcLigneId, quantiteFacturee: 6, prixUnitaireHt: 10000 }],
    utilisateurId: 'u-compta',
  });
  assert.equal(facAtt.facture.statut, 'BLOQUEE'); // 6 facturées vs 4 acceptées

  const qMix = deciderQuarantaine(facAtt.state, {
    quarantaineId: qId,
    repartition: { liberer: 2, retourner: 2, rebut: 0 },
    motif: 'Tri qualité 2 OK / 2 retour',
    utilisateurId: 'u-qc',
  });
  assert.equal(qMix.quarantaine.quantite, 1); // reste 1 EN_ATTENTE
  assert.equal(qMix.quarantaine.statut, 'EN_ATTENTE');
  assert.equal(qMix.state.demandesAchat.find((d) => d.id === daApp.da.id)!.lignes[0].quantiteRecueAcceptee, 6);
  // Facture de 6 automatiquement débloquée lors de la libération des 2 unités !
  assert.equal(qMix.state.factures.find((f) => f.id === facAtt.facture.id)!.statut, 'VALIDEE');

  // B13 (REC-14) : Contre-passation bloquée car une quarantaine issue de la réception a déjà été traitée
  assert.throws(() =>
    contrepasserReception(qMix.state, {
      receptionId: rec.reception.id,
      utilisateurId: 'u-admin',
      motif: 'Test blocage contre-passation',
    })
  );

  // Contre-passation sur réception non traitée -> annule quarantaine/retour et libère le N° BL pour resaisie
  const recCpOk = validerReception(avRejet.state, {
    bcId: bcA.bc.id,
    numeroBlFournisseur: 'BL-REUSE-01',
    dateLivraison: futureDate(0),
    receptionnaireId: 'u-mag1',
    lignes: [
      {
        bcLigneId,
        quantiteRecueSaisie: 10,
        quantiteAccepteeSaisie: 5,
        quantiteNonConformeSaisie: 3,
        quantiteRefuseeSaisie: 2,
        motifNonConformite: 'Erreur comptage',
      },
    ],
  });
  const cpOk = contrepasserReception(recCpOk.state, {
    receptionId: recCpOk.reception.id,
    utilisateurId: 'u-admin',
    motif: 'Annulation BL erroné',
  });
  assert.equal(cpOk.reception.statut, 'ANNULEE');
  assert.equal(cpOk.state.quarantaines.find((q) => q.id === recCpOk.quarantainesCreees[0].id)!.statut, 'ANNULEE');
  assert.equal(cpOk.state.retoursFournisseur.find((rf) => rf.id === recCpOk.retoursCrees[0].id)!.statut, 'ANNULE');
  const recReused = validerReception(cpOk.state, {
    bcId: bcA.bc.id,
    numeroBlFournisseur: 'BL-REUSE-01',
    dateLivraison: futureDate(0),
    receptionnaireId: 'u-mag1',
    lignes: [{ bcLigneId, quantiteRecueSaisie: 5, quantiteAccepteeSaisie: 5, quantiteNonConformeSaisie: 0, quantiteRefuseeSaisie: 0 }],
  });
  assert.equal(recReused.reception.statut, 'VALIDEE');
});

test('T-29 : Contre-passation B13 complète, B7, B9, B10, E1 et E3', () => {
  const base = createSeedState();
  // Préparer DA complète de 10 -> BC 10 -> Réception 10 -> DA passe à CLOTUREE -> Contre-passation -> DA repasse EN_TRAITEMENT
  const daC = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-1',
    demandeurId: 'u-dem1',
    dateSouhaitee: futureDate(10),
    justification: 'Test contre-passation DA',
    lignes: [{ sku: 'ART-002', quantiteDemandee: 10, quantiteServieStock: 0, prixEstimeHt: 10000 }],
  });
  const daS = soumettreDemandeAchat(daC.state, { daId: daC.da.id, utilisateurId: 'u-dem1', version: daC.da.version });
  const daA = deciderDemandeAchat(daS.state, { daId: daS.da.id, utilisateurId: 'u-achat1', decision: 'APPROUVEE', version: daS.da.version });
  const pf = creerProforma(daA.state, {
    fournisseurId: 'FRN-A',
    dateValidite: futureDate(30),
    delaiLivraisonJours: 4,
    lignes: [{ sku: 'ART-002', quantite: 10, prixUnitaireHt: 10000, daLigneId: daA.da.lignes[0].id }],
    daIds: [daA.da.id],
    utilisateurId: 'u-achat1',
  });
  const sel = selectionnerProforma(pf.state, {
    proformaRetenuId: pf.proforma.id,
    proformasComparesIds: [pf.proforma.id],
    justification: 'Unique offre test',
    utilisateurId: 'u-achat1',
  });
  const bcC = creerBonCommandeDepuisProforma(sel.state, { proformaId: pf.proforma.id, utilisateurId: 'u-achat1' });
  const bcS = soumettreBonCommande(bcC.state, { bcId: bcC.bc.id, utilisateurId: 'u-achat1', version: bcC.bc.version });
  const bcA = deciderBonCommande(bcS.state, { bcId: bcS.bc.id, utilisateurId: 'u-achat2', decision: 'APPROUVE', version: bcS.bc.version });
  const rec = validerReception(bcA.state, {
    bcId: bcA.bc.id,
    numeroBlFournisseur: 'BL-FULL-10',
    dateLivraison: futureDate(0),
    receptionnaireId: 'u-mag1',
    lignes: [
      {
        bcLigneId: bcA.bc.lignes[0].id,
        quantiteRecueSaisie: 10,
        quantiteAccepteeSaisie: 10,
        quantiteNonConformeSaisie: 0,
        quantiteRefuseeSaisie: 0,
      },
    ],
  });
  assert.equal(rec.state.demandesAchat.find((d) => d.id === daA.da.id)!.statut, 'CLOTUREE');
  const cp = contrepasserReception(rec.state, {
    receptionId: rec.reception.id,
    utilisateurId: 'u-admin',
    motif: 'Erreur de saisie BL',
  });
  assert.equal(cp.reception.statut, 'ANNULEE');
  assert.equal(cp.state.demandesAchat.find((d) => d.id === daA.da.id)!.statut, 'EN_TRAITEMENT');
  assert.equal(cp.state.demandesAchat.find((d) => d.id === daA.da.id)!.lignes[0].quantiteRecueAcceptee, 0);

  // B9 (MAT-08) : Saisie facture sur fournisseur différent du BC refusée
  assert.throws(() =>
    saisirFacture(rec.state, {
      fournisseurId: 'FRN-B',
      numeroFournisseur: 'FAC-MISMATCH',
      dateFacture: futureDate(0),
      lignes: [{ bcId: bcA.bc.id, bcLigneId: bcA.bc.lignes[0].id, quantiteFacturee: 10, prixUnitaireHt: 10000 }],
      utilisateurId: 'u-compta',
    })
  );

  // B10 (PAY-11) : Avoir sans numéro, <= 0 ou supérieur au TTC refusé
  const facOk = saisirFacture(rec.state, {
    fournisseurId: 'FRN-A',
    numeroFournisseur: 'FAC-AV-TEST',
    dateFacture: futureDate(0),
    lignes: [{ bcId: bcA.bc.id, bcLigneId: bcA.bc.lignes[0].id, quantiteFacturee: 10, prixUnitaireHt: 10000 }],
    utilisateurId: 'u-compta',
  });
  assert.throws(() =>
    enregistrerAvoir(facOk.state, { factureId: facOk.facture.id, numeroFournisseur: ' ', montantHt: 1000, utilisateurId: 'u-compta' })
  );
  assert.throws(() =>
    enregistrerAvoir(facOk.state, { factureId: facOk.facture.id, numeroFournisseur: 'AV-NEG', montantHt: -500, utilisateurId: 'u-compta' })
  );
  assert.throws(() =>
    enregistrerAvoir(facOk.state, { factureId: facOk.facture.id, numeroFournisseur: 'AV-TOP', montantHt: 120000, utilisateurId: 'u-compta' })
  );

  // B7 (STK-03/STK-10) : Distribution directe avec qté > dispo ou <= 0 refusée
  assert.throws(() =>
    creerDistributionDirecte(base, {
      departementId: 'DEP-1',
      demandeurId: 'u-dem1',
      destinataireNom: 'Jean',
      lignes: [{ sku: 'ART-001', quantite: 999 }],
    })
  );
  assert.throws(() =>
    creerDistributionDirecte(base, {
      departementId: 'DEP-1',
      demandeurId: 'u-dem1',
      destinataireNom: 'Jean',
      lignes: [{ sku: 'ART-001', quantite: 0 }],
    })
  );

  // E1 (STK-12) : Comptage négatif refusé
  const inv = ouvrirInventaire(base, { type: 'PARTIEL', perimetre: 'ART-001', skus: ['ART-001'], utilisateurId: 'u-mag1' });
  assert.throws(() =>
    saisirComptageInventaire(inv.state, {
      inventaireId: inv.inventaire.id,
      compteurId: 'u-mag1',
      saisies: [{ sku: 'ART-001', quantiteComptee: -5 }],
    })
  );

  // E3 (REF-11) : Délégation avec dateFin < dateDebut refusée
  assert.throws(() =>
    creerDelegation(base, {
      delegantId: 'u-chef1',
      delegataireId: 'u-achat1',
      role: 'CHEF_SERVICE',
      dateDebut: futureDate(10),
      dateFin: futureDate(2),
      auteurId: 'u-admin',
    })
  );
});

test('T-30 : Cloisonnement des produits par département et accès global exclusif au département Achats/Admin', () => {
  const base = createSeedState();

  const skusDep1 = getArticlesAutorises(base, 'u-dem1', 'DEP-1').map((a) => a.sku);
  const skusDep2 = getArticlesAutorises(base, 'u-dem2', 'DEP-2').map((a) => a.sku);
  const skusDep3 = getArticlesAutorises(base, 'u-dem3', 'DEP-3').map((a) => a.sku);
  const skusDep4 = getArticlesAutorises(base, 'u-dem4', 'DEP-4').map((a) => a.sku);
  const skusAchat = getArticlesAutorises(base, 'u-achat1').map((a) => a.sku);
  const skusAdmin = getArticlesAutorises(base, 'u-admin').map((a) => a.sku);

  assert.deepEqual(skusDep1, ['ART-001', 'ART-002', 'ART-004', 'ART-005']);
  assert.deepEqual(skusDep2, ['ART-003', 'ART-006', 'ART-007', 'ART-008']);
  assert.deepEqual(skusDep3, ['ART-009', 'ART-010', 'ART-011', 'ART-012']);
  assert.deepEqual(skusDep4, ['ART-013', 'ART-014', 'ART-015']);
  assert.equal(skusAchat.length, base.articles.length);
  assert.equal(skusAdmin.length, base.articles.length);
  assert.ok(skusAchat.includes('ART-016') && skusAchat.includes('ART-017'));

  // DEP-1 ne peut pas demander un produit de DEP-2 (ART-003) ni un produit réservé Achats (ART-016)
  assert.throws(() =>
    creerDemandeAchat(base, {
      type: 'DEPARTEMENT',
      departementId: 'DEP-1',
      demandeurId: 'u-dem1',
      dateSouhaitee: futureDate(10),
      justification: 'Essai hors catalogue département',
      lignes: [{ sku: 'ART-003', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 220000 }],
    })
  );
  assert.throws(() =>
    creerDemandeAchat(base, {
      type: 'DEPARTEMENT',
      departementId: 'DEP-1',
      demandeurId: 'u-dem1',
      dateSouhaitee: futureDate(10),
      justification: 'Essai article réservé Achats',
      lignes: [{ sku: 'ART-016', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 1450000 }],
    })
  );
  // DEP-1 ne peut pas contourner en imputant un autre département
  assert.throws(() =>
    creerDemandeAchat(base, {
      type: 'DEPARTEMENT',
      departementId: 'DEP-2',
      demandeurId: 'u-dem1',
      dateSouhaitee: futureDate(10),
      justification: 'Contournement département',
      lignes: [{ sku: 'ART-003', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 220000 }],
    })
  );

  // Distribution directe soumise à la même règle
  assert.throws(() =>
    creerDistributionDirecte(base, {
      departementId: 'DEP-2',
      demandeurId: 'u-dem2',
      destinataireNom: 'Logistique',
      lignes: [{ sku: 'ART-009', quantite: 1 }],
    })
  );

  // Chaque département peut demander son propre produit
  const okDep3 = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-3',
    demandeurId: 'u-dem3',
    dateSouhaitee: futureDate(10),
    justification: 'Claviers IT',
    lignes: [{ sku: 'ART-009', quantiteDemandee: 4, quantiteServieStock: 0, prixEstimeHt: 65000 }],
  });
  assert.equal(okDep3.da.lignes[0].sku, 'ART-009');

  // Seul le département Achats (u-achat1) peut tout demander (y compris produits de tous départements + exclusifs Achats)
  const okAchat = creerDemandeAchat(base, {
    type: 'DEPARTEMENT',
    departementId: 'DEP-ACHAT',
    demandeurId: 'u-achat1',
    dateSouhaitee: futureDate(10),
    justification: 'Commande transverse Achats tous produits',
    lignes: [
      { sku: 'ART-001', quantiteDemandee: 2, quantiteServieStock: 0, prixEstimeHt: 18000 },
      { sku: 'ART-003', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 220000 },
      { sku: 'ART-012', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 350000 },
      { sku: 'ART-014', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 85000 },
      { sku: 'ART-016', quantiteDemandee: 1, quantiteServieStock: 0, prixEstimeHt: 1450000 },
    ],
  });
  assert.equal(okAchat.da.lignes.length, 5);
});



