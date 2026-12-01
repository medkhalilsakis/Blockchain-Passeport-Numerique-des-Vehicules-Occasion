# 🚗 Passeport Numérique des Véhicules d'Occasion

> DApp Ethereum de **carnet d'entretien inviolable** et d'**anti-fraude au kilométrage**

Projet Blockchain – IGL4 – 2026
Enseignante : Nourhene Ellouze

## 👥 Membres du groupe et contributions

| Membre | Contribution |
|---|---|
| Membre 1 | Smart contract Solidity et tests Hardhat |
| Membre 2 | Interface web et intégration MetaMask |
| Membre 1 & 2 | Conception UML, rapport, README et démonstration |

---

## 📌 Description

Sur le marché de l'occasion, le trucage du compteur et les historiques d'entretien inventés sont fréquents. Cette DApp permet à des **garages accrédités** de déclarer les interventions et le kilométrage d’un véhicule. L’administrateur associe le portefeuille après contrôle du titre. Le titulaire se connecte avec MetaMask pour examiner les demandes et signer ses décisions EIP-712. Le relais AutoTrust paie le gaz. Un acheteur potentiel peut ensuite **vérifier l'historique complet**, qui ne peut plus être modifié.

### Pourquoi la blockchain ?

- Le vendeur a intérêt à falsifier l'historique, il ne peut donc pas être la source de confiance.
- Un garage seul peut modifier sa propre base de données.
- L'historique est **immuable, partagé entre garages concurrents et vérifiable par tous**.
- L’administrateur vérifie les rattachements et gère les agréments. Le garage signe la déclaration. Le propriétaire signe sa décision.

---

## 👤 Rôles et permissions

| Rôle | Droits |
|---|---|
| Administrateur | Vérifier le titre de propriété hors chaîne, enregistrer les véhicules avec le portefeuille du titulaire et gérer les agréments des garages. Le formulaire reprend les coordonnées d’un titulaire déjà enregistré. |
| Garage agréé | Déposer le justificatif, signer une déclaration sur Ethereum et suivre son statut. |
| Propriétaire | Se connecter avec MetaMask, consulter ses véhicules et leurs demandes dans `/owner`, puis confirmer ou contester par signature EIP-712. Le titulaire met à jour son nom, ses coordonnées et son adresse postale dans **Mes coordonnées**. |
| Acheteur | Consulter le passeport public et vérifier l’empreinte de sa copie d’un justificatif. |

### Parcours d’une intervention

1. L’administrateur vérifie le titre officiel, renseigne l’adresse publique et les coordonnées privées, puis signe `registerVehicle(vehicleId, plateCommitment, owner)`.
2. Le registre rattache le portefeuille dans la transaction d’inscription. Dès confirmation de la fiche, le propriétaire se connecte avec ce portefeuille. Le nom, la matricule et les coordonnées restent hors chaîne.
3. Le garage agréé recherche la matricule, renseigne l’intervention et téléverse sa facture. Le backend calcule le SHA-256 du fichier. Le garage signe `submitMaintenance`. Une seule déclaration peut être en attente par véhicule.
4. L’indexeur alimente le tableau de bord du propriétaire à partir de l’événement `MaintenanceSubmitted`. Le propriétaire examine la déclaration et signe le message structuré dans MetaMask. Express vérifie la signature puis le relais envoie la transaction. Seule une approbation sur Ethereum actualise le dernier kilométrage confirmé.
5. Le délai de décision est de sept jours depuis le bloc de déclaration. À l’échéance, la lecture du contrat indique l’expiration. Un appel à `expireMaintenance` ou la déclaration suivante en inscrit l’événement. Le kilométrage confirmé est conservé.

