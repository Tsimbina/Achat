# Cahier de tests : ApproFlow (achats, ventes, stocks)

| Information | À compléter |
|---|---|
| Application | approflow-gestion-des-achats.ai.studio |
| Version testée | 1|
| Testeur(s) | 1|
| Début de la campagne | 12/10/2026|
| Fin de la campagne | |

**Méthode (constats ajoutés) :** [Code] = scénario exécuté sur la logique métier ; [Lecture] = vérifié en lisant le code. Les écrans n’ont pas été manipulés. Les lignes sans mention sont les vôtres.
**Statut :** OK, KO, Partiel, Absent (fonctionnalité introuvable) ou Bloqué.
**Priorité :** P1 critique, P2 importante, P3 secondaire.
**\*** : scénario ajouté en complément du cours, à confirmer selon vos règles de gestion.

## Jeu de données

- Article `ART-001`, unité de base : pièce, 1 carton = 12 pièces, stock initial : 0.
- Fournisseur A : 10 000 Ar, délai court. Fournisseur B : 9 500 Ar, délai plus long.
- Un client actif, deux dépôts (D1, D2) et un emplacement de quarantaine.
- Comptes : Demandeur, Acheteur, Finance, Approbateur, Magasinier, Vendeur, Administrateur.


## 0. Référentiels (onglet Administration, compte Administrateur)

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| REF-01 | P2 | Créer un article (SKU, libellé, famille, unité, seuils) | Article créé, stock à 0 | [Lecture] Article créé avec stock à 0 | OK | 2026/12/10 |
| REF-02 | P1 | Réutiliser un SKU existant | Refus | [Lecture] SKU existant refusé | OK | 2026/12/10 |
| REF-03 | P2 | SKU ou libellé vide | Refus | [Lecture] SKU et libellé obligatoires | OK | 2026/12/10 |
| REF-04 | P2 | Créer un fournisseur | Fournisseur actif | [Lecture] Fournisseur créé au statut actif | OK | 2026/12/10 |
| REF-05 | P2 | Pro-forma avec un fournisseur bloqué ou inactif | Refus | [Code] Refusé : Fournisseur introuvable ou non actif (RG-REF-02). | OK | 2026/12/10 |
| REF-07 | P2 | Saisir en cartons sur un article ayant déjà une conversion | Quantité convertie en unité de base | [Code] 5 cartons = +60 unités (ART-002) | OK | 2026/12/10 |
| REF-09 | P2 | Modifier seuils et pondérations (total différent de 100) | Refus si total ≠ 100, sinon historisé | [Lecture] Total des pondérations contrôlé, paramètres historisés | OK | 2026/12/10 |
| REF-11 | P2 | Créer une délégation avec date de fin avant la date de début | Refus | [Lecture] Aucun contrôle des dates de délégation | KO | 2026/12/10 |

## 1. Demande d’achat et consultation

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| DA-01 | P1 | Saisir besoin, quantité 100, date, centre de coût, justification | DA créée avec numéro unique | ca marche |ok |2026/12/10 |
| DA-02 | P2 | Quantité nulle, négative ou date passée \* | Refus |la date souhaitee peut retrograder |Partiel | 2026/12/10|
| DA-03 | P1 | Soumettre la DA | Statut « soumise », horodatage | | ok| //|
| DA-04 | P2 | Saisir deux pro-forma et comparer | Prix, délais, qualité, conditions visibles | | ok| |
| DA-05 | P2 | Choisir l’offre la plus chère \* | Justification conservée | | ok| |
| DA-06 | P1 | Engager avec un budget suffisant | Finance confirme, suite autorisée | [Code] Budget suffisant : APPROUVEE, aucune étape Finance (contrôle automatique) | OK | 2026/12/10 |
| DA-07 | P1 | Engager avec un budget insuffisant | Blocage ou exception selon politique | [Code] Étapes : STANDARD puis DEPASSEMENT_BUDGET (Finance/Admin) | OK | 2026/12/10 |
| DA-08 | P1 | Approuver la DA | Statut « approuvée », historique | | ok| |
| DA-09 | P1 | Rejeter la DA avec un motif | Motif et historique conservés | | ok| |
| DA-10 | P1 | Modifier une DA approuvée \* | Refus ou nouvelle validation | |ok | |
| DA-11 | P1 | Annuler une DA avec un compte non concerné | Refus | [Code] Accepté sans blocage | KO | 2026/12/10 |
| DA-12 | P2 | Annuler une DA sans saisir de motif | Refus | [Lecture] motif par défaut « Annulation demandée par utilisateur » | KO | 2026/12/10 |
| DA-13 | P2 | Retirer sa DA soumise avant décision | Retour en brouillon, action tracée | [Code] Retour en brouillon ; [Lecture] aucune trace d’audit | Partiel | 2026/12/10 |
| DA-14 | P1 | Dépasser le budget puis approuver les deux étapes | Motif exigé, super admin autorisé | [Code] Motif exigé : oui ; admin sur les deux étapes : Séparation des tâches (RG-APP-03) : une même personne ne peut pas valider deux étapes du même document. | KO | 2026/12/10 |

