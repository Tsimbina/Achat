# TODO : Application de gestion des achats (de la demande d'achat à la distribution interne)

| Élément | Valeur |
|---|---|
| Version | 1.0, spécification pour l'agent développeur |
| Date | 08/12/2026 |
| Langue | Français (interface, messages, documents) |
| Devise | Ariary (Ar), montants entiers |
| Statut | Règles validées par le métier. Les points marqués **À VALIDER** sont des hypothèses par défaut, à paramétrer. |

## 0. Mode d'emploi pour l'agent développeur

- Lire les sections 1 à 6 avant d'écrire du code.
- Chaque règle porte un identifiant (RG-…). Le code, les commentaires et les tests citent ces identifiants.
- Les statuts et transitions sont des contraintes : toute transition absente des tableaux est interdite.
- Les codes machine sont en majuscules sans accent (ex. `PARTIELLEMENT_RECU`). Les libellés affichés sont en français, avec accents.
- Une valeur marquée **À VALIDER** s'implémente comme paramètre modifiable (section 24), jamais en dur.
- Les cas de test de la section 23 se reproduisent à l'identique.

## 1. Contexte et objectif

**Problème.** Les données d'achat sont dispersées entre fichiers Excel et emails : doublons, erreurs, absence de traçabilité.

**Objectif.** Centraliser les documents et relier chaque mouvement à son document d'origine, de la demande d'achat jusqu'à la distribution interne.

**Trois exigences non négociables :**

1. Toute action sensible est autorisée (contrôle de rôle), horodatée et auditée.
2. Une réception validée augmente le stock une seule fois, même en cas de double clic ou de coupure réseau.
3. Chaque transition de statut respecte la règle métier. Un écran de saisie (CRUD) ne suffit pas.

## 2. Périmètre

### 2.1 Inclus en V1

- Demande d'achat (DA) : saisie, contrôle de stock, approbation, suivi.
- Pro-formas fournisseurs, comparaison pondérée, sélection.
- Bon de commande (BC) : approbation, avenants, annulation, clôture.
- Réception partielle, contrôle (accepté, non conforme, refusé), quarantaine, retours fournisseurs.
- Distribution interne : sortie de stock vers le service demandeur (bon de distribution).
- Stock par produit, dépôt central, valorisation au coût unitaire moyen pondéré (CUMP).
- Inventaire (comptage, rapprochement, approbation, ajustements) et inventaire d'ouverture.
- Facturation fournisseur, rapprochement à trois voies, exceptions, paiements partiels, avoirs.
- Référentiels, budgets annuels par département, utilisateurs et rôles, paramètres.
- Notifications dans l'application et par email, exports CSV, indicateurs.
- Espace IA (section 20), y compris envoi et lecture d'emails via Gmail, avec validation humaine.
- Phase ultérieure : lots et péremption (articles concernés), lecture de codes-barres.

### 2.2 Exclus de la V1

- Ventes aux clients (devis, commande, livraison, facture et encaissement clients).
- Reprise de données existantes : on démarre à zéro. Le stock de départ passe par un inventaire d'ouverture (RG-INV-07).
- Achats en devise étrangère : devise unique, l'Ariary.
- Plusieurs dépôts et transferts entre dépôts : un dépôt central. Le modèle de données les prévoit.
- Fonctionnement hors connexion pour les opérations de stock, d'approbation et de facturation.
- Inscription libre : les comptes sont créés par l'Administration.
- Ordres de virement bancaire : l'application enregistre les paiements, elle ne les exécute pas.
- Comptabilité générale : export CSV uniquement.
- Application mobile native : site web responsive.

## 3. Principes directeurs

- Un document validé est immuable. Une correction passe par un avenant (nouvelle version) ou une contre-passation (opération inverse motivée).
- Le serveur calcule et décide. L'interface affiche et demande.
- L'IA propose, l'humain décide.
- Une personne ne valide jamais un document qu'elle a créé ou modifié.
- Toute opération qui touche au stock, au budget, à un statut ou à un paiement est atomique (tout ou rien).

## 4. Glossaire

| Terme | Définition |
|---|---|
| DA | Demande d'achat émise par un département. |
| Pro-forma (PF) | Offre écrite d'un fournisseur : prix, délai, conditions de paiement. |
| BC | Bon de commande, émis après sélection d'un pro-forma et approbation. |
| BR | Bon de réception : enregistrement des marchandises reçues. |
| BD | Bon de distribution : sortie de stock vers un département. |
| BL | Bon de livraison du fournisseur, qui accompagne la marchandise. |
| Quarantaine | Stock présent physiquement mais non disponible, en attente de décision. |
| Reliquat | Quantité commandée et non encore acceptée. |
| CUMP | Coût unitaire moyen pondéré, méthode de valorisation du stock. |
| Trois voies | Rapprochement ligne par ligne du BC, de la réception acceptée et de la facture. |
| Avenant | Nouvelle version d'un document validé. |
| Contre-passation | Opération inverse qui annule l'effet d'une opération validée, sans effacer l'original. |
| Centre de coût | Département auquel une dépense est imputée. En V1, un département = un centre de coût. |
| Tranche | Plage de montants à laquelle s'applique une règle d'approbation. |
| FEFO | First Expired, First Out : le lot qui expire en premier sort en premier. |
| SKU | Code article unique. |

## 5. Acteurs et rôles

### 5.1 Rôles

| Rôle (code) | Qui | Peut | Ne peut pas |
|---|---|---|---|
| DEMANDEUR | Tout employé d'un département | Créer et soumettre des DA pour son département ; retirer une DA soumise ; demander une distribution directe ; confirmer la réception d'un bon de distribution | Approuver ; voir les prix fournisseurs |
| CHEF_SERVICE | Un par département (délégation possible, RG-APP-05) | Approuver, au-delà du seuil, les DA et BC de son département ; approuver les distributions directes de son département ; consulter le budget de son département | Approuver une DA sous le seuil ; approuver sa propre DA |
| ACHAT | Membres du Département Achat | Gérer fournisseurs et articles ; demander et comparer les pro-formas ; sélectionner ; créer, soumettre et annuler des BC ; approuver les DA et BC à tout montant ; choisir l'option (a) ou (b) en cas d'écart de quantité sur une facture ; annuler un reliquat | Valider une réception ; approuver un BC qu'il a créé |
| ADMIN | Administration | Approuver tout (DA, BC, dépassement budgétaire, rebut, ajustement) ; gérer comptes, rôles, départements, budgets, paramètres ; annuler une réception validée ; consulter le journal d'audit | Approuver un document qu'elle a créé ou soumis |
| FINANCE | Responsable financier | Approuver les dépassements budgétaires et les exceptions de facturation (option c) ; valider les paiements ; approuver les ajustements d'inventaire au-delà du seuil | Préparer un paiement qu'elle valide |
| MAGASINIER | Gestion du dépôt | Valider les réceptions et les distributions ; réaliser les comptages ; proposer des ajustements ; saisir le stock de départ | Approuver un ajustement qu'il a compté ou proposé |
| CONTROLEUR_QUALITE | Contrôle qualité | Décider du sort des marchandises en quarantaine (libérer, retourner, proposer le rebut) | Décider d'une quarantaine qu'il a lui-même créée |
| COMPTABLE | Comptabilité fournisseurs | Saisir et contrôler les factures et avoirs ; rapprocher ; choisir l'option (a) ou (b) ; préparer les paiements | Valider un paiement qu'il a préparé |

Un utilisateur peut cumuler plusieurs rôles. La séparation des tâches (5.2) s'applique au document, pas à la personne. L'assistant IA n'a pas de rôle propre : il agit au nom de l'utilisateur connecté (RG-IA-03).

### 5.2 Séparation des tâches

- Le créateur ou le soumetteur d'un document ne peut pas l'approuver.
- Un document qui requiert plusieurs étapes d'approbation exige une personne différente par étape (RG-APP-03).
- Le magasinier qui a compté un inventaire ne peut pas l'approuver.
- Le comptable qui a préparé un paiement ne peut pas le valider.
- Celui qui demande une exception (facturation, rebut, dérogation) ne peut pas l'approuver.

### 5.3 Visibilité des données

- **DA** : le demandeur et les membres de son département voient la DA. ACHAT, ADMIN et FINANCE voient toutes les DA. Le MAGASINIER voit les lignes à servir ou à recevoir.
- **Prix fournisseurs** (pro-formas, BC, factures) : ACHAT, COMPTABLE, FINANCE, ADMIN. Le CHEF_SERVICE ne voit que les montants des BC de son département. Le demandeur ne les voit jamais.
- **Stock** : le demandeur voit la quantité disponible, sans valeur. MAGASINIER, ACHAT, FINANCE et ADMIN voient quantités, compartiments et valeurs (CUMP).
- **Budgets** : CHEF_SERVICE (son département), ACHAT, FINANCE, ADMIN.
- **Paiements** : COMPTABLE, FINANCE, ADMIN.
- **Journal d'audit** : ADMIN et FINANCE, en lecture seule.

## 6. Règles générales (RG-GEN)

- **RG-GEN-01 Numérotation.** Chaque type de document a une séquence annuelle sans réutilisation, au format `TYPE-AAAA-NNNNN` (ex. `DA-2026-00001`). Types : DA, PF (pro-forma), BC, BR (réception), BD (distribution), RF (retour fournisseur), FAC (facture), PAI (paiement), INV (inventaire). Le numéro est attribué à la création. Un brouillon supprimé laisse un numéro vacant. La séquence est incrémentée dans une transaction serveur.
- **RG-GEN-02 Immutabilité.** Un document validé ou approuvé n'est jamais modifié ni supprimé. Une correction passe par un avenant (nouvelle version, historique conservé) ou une contre-passation motivée.
- **RG-GEN-03 Action sensible.** Une action sensible exige un contrôle de rôle côté serveur, une approbation si la règle le prévoit, et une entrée dans le journal d'audit. Sont sensibles : approbation ou rejet ; validation de réception, de distribution, de facture ou d'exception ; annulation d'un document validé ; modification d'un prix ou d'une quantité après validation ; ajustement de stock ; paiement ; changement de rôle ou de droits ; dérogation de quantité ; rebut ; suppression.
- **RG-GEN-04 Traçabilité.** Chaque ligne et chaque mouvement stocke les identifiants de son origine : document, ligne et opération. Chaîne type : mouvement de stock, ligne de réception, ligne de BC, ligne de DA.
- **RG-GEN-05 Montants et arrondis.** Montants en Ar entiers à l'affichage. La TVA est calculée par ligne et arrondie à l'Ar (demi vers le haut). Les totaux sont la somme des lignes. Tous les calculs sont faits par le serveur.
- **RG-GEN-06 Dates et fuseau.** Affichage au format JJ/MM/AAAA. Toute règle de date utilise le fuseau Afrique/Antananarivo (UTC+3). Les horodatages de trace sont ceux du serveur.
- **RG-GEN-07 Atomicité.** Toute opération qui modifie le stock, un budget, un statut ou un paiement s'exécute dans une transaction serveur : tout ou rien.
- **RG-GEN-08 Idempotence.** Chaque commande envoyée par l'interface porte un identifiant d'opération (UUID). Le serveur conserve le résultat. Un rejeu avec le même identifiant renvoie le résultat déjà obtenu, sans effet supplémentaire.
- **RG-GEN-09 Concurrence.** Chaque document porte un numéro de version. Une modification envoyée avec une version périmée est refusée avec le message « document modifié par un autre utilisateur ».
- **RG-GEN-10 Suppression.** Seuls les brouillons non soumis peuvent être supprimés. Les référentiels sont désactivés, jamais supprimés. Un utilisateur désactivé conserve tout son historique.
- **RG-GEN-11 Séparation des tâches.** La section 5.2 s'applique à chaque transition.
- **RG-GEN-12 Connexion.** Toute opération métier exige une connexion en ligne. Hors connexion, seule la consultation (cache) est autorisée. Aucune écriture n'est mise en file d'attente.
- **RG-GEN-13 Journal d'audit.** Chaque action sensible écrit : horodatage serveur, utilisateur, rôle utilisé, source (interface, assistant IA, email), action, entité, numéro, valeurs avant et après, motif, identifiant d'opération. Le journal n'est ni modifiable ni supprimable, y compris par l'Administration.
- **RG-GEN-14 Langue.** Interface, messages d'erreur et documents imprimables en français.

