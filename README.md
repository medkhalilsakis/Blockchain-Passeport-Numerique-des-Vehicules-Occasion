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

## Rôles et permissions

| Acteur | Droits dans VehicleRegistry |
|---|---|
| Administrateur | Enregistrer un véhicule avec l’adresse de son propriétaire, agréer ou révoquer un garage. |
| Propriétaire | Consulter ses véhicules, choisir les garages agréés habilités à intervenir sur chacun. |
| Garage | Déclarer un entretien avec son propre portefeuille lorsque les deux autorisations sont actives. |
| Acheteur | Rechercher un passeport, lire son historique et vérifier un justificatif. |

Le véhicule possède un identifiant aléatoire et un engagement cryptographique de matricule. Le registre vérifie le kilométrage et conserve l’empreinte du justificatif. Chaque révocation globale invalide les permissions individuelles précédentes de ce garage.

Consulter [le guide du registre avec propriétaires](docs/06-registre-proprietaires.md) pour les fonctions Solidity, le parcours de démonstration et la migration des registres précédents.

## 🏗️ Architecture

```
┌──────────────┐     ethers.js      ┌────────────────────┐
│  Interface   │ ◄────────────────► │   MetaMask         │
│  Web (HTML/  │                    └─────────┬──────────┘
│  JS)         │                              │
└──────────────┘                              ▼
                                   ┌────────────────────┐
                                   │ Smart contract     │
                                   │ VehicleRegistry    │
                                   │ (Hardhat local)    │
                                   └────────────────────┘
```

| Stockage | Données |
|---|---|
| **Sur chaîne** | identifiant du véhicule, engagement de matricule, adresse du propriétaire, interventions (date, km, type, hash de facture, garage), statut des garages |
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

Pour passer d’un registre existant à la version avec propriétaires, suivre [la procédure de conservation des passeports et des agréments](docs/06-registre-proprietaires.md). Pour une démonstration neuve, exécuter les commandes suivantes à la racine du dépôt, avec le nœud local en cours d’exécution.

```powershell
cd blockchain
npx hardhat build
npx hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost --deployment-id owners-local-01
```

Choisir un identifiant de déploiement disponible. Ignition affiche l’adresse de `VehicleRegistryOwnersModule#VehicleRegistry` à reporter dans la configuration.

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
| 1 | Le propriétaire autorise un garage agréé pour sa voiture | Événement `VehicleGarageAuthorized` |
| 2 | Ce garage consigne une vidange à 85 000 km | Événement `MaintenanceAdded` visible dans le passeport |
| 3 | Le même garage saisit ensuite 60 000 km | Transaction refusée |
| 4 | Le propriétaire révoque le garage | Interventions futures refusées sur ce véhicule |
| 5 | L’administrateur révoque puis agrée à nouveau le garage | Chaque propriétaire doit accorder une nouvelle permission |

---

## 🧪 Tests

Les tests Hardhat couvrent :

- l'accréditation et le retrait d'un garage (admin uniquement) ;
- l'enregistrement d'un véhicule ;
- l'ajout d'une intervention valide ;
- le rejet d'un kilométrage décroissant ;
- le rejet d'un garage non accrédité ou non autorisé ;
- la révocation individuelle et la péremption des permissions après réagrément ;
- l'émission des événements.

```bash
npx hardhat test
```

---

## 🔐 Sécurité et bonnes pratiques

- Uniquement des **comptes et fonds de test**.
- **Aucune clé privée ni phrase de récupération** n'est publiée dans le dépôt (les clés du nœud Hardhat sont publiques et sans valeur réelle).
- **Aucune donnée personnelle réelle** n'est écrite sur la blockchain : comptes de test, identifiants fictifs, kilométrages de démonstration et empreintes de justificatifs.
- Le fichier `.env` (s'il existe) est listé dans `.gitignore`.

---

## ⚠️ Limites du prototype

- **Problème de l'oracle** : la blockchain garantit qu'une donnée ne peut plus être modifiée, pas qu'elle était exacte au départ. Un garage malhonnête peut saisir un faux kilométrage.
- La confiance repose sur **l'accréditation des garages** par l'autorité (point de confiance résiduel).
- La perte de la clé privée d'un propriétaire bloque la gestion du véhicule (pas de récupération prévue).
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