## 3. Bon de commande fournisseur

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| BC-01 | P1 | Transformer une DA approuvée en BC | Lignes reprises, origine conservée | | ok| |
| BC-02 | P1 | Créer un BC depuis une DA rejetée ou non approuvée | Refus |une da annulée peut redevenir un proforma,un proforma peut generer plusieurs bc |ko | |
| BC-03 | P2 | Vérifier le contenu | Fournisseur, prix, délai, taxes, quantités, conditions | |ok | |
| BC-04 | P1 | Approuver un BC de 100 | Stock physique inchangé | |ok | |
| BC-05 | P1 | Modifier un BC approuvé | Avenant/version, revalidation si nécessaire |  [Lecture] à revoir : aucune fonction d’avenant |ok | |
| BC-06 | P1 | Commander deux fois la même ligne de DA \* | Pas de dépassement de la quantité approuvée | on peut creer plusieurs proforma meme si le da est en traitement | ko| |
| BC-07 | P3 | Annuler un BC non réceptionné \* | Annulation motivée et tracée | | ok| |
| BC-08 | P1 | Créer un pro-forma sur une DA annulée, rejetée ou brouillon | Refus | [Code] Accepté sans blocage | KO | 2026/12/10 |
| BC-09 | P1 | Créer deux BC depuis le même pro-forma | Second BC refusé | [Code] Accepté sans blocage | KO | 2026/12/10 |
| BC-10 | P1 | Pro-forma avec une quantité supérieure à la DA | Refus | [Code] Accepté sans blocage | KO | 2026/12/10 |
| BC-11 | P2 | Retenir un pro-forma expiré | Refus | [Code] Refusé : Le pro-forma PF-2026-00004 est expiré (RG-PF-04). | OK | 2026/12/10 |
| BC-12 | P2 | Rejeter un BC | Motif exigé, pro-forma de nouveau « reçu » | [Code] Motif exigé ; pro-forma RECU | OK | 2026/12/10 |
| BC-13 | P3 | Annuler un BC en brouillon ou soumis | Annulation possible et tracée | [Code] Annulation impossible au statut BROUILLON. | KO | 2026/12/10 |

## 4. Réception et contrôle qualité

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| REC-01 | P1 | Sur BC 100, recevoir 60 : 55 acceptées, 5 refusées | Stock disponible +55, reliquat 45 | |ok | |
| REC-02 | P2 | Comparer BC, BL et quantité reçue | Écarts visibles | | ok| |
| REC-03 | P1 | Valider deux fois la même réception (double clic, retour, deux onglets) | Stock augmenté une seule fois |  [Code] à revoir : même BL accepté deux fois |ok | |
| REC-04 | P1 | Mettre des unités en quarantaine | Séparées, non utilisables | l admin ne peut pas liberer les quarantaines,la gestion des quarantaines est encore mal traité  | Partiel | |
| REC-05 | P1 | Recevoir les 45 restantes | Cumul accepté 100, BC soldé | | ok| |
| REC-06 | P1 | Accepter plus que le reliquat | Refus ou tolérance autorisée |si le frs expede 30 pour relicat de 20 et on accepte que 25 dont 5 surplus et 5 refuse ,le systeme essaie toujours d expedier les 5 commme retours| Partiel| |
| REC-07 | P2 | Clôturer un BC avec reliquat | Clôture motivée, plus de réception | | ok| |
| REC-08 | P1 | Réceptionner sans BC approuvé \* | Refus | |ok | |
| REC-09 | P2 | Consulter l’origine d’une ligne reçue | Lien vers la ligne de BC | | ko| |
| REC-10 | P1 | Saisir deux réceptions avec le même numéro de BL | Seconde refusée | [Code] Accepté sans blocage | KO | 2026/12/10 |
| REC-11 | P1 | Reçu différent de accepté + non conforme + refusé | Refus | [Code] Refusé : Somme inexacte pour ART-002 (RG-REC-03) : reçue (10) ≠ acceptée (5) + non conforme (1) + refusée (1). | OK | 2026/12/10 |
| REC-12 | P1 | Le super admin libère une quarantaine qu’il a créée | Autorisé et tracé | [Code] Séparation des tâches (5.1) : le créateur de la quarantaine ne peut pas en décider. | KO | 2026/12/10 |
| REC-13 | P2 | Demander puis approuver un rebut en quarantaine | Stock quarantaine diminué | [Code] Statut REBUTEE, quarantaine = 0 | OK | 2026/12/10 |
| REC-14 | P2 | Contre-passer une réception (admin) | Stock, BC et DA remis à jour | [Code] Stock 80 (initial 80), BC APPROUVE, quantité reçue sur DA : 10 | Partiel | 2026/12/10 |
| REC-15 | P2 | Expédier un retour fournisseur | Statut « soldé » ou « avoir attendu » | [Code] Retour SOLDE | OK | 2026/12/10 |

