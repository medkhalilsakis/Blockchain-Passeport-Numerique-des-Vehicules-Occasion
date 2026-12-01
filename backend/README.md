# AutoTrust — API Express

Le backend authentifie les portefeuilles par défi signé, vérifie les rôles sur Ethereum, indexe les événements dans SQLite et protège l’accès aux justificatifs. Le relais transmet les décisions EIP-712 signées par le propriétaire.

## Installation et démarrage

Depuis la racine du dépôt, avec Node.js 24 LTS.

```powershell
npm --prefix backend ci --ignore-scripts
```

Cette commande utilise le binaire précompilé fourni par `better-sqlite3`. Si le paquet ne fournit pas de binaire pour votre plateforme, installez les outils de compilation et relancez `npm --prefix backend ci`. Sous Windows, `node-gyp` requiert Python et Visual Studio Build Tools avec la charge de travail **Développement Desktop en C++**. [Prérequis de node-gyp](https://github.com/nodejs/node-gyp#installation)

Démarrez Hardhat et déployez le registre en suivant le [guide principal](../README.md#installation-locale). Le script écrit les paramètres de connexion et les secrets du profil local. Lancez ensuite Express.

```powershell
cd backend
node --env-file=.env.ownership-v7.keys --env-file=.env.ownership-v7.local server.js
```

| Fichier | Contenu |
| --- | --- |
| `.env.ownership-v7.local` | Port, RPC, adresse du registre, origine du frontend et chemins de la base et des justificatifs. |
| `.env.ownership-v7.keys` | Secrets de session et de chiffrement, clé du relais et identifiant de l’instance Hardhat. |
| [`.env.example`](.env.example) | Modèle de configuration manuelle pour le profil historique sur le port 4000. |

Les fichiers générés sont ignorés par Git. Les notifications dans l’espace propriétaire sont disponibles après le démarrage. Pour l’envoi par email, définissez `SMTP_URL` et `SMTP_FROM`. Pour l’envoi par SMS, définissez `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` et `TWILIO_FROM`.

## Vérifications de l’API

Toutes les routes utilisent le préfixe `/api/v1`. Vérifiez le serveur, sa connexion à la chaîne et l’accès à l’annuaire public.

```powershell
$api = 'http://localhost:4002/api/v1'
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/blockchain/status"
Invoke-RestMethod "$api/garages"
```

Pour consulter un passeport après avoir enregistré un véhicule de test, saisissez sa matricule.

```powershell
$matricule = Read-Host 'Matricule du véhicule'
$passeport = Invoke-RestMethod "$api/vehicles/lookup?registrationNumber=$([uri]::EscapeDataString($matricule))"
Invoke-RestMethod "$api/vehicles/public/$($passeport.public_id)"
Invoke-RestMethod "$api/vehicles/public/$($passeport.public_id)/history?offset=0"
```

Une matricule inconnue renvoie HTTP 404. Une incohérence entre la fiche et l’engagement sur la chaîne bloque la publication du résultat.

Installez les dépendances de `blockchain/` et [compilez le contrat avec Hardhat](../blockchain/README.md#compilation-et-tests), puis lancez `npm --prefix backend test` depuis la racine. Les tests utilisent des bases temporaires et des réseaux de test isolés.

## Sauvegarde et nouvelle session

Le profil de démonstration utilise la base `backend/database/ownership-local-v7/autotrust.sqlite` et les justificatifs dans `backend/uploads/ownership-local-v7/`. Pour créer une sauvegarde SQLite cohérente qui inclut les écritures du journal WAL, lancez la commande suivante depuis la racine pendant que le profil est encore disponible.

```powershell
cd backend
@'
import Database from 'better-sqlite3';
const db = new Database(process.env.AUTOTRUST_DB_PATH, { readonly: true, fileMustExist: true });
try {
  await db.backup('database/ownership-local-v7/backup-' + Date.now() + '.sqlite');
} finally {
  db.close();
}
'@ | node --env-file=.env.ownership-v7.local --input-type=module -
```

Hardhat stocke les blocs en mémoire. Conservez le même processus pour reprendre la démonstration. Si le nœud a déjà été arrêté, ses blocs ne sont plus disponibles et le script refusera de réutiliser son ancien profil. Pour lancer une nouvelle démonstration avec une base vide, arrêtez le backend et le frontend, puis déplacez les éléments suivants, s’ils existent, dans un dossier d’archives privé.

- Fichiers de configuration `backend/.env.ownership-v7.local`, `backend/.env.ownership-v7.keys` et `frontend/.env.ownership-v7.local`.
- Base et sauvegardes dans `backend/database/ownership-local-v7/` et justificatifs dans `backend/uploads/ownership-local-v7/`.
- Journal `blockchain/ignition/deployments/ownership-local-v7/` et paramètres `blockchain/ignition/parameters-ownership-local-v7.json`.

Reprenez à l’étape de [démarrage du nœud](../README.md#2-démarrer-et-préparer-le-réseau-ethereum). Si un nouveau nœud dédié tourne déjà sur le port 8547, reprenez directement au déploiement. Une restauration des blocs exige un nœud dont le stockage est persistant.

### Vérifier un registre historique

Avec la configuration de la base historique `backend/database/autotrust.sqlite`, contrôlez en lecture seule les RPC candidats depuis la racine.

```powershell
node backend/scripts/verifyPassportChain.js http://127.0.0.1:8545
node backend/scripts/verifyPassportChain.js http://127.0.0.1:8546
```

Les passeports confirmés exigent leurs preuves sur la chaîne d’origine. Consultez la [procédure de migration](../blockchain/README.md#migration-dun-registre-existant) pour les paramètres de déploiement.
