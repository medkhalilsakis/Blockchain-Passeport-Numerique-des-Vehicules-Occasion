# AutoTrust — Passeport numérique des véhicules d’occasion

AutoTrust est une application Ethereum qui permet aux garages agréés de déclarer les entretiens et le kilométrage d’un véhicule. Le propriétaire confirme ou conteste chaque déclaration dans MetaMask. Un acheteur peut consulter le passeport et vérifier l’empreinte d’un justificatif à partir de sa propre copie.

**Projet réalisé par Mohamed Amine Hajji et Mohamed Khalil Sakis**

Cours de Blockchain · IGL4 · 2026 · Enseignante Nourhene Ellouze

## Installation locale

### 1. Installer les dépendances

Prévoyez **Git**, **Node.js 24 LTS** avec **npm** et l’extension **MetaMask** dans votre navigateur. Les commandes ci-dessous utilisent PowerShell.

```powershell
git clone https://github.com/medkhalilsakis/Blockchain-Passeport-Numerique-des-Vehicules-Occasion.git
cd Blockchain-Passeport-Numerique-des-Vehicules-Occasion
node --version
npm --version
npm --prefix blockchain ci
npm --prefix backend ci --ignore-scripts
npm --prefix frontend ci
```

L’installation du backend utilise le binaire précompilé de SQLite fourni avec ses dépendances. Consultez les [prérequis du backend](backend/README.md#installation-et-démarrage) si votre plateforme nécessite une compilation.

### 2. Démarrer et préparer le réseau Ethereum

Ouvrez chaque terminal depuis la racine du dépôt. Laissez Hardhat, le backend et le frontend tourner pendant la démonstration.

**Terminal 1 · Nœud Hardhat**

```powershell
cd blockchain
npx hardhat node --network ownershipNode --hostname 127.0.0.1 --port 8547
```

Attendez que le RPC écoute sur le port 8547. Hardhat affiche les comptes préfinancés et leurs clés privées de démonstration. Utilisez ces clés uniquement sur ce réseau local, avec des fonds fictifs.

**Terminal 2 · Déploiement du registre v7**

```powershell
node backend/scripts/setupOwnershipLocal.js
```

Le script déploie `VehicleRegistry`, finance et autorise le relais qui transmet les décisions du propriétaire, puis génère les fichiers d’environnement du backend et du frontend. Attendez l’affichage de l’adresse du registre avant de lancer les deux services suivants.

### 3. Lancer l’API et l’interface

**Terminal 3 · API Express**

```powershell
cd backend
node --env-file=.env.ownership-v7.keys --env-file=.env.ownership-v7.local server.js
```

**Terminal 4 · Interface React**

```powershell
cd frontend
npm run dev -- --mode ownership-v7 --host localhost --port 5175 --strictPort
```

Ouvrez [AutoTrust](http://localhost:5175). Depuis un terminal libre, vérifiez aussi le démarrage de l’API et sa connexion au contrat.

```powershell
$api = 'http://localhost:4002/api/v1'
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/blockchain/status"
```

Les réponses attendues contiennent `status = ok`, puis `connected = true`, `chainId = 31338`, `registryVersion = 7` et l’adresse du registre déployé.

### 4. Configurer MetaMask

Sur la [page de connexion](http://localhost:5175/login), MetaMask peut proposer d’ajouter le réseau. Pour l’ajouter manuellement, utilisez les valeurs suivantes.

| Paramètre | Valeur |
| --- | --- |
| Nom du réseau | AutoTrust Local |
| URL RPC | `http://127.0.0.1:8547` |
| Identifiant de chaîne | `31338` |
| Symbole | `ETH` |

Importez dans MetaMask les trois premiers comptes de test affichés par Hardhat. Le compte **n° 0** déploie le registre et devient administrateur. Utilisez le compte **n° 1** pour le garage et le compte **n° 2** pour le propriétaire. Changez de compte dans MetaMask à chaque étape du parcours.

## Démonstration

| Rôle | Action | Résultat attendu |
| --- | --- | --- |
| Administrateur | Connectez-vous sur `/login` avec le compte n° 0. Dans **Garages**, ajoutez le compte n° 1 et signez l’agrément. Enregistrez ensuite un véhicule de test, par exemple `230TUN2384`, avec le portefeuille n° 2 et les coordonnées fictives du titulaire. | Le véhicule est rattaché au portefeuille du propriétaire dès la confirmation de l’inscription. |
| Garage agréé | Connectez-vous avec le compte n° 1, recherchez la matricule et choisissez **Ajouter une intervention**. Saisissez par exemple `45 000 km`, joignez un justificatif de test (PDF, JPEG ou PNG, 5 Mio maximum), puis signez la transaction. | La déclaration apparaît en attente dans le passeport. |
| Propriétaire | Connectez-vous avec le compte n° 2, ouvrez **Mes véhicules**, puis la demande. Confirmez l’intervention ou contestez-la avec un motif. Signez la décision EIP-712 dans MetaMask. | Le relais paie les frais de transaction. Seule la confirmation met à jour le dernier kilométrage confirmé. |
| Acheteur | Recherchez la matricule sur `/search` sans portefeuille. Ouvrez le passeport et, si vous disposez d’une copie du justificatif, comparez son empreinte. | Le passeport affiche l’historique et le statut de chaque déclaration. |

Le propriétaire a sept jours à compter de la déclaration pour répondre. Une contestation ou une expiration conserve le dernier kilométrage confirmé. La chaîne permet de vérifier les déclarations et les décisions enregistrées. L’exactitude du relevé dépend de la mesure effectuée par le garage.

## Architecture

| Dossier | Responsabilité |
| --- | --- |
| [`blockchain/`](blockchain/README.md) | Contrat Solidity `VehicleRegistry`, tests Hardhat et déploiement Ignition. |
| [`backend/`](backend/README.md) | API Express, authentification par portefeuille, indexation des événements, stockage SQLite et relais des décisions. |
| [`frontend/`](frontend/README.md) | Interface React/Vite, lecture du registre avec ethers.js et signatures avec MetaMask. |
| [`shared/`](shared/) | Normalisation des matricules et définitions communes des signatures EIP-712. |

Ethereum conserve les adresses des portefeuilles, l’engagement cryptographique de la matricule, les kilométrages, les empreintes et les décisions. Le backend garde hors chaîne la matricule, les coordonnées du titulaire, les justificatifs et les motifs de contestation.

## Reprise et dépannage

| Symptôme | Vérification |
| --- | --- |
| `EADDRINUSE` ou port déjà utilisé | Vérifiez si le service attendu tourne déjà sur le port 8547 (RPC), 4002 (API) ou 5175 (interface). Gardez le nœud Hardhat actif si vous souhaitez conserver sa chaîne. |
| Le backend signale un problème avec `better-sqlite3` | Vérifiez que `node --version` affiche une version 24.x. Si votre plateforme nécessite un binaire spécifique, suivez les [prérequis de compilation du backend](backend/README.md#installation-et-démarrage). |
| MetaMask affiche le mauvais réseau ou le mauvais rôle | Sélectionnez **AutoTrust Local**, vérifiez l’URL RPC et reconnectez le compte correspondant au rôle attendu. |
| Le script indique que la chaîne a redémarré | Hardhat stocke sa chaîne en mémoire. Suivez la procédure d’[archivage du profil local](backend/README.md#sauvegarde-et-nouvelle-session) avant d’initialiser une nouvelle démonstration. |

Si seul le backend ou le frontend a été arrêté, relancez la commande de son terminal. Le même nœud Hardhat et la même configuration permettent de reprendre la démonstration.

## Tests et build

Exécutez ces commandes dans l’ordre depuis la racine du dépôt. Les tests du backend et du frontend utilisent le contrat compilé. Le test navigateur du frontend nécessite Google Chrome.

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

Le build du frontend en mode `ownership-v7` utilise les paramètres générés lors du déploiement local. Le [rapport de validation des quatre acteurs](docs/validation-quatre-acteurs.md) documente le parcours historique du registre v6.
