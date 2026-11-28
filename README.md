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

Sur le marché de l'occasion, le trucage du compteur et les historiques d'entretien inventés sont fréquents. Cette DApp permet à des **garages accrédités** d'enregistrer sur la blockchain les interventions et le kilométrage d'un véhicule. Un acheteur potentiel peut ensuite **vérifier l'historique complet**, qui ne peut plus être modifié.

### Pourquoi la blockchain ?

- Le vendeur a intérêt à falsifier l'historique, il ne peut donc pas être la source de confiance.
- Un garage seul peut modifier sa propre base de données.
- L'historique est **immuable, partagé entre garages concurrents et vérifiable par tous**.
- Aucun acteur unique ne contrôle le registre.

---

## 👤 Rôles et permissions

| Rôle | Droits |
|---|---|
| **Administrateur** (autorité de contrôle) | Accréditer ou retirer un garage |
| **Garage accrédité** | Ajouter une intervention sur un véhicule dont le propriétaire l'a autorisé |
| **Propriétaire** | Enregistrer son véhicule, autoriser/révoquer un garage, proposer un transfert |
| **Acheteur / vérificateur** | Consulter l'historique (lecture publique) et accepter un transfert |

---

## ⚙️ Logique métier

- **Identifiant du véhicule** : hash (keccak256) du numéro de châssis (VIN). Aucune donnée personnelle n'est stockée.
- **Règle anti-fraude** : le kilométrage enregistré doit être **supérieur ou égal** au précédent, sinon la transaction est rejetée.
- **Autorisation du propriétaire** : un garage ne peut intervenir que s'il a été autorisé.
- **Alerte d'anomalie** : un écart suspect (ex. plus de 100 000 km en un mois) déclenche l'événement `AnomalieDetectee`.
- **Transfert en deux étapes** : le vendeur propose, l'acheteur accepte.
- **Score de confiance** : calculé selon le nombre d'interventions et de garages distincts.

### Fonctions principales du contrat `PasseportVehicule`

| Fonction | Acteur | Description |
|---|---|---|
| `accrediterGarage(adresse)` | Admin | Accrédite un garage |
| `retirerGarage(adresse)` | Admin | Retire l'accréditation |
| `enregistrerVehicule(hashVIN, km)` | Propriétaire | Enregistre un véhicule |
| `autoriserGarage(hashVIN, garage)` | Propriétaire | Autorise un garage à intervenir |
| `revoquerAutorisation(hashVIN, garage)` | Propriétaire | Retire l'autorisation |
| `ajouterIntervention(hashVIN, km, type, hashFacture)` | Garage | Ajoute une intervention |
| `proposerTransfert(hashVIN, acheteur)` | Propriétaire | Propose la vente |
| `accepterTransfert(hashVIN)` | Acheteur | Accepte et devient propriétaire |
| `getHistorique(hashVIN)` | Public | Lit les interventions |
| `scoreConfiance(hashVIN)` | Public | Retourne le score de confiance |

### Événements

`GarageAccredite`, `GarageRetire`, `VehiculeEnregistre`, `InterventionAjoutee`, `TransfertPropose`, `ProprieteTransferee`, `AnomalieDetectee`

---

## 🏗️ Architecture

```
┌──────────────┐     ethers.js      ┌────────────────────┐
│  Interface   │ ◄────────────────► │   MetaMask         │
│  Web (HTML/  │                    └─────────┬──────────┘
│  JS)         │                              │
└──────────────┘                              ▼
                                   ┌────────────────────┐
                                   │ Smart contract     │
                                   │ PasseportVehicule  │
                                   │ (Hardhat local)    │
                                   └────────────────────┘
```

| Stockage | Données |
|---|---|
| **Sur chaîne** | hash du VIN, propriétaire, interventions (date, km, type, hash de facture, garage), statut des garages |
| **Hors chaîne** | factures PDF et photos (seul leur hash est enregistré) |

---

## 📁 Dossiers utiles au déploiement

