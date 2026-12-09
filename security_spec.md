# Spécification de sécurité Firestore — ApproFlow

## 1. Invariants de données
1. **Isolation stricte par propriétaire et authentification vérifiée** : aucune lecture ni écriture anonyme ou non vérifiée (`email_verified == true` obligatoire).
2. **Master Gate sur les sous-collections** : tout document sous `/workspaces/{workspaceId}/*` vérifie l'existence et `ownerUid == request.auth.uid` du parent `/workspaces/{workspaceId}` ainsi que `resource.data.ownerUid == request.auth.uid` sur les requêtes `list`.
3. **Immutabilité des journaux (RG-GEN-13, RG-STK-02)** : `journal_audit` et `mouvements_stock` autorisent uniquement `create` (jamais `update`, jamais `delete`, même par ADMIN).
4. **Verrouillage des états terminaux** : une DA `CLOTUREE`/`REJETEE`/`ANNULEE`, un BC `SOLDE`/`REJETE`/`ANNULE`, et une Facture `SOLDEE`/`ANNULEE` bloquent toute modification ultérieure.
5. **Isolation PII** : `/users/{userId}` contient les informations personnelles et n'est accessible qu'au titulaire ou à l'administrateur vérifié.
6. **Intégrité temporelle et anti-usurpation** : `createdAt` et `ownerUid` sont immuables après création et alignés sur `request.time`.

## 2. Les 12 charges malveillantes (« Dirty Dozen »)
1. **Shadow Update (`isVerified: true`)** sur `/workspaces/{w}` : rejeté par `hasOnly` et `affectedKeys().hasOnly(...)`.
2. **Usurpation d'email non vérifié (`email_verified: false`)** pour accès admin : rejeté par `request.auth.token.email_verified == true`.
3. **Lecture PII d'un tiers** (`get /users/autre_uid`) : rejeté (`PERMISSION_DENIED`).
4. **Requête `list` globale sans filtre propriétaire** sur `demandes_achat` : rejeté par `resource.data.ownerUid == request.auth.uid`.
5. **Poisoning d'ID (`workspaceId` de 1,5 Ko ou avec `/`)** : rejeté par `isValidId()`.
6. **Usurpation de `ownerUid` à la création** (`ownerUid: "autre"`) : rejeté par `incoming().ownerUid == request.auth.uid`.
7. **Modification du `journal_audit`** (`update` ou `delete`) : rejeté (`allow update, delete: if false;`).
8. **Suppression d'un `mouvement_stock`** (`delete`) : rejeté (`allow update, delete: if false;`).
9. **Modification d'une facture `SOLDEE`** par un non-admin : rejeté par verrouillage d'état terminal.
10. **Falsification de horodatage (`createdAt` dans le passé)** : rejeté par `incoming().createdAt == request.time`.
11. **Champ de type invalide (`montantTotalHt: "1000"` au lieu d'entier)** : rejeté par `isValidDemandeAchat`.
12. **Écriture dans un espace orphelin (`/workspaces/inexistant/bons_commande/bc1`)** : rejeté par `exists(/databases/.../workspaces/inexistant)`.