```mermaid
sequenceDiagram
    actor G as Garage agréé
    participant UI as React et MetaMask
    participant API as Express et SQLite
    participant C as VehicleRegistry
    participant L as Indexeur
    actor P as Propriétaire
    G->>UI: Kilométrage, type, description, facture
    UI->>API: Déposer le justificatif privé
    API-->>UI: Identifiant et SHA-256
    UI->>C: submitMaintenance signé par le garage
    C-->>L: MaintenanceSubmitted
    L->>API: Indexer la demande en attente
    P->>UI: Se connecter avec MetaMask et ouvrir la demande
    UI->>API: Lire les données et le justificatif du véhicule
    alt Accord du propriétaire
        UI->>API: Signature EIP-712 de confirmation
        API->>C: approveMaintenanceBySig via le relais
        C-->>L: MaintenanceApproved
    else Contestation
        UI->>API: Enregistrer le motif et obtenir son SHA-256
        UI->>API: Signature EIP-712 de contestation
        API->>C: rejectMaintenanceBySig via le relais
        C-->>L: MaintenanceRejected
    else Délai de sept jours écoulé
        UI->>C: expireMaintenance signé par un portefeuille
        C-->>L: MaintenanceExpired
    end
    L->>API: Mettre à jour la copie et les notifications
    UI->>C: Lire les déclarations et les décisions du passeport
```

Le passeport public distingue les déclarations en attente, approuvées, contestées, expirées et historiques sans preuve du propriétaire. Les deux signatures attestent les déclarations des parties. La véracité physique du kilométrage dépend du relevé effectué.

## 🏗️ Architecture et confidentialité

React utilise un provider JSON-RPC pour lire Ethereum et MetaMask pour signer. Express authentifie le portefeuille, vérifie ses droits sur le contrat et conserve les données privées hors chaîne.

| Emplacement | Données |
|---|---|
| Ethereum | Identifiant technique aléatoire du véhicule, engagement salé de la matricule, adresses des portefeuilles, kilométrage, type, horodatage, empreintes et décisions. Le lien portefeuille–véhicule est public et pseudonyme. |
| SQLite | Nom du titulaire, email et téléphone chiffrés en AES-256-GCM, matricule chiffrée, HMAC de recherche, sel chiffré, descriptions, motifs privés et notifications. La session MetaMask et le registre déterminent l’accès aux demandes privées. |
| Stockage privé du backend | Fichiers PDF, JPEG et PNG dans `backend/uploads`, servis après contrôle d’accès. Le titre de propriété est vérifié manuellement. |

## 📁 Dossiers utiles au déploiement

| Dossier | Contenu |
|---|---|
| `blockchain/` | Projet Hardhat 3, contrat `contracts/VehicleRegistry.sol` et module de déploiement `ignition/modules/VehicleRegistry.ts`. |
| `backend/` | API Express, base SQLite et service d’indexation des événements Ethereum. |
| `frontend/` | Application React/Vite et ABI du contrat dans `src/contracts/VehicleRegistry.json`. |

## Déploiement local du registre v7

### Déployer le registre du profil localhost

Sur `localhost` (chaîne 31337), Ignition autorise le portefeuille indiqué par `RELAYER_ADDRESS` dans `backend/.env` lors du déploiement du registre. Lancez la commande depuis `blockchain` lorsque le nœud Hardhat est prêt.

```powershell
npx hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost
```

Pour autoriser le relais sur un registre déjà en service, exécutez cette commande à la racine du dépôt.

```powershell
npm --prefix backend run relay:authorize:local
```

La commande lit la configuration du backend et utilise le compte administrateur du nœud Hardhat pour autoriser le portefeuille relais sur le contrat existant. Le portefeuille relais doit disposer d’ETH de test pour transmettre les décisions. Une autorisation déjà présente est vérifiée sans renvoyer de transaction.

### Profil propriétaire isolé

Le profil propriétaire dispose de son propre nœud, de son journal Ignition, de sa base SQLite, de son dossier de factures et de ses secrets. Les terminaux PowerShell ci-dessous partent de la racine du dépôt. Node.js 24 LTS et npm sont requis.

| Service | Valeur du profil isolé |
|---|---|
| Interface | http://localhost:5175 |
| API | http://localhost:4002/api/v1 |
| RPC | http://127.0.0.1:8547 |
| MetaMask | AutoTrust Local · chain ID 31338 (`0x7a6a`) · ETH |

