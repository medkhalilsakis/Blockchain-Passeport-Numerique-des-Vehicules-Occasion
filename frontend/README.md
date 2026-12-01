# AutoTrust — Interface React

L’interface React et Vite permet aux administrateurs d’inscrire les véhicules et d’agréer les garages, aux garages de déclarer les entretiens et aux propriétaires de signer leurs décisions avec MetaMask. La recherche du passeport est publique.

## Installation et démarrage

Depuis la racine du dépôt, installez les dépendances du frontend avec Node.js 24 LTS.

```powershell
npm --prefix frontend ci
```

Suivez le [guide de démarrage à la racine](../README.md#installation-locale) pour lancer Hardhat, déployer le contrat et démarrer l’API. Le script de préparation génère `frontend/.env.ownership-v7.local`. Lancez ensuite Vite.

```powershell
cd frontend
npm run dev -- --mode ownership-v7 --host localhost --port 5175 --strictPort
```

Ouvrez [http://localhost:5175](http://localhost:5175). Utilisez cette origine pour les requêtes autorisées par l’API. Les espaces privés nécessitent MetaMask connecté au réseau **AutoTrust Local** (chaîne 31338). Les pages `/search` et `/vehicle/:publicId` sont accessibles sans portefeuille.

## Configuration Vite

| Variable | Valeur du profil local |
| --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:4002/api/v1` |
| `VITE_RPC_URL` | `http://127.0.0.1:8547` |
| `VITE_CHAIN_ID` | `31338` |
| `VITE_CONTRACT_ADDRESS` | Adresse de `VehicleRegistry` générée par Ignition. |
| `VITE_LEGACY_CONTRACT_ADDRESS` | Vide pour une première installation. |

Les variables `VITE_*` sont accessibles dans le navigateur. Réservez-les aux paramètres publics et redémarrez Vite après leur modification. L’ABI utilisée par ethers.js se trouve dans [`src/contracts/VehicleRegistry.json`](src/contracts/VehicleRegistry.json).

## Vérifications

Le test d’intégration nécessite Google Chrome, les dépendances des trois dossiers et le contrat [compilé par Hardhat](../blockchain/README.md#compilation-et-tests). Depuis `frontend/`, exécutez les tests, ESLint et le build avec le profil généré.

```powershell
npm test
npm run lint
npm run build -- --mode ownership-v7
```

Vite écrit le build dans `frontend/dist/`.