| Dossier | Contenu |
|---|---|
| `blockchain/` | Projet Hardhat 3, contrat `contracts/VehicleRegistry.sol` et module de déploiement `ignition/modules/VehicleRegistry.ts`. |
| `backend/` | API Express, base SQLite et service d’indexation des événements Ethereum. |
| `frontend/` | Application React/Vite et ABI du contrat dans `src/contracts/VehicleRegistry.json`. |

## 🚀 Déploiement local et démarrage d’AutoTrust

Utilisez une version à jour de **Node.js 24 LTS** avec npm. Ouvrez chaque terminal PowerShell à la **racine du dépôt**. Trois processus restent ouverts pendant la démonstration : le nœud Hardhat, l’API Express et le frontend Vite.

### 1. Installer les dépendances

À la première installation, installez les dépendances des trois projets depuis la racine.

```powershell
npm --prefix blockchain ci
npm --prefix backend ci
npm --prefix frontend ci
```

### 2. Terminal 1 — Démarrer le réseau Ethereum

```powershell
cd blockchain
npx hardhat node
```

Laissez ce terminal ouvert. Le RPC écoute sur `http://127.0.0.1:8545` et le chain ID est `31337`. Si le nœud de la démonstration tourne déjà, gardez cette instance : son arrêt fait perdre l’état de la chaîne locale en mémoire.

### 3. Terminal 2 — Déployer VehicleRegistry avec Ignition

Si le registre est déjà déployé sur le nœud en cours, reprenez son adresse et passez à l’étape 4. Pour un premier déploiement, ouvrez le projet Hardhat et compilez le contrat :

```powershell
cd blockchain
npx hardhat compile
```

La commande standard utilise le journal `chain-31337`. Sur un **nœud neuf** avec le journal d’une ancienne instance dans le dépôt, choisissez directement la variante avec `--deployment-id` ci-dessous pour conserver cet historique.

```powershell
npx hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost
```

Ignition affiche l’adresse publique de `VehicleRegistryModule#VehicleRegistry` et la consigne par défaut dans `blockchain/ignition/deployments/chain-31337/deployed_addresses.json`. Notez l’adresse affichée pour configurer les deux applications.

**Variante pour un nouveau journal.** Choisissez un identifiant encore inutilisé sur ce poste :

```powershell
npx hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost --deployment-id demo-locale-01
```

L’adresse de cette variante se trouve dans `blockchain/ignition/deployments/demo-locale-01/deployed_addresses.json`.

### 4. Relier l’API et le frontend au même contrat

Dans les deux fichiers ci-dessous, remplacez `<adresse affichée par Ignition>` par la **même adresse publique**. Si les fichiers existent déjà, mettez à jour les entrées concernées et conservez les secrets existants.

**`backend/.env`**

```dotenv
PORT=4000
RPC_URL=http://127.0.0.1:8545
CONTRACT_ADDRESS=<adresse affichée par Ignition>
START_BLOCK=0
```

L’API exige aussi un `JWT_SECRET` d’au moins 32 octets. La recherche par matricule utilise `PLATE_LOOKUP_SECRET` et `PLATE_SALT_ENCRYPTION_KEY`, deux secrets distincts de 32 octets chacun, encodés en 64 caractères hexadécimaux. Pour une première installation, vous pouvez générer chaque valeur séparément avec `node -p "require('node:crypto').randomBytes(32).toString('hex')"` et la renseigner uniquement dans `backend/.env`.

**`frontend/.env`**

```dotenv
VITE_API_BASE_URL=http://localhost:4000/api/v1
VITE_RPC_URL=http://127.0.0.1:8545
VITE_CONTRACT_ADDRESS=<adresse affichée par Ignition>
```

Si vous avez modifié l’interface Solidity, actualisez aussi l’ABI du frontend. Depuis le terminal 2, toujours dans `blockchain/` :

```powershell
Copy-Item artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json ../frontend/src/contracts/VehicleRegistry.json
```

### 5. Terminal 3 — Démarrer le backend

```powershell
cd backend
npm run dev
```

Express écoute sur `http://localhost:4000`. Le serveur démarre l’indexeur et SQLite initialise ses tables à l’ouverture de la base.

### 6. Terminal 4 — Démarrer le frontend

