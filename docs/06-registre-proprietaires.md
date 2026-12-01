# Registre avec propriétaires

L’administrateur attribue le véhicule à une adresse Ethereum de test valide lors de son enregistrement. Cette attribution est définitive dans cette version. Le propriétaire signe une autorisation distincte pour chaque couple véhicule/garage. Un garage agréé saisit un entretien uniquement pour un véhicule autorisé. L’acheteur consulte le passeport public.

## Contrat et interface

`getOwnedVehicles(owner)` et `getVehicleOwner(vehicleId)` permettent de vérifier la propriété. Le registre conserve le dernier kilométrage, l’engagement salé de la plaque et les interventions dans les formats précédents. `VehicleGarageAuthorized` et `VehicleGarageRevoked` tracent les décisions individuelles. La révocation globale incrémente un compteur propre au garage. Une permission individuelle doit porter la valeur courante du compteur et le garage doit être agréé au moment de l’intervention. La révocation globale coûte ainsi une seule écriture de compteur quel que soit le nombre de véhicules.

Le serveur vérifie la signature du défi MetaMask puis lit le profil dans le contrat. Les rôles peuvent se cumuler. La page de connexion permet de rejoindre les espaces secondaires. Le tableau de bord propriétaire est sur `/owner`, ses fiches sur `/owner/vehicles` et la liste des permissions du garage sur `/garage/permissions`. Les listes utilisent les événements comme candidats, puis vérifient l’état du contrat. Le bouton Actualiser relit la chaîne.

## Tester sur une chaîne locale isolée

Avec Node.js 24 et les dépendances installées dans chacun des trois dossiers, exécuter dans `blockchain` :

```powershell
npx hardhat build
npx hardhat test
npx tsc --noEmit
```

Exécuter `npm test` dans `backend`, puis `npm run build`, `npm run lint` et `npm test` dans `frontend`. Le test navigateur utilise Chrome, un portefeuille de test injecté, un nœud Hardhat éphémère et une base SQLite temporaire.

## Conserver un réseau existant

1. Identifier le nœud 31337 qui contient les deux précédents contrats et le garder actif. Hardhat local stocke cette chaîne en mémoire. Conserver la base SQLite avec une sauvegarde cohérente, les justificatifs, les secrets existants et les journaux Ignition. Terminer les réservations et transactions en attente sur l’ancienne application avant la bascule.
2. Depuis `blockchain`, compiler et tester la nouvelle version. Sur un réseau existant, préparer les paramètres à partir de **l’adresse active avant migration**. Le script vérifie les agréments sur le nœud local et écrit un fichier JSON neuf contenant uniquement des adresses publiques.
3. Déployer avec le même administrateur sur ce même nœud. Choisir un identifiant de déploiement neuf. Le constructeur vérifie chaque garage importé auprès du registre précédent.

```powershell
node scripts/prepare-owner-deployment.mjs <adresse-du-registre-actuel> owners-parameters.json
npx hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost --deployment-id owners-local-01 --parameters owners-parameters.json
```

Sur une chaîne de démonstration neuve, démarrer `npx hardhat node` dans un autre terminal et omettre l’option `--parameters`. L’adresse affichée est celle de `VehicleRegistryOwnersModule#VehicleRegistry`.

4. Dans `backend/.env` et `frontend/.env`, renseigner la nouvelle adresse dans `CONTRACT_ADDRESS` et `VITE_CONTRACT_ADDRESS`. Ajouter l’ancienne adresse du registre avec engagement de matricule dans `PLATE_REGISTRY_ARCHIVES` et `VITE_PLATE_REGISTRY_ARCHIVES` (plusieurs adresses peuvent être séparées par une virgule). Conserver les deux variables `LEGACY_CONTRACT_ADDRESS` et `VITE_LEGACY_CONTRACT_ADDRESS` du tout premier registre. Garder les mêmes RPC, base, secrets et justificatifs. Redémarrer API et frontend.
5. Vérifier un passeport ancien par son URL publique et un véhicule avec engagement par sa plaque. Chaque fiche historique désigne toujours le contrat où ses événements ont été écrits. Les propriétaires sont renseignés pour les nouvelles inscriptions. Une attribution rétrospective nécessiterait une procédure de vérification distincte.
6. Avec quatre comptes de test, enregistrer un véhicule et agréer le garage comme administrateur, autoriser le garage dans « Mes véhicules », saisir une intervention comme garage, puis consulter le passeport comme acheteur. Révoquer et réagréer le garage. Une nouvelle autorisation du propriétaire est alors nécessaire.

Les anciens contrats déployés continuent d’appliquer leur code d’origine. L’application utilise ces adresses en lecture. Un gel des écritures directement adressées à un ancien registre nécessite une décision de son administrateur.