## 5. Rapprochement à trois pièces

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| MAT-01 | P1 | BC, réception et facture concordants (55) | Facture validable | [Code] Statut VALIDEE | OK | 2026/12/10 |
| MAT-02 | P1 | 55 acceptées, 60 facturées | 5 excédentaires bloquées | [Code] Statut BLOQUEE, écart 5 | OK | 2026/12/10 |
| MAT-03 | P1 | Prix facturé hors tolérance | Facture bloquée | [Code] Statut BLOQUEE, écart prix 9.09 % | OK | 2026/12/10 |
| MAT-04 | P2 | Écart dans la tolérance | Acceptation selon politique | [Code] Écart +1 % : VALIDEE | OK | 2026/12/10 |
| MAT-05 | P1 | Autoriser une exception | Réservée à la Finance, motif obligatoire | [Code] Acheteur refusé, motif exigé, Finance : VALIDEE | OK | 2026/12/10 |
| MAT-06 | P1 | Saisir deux fois la même facture fournisseur | Doublon refusé | [Code] Refusé : Doublon bloquant (RG-FAC-02) : la facture F-1 existe déjà pour Fournisseur A — Tana Bureau SARL. | OK | 2026/12/10 |
| MAT-07 | P1 | Facturer à nouveau des quantités déjà facturées | Refus | [Code] Seconde facture : BLOQUEE | OK | 2026/12/10 |
| MAT-08 | P1 | Facturer sur le BC d’un autre fournisseur | Refus | [Code] Accepté sans blocage | KO | 2026/12/10 |
| MAT-09 | P2 | Facturer avant la réception | Facture « en contrôle », non payable | [Code] EN_CONTROLE, paiement refusé | OK | 2026/12/10 |

## 6. Facture, paiement et retour fournisseur

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| PAY-01 | P1 | Facturer 55 × 11 000 Ar, TVA 20 % | HT 605 000, TVA 121 000, TTC 726 000 | [Code] HT 605000, TVA 121000, TTC 726000 | OK | 2026/12/10 |
| PAY-03 | P1 | Payer 300 000 Ar sur 726 000 | Partiellement payée, solde 426 000 | [Code] PARTIELLEMENT_PAYEE, solde 426000 | OK | 2026/12/10 |
| PAY-04 | P1 | Payer le solde | Statut « soldée » | [Code] SOLDEE | OK | 2026/12/10 |
| PAY-05 | P1 | Payer plus que le solde \* | Refus ou avance tracée | [Code] Refusé : Affectation refusée (RG-PAI-02) : 800 000 Ar dépasse le solde dû (726 000 Ar) de FAC-2026-00002. | OK | 2026/12/10 |
| PAY-06 | P2 | Un paiement réparti sur deux factures | Affectations distinctes et exactes | [Code] Logique : SOLDEE, SOLDEE (écran non vérifié) | OK | 2026/12/10 |
| PAY-07 | P1 | Payer une facture bloquée ou non validée | Refus | [Code] Refusé : La facture FAC-2026-00002 n’est pas payable (statut BLOQUEE). | OK | 2026/12/10 |
| PAY-09 | P2 | Enregistrer l’avoir fournisseur | Montant dû diminué | [Code] Montant dû 660000 | OK | 2026/12/10 |
| PAY-10 | P1 | Le super admin valide un paiement qu’il a préparé | Autorisé et tracé | [Code] Séparation des tâches (RG-PAI-04) : le préparateur ne peut pas valider son propre paiement. | KO | 2026/12/10 |
| PAY-11 | P1 | Avoir négatif ou supérieur à la facture | Refus | [Code] Négatif : accepté ; supérieur à la facture : accepté | KO | 2026/12/10 |

