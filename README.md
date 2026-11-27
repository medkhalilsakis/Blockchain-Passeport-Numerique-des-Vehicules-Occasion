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

## 📁 Structure du dépôt

```
passeport-vehicule/
├── contracts/
│   └── PasseportVehicule.sol
├── scripts/
│   └── deploy.js
├── test/
│   └── PasseportVehicule.test.js
├── frontend/
│   ├── index.html
│   ├── app.js
│   ├── style.css
│   └── contractInfo.json      # adresse + ABI (généré au déploiement)
├── docs/                      # diagrammes UML, rapport (slides)
├── hardhat.config.js
├── package.json
└── README.md
```

---

## 🧰 Prérequis

| Outil | Version recommandée |
|---|---|
| Node.js | ≥ 18 (LTS) |
| npm | ≥ 9 |
| Hardhat | 2.x (voir `package.json`) |
| Solidity | ^0.8.20 |
| MetaMask | Extension navigateur |
| Navigateur | Chrome / Firefox / Brave |

---

## 🚀 Installation et exécution

### 1. Cloner et installer

```bash
git clone <URL_DU_DEPOT>
cd passeport-vehicule
npm install
```

### 2. Compiler le contrat

```bash
npx hardhat compile
```

### 3. Lancer les tests

```bash
npx hardhat test
```

### 4. Démarrer le réseau local (terminal 1)

```bash
npx hardhat node
```

Hardhat affiche 20 comptes de test avec de faux ETH. Gardez ce terminal ouvert.

### 5. Déployer le contrat (terminal 2)

```bash
npx hardhat run scripts/deploy.js --network localhost
```

Le script écrit l'adresse et l'ABI du contrat dans `frontend/contractInfo.json`.

### 6. Configurer MetaMask

1. Ajouter un réseau personnalisé :
   - **Nom** : Hardhat Local
   - **RPC URL** : `http://127.0.0.1:8545`
   - **Chain ID** : `31337`
   - **Symbole** : ETH
2. Importer 3 ou 4 comptes de test à partir des clés affichées par `npx hardhat node`.

| Compte | Rôle dans la démo |
|---|---|
| Compte #0 | Administrateur (déploie le contrat) |
| Compte #1 | Garage |
| Compte #2 | Propriétaire / vendeur |
| Compte #3 | Acheteur |

### 7. Lancer l'interface web

```bash
npx serve frontend
```

Puis ouvrir l'adresse affichée (généralement `http://localhost:3000`).

> 💡 Après un redémarrage de `npx hardhat node`, il faut redéployer le contrat et réinitialiser le compte dans MetaMask (*Paramètres → Avancé → Effacer les données d'activité*).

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