```powershell
cd frontend
npm run dev
```

Ouvrez **http://localhost:5173**. Pour signer une transaction, sélectionnez dans MetaMask le réseau **Hardhat Local** avec le RPC `http://127.0.0.1:8545`, le chain ID `31337` et la devise `ETH`. Le compte qui a déployé le registre est administrateur. La recherche publique par matricule fonctionne sans portefeuille.

### 7. Requêtes de vérification

Réutilisez le terminal 2 après le déploiement. Ces requêtes PowerShell sont en lecture seule.

```powershell
$api = 'http://localhost:4000/api/v1'
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/blockchain/status"
Invoke-RestMethod "$api/garages"
```

`/health` doit retourner `service = AutoTrust` et `status = ok`. Pour valider la connexion Ethereum, vérifiez que `/blockchain/status` retourne `connected = true`, `chainId = 31337` et l’adresse du contrat déployé. La liste des garages peut être vide sur une nouvelle installation.

Pour tester le parcours acheteur, saisissez la matricule d’un véhicule déjà enregistré. Une correspondance vérifiée renvoie son `public_id`. Une matricule inconnue renvoie HTTP 404.

```powershell
$matricule = Read-Host 'Matricule du véhicule'
Invoke-RestMethod "$api/vehicles/lookup?registrationNumber=$([uri]::EscapeDataString($matricule))"
```

---

## 🎬 Scénarios de démonstration

| # | Scénario | Résultat attendu |
|---|---|---|
| 1 | Le garage accrédité et autorisé ajoute une vidange à 85 000 km, l'acheteur consulte l'historique | ✅ Succès, événement `InterventionAjoutee` |
| 2 | Le même garage enregistre 60 000 km | ❌ Rejet : kilométrage inférieur |
| 3 | Un garage non accrédité ou non autorisé ajoute une intervention | ❌ Rejet : accès non autorisé |
| 4 | Un compte quelconque tente de transférer un véhicule qui n'est pas le sien | ❌ Rejet : non propriétaire |
| 5 | Un saut de plus de 100 000 km en un mois | ⚠️ Événement `AnomalieDetectee` |

---

## 🧪 Tests

Les tests Hardhat couvrent :

- l'accréditation et le retrait d'un garage (admin uniquement) ;
- l'enregistrement d'un véhicule ;
- l'ajout d'une intervention valide ;
- le rejet d'un kilométrage décroissant ;
- le rejet d'un garage non accrédité ou non autorisé ;
- le transfert de propriété en deux étapes ;
- l'émission des événements.

```bash
npx hardhat test
```

---

## 🔐 Sécurité et bonnes pratiques

- Uniquement des **comptes et fonds de test**.
- **Aucune clé privée ni phrase de récupération** n'est publiée dans le dépôt (les clés du nœud Hardhat sont publiques et sans valeur réelle).
- **Aucune donnée personnelle réelle** n'est écrite sur la blockchain : uniquement des hash.
- Le fichier `.env` (s'il existe) est listé dans `.gitignore`.

---

## ⚠️ Limites du prototype

- **Problème de l'oracle** : la blockchain garantit qu'une donnée ne peut plus être modifiée, pas qu'elle était exacte au départ. Un garage malhonnête peut saisir un faux kilométrage.
- La confiance repose sur **l'accréditation des garages** par l'autorité (point de confiance résiduel).
- La perte de la clé privée d'un propriétaire bloque la gestion du véhicule (pas de récupération prévue).
- Le seuil d'anomalie est fixe et simplifié.
- Les factures hors chaîne ne sont pas stockées de façon décentralisée dans ce prototype.

### Pistes d'amélioration

- Stockage des factures sur IPFS
- Connexion à des relevés kilométriques automatiques (OBD, contrôle technique)
- Déploiement sur le testnet Sepolia
- Gouvernance multi-autorités pour l'accréditation

---

## 🛠️ Technologies

Solidity · Hardhat · ethers.js · MetaMask · HTML/CSS/JavaScript

---

## 📄 Licence

Projet académique réalisé dans le cadre du cours de Blockchain – IGL4 – 2026.
