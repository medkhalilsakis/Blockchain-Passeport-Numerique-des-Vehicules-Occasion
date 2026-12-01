# AutoTrust v6 · Rapport de reconstruction et d’activation

## 1. Architecture avant modification

React et MetaMask géraient les signatures professionnelles. Express préparait les réservations et conservait les fiches dans SQLite. Le registre v5 disposait d’un circuit de revue EIP-712 des interventions. L’inscription administrative attribuait immédiatement le portefeuille du propriétaire. Les deux nœuds locaux 8545 et 8546 utilisaient le même chain ID et pouvaient présenter des historiques distincts.

## 2. Incohérences identifiées

- Une attribution par l’administrateur suffisait pour ouvrir les déclarations du garage. Il manquait une preuve d’acceptation initiale par le titulaire.
- L’ancienne alternative PowerShell permettait de signer les inscriptions avec le compte de test exposé par Hardhat. Les informations de connexion au réseau pouvaient être identiques entre deux historiques.
- Un hash soumis, un reçu réussi, l’indexation de l’intervention et la décision du titulaire correspondent à quatre faits différents. Certains rappels de synchronisation affichaient une confirmation avant la relecture du reçu.
- L’annuaire administratif avait besoin de distinguer le candidat du titulaire confirmé. Des déclarations expirées pouvaient rester affichées en attente dans la copie SQLite jusqu’à un nouvel événement.

## 3. Anciennes logiques retirées

L’attribution immédiate, l’acceptation initiale payée par le titulaire et la commande locale alternative d’inscription ont été retirées du parcours v6. Les comptes professionnels utilisent le défi de connexion et le JWT. Le propriétaire utilise son invitation. L’acheteur accède directement à la recherche publique.

Les routes de compatibilité nécessaires aux anciens clients délèguent aux mêmes contrôleurs. Le code historique déployé reste accessible sur sa propre chaîne.

## 4. Architecture et transitions livrées

| Opération | Preuve | Conséquence |
|---|---|---|
| Réservation | Matricule normalisée, HMAC-SHA-256 privé, identifiant et sel aléatoires | Fiche SQLite en attente |
| Inscription | Reçu canonique signé par l’administrateur, événements VehicleRegistered et OwnershipProposed | Passeport enregistré, OWNER_PENDING, invitation |
| Acceptation initiale | EIP-712 OwnershipAcceptance du candidat, relais autorisé, OwnershipAccepted | OWNER_CONFIRMED |
| Déclaration du garage | Autorisation actuelle, propriété acceptée, kilométrage cohérent, facture SHA-256 et MaintenanceSubmitted | PENDING et kilométrage confirmé conservé |
| Décision positive | EIP-712 MaintenanceDecision et MaintenanceApproved | APPROVED et mise à jour du kilométrage |
| Contestation | EIP-712 MaintenanceDecision avec empreinte du motif et MaintenanceRejected | REJECTED, motif privé dans SQLite, kilométrage conservé |
| Sept jours révolus | Horodatage du bloc et lecture du registre | EXPIRED. Une transaction d’expiration ou la soumission suivante inscrit l’événement |

Le domaine EIP-712 lie AutoTrust, sa version de domaine 1, le chain ID et le contrat. La signature lie le véhicule, le nonce et l’échéance. Pour une intervention, elle lie aussi l’index, le garage, le kilométrage, le type, l’empreinte de la pièce, le choix et l’empreinte du motif. Le navigateur et Express utilisent les mêmes définitions de types. Express et Solidity vérifient la signature indépendamment.

Le relais conserve en base sa transaction signée chiffrée avant diffusion et reprend le même hash après une interruption. Le suivi contrôle le reçu, sa finalité, l’émetteur, le registre et l’événement. L’indexeur traite les événements par ordre de bloc et de journal. La livraison des invitations et celle des résultats disposent de files avec reprise. Le lien privé est aléatoire et son empreinte seule est conservée côté application.

## 5. Fonctions Solidity

`registerVehicle` crée le passeport et renseigne `pendingOwner`. `assignVehicleOwner` permet l’adoption d’un passeport compatible depuis un registre source. `acceptVehicleOwnershipBySig` exige le relais autorisé et la signature valide du candidat. `ownershipInfo` expose le candidat, le titulaire confirmé, le nombre de décisions positives et la déclaration ouverte.

`authorizeGarage`, `revokeGarage` et `setRelayer` relèvent de l’administrateur. `submitMaintenance` vérifie l’agrément du garage, la propriété confirmée, la séparation du garage et du signataire propriétaire, l’absence d’une autre déclaration ouverte et le kilométrage. `approveMaintenanceBySig`, `rejectMaintenanceBySig` et `expireMaintenance` conservent chaque déclaration. `getVehicleInfo`, `getMaintenanceCount` et `getMaintenanceRecord` alimentent les lectures publiques.