## 8. Stocks et inventaire

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| STK-01 | P1 | Effectuer une sortie ou distribution interne | Mouvement tracé avec origine | |ok | |
| STK-03 | P1 | Sortir plus que le disponible \* | Refus | elle doit etre refusé automatqiue| Partiel| |
| STK-04 | P2 | Mettre au rebut | Stock diminué, motif conservé | |ok | |
| STK-05 | P1 | Ajuster le stock | Autorisation et motif obligatoires | |ok | |
| STK-06 | P2 | Saisir un comptage différent du théorique | Écart calculé, stock pas encore modifié | | ok| |
| STK-07 | P1 | Approuver l’inventaire | Mouvement correctif créé | | ok| |
| STK-09 | P2 | Recevoir à 10 000 puis à 9 500 Ar \* | Valorisation (CUMP) correcte | |ok | |
| STK-10 | P1 | Distribution avec une quantité supérieure au stock | Refus dès la saisie | [Code] Accepté sans blocage | KO | 2026/12/10 |
| STK-11 | P1 | Le super admin approuve son propre comptage | Autorisé et tracé | [Code] Séparation des tâches (RG-INV-04) : le compteur ne peut pas approuver son propre inventaire. | KO | 2026/12/10 |
| STK-12 | P2 | Saisir un comptage négatif | Refus | [Code] Accepté sans blocage | KO | 2026/12/10 |

Pour STK-09, avec 100 unités à chaque prix et aucune sortie, le CUMP attendu est de 9 750 Ar.

## 9. Sécurité, traçabilité et robustesse

| ID | P | Scénario | Résultat attendu | Constat | Statut | Date |
|---|---|---|---|---|---|---|
| SEC-01 | P1 | Un demandeur tente d’approuver | Refus | |ok | |
| SEC-02 | P1 | Approuver sa propre DA \* | Refus selon politique |  [Lecture] à revoir : Achat et Admin peuvent s’auto-approuver |ok | |
| SEC-03 | P1 | Consulter l’audit d’une action sensible | Utilisateur, date, heure, action | | ok| |
| SEC-04 | P1 | Remonter d’un mouvement à son document | DA, BC, réception retrouvés | |ok | |
| SEC-05 | P2 | Supprimer un document validé \* | Refus, annulation tracée seulement | | ok| |
| SEC-06 | P1 | Recharger la page ou se reconnecter \* | Données conservées | |ok | |
| SEC-07 | P1 | Deux utilisateurs valident en même temps \* | Un seul effet |  [Lecture] à revoir : stockage local au navigateur |ok | |
| SEC-08 | P3 | Utiliser sur mobile \* | Écrans lisibles et utilisables |les dropdown sont problematiques |Partiel | |

## Synthèse

| Module | Total | OK | KO | Partiel | Non testé |
|---|---|---|---|---|---|
| Référentiels | 8 | 7 | 1 | 0 | 0 |
| Demande d’achat | 14 | 9 | 3 | 2 | 0 |
| Bon de commande | 13 | 7 | 6 | 0 | 0 |
| Réception | 15 | 9 | 3 | 3 | 0 |
| Rapprochement | 9 | 8 | 1 | 0 | 0 |
| Facture et paiement | 9 | 7 | 2 | 0 | 0 |
| Stocks et inventaire | 10 | 6 | 3 | 1 | 0 |
| Sécurité | 8 | 7 | 0 | 1 | 0 |
| **Total** | **86** | **60** | **19** | **7** | **0** |

## Journal des anomalies

