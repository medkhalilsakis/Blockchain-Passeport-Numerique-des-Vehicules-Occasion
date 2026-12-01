# AutoTrust — Registre Ethereum

Le contrat [`VehicleRegistry.sol`](contracts/VehicleRegistry.sol) gère les véhicules, l’agrément des garages, les déclarations d’entretien et les décisions du propriétaire. Une déclaration par véhicule peut être en attente. Une approbation met à jour le dernier kilométrage confirmé.

## Réseau local de démonstration

Depuis la racine du dépôt, installez les dépendances et lancez le nœud avec Node.js 24 LTS.

```powershell
npm --prefix blockchain ci
cd blockchain
npx hardhat node --network ownershipNode --hostname 127.0.0.1 --port 8547
```

Dans un autre terminal ouvert à la racine, installez les dépendances du backend si nécessaire puis déployez le registre.

```powershell
npm --prefix backend ci --ignore-scripts
node backend/scripts/setupOwnershipLocal.js
```

Hardhat écoute sur `http://127.0.0.1:8547` (chaîne `31338`). Le script utilise [`OwnerReview.ts`](ignition/modules/OwnerReview.ts) pour déployer [`VehicleRegistry.ts`](ignition/modules/VehicleRegistry.ts) et autoriser le relais. Le compte Hardhat n° 0 finance le relais, déploie le registre et en devient administrateur. L’adresse est écrite dans `ignition/deployments/ownership-local-v7/deployed_addresses.json`.

Suivez le [guide principal](../README.md#installation-locale) pour connecter l’API, l’interface et MetaMask. Le [guide du backend](../backend/README.md#sauvegarde-et-nouvelle-session) détaille la conservation des données de la démonstration.

## Compilation et tests

Depuis `blockchain/`.

```powershell
npx hardhat compile
npx hardhat test
```

Les [tests du registre](test/VehicleRegistry.ts) utilisent un réseau de test Hardhat. La compilation produit l’ABI dans `artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json`.

## Registre sur le profil historique localhost

Le réseau Hardhat `localhost` pointe vers `http://127.0.0.1:8545` sur la chaîne `31337`. Avec ce nœud déjà actif, exécutez la commande suivante depuis `blockchain/`.

```powershell
npx hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost
```

Sur ce profil, le module autorise le relais si `RELAYER_ADDRESS` est fourni dans l’environnement ou dans `backend/.env`. Pour autoriser le relais sur un registre déjà déployé, configurez le backend pour ce registre puis lancez `npm --prefix backend run relay:authorize:local` depuis la racine. Le relais doit disposer d’ETH de test.

### Migration d’un registre existant

Les passeports historiques confirmés dépendent de leur chaîne d’origine, qui doit encore fournir les blocs, reçus et engagements. Sur cette chaîne, le module accepte `previousRegistry` et `migratingGarages`. Le contrat vérifie l’administrateur du registre source et les agréments. Un passeport rattaché reprend son historique et le portefeuille associé dans le registre source. Les relevés sans décision du propriétaire gardent leur statut historique.

Le [guide du backend](../backend/README.md#vérifier-un-registre-historique) contient la commande de vérification en lecture seule. Les [informations de déploiement](deployment-info.md) concernent l’ancien registre de la chaîne 31337.