## 6. Routes Express

Toutes les routes ci-dessous portent le préfixe `/api/v1`.

| Accès | Méthode et chemin | Usage |
|---|---|---|
| Professionnel | POST `/auth/nonce`, POST `/auth/verify`, GET `/auth/me` | Défi signé, nonce consommé, JWT de 15 min, rôle vérifié sur Ethereum |
| Admin | GET et POST `/admin/garages`, PATCH `/garages/:walletAddress/status` | Agrément et révocation confirmés, fiche professionnelle |
| Admin | GET `/admin/vehicles`, POST `/admin/vehicles/reservations`, POST `/vehicles/reservations/:reservationId/confirm` | Catalogue paginé et filtré, réservation et confirmation |
| Admin | PATCH ou DELETE `/admin/vehicles/:publicId` | Modifier les métadonnées ou archiver la fiche hors chaîne |
| Admin | POST `/admin/vehicles/:publicId/ownership-invitation`, PUT `/admin/vehicles/:publicId/owner-contact` | Préparer une adoption ou corriger les coordonnées et renouveler un lien pour le candidat actuel |
| Admin | GET `/admin/dashboard`, GET `/admin/disputes` | Agréments, véhicules, déclarations, contestations et transactions indexées |
| Garage | GET `/garage/vehicles/lookup?registrationNumber=…`, POST `/garage/maintenance` | Retrouver le véhicule et préparer la facture multipart avant signature de submitMaintenance |
| Garage | GET `/maintenance?garageWallet=…` | Interventions du portefeuille authentifié et statut du propriétaire |
| Propriétaire | POST `/owner/review/access`, `/owner/review/document`, `/owner/review/typed-data`, `/owner/review/submit` | Consultation par jeton, justificatif de la déclaration et signature |
| Suivi | GET `/owner/review/status/:requestId` | État du relais pour la référence opaque |
| Public | GET `/vehicles/lookup?registrationNumber=…`, `/vehicles/public/:publicId`, `/vehicles/public/:publicId/history?offset=0`, `/garages` | Recherche vérifiée, passeport, historique canonique par pages de 50 et annuaire |
| Diagnostic | GET `/health`, `/blockchain/status` | État de l’API, existence du contrat, version, chaîne et bloc |

## 7. Persistance et conservation

- `VEHICLES` porte les identifiants, l’engagement de matricule et les références du registre. `GARAGES` conserve les coordonnées professionnelles. `OWNERS` et `OWNER_CONTACTS` séparent l’identité et les contacts privés. La matricule récupérable, le sel, l’email et le téléphone sont chiffrés. Le nom du titulaire est accessible à l’administration.
- `DOCUMENTS` et le dossier d’uploads privé conservent les métadonnées et les factures. `MAINTENANCE_RECORDS` associe déclarations, justificatifs et décisions. Les copies sont dédupliquées par transaction et index du log.
- `OWNER_NOTIFICATIONS`, `NOTIFICATION_DELIVERIES`, `OWNER_DECISIONS` et `RELAYER_TRANSACTIONS` permettent la livraison, la consommation des liens, le suivi des signatures et les reprises. `BLOCKCHAIN_EVENTS` et `AUDIT_LOGS` conservent les preuves indexées. `WALLET_NONCES` sert uniquement à la connexion professionnelle.
- La base historique et sa sauvegarde présentent huit fiches chacune, dont quatre confirmées, deux en attente et deux historiques sans correspondance de matricule. La base opérationnelle dédiée au registre v6 a été créée à part. Les migrations de schéma ont été exercées sur une copie de test avec contrôle des références et conservation de l’historique.

## 8. Pages React

Le tableau de bord administrateur présente deux listes indépendantes, les filtres par agrément et propriété, la recherche, les contestations et les transactions indexées. Les pages de gestion des garages, des véhicules et d’inscription utilisent les mêmes services de signature et de vérification de reçu.

Le garage dispose du tableau de bord, de la recherche par matricule, de la déclaration avec justificatif et de son historique. Le propriétaire consulte `/owner/review/:token` pour examiner le véhicule ou l’intervention, puis signer. La recherche publique donne accès au passeport et à l’annuaire. Le passeport compare les empreintes et affiche les statuts d’Ethereum.

Les transactions professionnelles passent par les états IDLE, AWAITING_WALLET, SUBMITTED et CONFIRMED. Une synchronisation en attente reste identifiable (SYNC_PENDING) jusqu’à l’indexation (INDEXED). REVERTED désigne un reçu d’échec. FAILED couvre notamment les refus et les incohérences. En cas de coupure pendant l’attente, le hash soumis permet de relire la tentative.