### Vérifier une instance déjà en service

```powershell
$api = 'http://localhost:4002/api/v1'
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/blockchain/status"
Invoke-RestMethod "$api/garages"
```

Le statut attendu contient `connected = true`, `chainId = 31338`, `registryVersion = 7` et l’adresse remontée par Ignition. Si le nœud répond, conservez son processus. Hardhat stocke les blocs en mémoire et un nouveau processus crée un nouvel historique. L’identifiant d’instance permet à AutoTrust de détecter ce changement.

### Première installation ou reprise des services

À la première installation, installez les dépendances.

```powershell
npm --prefix blockchain ci
npm --prefix backend ci
npm --prefix frontend ci
```

**Terminal 1 · Ethereum.** Démarrez cette commande uniquement pour une nouvelle instance isolée. La redirection de la sortie évite l’affichage des clés de test imprimées par Hardhat.

```powershell
cd blockchain
npx hardhat node --network ownershipNode --hostname 127.0.0.1 --port 8547 1>$null
```

**Terminal 2 · Registre et relais.** La préparation vérifie le chain ID et l’identité de l’instance. Elle finance un relais dédié en ETH de test, déploie le module Ignition `OwnerReview.ts` qui utilise `VehicleRegistry.ts`, autorise le relais, puis vérifie le contrat déployé. Le même journal permet de reprendre la préparation sur ce nœud.

```powershell
node backend/scripts/setupOwnershipLocal.js
```

La préparation génère `backend/.env.ownership-v7.local` et `frontend/.env.ownership-v7.local`. Elle conserve les secrets dans `backend/.env.ownership-v7.keys`.

**Terminal 3 · Backend.**

```powershell
cd backend
node --env-file=.env.ownership-v7.keys --env-file=.env.ownership-v7.local server.js
```

**Terminal 4 · Frontend.**

```powershell
cd frontend
npm run dev -- --mode ownership-v7 --host localhost --port 5175 --strictPort
```

Sur `/login`, connectez le compte qui a déployé le registre et agrémentez le garage depuis l’espace administrateur. Enregistrez le véhicule avec le portefeuille et les coordonnées du titulaire. Le garage utilise **Rechercher un véhicule** puis **Ajouter une intervention**. Le titulaire se connecte à son tour avec son portefeuille pour ouvrir **Mes véhicules** et examiner l’intervention.

Pour envoyer les résultats de décision par email ou SMS, configurez `SMTP_URL` et `SMTP_FROM`, ou `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` et `TWILIO_FROM` dans le backend. Les inscriptions et les demandes sont accessibles depuis l’espace propriétaire sans invitation.

### Conservation des données et migration

La base historique se trouve dans `backend/database/autotrust.sqlite`. Le profil v7 utilise sa propre base `backend/database/ownership-local-v7/autotrust.sqlite` et le dossier `backend/uploads/ownership-local-v7`.

Pour contrôler un RPC candidat en lecture seule avec la base historique, lancez depuis la racine du dépôt dans un terminal utilisant la configuration historique.

```powershell
node backend/scripts/verifyPassportChain.js http://127.0.0.1:8545
node backend/scripts/verifyPassportChain.js http://127.0.0.1:8546
```

Les inscriptions historiques confirmées requièrent leur chaîne d’origine, avec des reçus, blocs et engagements vérifiables. Sur cette chaîne, le module accepte `previousRegistry` et `migratingGarages`. Le contrat vérifie l’administrateur de la source et les agréments. Le rattachement reprend l’historique du passeport et conserve le portefeuille associé par le registre source. Les anciens relevés sans décision propriétaire gardent le statut historique. Sur un registre v6 encore actif, le titulaire peut compléter une proposition existante depuis **Mes véhicules**.