## 7. Référentiels (RG-REF)

- **RG-REF-01 Article.** Code SKU unique, non modifiable après création. Champs : libellé, famille, unité de base, unités de conversion (ex. 1 carton = 12 unités ; le facteur doit donner un nombre entier de l'unité de base), code-barres (facultatif), suivi lot (oui/non), suivi série (oui/non ; implémentation après validation), seuil minimum, seuil maximum, statut actif. Méthode de valorisation : CUMP, figée.
- **RG-REF-02 Fournisseur.** Code unique ; raison sociale ; identifiants légaux (champs à définir, voir section 24) ; adresse email de contact (pro-formas, BC) ; crédit de paiement par défaut (jours, 0 = comptant) ; taux de TVA ou exonération ; devise Ar. Statut : ACTIF, BLOQUE (aucune nouvelle commande), INACTIF.
- **RG-REF-03 Organisation.** Une entreprise. Plusieurs départements, chacun avec un Chef de Service et un centre de coût. Un dépôt central, avec emplacements facultatifs (zone, rayon).
- **RG-REF-04 Budget.** Montant annuel HT par département et par exercice (année civile). Le budget est consommé par les BC approuvés (engagé) et par les lignes de DA approuvées non encore commandées (réservé), voir RG-APP-06.
- **RG-REF-05 Utilisateur.** Créé uniquement par l'Administration. Un département principal, un ou plusieurs rôles, un statut actif ou désactivé. Mot de passe initial changé à la première connexion. Délégations possibles (RG-APP-05).
- **RG-REF-06 Paramètres.** Seuils, tolérances, pondérations, délais, quotas : voir section 24. Chaque modification est versionnée (auteur, date, valeur avant et après). Elle ne s'applique qu'aux documents créés ou soumis après elle ; les documents en cours gardent les règles de leur soumission.
- **RG-REF-07 Historique de prix.** Chaque prix retenu (pro-forma verrouillé, facture validée) est ajouté à l'historique par fournisseur, article et date. Il sert de prix de référence pour les DA et à la détection des prix inhabituels (IA-03).

## 8. Approbations et budgets (RG-APP)

### 8.1 Matrice d'approbation

Montant de référence : pour une DA, le total HT (achats estimés plus stock servi valorisé au CUMP) ; pour un BC, le total HT ; pour une distribution directe, la valeur au CUMP.

| Objet | Montant | Approbateurs autorisés (une étape) |
|---|---|---|
| DA département | ≤ S1 | ACHAT ou ADMIN |
| DA département | > S1 | CHEF_SERVICE du demandeur, ou ACHAT, ou ADMIN |
| DA de stock (type STOCK) | Tout montant | ACHAT ou ADMIN |
| BC | ≤ S1 | ACHAT ou ADMIN |
| BC | > S1 | CHEF_SERVICE (si le BC ne concerne qu'un département), ou ACHAT, ou ADMIN |
| Distribution directe | Tout montant | CHEF_SERVICE du demandeur, ou ACHAT, ou ADMIN |
| Dépassement budgétaire (étape supplémentaire) | Tout montant | ADMIN ou FINANCE |
| Rebut en quarantaine | Tout montant | ADMIN |
| Exception de facturation, option (c) | Tout montant | FINANCE ou ADMIN |
| Ajustement d'inventaire | Selon RG-INV-04 | Selon RG-INV-04 |

S1 = seuil d'approbation, paramètre de la section 24.

### 8.2 Règles

- **RG-APP-01 Tranches.** Le seuil S1 et les tranches supplémentaires sont paramétrables par l'Administration. Valeurs : section 24.
- **RG-APP-02 Étapes figées.** Les étapes requises sont calculées à la soumission et conservées avec le document.
- **RG-APP-03 Une personne, une étape.** Une même personne ne satisfait qu'une seule étape d'un document. Deux étapes exigent deux personnes différentes.
- **RG-APP-04 Auteur exclu.** L'auteur d'un document ne peut pas l'approuver. Un Chef de Service qui est aussi demandeur ne peut pas approuver sa propre DA : l'approbation passe alors par ACHAT ou ADMIN.
- **RG-APP-05 Délégation.** Un Chef de Service peut déléguer ses pouvoirs à un collaborateur de son département pour une période donnée (date de début et de fin). L'Administration peut déléguer à tout utilisateur. Une délégation ne donne que les droits du délégant, est tracée et peut être révoquée.
- **RG-APP-06 Budget.** Budget restant = budget annuel − engagé − réservé.
  - Engagé : total HT des BC approuvés non annulés, diminué des quantités déjà soldées.
  - Réservé : quantité à acheter restante × prix estimé, pour les lignes de DA approuvées non encore commandées.
  - Contrôle à la soumission d'une DA et à l'approbation d'un BC. À l'approbation d'un BC, le réservé des lignes de DA couvertes par ce BC est retiré avant la comparaison.
  - Si le montant dépasse le budget restant, l'étape « dépassement budgétaire » s'ajoute à la matrice.
- **RG-APP-07 Dépassement.** Le document reste en attente tant que l'étape n'est pas approuvée. Le motif est obligatoire pour le demandeur comme pour l'approbateur.
- **RG-APP-08 Rejet.** Le motif est obligatoire. Le rejet interrompt la chaîne d'approbation et notifie le demandeur. Une DA rejetée passe à REJETEE (état final). Un BC rejeté passe à REJETE ; son pro-forma repasse à RECU, et ACHAT peut en retenir un autre.
- **RG-APP-09 Rappels.** Un document en attente d'approbation depuis plus de N jours (paramètre, proposition : 3 jours) déclenche un rappel aux approbateurs.

## 9. Demande d'achat (RG-DA)

Statuts : BROUILLON, SOUMISE, APPROUVEE, EN_TRAITEMENT, CLOTUREE, REJETEE, ANNULEE.
Types : DEPARTEMENT (cas général) ; STOCK (réapprovisionnement, sans destinataire).

### 9.1 Règles

- **RG-DA-01 Création.** Un utilisateur crée une DA pour son département. Une DA de type STOCK est créée par ACHAT, par MAGASINIER, ou en brouillon par l'assistant IA (IA-06). Une DA de type STOCK ne donne lieu à aucune distribution : les réceptions alimentent le stock disponible.
- **RG-DA-02 Champs obligatoires.** Département, date souhaitée (aujourd'hui ou plus tard), justification non vide, au moins une ligne. Chaque ligne : article actif, quantité strictement positive (saisie dans une unité, convertie en unité de base), prix estimé (saisi, ou dernier prix connu de l'article ; obligatoire si aucun prix n'est connu).
- **RG-DA-03 Article inconnu.** Une ligne référence un article existant. Un nouvel article est créé par ACHAT ou ADMIN avant la DA. En V1, pas de ligne en texte libre.
- **RG-DA-04 Coloration stock.** À la saisie de chaque ligne, le système compare la demande au disponible (hors réservé et hors quarantaine) :
  - vert : disponible ≥ demandé, couvert par le stock ;
  - orange : 0 < disponible < demandé, partiellement couvert ;
  - sans couleur : disponible = 0.
  Libellé affiché : « Disponible : X sur Y demandées ».
- **RG-DA-05 Répartition.** Pour chaque ligne, le demandeur indique la quantité servie depuis le stock. Valeur proposée : min(disponible, demandé). Quantité servie ≤ disponible. Quantité à acheter = demandé − servi. Une ligne peut être en partie servie et en partie achetée.
- **RG-DA-06 Réservation.** La quantité servie est réservée à l'approbation de la DA, et non à la soumission. Si, à l'approbation, le disponible est devenu insuffisant, la part manquante bascule en achat ; le demandeur et l'approbateur sont notifiés.
- **RG-DA-07 Soumission.** Au passage en SOUMISE, le système recalcule montants, budget (RG-APP-06) et étapes (RG-APP-02). La version envoyée doit correspondre à la version courante (RG-GEN-09).
- **RG-DA-08 Modifications.** En BROUILLON : libre. En SOUMISE : le demandeur retire la DA (retour en BROUILLON, étapes annulées), la modifie, puis la resoumet. Après approbation : pas de hausse de quantité (une nouvelle DA est nécessaire) ; ACHAT ou ADMIN peut réduire ou annuler une ligne non encore commandée, avec motif.
- **RG-DA-09 Annulation.** La DA peut être annulée par le demandeur, ACHAT ou ADMIN, tant qu'aucun BC ni aucun BD validé n'existe pour elle. L'annulation libère toutes les réservations. Au-delà, l'annulation se fait ligne par ligne, sur le reliquat.
- **RG-DA-10 Suivi par ligne.** Quantités demandée, servie depuis le stock, à acheter, commandée, reçue acceptée, distribuée, annulée. Le statut de la ligne se déduit de ces quantités.
- **RG-DA-11 Traitement et clôture.** La DA passe à EN_TRAITEMENT dès qu'une de ses lignes fait l'objet d'une action (pro-forma demandé, BC créé, BD créé). Elle passe à CLOTUREE quand toutes ses quantités sont distribuées, reçues ou annulées.
- **RG-DA-12 Regroupement et répartition.** Un BC peut regrouper des lignes de plusieurs DA d'un même fournisseur. Une DA peut être répartie sur plusieurs BC. Chaque ligne de BC référence la ligne de DA et la quantité couverte.

### 9.2 Transitions

| De | Vers | Qui | Conditions | Effets |
|---|---|---|---|---|
| (création) | BROUILLON | Demandeur, ACHAT, MAGASINIER (type STOCK) | RG-DA-01 | Numéro attribué |
| BROUILLON | SOUMISE | Auteur | RG-DA-02 | Calcul des montants, du budget et des étapes ; notification |
| SOUMISE | BROUILLON | Auteur | Aucune décision prise | Étapes annulées |
| SOUMISE | APPROUVEE | Approbateur autorisé | Toutes les étapes satisfaites | Réservations (RG-DA-06) ; BD créé pour les quantités servies |
| SOUMISE | REJETEE | Approbateur autorisé | Motif renseigné | État final ; notification |
| BROUILLON | ANNULEE | Auteur | Aucune | État final |
| APPROUVEE | ANNULEE | Auteur, ACHAT, ADMIN | RG-DA-09 | Libération des réservations |
| APPROUVEE | EN_TRAITEMENT | Système | Première action sur une ligne | Aucun |
| EN_TRAITEMENT | CLOTUREE | Système | Toutes les lignes soldées | Aucun |

## 10. Pro-formas et sélection (RG-PF)

Statuts : DEMANDE, RECU, RETENU, NON_RETENU, EXPIRE.

- **RG-PF-01 Demande.** ACHAT demande un pro-forma à chaque fournisseur retenu, par email (IA-04) ou hors application, puis saisit la réponse. Au-dessus du seuil de mise en concurrence S2 (section 24), trois fournisseurs actifs minimum ; en dessous, un suffit. Si moins de trois propositions sont obtenues alors que trois sont requises, la justification écrite de la sélection est obligatoire.
- **RG-PF-02 Contenu.** Fournisseur, numéro du fournisseur (si existant), date, date de validité, lignes (article, quantité, prix unitaire HT), délai de livraison en jours, crédit de paiement en jours (0 = comptant), acompte exigé (%), taux de TVA selon la fiche fournisseur, pièce jointe. Source : SAISIE, IA ou EMAIL.
- **RG-PF-03 Verrouillage.** Dès le statut RECU, prix, quantités et conditions sont figés. Toute modification crée un nouveau pro-forma lié à l'ancien. L'ancien passe à NON_RETENU si un autre est retenu.
- **RG-PF-04 Validité.** Un pro-forma dont la date de validité est dépassée passe automatiquement à EXPIRE et ne peut plus être retenu.
- **RG-PF-05 Comparabilité.** La comparaison porte sur le même article et la même quantité. Si les quantités diffèrent, la comparaison se fait au prix unitaire, avec une alerte.
- **RG-PF-06 Notation.** Calcul serveur, déterministe. Pour des pro-formas comparables :
  - score prix = 100 × min(P) / Pi, où P est le total HT pour la quantité ;
  - score délai = 100 × min(D) / Di, où D est le délai en jours (minimum 1) ;
  - score paiement = 100 si tous les crédits sont égaux ; sinon 100 × (Ci − min(C)) / (max(C) − min(C)), où C est le crédit en jours ;
  - score total = 50 % × score prix + 30 % × score délai + 20 % × score paiement.
  - Les pondérations sont modifiables par ACHAT (somme = 100) et figées dans le comparatif au moment de la sélection.
  - Les scores sont relatifs au lot comparé : ajouter une offre recalcule l'ensemble.
- **RG-PF-07 Sélection.** Le pro-forma le mieux noté est retenu. Si ACHAT en retient un autre, une justification écrite est obligatoire. En cas d'égalité de score : prix total le plus bas, puis délai le plus court.
- **RG-PF-08 Trace.** La sélection enregistre le comparatif (scores, pondérations, date, auteur), le pro-forma retenu et la justification éventuelle. Les autres pro-formas reçus passent à NON_RETENU.
- **RG-PF-09 Relance.** Un pro-forma retenu sans BC après N jours (paramètre) génère une alerte à ACHAT.
- **RG-PF-10 Délai.** Si le délai du pro-forma retenu dépasse la date souhaitée de la DA, une alerte non bloquante est affichée.

## 11. Bon de commande (RG-BC)

Statuts : BROUILLON, SOUMIS, APPROUVE, PARTIELLEMENT_RECU, SOLDE, REJETE, ANNULE.
Date d'envoi au fournisseur (`envoye_le`) : information distincte du statut.

- **RG-BC-01 Création.** Un BC se crée à partir d'un pro-forma RETENU. Lignes, prix, TVA, délai, crédit de paiement et lieu de livraison (dépôt central) sont repris à l'identique. Chaque ligne référence la ligne de DA et la quantité couverte (RG-DA-12).
- **RG-BC-02 Soumission et approbation.** ACHAT soumet le BC. Son créateur ne peut pas l'approuver (RG-APP-04) ; un autre membre d'ACHAT le peut. Étapes : section 8.
- **RG-BC-03 Pas de stock.** Un BC approuvé ne crée aucun stock physique. Il crée un engagement budgétaire (RG-APP-06).
- **RG-BC-04 Envoi.** Après approbation, le BC part au fournisseur, par email validé par un humain (RG-GML-02) ou par impression. La date d'envoi est tracée.
- **RG-BC-05 Modification après approbation.**
  - Baisse de quantité ou de délai : avenant (nouvelle version), soumis à nouvelle approbation si le total change.
  - Hausse de quantité, changement de prix ou de fournisseur : nouveau pro-forma et nouvelle sélection. Un changement de fournisseur impose une nouvelle mise en concurrence.
- **RG-BC-06 Annulation.** ACHAT annule un BC avec motif, tant qu'aucune réception n'est validée. Si une réception existe, seul le reliquat peut être annulé (RG-BC-07). L'annulation libère l'engagement et remet les quantités à acheter sur les lignes de DA encore actives.
- **RG-BC-07 Reliquat.** Reliquat = quantité commandée − quantité acceptée cumulée. ACHAT peut annuler un reliquat avec motif. Le BC passe à SOLDE quand chaque ligne est soldée (acceptée en totalité ou annulée).
- **RG-BC-08 Réceptions.** Un BC n'accepte de réception qu'aux statuts APPROUVE ou PARTIELLEMENT_RECU.
- **RG-BC-09 Mentions et PDF.** Les mentions légales et la numérotation imposée sont à fournir (section 24). En attendant, impression depuis le navigateur.

### 11.1 Transitions

| De | Vers | Qui | Conditions | Effets |
|---|---|---|---|---|
| BROUILLON | SOUMIS | ACHAT | Pro-forma RETENU | Calcul du budget et des étapes |
| SOUMIS | APPROUVE | Approbateur autorisé | Étapes satisfaites | Engagement budgétaire |
| SOUMIS | REJETE | Approbateur autorisé | Motif renseigné | Pro-forma repasse à RECU |
| APPROUVE | PARTIELLEMENT_RECU | Système | Première réception validée | Aucun |
| APPROUVE | ANNULE | ACHAT | Aucune réception ; motif | Engagement libéré |
| PARTIELLEMENT_RECU | SOLDE | Système | Toutes les lignes soldées | Aucun |
| PARTIELLEMENT_RECU | SOLDE | ACHAT | Annulation du reliquat ; motif | Engagement réduit |

## 12. Réception et contrôle (RG-REC)

Statuts : BROUILLON, VALIDEE, ANNULEE (par contre-passation).

- **RG-REC-01 Rattachement.** Une réception se rattache à un BC APPROUVE ou PARTIELLEMENT_RECU. Plusieurs réceptions par BC sont possibles. Aucune réception sans BC en V1.
- **RG-REC-02 En-tête.** Numéro du BL fournisseur (obligatoire), date de livraison, réceptionnaire (utilisateur connecté, MAGASINIER), pièce jointe du BL (recommandée).
- **RG-REC-03 Somme exacte.** Pour chaque ligne : quantité reçue = acceptée + non conforme + refusée. Sinon, la validation est refusée.
- **RG-REC-04 Destination.**
  - Acceptée : stock disponible (mouvement ENTREE_RECEPTION).
  - Non conforme : quarantaine (mouvement ENTREE_QUARANTAINE, section 13).
  - Refusée : aucun mouvement de stock ; un retour fournisseur est créé automatiquement (RG-RET-01).
  - Motif obligatoire pour les quantités non conformes et refusées. Liste de motifs paramétrable : casse, article erroné, quantité, péremption, emballage, surplus, autre.
- **RG-REC-05 Plafond de quantité.** La quantité acceptée cumulée, cette réception comprise, ne peut pas dépasser la quantité commandée. Un excédent est refusé avec le motif « surplus », sauf dérogation écrite de ACHAT ou ADMIN (motif obligatoire) qui autorise l'excédent.
- **RG-REC-06 Unités.** La saisie se fait dans l'unité du BC ou dans une unité de conversion. La conversion en unité de base doit donner un nombre entier, sinon la saisie est refusée.
- **RG-REC-07 Validation atomique.** En une seule transaction : vérification que la réception est encore BROUILLON ; création de tous les mouvements ; mise à jour des compteurs de chaque ligne de BC ; mise à jour du statut du BC ; passage de la réception à VALIDEE. Si une étape échoue, rien n'est écrit.
- **RG-REC-08 Une seule fois.** Une réception ne se valide qu'une fois. Un double clic ou une reprise réseau renvoie le résultat existant. Chaque mouvement porte un identifiant déterministe (identifiant de réception, identifiant de ligne, type) : la base rejette tout doublon.
- **RG-REC-09 Correction.** Une réception VALIDEE n'est jamais modifiée. Sa correction passe par une contre-passation réservée à ADMIN, avec motif. Elle n'est possible que si les quantités acceptées sont encore disponibles. Sinon : ajustement d'inventaire ou retour fournisseur.
- **RG-REC-10 Valorisation.** Les entrées acceptées et non conformes sont valorisées au prix du BC (RG-STK-04).

## 13. Quarantaine et retours fournisseur (RG-QUA, RG-RET)

Statuts de quarantaine : EN_ATTENTE, LIBEREE, RETOURNEE, REBUT_A_APPROUVER, REBUTEE.

- **RG-QUA-01 Création.** Chaque quantité non conforme crée une quarantaine : article, quantité, valeur (CUMP), motif, réception d'origine, date d'entrée. Une quarantaine n'est ni disponible, ni réservable, ni distribuable.
- **RG-QUA-02 Décision.** Le CONTROLEUR_QUALITE décide, avec motif obligatoire :
  - LIBERER : mouvement LIBERATION_QUARANTAINE, la quantité devient disponible. Si la libération fait dépasser la quantité commandée, une dérogation est requise (RG-REC-05) ;
  - RETOURNER : création d'un retour fournisseur (RG-RET-01) et sortie tracée (mouvement SORTIE_RETOUR) ;
  - REBUT : passage à REBUT_A_APPROUVER ; approbation par ADMIN ; puis mouvement SORTIE_REBUT, la valeur étant passée en perte.
- **RG-QUA-03 Alerte.** Une quarantaine EN_ATTENTE depuis plus de N jours (paramètre) apparaît dans les alertes.

- **RG-RET-01 Création.** Un retour fournisseur (RF) est créé automatiquement pour toute quantité refusée à la réception, ou par la décision RETOURNER d'une quarantaine.
- **RG-RET-02 Mouvements.** Une quantité refusée n'entre jamais en stock : aucun mouvement de stock. Une quantité retournée depuis la quarantaine donne lieu à une sortie tracée.
- **RG-RET-03 Statuts.** A_EXPEDIER, puis EXPEDIE, puis AVOIR_ATTENDU (si une facture concernée existe déjà), puis SOLDE. Sans facture concernée, le RF passe à SOLDE à l'expédition. Le reliquat du BC reste ouvert, puisque la quantité n'a jamais été acceptée.
- **RG-RET-04 Avoir.** Un avoir fournisseur, saisi par le COMPTABLE, est rattaché à la facture et, le cas échéant, au RF. Il réduit le solde dû (RG-PAI-05).

## 14. Distribution interne (RG-DIST)

Statuts : EN_ATTENTE_APPROBATION (demandes directes uniquement), APPROUVE, PARTIELLEMENT_SERVI, SERVI, ANNULE.

- **RG-DIST-01 Sources.**
  - Source A : ligne de DA approuvée, quantité servie depuis le stock. Le BD est créé automatiquement à l'approbation de la DA et hérite de son approbation.
  - Source B : demande directe, sans DA, créée par le demandeur. Elle suit la matrice de la section 8.
- **RG-DIST-02 Service.** Le MAGASINIER saisit les quantités réellement remises (au plus la quantité du BD). Pour chaque ligne : mouvement SORTIE_DISTRIBUTION au CUMP courant, et consommation de la réservation. Le reliquat non servi reste réservé jusqu'au service ou à l'annulation.
- **RG-DIST-03 Stock insuffisant.** Une sortie supérieure au disponible est refusée pour la ligne concernée (RG-STK-06).
- **RG-DIST-04 Accusé de réception.** Le demandeur, ou le destinataire nommé, confirme la réception dans l'application. Le nom du réceptionnaire est obligatoire ; la photo du bon signé est facultative. Non bloquant.
- **RG-DIST-05 Lien avec la DA.** Chaque quantité distribuée met à jour la ligne de DA (quantité distribuée).
- **RG-DIST-06 Annulation.** Un BD APPROUVE ou PARTIELLEMENT_SERVI est annulé avec motif : la réservation restante est libérée. Un BD SERVI ne se corrige que par une contre-passation réservée à ADMIN (retour en stock, motif).
- **RG-DIST-07 Valorisation.** Chaque distribution valorise la consommation du département destinataire (quantité × CUMP), pour les indicateurs. Elle ne consomme pas le budget d'achat (À VALIDER, section 25).

## 15. Stock (RG-STK)

- **RG-STK-01 Compartiments.** Un stock par article, dans le dépôt central. Trois compartiments : DISPONIBLE, RESERVE (DA approuvées, BD en attente), QUARANTAINE. Stock physique = disponible + réservé + quarantaine.
- **RG-STK-02 Mouvements.** Tout changement de stock passe par un mouvement, jamais par une écriture directe. Un mouvement contient : identifiant, type, article, quantité signée, compartiments avant et après, valeur, CUMP, document et ligne source, identifiant d'opération, utilisateur, horodatage, motif si requis. Les mouvements sont en ajout seul.
- **RG-STK-03 Types de mouvements.** ENTREE_RECEPTION, ENTREE_QUARANTAINE, LIBERATION_QUARANTAINE, SORTIE_RETOUR, SORTIE_REBUT, SORTIE_DISTRIBUTION, RESERVATION, LIBERATION_RESERVATION, AJUSTEMENT_POSITIF, AJUSTEMENT_NEGATIF, STOCK_INITIAL, CONTRE_PASSATION.
- **RG-STK-04 CUMP.** Recalcul lors des entrées avec prix d'achat (ENTREE_RECEPTION, ENTREE_QUARANTAINE, STOCK_INITIAL) :
  CUMP nouveau = (Q × CUMP ancien + q × PU) / (Q + q), où Q est le stock physique total avant l'entrée. Le CUMP est conservé avec deux décimales et affiché arrondi à l'Ar.
  Les sorties (distribution, retour, rebut, ajustement négatif) sont valorisées au CUMP courant. L'ajustement positif est valorisé au CUMP courant, sans recalcul. Les libérations et réservations ne modifient pas le CUMP.
- **RG-STK-05 Stabilité du CUMP.** Une sortie ne modifie jamais le CUMP.
- **RG-STK-06 Pas de négatif.** Aucun compartiment ne peut devenir négatif. Le contrôle est fait dans la transaction.
- **RG-STK-07 Alerte.** Disponible ≤ seuil minimum : alerte, et proposition de DA de stock (IA-06).
- **RG-STK-08 Stock de départ.** Il se saisit uniquement par l'inventaire d'ouverture (RG-INV-07). Aucune modification directe.
- **RG-STK-09 Lots (phase 9).** Pour un article suivi par lot, chaque entrée crée un lot (numéro, date de péremption). Les sorties suivent la règle FEFO. Un lot périmé n'est pas distribuable et déclenche une alerte.
- **RG-STK-10 Transferts.** Hors V1. Le modèle de données les permet.

## 16. Facturation et rapprochement à trois voies (RG-FAC)

Statuts : SAISIE, EN_CONTROLE, VALIDEE (libellé affiché « À payer »), PARTIELLEMENT_VALIDEE, BLOQUEE, PARTIELLEMENT_PAYEE, SOLDEE, ANNULEE.

- **RG-FAC-01 Contenu.** Fournisseur, numéro de facture du fournisseur, date, date d'échéance (date de facture + crédit de paiement de la fiche fournisseur), BC concerné ou BC concernés, lignes liées à des lignes de BC, pièce jointe (PDF ou photo), source (SAISIE ou IA-01).
- **RG-FAC-02 Unicité.** Le couple fournisseur et numéro de facture est unique. Un doublon est refusé.
- **RG-FAC-03 Calculs.** Par ligne : HT = quantité × prix unitaire ; TVA = HT × taux, arrondie à l'Ar ; TTC = HT + TVA. Les totaux sont la somme des lignes. Taux et prix sont figés à la validation.
- **RG-FAC-04 Saisie anticipée.** Une facture peut être saisie avant la réception. Elle reste en SAISIE ou en EN_CONTROLE tant que les quantités ne sont pas réceptionnées. Un écart dû à une réception non encore saisie n'est pas traité comme un écart.
- **RG-FAC-05 Rapprochement.** Pour chaque ligne facturée, le système compare :
  - la quantité facturée cumulée (Qf) à la quantité acceptée cumulée (Qa), tolérance 0 % : tout excédent est un écart de quantité ;
  - la quantité facturée cumulée à la quantité commandée : tout dépassement est un écart ;
  - le prix unitaire facturé (PUf) au prix unitaire du BC (PUbc), tolérance 2 % : écart = (PUf − PUbc) / PUbc.
- **RG-FAC-06 Résultat par ligne.** OK, ECART_QUANTITE, ECART_PRIX, ou les deux.
- **RG-FAC-07 Écart de quantité.** ACHAT choisit une option, avec motif obligatoire :
  - (a) bloquer toute la facture jusqu'à correction (nouvelle facture ou avoir) ;
  - (b) valider les quantités conformes et bloquer l'excédent : la facture passe à PARTIELLEMENT_VALIDEE, et le paiement ne porte que sur la part validée ;
  - (c) accepter la totalité par exception : FINANCE ou ADMIN approuve, avec motif. Celui qui demande l'exception ne peut pas l'approuver.
- **RG-FAC-08 Écart de prix.** La ligne est bloquée. L'option (b) ne s'applique pas aux écarts de prix. Résolution : facture corrigée, avoir, ou exception (c).
- **RG-FAC-09 Statuts.** SAISIE, puis EN_CONTROLE, puis VALIDEE, PARTIELLEMENT_VALIDEE ou BLOQUEE. BLOQUEE ou PARTIELLEMENT_VALIDEE passent à VALIDEE après résolution. VALIDEE ou PARTIELLEMENT_VALIDEE passent à PARTIELLEMENT_PAYEE, puis à SOLDEE. ANNULEE n'est possible qu'avant validation, avec motif.
- **RG-FAC-10 Validation et règlement distincts.** Une facture validée n'est pas une facture payée. Le libellé « À payer » désigne une facture VALIDEE dont le solde est non nul.
- **RG-FAC-11 Re-contrôle.** Le rapprochement est relancé automatiquement à chaque événement : réception, avoir, facture corrigée, exception. Une exception reste liée à la ligne et à la version de la facture.
- **RG-FAC-12 Alertes non bloquantes.** Échéance dépassée ou proche (paramètre), fournisseur BLOQUE, BC soldé mais avec écart.

## 17. Paiements et avoirs (RG-PAI)

Statuts de paiement : PREPARE, VALIDE, REJETE, ANNULE (par contre-passation).

- **RG-PAI-01 Contenu.** Montant, date, mode (liste paramétrable : virement, chèque, espèces, mobile money, autre), référence, affectations (une ou plusieurs factures, montant par facture).
- **RG-PAI-02 Partiel et acompte.** Un paiement peut être partiel. La somme des affectations égale le montant du paiement. Une affectation ne dépasse pas le solde de la facture (montant validé − avoirs − déjà payé). L'excédent non affecté devient un acompte fournisseur, affectable plus tard.
- **RG-PAI-03 Circuit.** Le COMPTABLE prépare le paiement (PREPARE). FINANCE ou ADMIN le valide (VALIDE) ou le rejette (REJETE). Un paiement VALIDE ne s'annule que par une contre-passation de FINANCE, avec motif.
- **RG-PAI-04 Séparation.** Le préparateur ne peut pas valider son propre paiement (RG-GEN-11).
- **RG-PAI-05 Statut de facture.** Montant dû = montant validé − avoirs. PARTIELLEMENT_PAYEE si 0 < payé < dû. SOLDEE si payé = dû.
- **RG-PAI-06 Échéancier.** Liste des factures validées, classées par date d'échéance, avec les retards mis en évidence.
- **RG-PAI-07 Export CSV.** Factures et paiements : séparateur point-virgule, encodage UTF-8 avec BOM, dates JJ/MM/AAAA, montants en Ar entiers.

## 18. Inventaire (RG-INV)

Statuts : PLANIFIE, EN_COURS, COMPTE, RAPPROCHE, APPROUVE, CLOTURE, ANNULE (possible avant EN_COURS uniquement).

- **RG-INV-01 Périmètre et ouverture.** Inventaire complet (tous les articles actifs) ou partiel (famille, zone). À l'ouverture, les quantités théoriques sont figées (instantané).
- **RG-INV-02 Comptage.** Saisie par un MAGASINIER, à la main ou par lecture de code-barres (phase 9). Le comptage porte sur disponible et réservé. La quarantaine est comptée séparément si le périmètre l'inclut.
- **RG-INV-03 Rapprochement.** Écart = compté − théorique. Théorique = instantané, plus les mouvements survenus après l'ouverture et jusqu'au comptage de l'article. Les écarts sont listés avec leur valeur (CUMP).
- **RG-INV-04 Approbation.**
  - Si l'écart est ≤ 2 % de la quantité théorique ET que sa valeur est ≤ au montant de seuil (à fournir, section 24) : approbation par un MAGASINIER autre que le compteur, ou par ADMIN ;
  - sinon : approbation par ADMIN ou FINANCE ;
  - le compteur ne peut jamais approuver son propre comptage.
- **RG-INV-05 Clôture.** Un mouvement est créé pour chaque écart : AJUSTEMENT_POSITIF ou AJUSTEMENT_NEGATIF, avec motif (casse, vol, erreur de comptage, péremption, autre). Valorisation au CUMP courant. Un inventaire CLOTURE est en lecture seule.
- **RG-INV-06 Pas de blocage.** Les mouvements effectués pendant un inventaire ne sont pas bloqués. Ils sont pris en compte au rapprochement (RG-INV-03).
- **RG-INV-07 Inventaire d'ouverture.** Même procédure. Les entrées sont de type STOCK_INITIAL, avec un prix unitaire obligatoire qui alimente le CUMP.

## 19. Notifications, emails et Gmail (RG-NOT, RG-GML)

- **RG-NOT-01 Notifications dans l'application.** Une cloche et une liste. Événements : approbation demandée ou décidée ; BC approuvé ; réception à valider ; distribution à servir ; quarantaine en attente ; facture bloquée ; paiement à valider ; inventaire à approuver ; alerte de stock ; échéance proche ; réponse fournisseur reçue.
- **RG-NOT-02 Email.** Mêmes événements, selon la préférence de chaque utilisateur. Expéditeur technique : À VALIDER (section 25).
- **RG-NOT-03 Rappels.** Document en attente depuis N jours (proposition : 3 jours) : rappel aux approbateurs.

- **RG-GML-01 Connexion.** Chaque utilisateur connecte sa propre boîte Gmail par l'autorisation Google. Les permissions demandées sont les plus étroites possibles : envoi, et lecture limitée aux fils créés par l'application. Les jetons restent côté serveur. L'utilisateur peut révoquer l'accès à tout moment.
- **RG-GML-02 Envoi validé.** Aucun envoi automatique. L'assistant rédige, l'utilisateur relit et clique sur « Envoyer ». L'email part de sa boîte Gmail. Chaque envoi est tracé : destinataire, objet, document lié, date, auteur de la validation.
- **RG-GML-03 Liaison.** L'objet contient la référence du document (ex. `[PF-2026-00012]`). L'identifiant du fil Gmail est enregistré sur le document, et les réponses sont rattachées à ce fil.
- **RG-GML-04 Lecture.** Relève à la demande et périodiquement (paramètre, proposition : 15 minutes). Seuls les fils créés par l'application sont lus. Une réponse avec pièce jointe est proposée à IA-01. Aucune donnée n'est enregistrée sans validation (RG-IA-01).
- **RG-GML-05 Interdits.** Envoyer sans validation ; lire la boîte entière ; répondre automatiquement ; transmettre le contenu d'un email à un tiers.
- **RG-GML-06 Modèle.** Email en français. Objet et corps générés à partir du document : référence, lignes (article, quantité), date souhaitée, délai demandé. Aucun prix ni délai n'est inventé.
- **RG-GML-07 Contrainte d'accès (vérifiée).** Google classe les permissions Gmail par niveaux. L'envoi (`gmail.send`) est une permission sensible. La lecture (`gmail.readonly`) est une permission restreinte : si les messages ou les jetons sont stockés sur des serveurs, une évaluation de sécurité Google peut être exigée. Une application déclarée « Interne » dans un domaine Google Workspace n'est pas soumise à cette vérification. Voir V1, section 25.

## 20. Espace IA

Gemini (API Google) est appelé uniquement par des fonctions serveur. Le navigateur ne voit jamais la clé. Toute sortie de l'IA est une suggestion, validée par un humain avant tout enregistrement.

### 20.1 Fonctions IA retenues

Toutes sont prioritaires. L'ordre ci-dessous suit les dépendances techniques.

| Réf | Fonction | Entrée | Ce que fait l'IA | Ce que valide l'humain | Ordre |
|---|---|---|---|---|---|
| IA-01 | Extraction de documents | PDF ou photo : pro-forma, BL, facture | Extrait les champs en JSON, avec un niveau de confiance par champ | Chaque champ, avant enregistrement | 1 |
| IA-02 | Comparaison assistée des pro-formas | Pro-formas normalisés | Vérifie la comparabilité, rédige la synthèse et la justification | La sélection et la justification | 2 |
| IA-03 | Détection d'anomalies | Factures, DA, réceptions | Explique les anomalies relevées par règles (doublons, prix hors historique, quantités inhabituelles) | La décision | 3 |
| IA-04 | Assistant email Gmail | DA, BC, pro-formas, réponses reçues | Rédige les demandes, classe les réponses, propose les actions | Chaque envoi, chaque donnée enregistrée | 4 |
| IA-05 | Espace IA (assistant) | Langage naturel | Exécute les actions courantes via les services de l'application | Confirmation avant toute écriture | 5 |
| IA-06 | Suggestions de réapprovisionnement | Stock, seuils, consommation | Propose des DA de stock, avec quantité et explication | La création et la soumission de la DA | 6 |
| IA-07 | Analyse de fichiers tabulaires | Excel ou CSV (tarifs, comptages) | Rapproche les colonnes des champs, signale les erreurs | L'aperçu et la confirmation avant import | 7 |
| IA-08 | Synthèse et indicateurs commentés | Indicateurs de l'application | Rédige des synthèses et répond à des questions (lecture seule) | Aucune écriture | 8 |

### 20.2 Détail des fonctions

**IA-01 Extraction.**
- Types : pro-forma, BL, facture, et DA papier en option.
- Entrée : PDF (nombre de pages limité, paramètre) ou image (JPEG, PNG). Taille maximale applicative : 10 Mo (À VALIDER). Le fichier est conservé dans le stockage et lié au document.
- Sortie : JSON conforme au schéma du type (fournisseur, numéros, dates, lignes, totaux, conditions), avec un niveau de confiance par champ : haut, moyen, bas.
- Contrôles serveur : totaux recalculés (somme des lignes égale le total HT, TVA cohérente) ; fournisseur et articles rapprochés des référentiels (SKU). Un champ vide ou incohérent est marqué « à vérifier ».
- Interface : écran à deux volets (document à gauche, champs à droite), champs faibles surlignés. L'utilisateur corrige, puis valide.
- Échec (délai dépassé, JSON invalide, document illisible) : saisie manuelle proposée. Rien n'est enregistré partiellement.

**IA-02 Comparaison.**
- Les scores sont calculés par RG-PF-06, de façon déterministe. L'IA ne note pas.
- L'IA vérifie la comparabilité : unités, TVA incluse ou non, validité, quantités. Elle liste les points manquants.
- Elle rédige en français une justification proposée, que l'ACHAT peut modifier avant enregistrement.

**IA-03 Anomalies.**
- Règles déterministes d'abord : doublon de facture (même fournisseur et même numéro, ou même montant et date très proches), écart à trois voies, prix supérieur de X % à l'historique (paramètre, proposition : 10 %), quantité supérieure de Y fois la moyenne historique (paramètre), fournisseur bloqué ou inactif, échéance incohérente.
- L'IA rédige l'explication et la piste de vérification.
- Niveaux : BLOQUANT (empêche la validation, par exemple un doublon exact) ou ALERTE (information).

**IA-04 Assistant email.**
- Brouillon : modèle standard, reformulation par l'IA (ton professionnel, en français). Le contenu factuel vient de la base : lignes, quantités, dates. L'IA n'invente ni prix ni délai.
- Lecture : pour les seuls fils liés à l'application, classification en PRO-FORMA_JOINT, QUESTION, REFUS ou AUTRE. Un pro-forma joint est traité par IA-01 et donne lieu à un brouillon de pro-forma à valider. Une question est notifiée à l'acheteur avec un résumé.
- Envoi : toujours soumis à validation humaine (RG-GML-02).

**IA-05 Assistant.** Spécifié en 20.4.

**IA-06 Réapprovisionnement.**
- Déclencheur : disponible ≤ seuil minimum de l'article.
- Quantité suggérée, par règle : seuil maximum − (disponible + quantités commandées non reçues). La consommation moyenne sur une fenêtre (paramètre, proposition : 90 jours) est donnée comme explication.
- L'IA explique et priorise. Elle crée un brouillon de DA de stock (RG-DA-01). Rien n'est soumis sans l'utilisateur.

**IA-07 Fichiers tabulaires.**
- Usage : import de tarifs fournisseurs ou de comptages d'inventaire.
- L'IA propose la correspondance colonnes et champs. Le serveur valide les types, les doublons et les SKU. L'utilisateur voit un aperçu (lignes valides, erreurs) et confirme avant toute écriture.

**IA-08 Synthèse.**
- Lecture seule sur les indicateurs : délais fournisseurs moyens, taux de refus, dépenses par centre de coût, valeur du stock, factures en retard.
- Les chiffres viennent toujours du serveur. L'IA les commente, elle ne les calcule pas.

### 20.3 Garde-fous de l'IA (RG-IA)

- **RG-IA-01 L'IA propose, l'humain décide.** Aucune donnée extraite ou suggérée n'est enregistrée sans validation explicite.
- **RG-IA-02 Traçabilité des suggestions.** Toute sortie IA est stockée comme suggestion : PROPOSEE, puis ACCEPTEE, MODIFIEE ou REJETEE. Elle porte le document source, le modèle et la version du prompt, l'auteur, la date et la décision humaine.
- **RG-IA-03 Aucun droit propre.** Chaque appel agit avec les droits de l'utilisateur, contrôlés côté serveur comme dans l'interface.
- **RG-IA-04 Actions interdites à l'IA, assistant compris.** Approuver ou rejeter ; valider une réception, une distribution, une facture ou une exception ; enregistrer ou valider un paiement ; valider un ajustement d'inventaire ; annuler un document validé ; modifier un prix, une quantité validée, un rôle ou un paramètre ; supprimer ; envoyer un email sans validation ; accorder une tolérance.
- **RG-IA-05 Données.** Les appels à Gemini passent uniquement par une fonction serveur. La clé API est un secret serveur. Les données envoyées sont minimisées : seules les informations utiles au traitement partent. Les conditions de traitement des données de l'offre Gemini retenue sont à vérifier avant la mise en production.
- **RG-IA-06 Contenus non fiables.** Le texte des documents et des emails est traité comme des données, jamais comme des instructions. Les consignes système sont fixes. La sortie doit respecter le schéma JSON. Toute sortie passe par les contrôles métier.
- **RG-IA-07 Limites.** Formats acceptés : PDF, JPEG, PNG. Taille maximale et quota par utilisateur et par jour : paramètres (section 24).
- **RG-IA-08 Journal.** Chaque appel est journalisé : utilisateur, fonction, document, durée, statut, décision humaine. Le contenu intégral des documents n'est pas copié dans les journaux.
- **RG-IA-09 Échec.** Une erreur ou une sortie invalide produit un message clair et propose la saisie manuelle. Aucune donnée partielle n'est enregistrée.
- **RG-IA-10 Langue.** Réponses, brouillons et explications en français.
- **RG-IA-11 Visibilité.** Une réponse de l'IA ne révèle que les données que l'utilisateur est autorisé à voir (RG-IA-03).

### 20.4 Assistant en langage naturel (IA-05)

- **Accès.** Un panneau « Espace IA » est disponible pour tout utilisateur connecté. Les conversations sont conservées par utilisateur, avec une durée de rétention paramétrable.
- **Fonctionnement.** Le modèle choisit parmi une liste fermée d'outils : créer un brouillon de DA, lister les BC en retard, consulter le stock d'un article, préparer une demande de pro-forma, préparer un email. Chaque outil appelle le service métier serveur correspondant, qui applique les droits et les règles.
- **Confirmation.** Pour toute écriture, le serveur renvoie une carte de confirmation : résumé exact de l'action, montants, destinataire. L'exécution n'a lieu qu'au clic de l'utilisateur.
- **Précisions.** Si un paramètre manque (article, quantité, date), l'assistant demande une précision avant d'agir.
- **Refus.** Une demande hors droits ou interdite (RG-IA-04) reçoit un refus expliqué, avec renvoi vers l'écran concerné.
- **Exemples de demandes.**
  - « Crée une DA de 10 ramettes A4 pour mon département, pour le 15/01/2027 » : brouillon de DA, puis carte de confirmation.
  - « Quel est le stock de stylos bleus ? » : lecture seule.
  - « Liste les BC approuvés non reçus depuis 30 jours » : liste.
  - « Envoie la demande de pro-forma de la DA-2026-00012 au fournisseur A » : brouillon d'email, carte de confirmation, envoi après clic.
- **Journal.** Chaque action de l'assistant est journalisée au nom de l'utilisateur, avec la mention « via assistant IA ».

## 21. Architecture technique et sécurité

### 21.1 Pile technique

- **Interface** : HTML, CSS et JavaScript en modules ES, sans framework ni bundler obligatoire. Responsive : ordinateur, tablette, et mobile pour les saisies de réception et de comptage. Firebase JavaScript SDK modulaire, chargé depuis un CDN avec une version fixée.
- **Firebase Authentication** : email et mot de passe. Aucune inscription publique.
- **Cloud Firestore** : base de données, avec écoute temps réel pour les listes et les tableaux de bord.
- **Cloud Functions** (Node.js, version LTS) : toutes les écritures métier, ainsi que les appels à Gemini et à Gmail.
- **Cloud Storage** : pièces jointes (PDF, images).
- **Cloud Scheduler** : relève Gmail, rappels, indicateurs.
- **Firebase Hosting** : site statique.
- **Secret Manager** : clé Gemini et secrets OAuth.
- **Environnements** : deux projets Firebase, test et production. Les données de test ne vont qu'en test.
- **Plan tarifaire** : le plan Blaze est requis pour les Cloud Functions. À confirmer avant le démarrage (voir section 25).

### 21.2 Répartition des responsabilités

- **Interface** : affichage, saisie, appel des fonctions serveur.
- **Cloud Functions** : toute écriture, toute transition de statut, tous les calculs (totaux, scores, rapprochement à trois voies, CUMP), la numérotation, les approbations, le journal.
- **Règles Firestore** : refus par défaut. Lecture selon la visibilité de la section 5.3. Aucune écriture directe depuis le navigateur.
- **Justification** : les invariants de stock et de paiement ne peuvent pas être garantis par les seules règles de sécurité. Ils sont donc garantis par le serveur.

### 21.3 Atomicité, idempotence et concurrence

- Toute opération métier passe par une fonction appelable (callable) qui exécute une transaction Firestore (RG-GEN-07).
- Chaque appel porte un identifiant d'opération. Le résultat est conservé dans la collection `operations` ; un rejeu renvoie ce résultat (RG-GEN-08).
- Chaque document porte un numéro de version. Une écriture avec une version périmée échoue (RG-GEN-09).

### 21.4 Sécurité

- **Mots de passe** : 10 caractères minimum (À VALIDER). Changement obligatoire à la première connexion. Verrouillage temporaire après N échecs (paramètre).
- **Sessions** : expiration après inactivité (paramètre).
- **Rôles** : vérifiés dans chaque fonction serveur, jamais seulement dans l'interface.
- **Entrées** : validées côté serveur selon un schéma. Données affichées échappées (protection contre l'injection de script). Aucun `innerHTML` alimenté par des données utilisateur.
- **En-têtes** : HTTPS obligatoire, politique de sécurité de contenu stricte sur Hosting.
- **Secrets** : jamais dans le code, ni dans le dépôt, ni dans le navigateur.
- **Journal d'audit** : RG-GEN-13. **Sauvegardes** : export Firestore planifié, restauration testée avant la production.
- **Données personnelles** : seules les données nécessaires sont collectées ; la durée de conservation des pièces comptables est à fournir (section 24).

### 21.5 Hors connexion

- Consultation avec cache local (persistance Firestore).
- Toute écriture métier est bloquée hors connexion, avec un message clair (RG-GEN-12). Aucune file d'attente.

### 21.6 Performance

- Listes paginées (50 lignes par page).
- Index composites documentés (section 22).
- Lignes des documents stockées en sous-collections, pour des lectures ciblées.

### 21.7 Tests et déploiement

- **Tests unitaires** des calculs : scores, CUMP, TVA, rapprochement, reliquat. Les valeurs attendues sont celles de la section 23.
- **Tests des règles** Firestore avec l'émulateur Firebase.
- **Tests de bout en bout** des scénarios de la section 23, avec émulateurs (Auth, Firestore, Functions).
- **Tests de l'IA** : jeux de documents types, dont des documents de mauvaise qualité, avec et sans champs manquants.
- **Déploiement** : test d'abord, puis recette par les utilisateurs, puis production. Chaque déploiement en production est tracé dans le journal.

## 22. Modèle de données Firestore

### 22.1 Conventions

- Noms de collections en minuscules, avec des tirets bas. Champs en français, en snake_case (`departement_id`, `montant_estime_ht`).
- Champs communs : `numero`, `statut`, `version`, `cree_le`, `cree_par`, `modifie_le`, `modifie_par`.
- Les lignes d'un document sont dans une sous-collection `lignes`, avec des identifiants stables. Un identifiant de ligne n'est jamais réutilisé.
- Montants en Ar entiers ; le CUMP a deux décimales.
- Les écritures passent par les fonctions serveur (section 21.2). Les règles Firestore interdisent toute écriture directe.

### 22.2 Collections

| Collection | Contenu principal | Remarques |
|---|---|---|
| `utilisateurs/{uid}` | Nom, email, département, rôles, statut, délégations | Pas de jeton Gmail ici |
| `departements/{id}` | Nom, code, Chef de Service, statut | Un département = un centre de coût |
| `budgets/{departement_id}_{exercice}` | Montant annuel, engagé, réservé | Mis à jour par les fonctions |
| `fournisseurs/{id}` | Code, raison sociale, identifiants, emails, crédit de paiement, TVA, statut | RG-REF-02 |
| `articles/{sku}` | Libellé, famille, unité de base, conversions, suivi lot et série, code-barres, seuils, statut | Clé = SKU |
| `tarifs_historique/{id}` | SKU, fournisseur, prix unitaire, date, source | RG-REF-07 |
| `depots/{id}`, `emplacements/{id}` | Dépôt central, zones | Un dépôt en V1 |
| `stock/{sku}` | Disponible, réservé, quarantaine, CUMP, version | Une ligne par article |
| `mouvements_stock/{id}` | Type, article, quantité, compartiments avant et après, valeur, CUMP, source, opération | Ajout seul (RG-STK-02) |
| `demandes_achat/{id}` + `lignes` | Type, numéro, département, demandeur, date souhaitée, justification, statut, montant estimé | RG-DA |
| `demandes_achat/{id}/approbations/{etape}` | Étape, rôles autorisés, décision, auteur, date, motif | Sous-collection |
| `proformas/{id}` + `lignes` | Fournisseur, validité, délai, crédit, source, pièces, statut, verrouillage, version précédente | RG-PF |
| `comparatifs/{id}` | Demandes liées, pondérations, scores, justification, pro-forma retenu | Figé à la sélection |
| `bons_commande/{id}` + `lignes` | Fournisseur, comparatif, statut, total HT, version, date d'envoi | Chaque ligne référence la ligne de DA |
| `receptions/{id}` + `lignes` | BC, BL, date, statut, quantités reçues, acceptées, non conformes, refusées, motifs | Chaque ligne référence la ligne de BC |
| `quarantaines/{id}` | SKU, quantité, valeur, réception d'origine, statut, décision | RG-QUA |
| `retours_fournisseur/{id}` + `lignes` | Fournisseur, origine, statut, factures et avoirs liés | RG-RET |
| `distributions/{id}` + `lignes` | Type (DA ou DIRECTE), département, demandeur, destinataire, statut, quantités prévues et servies, accusé | RG-DIST |
| `factures/{id}` + `lignes` | Numéro fournisseur, fournisseur, dates, BC liés, statut, totaux, empreinte d'unicité, résultat par ligne, option retenue | RG-FAC |
| `avoirs/{id}` | Numéro fournisseur, montant TTC, factures et retours liés, statut | RG-RET-04 |
| `paiements/{id}` | Numéro, montant, mode, référence, statut, préparateur, validateur, affectations | RG-PAI |
| `inventaires/{id}` + `lignes` | Périmètre, statut, instantané, comptage, écart, valeur de l'écart | RG-INV |
| `notifications/{uid}/items/{id}` | Type, message, lien, lu | RG-NOT |
| `journal_audit/{id}` | Horodatage, utilisateur, source, action, entité, valeurs avant et après, motif | Ni modifiable ni supprimable |
| `operations/{id}` | Résultat, utilisateur, date | Idempotence (RG-GEN-08) |
| `sequences/{type}_{exercice}` | Dernier numéro attribué | Incrémenté en transaction |
| `parametres/{cle}` + `historique` | Valeur, version, auteur, date | RG-REF-06 |
| `ia_suggestions/{id}` | Fonction, source, sortie JSON, confiance, statut, décision | RG-IA-02 |
| `ia_journal/{id}` | Utilisateur, fonction, document, durée, statut | RG-IA-08 |
| `assistant/{uid}/conversations/{id}/messages` | Messages de l'assistant | Rétention paramétrable |
| `gmail_fils/{id}` | Identifiant de fil, document lié, direction, objet, classification, traitement | RG-GML-03 |

Les jetons OAuth Gmail ne sont jamais stockés dans Firestore côté lecture client : ils sont dans Secret Manager ou dans un emplacement inaccessible au navigateur.

### 22.3 Identifiants déterministes

- Mouvement de stock : `{source_id}_{ligne_id}_{type}`. Un même mouvement ne peut donc exister qu'une fois (RG-REC-08).
- Ligne de réception : `{reception_id}_{bc_ligne_id}`.
- Facture : clé d'unicité `{fournisseur_id}_{numero_fournisseur}` (RG-FAC-02).

### 22.4 Index composites principaux

- `mouvements_stock` : `sku` ascendant, `cree_le` descendant.
- `demandes_achat` : `departement_id`, `statut`, `cree_le`.
- `bons_commande` : `fournisseur_id`, `statut`.
- `factures` : `fournisseur_id`, `statut`, `echeance`.
- Groupe de collections `approbations` : `decision`, `roles_autorises` (array-contains), `statut`, pour la file « à approuver ».

## 23. Cas de test

### 23.1 Données de référence des tests

- Seuil S1 = 500 000 Ar ; seuil S2 (mise en concurrence) = 300 000 Ar. Valeurs de test uniquement.
- Tolérances : quantité 0 %, prix 2 %. Pondérations : prix 50, délai 30, paiement 20.
- Article ART-001 : Ramette A4, unité la rame.
- Article ART-002 : Stylo bleu, unité l'unité ; 1 carton = 12 unités.
- Départements : Dép. Test 1 et Dép. Test 2. Comptes : voir section 24.2.

### 23.2 Scénarios

| N° | Scénario | Données | Résultat attendu |
|---|---|---|---|
| T-01 | Coloration stock | Ramette : disponible 40, demandé 50. Stylo : disponible 80, demandé 50. Article X : disponible 0, demandé 50. | Ramette en orange, « Disponible : 40 sur 50 », servi 40, à acheter 10. Stylo en vert, servi 50, à acheter 0. Article X sans couleur, à acheter 50. |
| T-02 | Notation des pro-formas | Quantité 100. A : 10 000 Ar l'unité, délai 7 j, crédit 30 j. B : 9 500 Ar l'unité, délai 14 j, crédit 30 j. | Totaux : A = 1 000 000, B = 950 000. Score prix A 95, B 100. Score délai A 100, B 50. Score paiement A 100, B 100. Score total A 97,5, B 85. A est retenu sans justification. Si B est retenu, la justification est obligatoire. |
| T-03 | Verrouillage | Pro-forma au statut RECU. | Modification du prix refusée. Hausse de quantité : nouveau pro-forma exigé. |
| T-04 | Approbation d'une DA | a) DA de 250 000 Ar, Dép. Test 1. b) DA de 600 000 Ar, Dép. Test 1. | a) Approuvable par ACHAT ou ADMIN ; refusée au CHEF_SERVICE. b) Approuvable par le CHEF_SERVICE de Dép. Test 1, par ACHAT ou par ADMIN ; refusée au CHEF_SERVICE de Dép. Test 2. |
| T-05 | Dépassement budgétaire | Budget de Dép. Test 1 : 1 500 000. Engagé : 1 200 000. Réservé : 0. Nouvelle DA : 400 000. | Restant : 300 000. Dépassement : 100 000. Une étape ADMIN ou FINANCE s'ajoute. Une même personne ne peut pas satisfaire les deux étapes (RG-APP-03). |
| T-06 | Réception partielle | BC de 100 stylos à 10 000 Ar, stock initial 0. Réception de 60 : 55 acceptées, 5 refusées (casse). | Disponible +55. Pas de quarantaine. CUMP 10 000. Reliquat 45. BC en PARTIELLEMENT_RECU. |
| T-07 | Non conforme puis libération | Même BC. Réception de 60 : 55 acceptées, 5 non conformes. Puis libération des 5. | Après réception : disponible 55, quarantaine 5, reliquat 45. Après libération : disponible 60, quarantaine 0, reliquat 40. |
| T-08 | Unités de conversion | Réception saisie en cartons (1 carton = 12 unités). | 5 cartons = 60 unités (accepté). 2,5 cartons = 30 unités (accepté). 0,1 carton = 1,2 unité (refusé, non entier). |
| T-09 | Surplus | BC de 100 ; acceptée cumulée 55 ; nouvelle réception de 50 acceptées. | Refusé : reliquat de 45. Avec dérogation écrite de ACHAT et motif : accepté. |
| T-10 | Idempotence | La même validation de réception est envoyée deux fois avec le même identifiant d'opération. | Stock augmenté une seule fois (+55). Le second appel renvoie le même résultat. Sans identifiant d'opération, le second appel est refusé : « réception déjà validée ». |
| T-11 | CUMP | Stock physique 100 à 10 000 Ar (CUMP). Entrée de 50 à 11 000 Ar. | CUMP = (1 000 000 + 550 000) / 150 = 10 333,33, affiché 10 333 Ar. Sortie de 30 valorisée au CUMP courant ; CUMP inchangé. |
| T-12 | Stock négatif | Disponible 10. Distribution demandée de 12. | Refusée. Une distribution de 10 est acceptée et ramène le disponible à 0. |
| T-13 | DA servie depuis le stock | Ramette : disponible 40. DA de 50 approuvée, avec 40 servis et 10 à acheter. | À l'approbation : réservé 40, disponible 0, BD créé pour 40. Après service de 40 : sortie de 40 au CUMP, réservé 0, ligne DA distribuée 40, à acheter 10. |
| T-14 | Facture conforme | BC de 100 à 10 000 Ar, acceptée 55. Facture : 55 × 10 000. | HT 550 000 ; TVA 110 000 ; TTC 660 000. Statut VALIDEE, libellé « À payer ». |
| T-15 | Excédent de quantité | Même BC. Facture : 60 × 10 000. | HT 600 000 ; TVA 120 000 ; TTC 720 000. Écart de quantité : 5 unités. (a) BLOQUEE, 720 000 TTC. (b) PARTIELLEMENT_VALIDEE : 660 000 TTC validés, 60 000 TTC bloqués. (c) Approuvée par FINANCE : VALIDEE, 720 000 TTC. |
| T-16 | Écart de prix | Même BC. Facture : 55 × 11 000. | HT 605 000 ; TVA 121 000 ; TTC 726 000. Écart de prix de +10 % (au-delà de 2 %), soit 55 000 Ar HT. Ligne bloquée. Option (b) non proposée. Facture BLOQUEE tant qu'il n'y a ni facture corrigée, ni avoir, ni exception (c). |
| T-17 | Doublon | Même fournisseur, même numéro de facture déjà saisi. Puis : même fournisseur, autre numéro, même montant et date très proche. | Premier cas : refusé. Second cas : alerte IA-03, non bloquante. |
| T-18 | Paiements partiels | Facture VALIDEE de 660 000 TTC. Paiement de 300 000, puis de 360 000. | Après le premier : PARTIELLEMENT_PAYEE, solde 360 000. Après le second : SOLDEE. Tentative d'affecter 700 000 à cette facture : refusée. |
| T-19 | Avoir | Facture VALIDEE de 660 000 TTC. Avoir de 60 000 TTC (50 000 HT + 10 000 TVA) pour le retour de 5 unités. | Montant dû : 600 000. Un paiement de 600 000 solde la facture. |
| T-20 | Inventaire | Article théorique 200, compté 198 (−1 %). Autre article théorique 200, compté 195 (−2,5 %). | −1 % : approbation par un autre magasinier ou ADMIN, si la valeur est sous le seuil. −2,5 % : approbation par ADMIN ou FINANCE. Le compteur ne peut approuver ni l'un ni l'autre. |
| T-21 | Droits d'approbation | DEMANDEUR approuve sa DA. ACHAT approuve une DA de 250 000. CHEF_SERVICE de Dép. Test 2 approuve une DA de Dép. Test 1. | Premier cas refusé. Deuxième accepté. Troisième refusé. |
| T-22 | Email | Envoi sans validation. Envoi après clic « Envoyer ». Réponse avec pièce jointe sur un fil créé par l'application. Email d'un fil non lié. | Envoi sans validation refusé. Envoi validé tracé (destinataire, objet, document, date, validateur). Réponse proposée à IA-01, rien enregistré sans validation. Email non lié : ignoré, jamais lu. |
| T-23 | Extraction IA | Sortie JSON invalide. Facture dont la somme des lignes HT ne correspond pas au total indiqué. | JSON invalide : message et saisie manuelle proposée, rien enregistré. Incohérence de total : champ marqué « à vérifier », enregistrement bloqué jusqu'à correction. |
| T-24 | Assistant | « Approuve la DA-2026-00012 » puis « Crée une DA de 10 stylos bleus ». | La première demande est refusée avec explication. La seconde produit un brouillon et une carte de confirmation ; rien n'est créé avant le clic. |
| T-25 | Rebut | Quarantaine de 5 unités ; décision REBUT par CONTROLEUR_QUALITE. | Statut REBUT_A_APPROUVER. Aucune sortie tant que ADMIN n'approuve pas. Ensuite SORTIE_REBUT de 5 unités à la valeur CUMP. |

## 24. Paramètres et valeurs à fournir

### 24.1 Paramètres

| Paramètre | Valeur proposée | Statut |
|---|---|---|
| S1, seuil d'approbation des DA et BC | À fournir (test : 500 000 Ar) | À FOURNIR |
| S2, seuil de mise en concurrence | À fournir (test : 300 000 Ar) | À FOURNIR |
| Montant d'écart d'inventaire nécessitant ADMIN ou FINANCE | À fournir | À FOURNIR |
| Tolérance quantité (trois voies) | 0 % | Confirmé |
| Tolérance prix (trois voies) | 2 % | Confirmé |
| Pondérations des pro-formas | Prix 50, délai 30, paiement 20 | Confirmé, modifiable |
| Seuil d'écart d'inventaire (pourcentage) | 2 % | Confirmé |
| TVA par défaut | 20 % (illustratif) | Par fiche fournisseur (V7) |
| Rappel d'approbation en attente | 3 jours | À VALIDER |
| Alerte de pro-forma retenu sans BC | 7 jours | À VALIDER |
| Alerte de quarantaine en attente | 7 jours | À VALIDER |
| Relève des réponses Gmail | 15 minutes | À VALIDER |
| Écart de prix signalé par IA-03 | 10 % | À VALIDER |
| Fenêtre de consommation (IA-06) | 90 jours | À VALIDER |
| Taille maximale d'un fichier IA | 10 Mo | À VALIDER |
| Quota d'appels IA par utilisateur et par jour | À fournir | À FOURNIR |
| Exercice budgétaire | Année civile | À VALIDER |
| Mot de passe | 10 caractères minimum | À VALIDER |
| Durée de conservation des pièces | À fournir, selon la réglementation applicable | À FOURNIR |
| Mentions légales et numérotation imposée (BC, factures) | À fournir | À FOURNIR |
| Identifiants légaux des fournisseurs | À définir avec le métier | À FOURNIR |
| Motifs de non-conformité et de refus | Liste de la section 12 | À VALIDER |

### 24.2 Comptes et données de test

Ces comptes sont créés au premier déploiement en test, pour que plusieurs rôles soient testables dès le départ.

| Identifiant de test | Rôle | Département |
|---|---|---|
| admin.test@exemple.com | ADMIN | Aucun |
| finance.test@exemple.com | FINANCE | Aucun |
| achat.test@exemple.com | ACHAT | Aucun |
| achat2.test@exemple.com | ACHAT | Aucun |
| chef1.test@exemple.com | CHEF_SERVICE | Dép. Test 1 |
| chef2.test@exemple.com | CHEF_SERVICE | Dép. Test 2 |
| demandeur1.test@exemple.com | DEMANDEUR | Dép. Test 1 |
| demandeur2.test@exemple.com | DEMANDEUR | Dép. Test 2 |
| magasinier.test@exemple.com | MAGASINIER | Aucun |
| magasinier2.test@exemple.com | MAGASINIER | Aucun |
| controle.test@exemple.com | CONTROLEUR_QUALITE | Aucun |
| compta.test@exemple.com | COMPTABLE | Aucun |

- Les mots de passe initiaux sont générés à l'installation et transmis hors du dépôt. Ils ne figurent jamais dans le code. Changement obligatoire à la première connexion.
- En production, seul le compte administrateur initial est créé à l'installation. Les autres comptes sont créés par l'Administration.
- Fournisseurs de test : Fournisseur A, B et C, avec des crédits de paiement et des régimes de TVA différents.
- Articles de test : ART-001 (Ramette A4) et ART-002 (Stylo bleu), décrits en section 23.1.

## 25. Points à valider

Chaque point a une hypothèse par défaut, déjà implémentée comme paramètre. Le développement peut démarrer sans attendre les réponses, sauf pour V1 et V8.

| Réf | Point | Hypothèse retenue par défaut | Décision attendue |
|---|---|---|---|
| V1 | Type des comptes Gmail | Si les comptes sont des comptes Google Workspace de l'entreprise, l'application est déclarée « Interne » et évite la vérification Google. Si ce sont des comptes Gmail personnels, une vérification Google est requise avant la production (RG-GML-07). | **Bloquant pour le planning** : confirmer le type de comptes. |
| V2 | Expéditeur des notifications automatiques | Un compte technique de l'entreprise, distinct des boîtes personnelles. | Choisir l'adresse d'expédition. |
| V3 | Imputation budgétaire | Les DA de stock sont imputées à un centre « Stock central ». Les distributions valorisent le département destinataire sans consommer son budget d'achat. | Confirmer. |
| V4 | Dépassement budgétaire | Approbation par ADMIN ou FINANCE uniquement. Le Chef de Service n'intervient pas. | Confirmer. |
| V5 | Approbation au-dessus de S1 | Une seule approbation suffit : Chef de Service, ACHAT ou ADMIN. | Confirmer. |
| V6 | Approbation sous S1 | ACHAT ou ADMIN. Le Chef de Service n'intervient qu'en cas de délégation. | Confirmer. |
| V7 | Taux de TVA | Défini par fiche fournisseur. Pas de TVA par article. | Confirmer s'il existe des articles exonérés. |
| V8 | Noms réels des départements, des Chefs de Service et des utilisateurs | Remplacés par les comptes de test (24.2). | **Bloquant pour la recette** : à fournir. |
| V9 | Plan Blaze et compte de facturation Google Cloud | Plan Blaze requis pour les Cloud Functions. | Confirmer le compte de facturation. Vérifier avant le démarrage que Firebase et l'API Gemini sont utilisables depuis Madagascar. |
| V10 | Rebut et ajustements | Rebut approuvé par ADMIN. Ajustements approuvés par ADMIN ou FINANCE. | Confirmer. |
| V11 | Valeurs de seuils et autres paramètres à fournir (24.1) | Valeurs de test. | À fournir. Le développement peut démarrer avec les valeurs de test. |

### Risques identifiés

- Toute écriture exige une connexion internet (choix assumé, RG-GEN-12). Une coupure bloque la saisie, sans risque de doublon.
- Le coût d'usage de Gemini et des Cloud Functions doit être suivi dès la phase de test (quotas RG-IA-07).
- La qualité d'extraction de documents photographiés peut être faible. La validation humaine (RG-IA-01) en limite l'impact.

## 26. Plan de tâches (à exécuter dans l'ordre)

Une tâche est terminée quand ses critères sont vérifiés par un test automatisé ou une démonstration, et que le journal d'audit contient les actions sensibles qu'elle introduit. Les références RG renvoient aux sections 6 à 20 ; les tests T-xx renvoient à la section 23.

### Phase 0 : cadrage technique

- [ ] **T-001** Créer les projets Firebase test et production. Activer Authentication, Firestore, Storage, Functions, Hosting, Scheduler et Secret Manager. *Dépendance : V9.* Critère : deux projets accessibles, plan Blaze actif.
- [ ] **T-002** Mettre en place le dépôt : `public/` (interface), `functions/` (fonctions serveur), `firestore.rules`, `tests/`. Fixer les versions du SDK Firebase et de Node.js. Critère : déploiement vide réussi en test.
- [ ] **T-003** Charger les paramètres de la section 24.1, avec leur historique. Critère : toute modification est tracée (RG-REF-06).
- [ ] **T-004** Mettre en place les séquences de numérotation (RG-GEN-01) et les identifiants d'opération (RG-GEN-08). Critère : deux appels simultanés donnent deux numéros différents.

### Phase 1 : accès, référentiels et journal

- [ ] **T-010** Authentification : création de compte par l'Administration, changement de mot de passe à la première connexion, désactivation (RG-REF-05, RG-GEN-10).
- [ ] **T-011** Rôles et visibilité (sections 5.1 et 5.3) appliqués dans les fonctions et dans les règles Firestore. Critère : tests de règles pour chaque ligne de la section 5.3.
- [ ] **T-012** Référentiels : départements avec Chef de Service, budgets par exercice, fournisseurs, articles, conversions (RG-REF-01 à 04). Critère : SKU non modifiable ; conversion non entière refusée.
- [ ] **T-013** Journal d'audit (RG-GEN-13) : toutes les actions sensibles y écrivent, rien n'est modifiable. Critère : toute tentative de modification est refusée, y compris par ADMIN.
- [ ] **T-014** Jeu de comptes et de données de test (section 24.2). Critère : chaque rôle peut se connecter.

### Phase 2 : demande d'achat et approbations

- [ ] **T-020** Moteur d'approbation : calcul des étapes à la soumission, figeage, séparation des personnes, rejet, délégation (RG-APP-01 à 05). Critère : T-04, T-05, T-21.
- [ ] **T-021** Calcul du budget : engagé, réservé, restant (RG-APP-06). Critère : T-05.
- [ ] **T-022** DA : création, champs obligatoires, coloration du stock, répartition (RG-DA-01 à 05). Critère : T-01.
- [ ] **T-023** Réservation à l'approbation, et bascule en achat si le stock a changé (RG-DA-06). Critère : partie réservation de T-13.
- [ ] **T-024** Retrait, modification, annulation, états et transitions de la DA (RG-DA-07 à 11). Critère : toute transition absente du tableau 9.2 est refusée.

### Phase 3 : pro-formas, comparaison et bon de commande

- [ ] **T-030** Saisie et verrouillage des pro-formas, validité, expiration (RG-PF-02 à 04). Critère : T-03.
- [ ] **T-031** Notation pondérée, sélection et justification (RG-PF-05 à 08). Critère : T-02.
- [ ] **T-032** Création du BC depuis le pro-forma retenu, approbation, envoi tracé (RG-BC-01 à 04). Critère : un BC approuvé ne modifie aucun stock.
- [ ] **T-033** Avenants, annulation, reliquat, clôture du BC (RG-BC-05 à 08). Critère : toute hausse de quantité sur un BC approuvé exige un nouveau pro-forma.

### Phase 4 : réception, quarantaine, retours et stock

- [ ] **T-040** Réception : somme exacte, plafond de quantité, conversions, validation atomique et idempotente (RG-REC-01 à 08). Critère : T-06, T-08, T-09, T-10.
- [ ] **T-041** Mouvements de stock, CUMP, interdiction du négatif (RG-STK-01 à 06). Critère : T-11, T-12.
- [ ] **T-042** Quarantaine et décisions : libérer, retourner, rebut avec approbation (RG-QUA-01 à 03). Critère : T-07, T-25.
- [ ] **T-043** Retours fournisseurs et avoirs (RG-RET-01 à 04). Critère : un refus à la réception ne produit aucun mouvement de stock.
- [ ] **T-044** Distribution : BD créé à l'approbation de la DA, service partiel, accusé de réception, annulation (RG-DIST-01 à 07). Critère : partie service de T-13.
- [ ] **T-045** Contre-passation d'une réception et d'une distribution (RG-REC-09, RG-DIST-06). Critère : refusée si les quantités ont déjà été consommées.

### Phase 5 : facturation, paiements et inventaire

- [ ] **T-050** Saisie des factures : unicité, calcul de la TVA, saisie anticipée (RG-FAC-01 à 04). Critère : T-14, T-17.
- [ ] **T-051** Rapprochement à trois voies, options (a), (b) et (c), écarts de prix (RG-FAC-05 à 12). Critère : T-15, T-16.
- [ ] **T-052** Paiements partiels, acomptes, circuit préparation et validation, avoirs (RG-PAI-01 à 05, RG-RET-04). Critère : T-18, T-19.
- [ ] **T-053** Échéancier et exports CSV (RG-PAI-06, RG-PAI-07). Critère : fichier lisible dans un tableur français (séparateur point-virgule).
- [ ] **T-054** Inventaire : ouverture, comptage, rapprochement, approbation, ajustements (RG-INV-01 à 06). Critère : T-20.
- [ ] **T-055** Inventaire d'ouverture (RG-INV-07, RG-STK-08). Critère : stock de départ valorisé, CUMP initialisé.

### Phase 6 : notifications et Gmail

- [ ] **T-060** Notifications dans l'application et par email (RG-NOT-01 à 03). Critère : chaque événement de la liste RG-NOT-01 produit une notification.
- [ ] **T-061** Connexion Gmail : autorisation Google, jetons côté serveur, révocation (RG-GML-01). Critère : aucun jeton visible dans le navigateur.
- [ ] **T-062** Envoi validé d'emails liés à un document (RG-GML-02, 03, 06). Critère : partie envoi de T-22.
- [ ] **T-063** Relève des seuls fils liés, sans lecture de la boîte entière (RG-GML-04, 05). Critère : partie lecture de T-22.

### Phase 7 : espace IA

- [ ] **T-070** Fonction serveur d'appel à Gemini(ou autre agent gratuit), sortie JSON validée par schéma, journalisation (RG-IA-02, 05, 06, 08). Critère : T-23.
- [ ] **T-071** IA-01 : extraction de pro-formas, BL et factures, écran à deux volets (section 20.2). Critère : rien n'est enregistré sans validation.
- [ ] **T-072** IA-02 : justification assistée de la sélection. Les scores restent déterministes (RG-PF-06). Critère : les scores de T-02 ne dépendent pas de l'IA.
- [ ] **T-073** IA-03 : anomalies détectées par règles, puis explications (section 20.2). Critère : un doublon exact est bloquant ; un écart de prix est signalé.
- [ ] **T-074** IA-04 : brouillons d'emails et classification des réponses liées. Critère : T-22.
- [ ] **T-075** IA-05 : assistant avec outils en liste fermée, cartes de confirmation, refus des actions interdites (RG-IA-04). Critère : T-24.
- [ ] **T-076** IA-06 : suggestions de réapprovisionnement et brouillons de DA de stock. Critère : aucune DA n'est soumise sans l'utilisateur.
- [ ] **T-077** IA-07 : import de fichiers tabulaires, avec aperçu et confirmation. Critère : import refusé si un SKU est inconnu.
- [ ] **T-078** IA-08 : synthèses en lecture seule. Critère : les chiffres proviennent des requêtes serveur.

### Phase 8 : indicateurs et administration

- [ ] **T-080** Indicateurs : délais fournisseurs, taux de refus, dépenses par centre de coût, valeur du stock, factures en retard.
- [ ] **T-081** Écrans d'administration : utilisateurs, départements, budgets, paramètres, journal d'audit avec filtres.

### Phase 9 : lots, péremption et codes-barres (ultérieure)

- [ ] **T-090** Suivi par lot et péremption, sorties en FEFO (RG-STK-09). Critère : un lot périmé n'est pas distribué.
- [ ] **T-091** Lecture de codes-barres à la réception et à l'inventaire (saisie par lecteur, caméra facultative). Critère : un code inconnu est signalé.

### Phase 10 : tests, sécurité et déploiement

- [ ] **T-100** Tests unitaires de tous les calculs (section 23) : scores, CUMP, TVA, rapprochement, reliquat, budget.
- [ ] **T-101** Tests des règles Firestore : chaque rôle, chaque collection, lecture et écriture.
- [ ] **T-102** Tests de bout en bout des 25 scénarios de la section 23.
- [ ] **T-103** Revue de sécurité : secrets, journal d'audit, en-têtes, validation des entrées, séparation des tâches.
- [ ] **T-104** Sauvegardes Firestore planifiées, restauration testée.
- [ ] **T-105** Déploiement en test, recette par les utilisateurs, puis mise en production. Remise du guide d'exploitation.

### Ordre d'exécution

Les phases s'enchaînent dans l'ordre de leur numéro. Certaines tâches d'une même phase peuvent être menées en parallèle. Une tâche ne démarre que lorsque ses dépendances sont validées par les tests cités.