## 9. Utilisation par les quatre acteurs

1. **Administrateur** · Se connecter, agréer le garage, contrôler le titre, saisir la matricule et proposer le portefeuille du propriétaire. La fiche distingue le candidat du propriétaire accepté.
2. **Garage** · Se connecter après agrément, rechercher la matricule et consulter le kilométrage confirmé. Après acceptation de la propriété, saisir l’intervention, déposer le justificatif et signer. Suivre ensuite la décision.
3. **Propriétaire** · Ouvrir le lien reçu, vérifier sa fiche et signer l’acceptation initiale. Pour chaque déclaration, examiner les données et le justificatif, puis approuver ou contester. Le relais prend en charge le gas. Aucun compte ni solde ETH n’est requis pour signer.
4. **Acheteur** · Rechercher la matricule sans portefeuille, consulter le passeport et son historique, comparer l’empreinte d’une copie de justificatif. Les contacts et la facture privée restent hors de la réponse publique.

## 10. Résultats des vérifications

| Vérification | Résultat |
|---|---|
| Hardhat et TypeScript | 10 tests Hardhat réussis, dont 5 scénarios VehicleRegistry et 256 exécutions du test fuzz Counter. TypeScript validé. Les scénarios du registre couvrent agrément/révocation, rattachement, relais, substitution de données ou de domaine, expiration, rejeu, kilométrage et conservation des historiques. |
| Express, Ethereum, SQLite et SMTP | 6 tests d’intégration réussis sur nœuds Hardhat et bases temporaires. Vérifications de nonce, accès, livraison SMTP, décision signée, reprise du relais, reçu échoué, cohérence de la recherche et migration. |
| Navigateur | Scénario de bout en bout réussi sur 31338. Chrome utilise un portefeuille de test EIP-1193 connecté à deux vrais nœuds temporaires. Le scénario couvre l’inscription, la détection d’un RPC divergent, la reprise HTTP sans seconde transaction, l’agrément et la révocation, l’association en attente puis acceptée, la déclaration du garage, l’approbation, la contestation, le reçu échoué et la consultation publique sans portefeuille. |
| Services du profil livré | Registre v6 et relais vérifiés sur 31338. API sur 4002, frontend sur 5175, boîte locale sur 8025 et connexion SMTP sur 1027. L’annuaire et la page de connexion ont également été ouverts dans Chrome à 390 pixels sur l’instance livrée. ESLint et la compilation Vite en mode ownership ont réussi. |
| Conservation | Sauvegarde SQLite avant activation et contrôles d’intégrité réussis. La chaîne livrée commence avec un catalogue vide. |

Le reçu de déploiement du registre est `0xc5c94440fdd9223445f524ecbee7c32d1bd103a5df911a9f108a430aac42a0e8`. L’autorisation du relais a pour transaction `0x7f4908c43e0d2ec5c9c8f3bedebfd337d1b7e9471355ebf4f62437d585a92eb0`. Le journal correspondant est `blockchain/ignition/deployments/ownership-local-v6`.

## 11. Limites et données en attente

La chaîne qui contient les quatre inscriptions historiques reste à retrouver. Le dernier contrôle sur 8546 a trouvé zéro reçu sur quatre. Au dernier contrôle sur 8545, la connexion a été refusée. Une migration réelle de ces fiches exige la chaîne source et ses preuves. Les vérifications contractuelles d’adoption ont été exécutées sur des déploiements temporaires.

Les tests automatisés exercent le protocole de portefeuille et de vraies transactions locales. La configuration de l’extension MetaMask personnelle reste à vérifier dans le navigateur de l’utilisateur. Le courrier est capturé localement par Mailpit. La livraison vers une boîte externe et l’envoi SMS nécessitent des identifiants et un fournisseur opérationnel. Le nœud Hardhat livré conserve son état en mémoire.

Le contrôle du titre de propriété et le relevé physique du compteur reposent sur les acteurs qui les constatent. Les signatures établissent qui a déclaré et accepté les données. Les adresses Ethereum et leurs liens avec les identifiants techniques sont visibles sur la chaîne.

## 12. Lancement et reprise

Ouvrir l’application sur **http://localhost:5175**. Configurer le portefeuille professionnel ou propriétaire avec **http://127.0.0.1:8547**, chain ID **31338**, devise **ETH**. Le contrat de cette instance est `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`.

Les commandes du profil actuel se trouvent dans le [guide de lancement du registre v7](../README.md#déploiement-local-du-registre-v7).
