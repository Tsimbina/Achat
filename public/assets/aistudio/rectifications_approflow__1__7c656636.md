# Rectifications ApproFlow (code non modifié)

Source analysée : `Achat-main.zip`. La version en ligne peut être différente.
**Vérifié** : reproduit en exécutant la logique métier. **Lu** : constaté à la lecture du code, à confirmer à l’écran.

## A. Droits du super admin

Règle demandée : le super admin peut tout faire. Le rôle `ADMIN` est aujourd’hui bloqué ici (fichier `src/domain/engine.ts`).

| N° | Blocage | Fonction | Preuve | Rectification proposée |
|---|---|---|---|---|
| A1 | Ne peut pas décider d’une quarantaine qu’il a créée | `deciderQuarantaine` | Vérifié | Exempter `ADMIN` |
| A2 | Ne peut pas approuver un rebut qu’il a demandé | `approuverRebutQuarantaine` | Lu | Exempter `ADMIN` |
| A3 | Ne peut pas valider un paiement qu’il a préparé | `validerPaiement` | Lu | Exempter `ADMIN` |
| A4 | Ne peut pas approuver son comptage d’inventaire | `approuverEtCloturerInventaire` | Lu | Exempter `ADMIN` |
| A5 | Ne peut pas approuver l’exception d’une facture qu’il a saisie | `resoudreEcartFacture` | Lu | Exempter `ADMIN` |
| A6 | Ne peut pas retirer la DA d’un autre | `retirerDemandeAchat` | Lu | Autoriser `ADMIN` |
| A7 | Ne peut pas valider deux étapes du même document | `verifierApprobateurEtape` | Lu | Exempter `ADMIN` |

Ces blocages sont des règles de séparation des tâches voulues dans le code. Si vous les levez pour le super admin, exigez un motif et gardez la trace dans l’audit. Des tests existants devront peut-être être adaptés.

## B. Erreurs métier

| N° | P | Erreur | Tests | Preuve | Rectification proposée |
|---|---|---|---|---|---|
| B1 | P1 | Un pro-forma peut viser une DA annulée (la liste affiche toutes les DA) | BC-02, BC-08 | Vérifié | Limiter aux DA approuvées ou en traitement |
| B2 | P1 | Plusieurs BC depuis le même pro-forma | BC-09 | Vérifié | Refuser si un BC actif existe |
| B3 | P1 | Quantité du pro-forma non plafonnée par la DA | BC-06, BC-10 | Vérifié | Contrôler le cumul par ligne de DA |
| B4 | P1 | Même numéro de BL accepté deux fois | REC-03, REC-10 | Vérifié | BL unique par fournisseur |
| B5 | P1 | `annulerDemandeAchat` ne contrôle aucun rôle (un comptable passe par la logique) | DA-11 | Vérifié | Contrôler auteur, Achat ou Admin |
| B6 | P2 | Date souhaitée passée acceptée | DA-02 | Vérifié | Refuser une date antérieure à aujourd’hui |
| B7 | P2 | Distribution supérieure au stock acceptée à la saisie | STK-03, STK-10 | Vérifié | Contrôler dès la création |
| B8 | P2 | Motif d’annulation de DA rempli automatiquement | DA-12 | Lu | Rendre la saisie obligatoire |
| B9 | P1 | Facture : fournisseur du BC non contrôlé | MAT-08 | Lu | Exiger le même fournisseur |
| B10 | P1 | Avoir sans contrôle du montant | PAY-11 | Lu | Montant positif et plafonné |
| B11 | P2 | Libération de quarantaine : quantité reçue de la DA non mise à jour | REC-04 | Lu | Mettre à jour la DA et recontrôler les factures |
| B12 | P2 | Quarantaine traitée en bloc, sans décision partielle | REC-04 | Lu | Permettre de répartir libéré, retour, rebut |
| B13 | P2 | Contre-passation : DA, quarantaines et retours non annulés | REC-14 | Lu | Annuler tous les effets de la réception |
| B14 | P2 | Retrait d’une DA non tracé dans l’audit | DA-13 | Lu | Ajouter une entrée d’audit |

**Votre constat REC-06 :** le code crée un retour « à expédier » pour toute quantité refusée. C’est voulu. S’il arrive que le livreur reparte avec la marchandise, prévoyez une option « repris à la livraison ».

## C. Statuts « ok » à retester

| Test | Pourquoi |
|---|---|
| BC-05 | Aucune fonction d’avenant trouvée (le champ `avenants` reste vide) |
| STK-02 | Aucun transfert entre dépôts trouvé : test retiré |
| STK-08 | Aucun rejet d’inventaire trouvé : test retiré |
| REC-03 | Le double enregistrement d’un même BL passe (B4) |
| SEC-02 | Les rôles Achat et Admin peuvent approuver leur propre DA |
| SEC-07 | Données enregistrées dans le navigateur (`localStorage`) : la concurrence entre deux postes n’est pas démontrée |

## D. Fonctionnalités du cours non trouvées

Ventes (devis à encaissement), transferts, dépôts multiples, avenant de BC, retour fournisseur d’unités déjà acceptées. Les tests VEN, PAY-02 et PAY-08 ont été retirés du cahier. Elles restent des **écarts par rapport au cours**.

Le rapprochement à trois pièces **existe** (module Factures & Paiements, saisie avec le compte Comptable ou Admin) : il a été réactivé dans le cahier.

## E. Erreurs supplémentaires trouvées pendant les tests

| N° | P | Erreur | Test | Rectification proposée |
|---|---|---|---|---|
| E1 | P2 | Comptage d’inventaire négatif accepté | STK-12 | Refuser les valeurs négatives |
| E2 | P3 | Un BC en brouillon ne peut pas être annulé | BC-13 | Autoriser l’annulation avec motif |
| E3 | P2 | Dates de délégation non contrôlées | REF-11 | Exiger fin ≥ début |