Après le redémarrage d’un nœud, un titulaire déjà enregistré peut accéder à son profil avec MetaMask. Le tableau de bord signale les fiches qui exigent leur registre d’origine et affiche les véhicules vérifiés sur la chaîne connectée.

La sauvegarde en ligne de SQLite inclut les écritures WAL. Exécutez ces commandes depuis la racine du projet.

```powershell
cd backend
node --env-file=.env.ownership-v7.local --input-type=module -e "import DB from 'better-sqlite3'; const db=new DB(process.env.AUTOTRUST_DB_PATH,{readonly:true,fileMustExist:true});try {await db.backup('database/ownership-local-v7/backup-'+Date.now()+'.sqlite')} finally {db.close()}"
```

Sauvegardez également les fichiers de profil, les justificatifs, le journal `blockchain/ignition/deployments/ownership-local-v7` et les paramètres publics Ignition. Conservez une copie protégée des secrets. La restauration des blocs exige un nœud dont le stockage de chaîne est persistant.

### Requête publique par matricule

```powershell
$api = 'http://localhost:4002/api/v1'
$matricule = Read-Host 'Matricule du véhicule'
$passeport = Invoke-RestMethod "$api/vehicles/lookup?registrationNumber=$([uri]::EscapeDataString($matricule))"
Invoke-RestMethod "$api/vehicles/public/$($passeport.public_id)"
Invoke-RestMethod "$api/vehicles/public/$($passeport.public_id)/history?offset=0"
```

Une recherche inconnue renvoie HTTP 404. Une incohérence d’engagement empêche la publication du résultat.

## 🎬 Scénarios de démonstration

| Action | Résultat attendu |
|---|---|
| Un tiers ouvre une demande | L’API réserve la demande et son justificatif à la session du portefeuille rattaché. |
| Le garage déclare un kilométrage supérieur | La déclaration apparaît en attente. Le kilométrage de référence reste inchangé. |
| Le propriétaire confirme | La décision est publique et le kilométrage est actualisé. |
| Le propriétaire conteste | Le motif reste privé et son empreinte est publiée. |
| Aucune réponse après sept jours | Le statut lu devient expiré et le dernier kilométrage confirmé est conservé. |

Le rapport d’intégration retrace le [parcours du registre v6](docs/validation-quatre-acteurs.md).

## 🧪 Tests

Depuis la racine, ces commandes utilisent des réseaux de test isolés et des bases temporaires.

```powershell
Push-Location blockchain
npx hardhat compile
npx hardhat test
Pop-Location
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build -- --mode ownership-v7
```

## 🔐 Sécurité et bonnes pratiques

- Uniquement des **comptes et fonds de test**.
- **Aucune clé privée ni phrase de récupération** n'est publiée dans le dépôt (les clés du nœud Hardhat sont publiques et sans valeur réelle).
- Gardez les noms, coordonnées et pièces d’identité hors chaîne. Les adresses des portefeuilles et leur rattachement aux véhicules sont visibles sur Ethereum.
- Le fichier `.env` (s'il existe) est listé dans `.gitignore`.

---

## ⚠️ Limites du prototype

- **Problème de l'oracle** : la blockchain garantit qu'une donnée ne peut plus être modifiée, pas qu'elle était exacte au départ. Un garage peut soumettre un relevé erroné.
- La confiance repose sur **l'accréditation des garages** par l'autorité (point de confiance résiduel).
- Une revente ou la récupération d’un portefeuille perdu demande une procédure de transfert dédiée.
- Les factures hors chaîne ne sont pas stockées de façon décentralisée dans ce prototype.

### Pistes d'amélioration

- Stockage des factures sur IPFS
- Connexion à des relevés kilométriques automatiques (OBD, contrôle technique)
- Déploiement sur le testnet Sepolia
- Gouvernance multi-autorités pour l'accréditation

---

## 🛠️ Technologies

Solidity · Hardhat · ethers.js · MetaMask · React/Vite · Express · SQLite

---

## 📄 Licence

Projet académique réalisé dans le cadre du cours de Blockchain – IGL4 – 2026.