| N° | ID test | Constat | Gravité | Correction prévue | Date détection | Date correction |
|---|---|---|---|---|---|---|
| 1 | DA-11 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 2 | DA-14 | P1 : [Code] Motif exigé : oui ; admin sur les deux étapes : Séparation des tâches (RG-APP-03) : une même personne ne peut pas valider deux étapes du même document. | P1 | Voir rectifications | 2026/12/10 | |
| 3 | BC-02 | P1 : une da annulée peut redevenir un proforma,un proforma peut generer plusieurs bc | P1 | Voir rectifications | 2026/12/10 | |
| 4 | BC-06 | P1 : on peut creer plusieurs proforma meme si le da est en traitement | P1 | Voir rectifications | 2026/12/10 | |
| 5 | BC-08 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 6 | BC-09 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 7 | BC-10 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 8 | REC-04 | P1 : l admin ne peut pas liberer les quarantaines,la gestion des quarantaines est encore mal traité | P1 | Voir rectifications | 2026/12/10 | |
| 9 | REC-06 | P1 : si le frs expede 30 pour relicat de 20 et on accepte que 25 dont 5 surplus et 5 refuse ,le systeme essaie toujours d expedier les 5 commme retours | P1 | Voir rectifications | 2026/12/10 | |
| 10 | REC-10 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 11 | REC-12 | P1 : [Code] Séparation des tâches (5.1) : le créateur de la quarantaine ne peut pas en décider. | P1 | Voir rectifications | 2026/12/10 | |
| 12 | MAT-08 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 13 | PAY-10 | P1 : [Code] Séparation des tâches (RG-PAI-04) : le préparateur ne peut pas valider son propre paiement. | P1 | Voir rectifications | 2026/12/10 | |
| 14 | PAY-11 | P1 : [Code] Négatif : accepté ; supérieur à la facture : accepté | P1 | Voir rectifications | 2026/12/10 | |
| 15 | STK-03 | P1 : elle doit etre refusé automatqiue | P1 | Voir rectifications | 2026/12/10 | |
| 16 | STK-10 | P1 : [Code] Accepté sans blocage | P1 | Voir rectifications | 2026/12/10 | |
| 17 | STK-11 | P1 : [Code] Séparation des tâches (RG-INV-04) : le compteur ne peut pas approuver son propre inventaire. | P1 | Voir rectifications | 2026/12/10 | |
| 18 | REF-11 | P2 : [Lecture] Aucun contrôle des dates de délégation | P2 | Voir rectifications | 2026/12/10 | |
| 19 | DA-02 | P2 : la date souhaitee peut retrograder | P2 | Voir rectifications | 2026/12/10 | |
| 20 | DA-12 | P2 : [Lecture] motif par défaut « Annulation demandée par utilisateur » | P2 | Voir rectifications | 2026/12/10 | |
| 21 | DA-13 | P2 : [Code] Retour en brouillon ; [Lecture] aucune trace d’audit | P2 | Voir rectifications | 2026/12/10 | |
| 22 | REC-09 | P2 : ko | P2 | Voir rectifications | 2026/12/10 | |
| 23 | REC-14 | P2 : [Code] Stock 80 (initial 80), BC APPROUVE, quantité reçue sur DA : 10 | P2 | Voir rectifications | 2026/12/10 | |
| 24 | STK-12 | P2 : [Code] Accepté sans blocage | P2 | Voir rectifications | 2026/12/10 | |
| 25 | BC-13 | P3 : [Code] Annulation impossible au statut BROUILLON. | P3 | Voir rectifications | 2026/12/10 | |
| 26 | SEC-08 | P3 : les dropdown sont problematiques | P3 | Voir rectifications | 2026/12/10 | |

## Nos leçons

### Règles retenues du cours

| Leçon | Tests liés | Ce que nous avons observé | Date |
|---|---|---|---|
| Un écran CRUD ne suffit pas, chaque transition respecte le métier | DA-10, BC-02 | Non respecté : pro-forma possible sur DA annulée (BC-08) | 2026/12/10 |
| Un BC approuvé ne crée aucun stock | BC-04 | Respecté : stock inchangé | 2026/12/10 |
| Une réception validée augmente le stock une seule fois | REC-03 | Partiel : un même BL peut être saisi deux fois (REC-10) | 2026/12/10 |
| Seule la quantité acceptée devient disponible | REC-01, REC-04 | Respecté à la réception : 55 disponibles, reliquat 45 | 2026/12/10 |
| Une facture hors tolérance est bloquée | MAT-02, MAT-03 | Respecté (MAT-02, MAT-03) | 2026/12/10 |
| Validation et règlement sont distincts | PAY-03, PAY-07 | Respecté (PAY-03, PAY-07) | 2026/12/10 |
| Toute action sensible est autorisée, horodatée et auditée | SEC-01, SEC-03 | Partiel : annulation de DA sans contrôle de rôle (DA-11) | 2026/12/10 |

### Leçons apprises pendant les tests

| Difficulté rencontrée | Cause | Leçon retenue | Action | Date |
|---|---|---|---|---|
| | | | | |
| | | | | |

## Conclusion

- **Décision (accepté, accepté avec réserves, refusé) :** proposition : refusé en l’état, à valider par vous
- **Réserves :** corriger les anomalies P1 puis retester
- **Date et signature :**
