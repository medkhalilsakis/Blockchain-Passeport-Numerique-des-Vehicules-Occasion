# AutoTrust — Rapport technique complet

> Ce rapport et sa version Word décrivent le registre de novembre 2026. Le rôle Propriétaire et la procédure de passage à la nouvelle version sont documentés dans [le guide du registre avec propriétaires](06-registre-proprietaires.md).

Registre de maintenance et passeport numérique des véhicules d’occasion • Projet Blockchain IGL4 • 28 novembre 2026

**Question de soutenance.** Un acheteur qui saisit une matricule peut-il vérifier qui a déclaré un kilométrage, à quelle date et avec quel justificatif ? AutoTrust relie une recherche familière à des écritures signées. La vérification porte sur des déclarations de garage et sur les octets des justificatifs. La mesure physique du compteur demande une preuve supplémentaire.

**Objet de l’étude.** Implémentation du dépôt au commit `f78f730`, avec examen de la configuration locale et des artefacts disponibles. Les identifiants symboliques et le scénario de la Clio servent à expliquer le code. Aucune facture réelle, clé, signature de session ou immatriculation issue des tables métier n’est reproduite.

## Table des matières

- [1. Périmètre vérifié et écarts de conception](#chapitre-1)
- [2. Problématique et choix techniques](#chapitre-2)
- [3. Architecture et communications](#chapitre-3)
- [4. Le contrat VehicleRegistry](#chapitre-4)
- [5. Backend Express et API REST](#chapitre-5)
- [6. SQLite et le modèle de données](#chapitre-6)
- [7. Frontend React et parcours par rôle](#chapitre-7)
- [8. Hachage, engagements et preuves documentaires](#chapitre-8)
- [9. Adresse, clé publique, clé privée et hash](#chapitre-9)
- [10. Garanties, risques et corrections possibles](#chapitre-10)
- [11. Étude de cas — une Renault Clio sur trois visites](#chapitre-11)
- [12. Installation, démarrage et vérification](#chapitre-12)
- [13. Préparation à la soutenance](#chapitre-13)
- [14. Glossaire alphabétique](#chapitre-14)
- [15. Conclusion et perspectives](#chapitre-15)

<a id="chapitre-1"></a>

## 1. Périmètre vérifié et écarts de conception

L’analyse suit les entrées effectivement exécutées. Le module Ignition déploie `VehicleRegistry`. Express monte six routeurs autour de `app.js`. React Router définit les écrans dans `frontend/src/App.jsx`. Les documents `README.md` et `docs/01-cadrage.md` à `docs/04-architecture.md` décrivent les intentions initiales. Le tableau indique ce que l’étudiant peut démontrer avec la version étudiée.

| Sujet | État dans le prototype | Preuve à montrer |
|---|---|---|
| Passeport et recherche par matricule | Implémentés. La recherche normalise la saisie, retrouve la fiche et vérifie son engagement sur Ethereum. | `shared/registrationNumber.mjs`, `backend/services/vehicleReservation.js` |
| Accréditation et relevés | Implémentés. L’administrateur accorde un droit global par adresse. Le garage signe les interventions. | `blockchain/contracts/VehicleRegistry.sol` |
| Correction et suppression depuis le catalogue | Implémentées pour la fiche locale. La suppression renseigne `archived_at`. Les relevés restent lisibles directement sur le contrat. | `backend/services/vehicleService.js` |
| Rôle propriétaire, approbation garage par véhicule, transfert en deux étapes | Fonctionnalité prévue mais non implémentée. Le rôle propriétaire, les deux transactions de transfert et leur état intermédiaire sont absents. | Structures, modificateurs et ABI du registre |
| Alerte de hausse suspecte et score de confiance | Fonctionnalité prévue mais non implémentée. Aucune borne de hausse ni fonction de score dans le registre. | `addMaintenance` et quatre déclarations `event` |
| Identifiant par hachage du VIN | Fonctionnalité prévue mais non implémentée. La réservation tire 32 octets aléatoires. Le VIN est filtré dans certaines métadonnées. | `backend/services/vehicleReservation.js`, `backend/utils/validation.js` |
| Historique antérieur au changement de registre | Prise en charge partielle. Un UUID permet la lecture des anciennes fiches. Leur statut `legacy_unmapped` ne fournit aucune liaison vérifiée avec une matricule. | `backend/database/connection.js`, `frontend/src/services/contractService.js` |
| Décentralisation opérationnelle | Prototype local. Le contrat applique ses règles à tous les appels, mais l’exploitation du nœud, du serveur et des fichiers reste sous contrôle local. | `blockchain/hardhat.config.ts` et configuration du backend |

**Pièces examinées.** Contrats et tests Solidity/TypeScript, modules Ignition, manifestes et journaux de déploiement, ABI frontend et artifact Hardhat, trois manifestes npm, schéma et migrations SQLite, routes, contrôleurs, middlewares, services et tests Express, pages, layouts, contexte et services React, configuration Vite et normalisation partagée. `Counter.sol`, `Counter.t.sol`, `Counter.ts` et `scripts/send-op-tx.ts` appartiennent aux exemples Hardhat. Leurs opérations ne font pas partie du registre automobile.

**Vérifications d’exécution.** Hardhat a exécuté 16 tests avec les artefacts présents, dont 11 pour le registre et 5 pour Counter. Les 4 tests Node du backend et le test de parcours navigateur Playwright ont réussi. Ces derniers emploient un RPC temporaire, une base distincte et un portefeuille injecté de test. Le navigateur couvre notamment la reprise de confirmation, la recherche, la comparaison d’un fichier, la détection d’une liaison altérée et l’archivage. La lecture directe du catalogue SQLite local confirme huit tables applicatives et le mode WAL. Les tests ne permettent pas d’attester l’état d’une extension MetaMask personnelle. Les limites de vérification du déploiement sont précisées en 4.8.

<a id="chapitre-2"></a>

## 2. Problématique et choix techniques

### 2.1. Du carnet d’entretien à la preuve consultable

Sur le marché tunisien de l’occasion, la matricule constitue une référence immédiatement accessible lors d’une visite. L’acheteur peut examiner le véhicule et comparer le compteur au carnet présenté. Il lui est plus difficile de déterminer si une page a été remplacée, si une facture correspond au fichier établi lors de la réparation, ou si un relevé ancien a disparu. Un vendeur peut détenir davantage d’informations que l’acheteur. Plusieurs garages peuvent en outre conserver des dossiers incompatibles ou incomplets. Le dépôt ne contient aucune enquête permettant de chiffrer la fréquence de ces situations.

L’objectif général est de rendre une partie de cette histoire vérifiable avant l’achat. Les objectifs techniques sont de rattacher une matricule à un passeport sans la publier dans le contrat, d’identifier le garage signataire de chaque déclaration, de refuser une baisse par rapport au dernier relevé enregistré et de permettre la comparaison d’un justificatif avec l’empreinte engagée. L’absence d’une visite dans le passeport peut simplement signifier que le garage concerné ne participe pas à AutoTrust.

L’administrateur enregistre les véhicules, accorde et retire les autorisations, puis tient les fiches descriptives. Le garage agréé dépose le justificatif et signe le relevé. L’acheteur consulte publiquement le passeport. Un titulaire de portefeuille ordinaire peut aussi ouvrir une session `USER`. Le vendeur intervient dans la situation commerciale sans disposer d’un rôle propriétaire dans le contrat.

### 2.2. Registre centralisé ou blockchain

| Question | Application centralisée | Architecture AutoTrust |
|---|---|---|
| Qui arbitre une écriture ? | Un service peut vérifier les droits et écrire dans son propre journal. | Le contrat évalue la permission et le kilométrage lors de l’exécution de chaque transaction. |
| Comment un tiers vérifie-t-il ? | Il dépend de l’API de l’opérateur, de ses signatures ou d’un audit de sa base. | Avec le registre, un RPC fiable et le vehicleId, il peut relire l’état et les événements indépendamment de SQLite. |
| Comment corriger ou retirer une donnée ? | Une transaction SQL peut rectifier les champs avec une politique d’audit. | Le catalogue local reste modifiable. L’historique de maintenance du contrat ne propose aucune opération de remplacement. |
| Quel coût et quelle disponibilité ? | Installation et requêtes simples, contrôle d’accès fin, sauvegardes classiques. | Transactions signées, gas et attente du reçu. La recherche par matricule dépend encore du service privé. |

Une base centrale signée ou auditée serait défendable si tous les participants faisaient confiance à un seul opérateur. Le registre Ethereum devient intéressant lorsque plusieurs garages veulent pouvoir contrôler la même règle et relire leurs déclarations. En local, on démontre cette propriété du programme. Une infrastructure publique ou gouvernée par plusieurs acteurs serait nécessaire pour défendre une propriété forte de résistance à la réécriture par l’exploitant.

### 2.3. Technologies mises en œuvre

| Technologie | Travail effectué dans AutoTrust | Raison du choix |
|---|---|---|
| Ethereum, EVM et Solidity 0.8.39 | Exécutent les règles du registre et émettent les événements. | Les participants partagent un modèle d’exécution déterministe et une interface publique. |
| Hardhat 3, Ignition, Mocha/Chai | Réseau local, compilation, assertions de retour en erreur et déploiement paramétré. | Répétition des scénarios sans coût d’ETH public. |
| ethers.js v6 et MetaMask | Encodage ABI, lectures RPC, vérification des signatures et signature des écritures dans le portefeuille. | Le même format Ethereum est utilisable dans Node et dans le navigateur. |
| Node.js, Express 5 et Zod | Routes HTTP, validation et coordination de la base, des fichiers et de la chaîne. | Entités JavaScript partagées et frontière explicite pour les entrées externes. |
| SQLite et better-sqlite3 | Stockage local, transactions immédiates, index de recherche, journal des événements. | Mise en route sans serveur de données distinct et lectures indexées. |
| crypto de Node, Multer et JWT | Hachage, HMAC, chiffrement du sel, réception des pièces, sessions Bearer. | Primitives éprouvées et séparation entre possession d’un portefeuille et accès HTTP. |
| React, Vite, React Router, Axios et Lucide React | Écrans par rôle, navigation, appels API, états transitoires et pictogrammes. | Interface réactive capable de distinguer dépôt, confirmation et indexation. |

<a id="chapitre-3"></a>

## 3. Architecture et communications

### 3.1. Trois composants, deux chemins de lecture

Le navigateur effectue des requêtes HTTP vers Express pour les métadonnées, la recherche et les fichiers. Il peut également interroger le nœud Ethereum via JSON-RPC pour lire le contrat. Pour écrire, il obtient le compte sélectionné dans MetaMask et demande une signature. L’API vérifie les signatures de connexion et consulte la chaîne avec son propre provider de lecture. Le listener est une tâche du processus Node. Il parcourt les journaux du contrat et matérialise les événements dans SQLite.

```mermaid
flowchart TB
  U["Acheteur · Admin · Garage"] --> R["Interface React / Vite"]
  R -->|"HTTP · JSON ou fichier"| A["API Express"]
  R -->|"Lectures publiques"| N["Nœud Ethereum local"]
  R -->|"Demande de signature"| W["MetaMask"]
  W -->|"Transaction signée"| N
  N --> C["VehicleRegistry"]
  A -->|"Vérification RPC"| N
  L["Listener du backend"] -->|"Logs finalisés"| N
  L --> D[("SQLite")]
  A --> D
  A --> F["Fichiers dans backend/uploads"]
```

Figure 1. Une vérification par matricule suit le chemin HTTP puis RPC. Une écriture métier suit le chemin MetaMask puis EVM. Seule l’empreinte du justificatif traverse cette seconde frontière.

### 3.2. Séquence d’une intervention

```mermaid
sequenceDiagram
  participant G as Garage / React
  participant B as Express
  participant M as MetaMask
  participant E as Ethereum
  participant I as Listener / SQLite
  G->>E: Autorisation et dernier kilométrage
  G->>B: JWT, fichier, vehicleId et description
  B->>E: Vérifier garage et véhicule
  B->>I: Métadonnées du fichier et SHA-256
  B-->>G: id, documentHash, pending
  G->>M: addMaintenance avec ce hash
  M->>E: Transaction signée
  alt Exécution réussie
    E-->>G: Reçu et événement MaintenanceAdded
    I->>E: Lire les logs du bloc finalisé
    I->>I: Indexer et confirmer le document associé
    G->>B: Relire les interventions du garage
    B-->>G: Copie indexée
  else Refus ou exécution en échec
    G->>G: Afficher le refus ou vérifier le reçu
  end
```

Figure 2. Il existe un intervalle normal entre le reçu de réussite et la mise à jour de SQLite. Un dépôt de fichier peut rester en attente si la signature est refusée. Le détail des comparaisons de reçus figure en 7.4.

<a id="chapitre-4"></a>

## 4. Le contrat VehicleRegistry

### 4.1. Types, structures et énumération

| Type Solidity | Sens | Exemple dans le registre |
|---|---|---|
| `address` | Identifiant Ethereum sur 20 octets. | `admin` et le garage d’une intervention. |
| `uint256` | Entier non signé sur 256 bits. | `mileage`, `recordCount`, `timestamp` et index du tableau. |
| `bytes32` | Suite de 32 octets. Son interprétation dépend du champ. | `vehicleId` aléatoire, `plateCommitment` Keccak, `detailsHash` SHA-256. |
| `bool` | Valeur vraie ou fausse. | `exists` distingue un véhicule créé et une entrée vierge. |
| `enum` | Ensemble ordonné de choix. | `MaintenanceType` code les types de 0 à 5. |
| `struct` | Regroupement de champs typés. | `Vehicle` pour la synthèse et `MaintenanceRecord` pour une déclaration. |
| `mapping` | Association clé → valeur, sans liste énumérable de clés. | `authorizedGarages[garage]` ou `vehicles[vehicleId]`. |

Source : [blockchain/contracts/VehicleRegistry.sol · L28](../blockchain/contracts/VehicleRegistry.sol#L28)

```solidity
struct Vehicle {
    bool exists;
    uint256 lastMileage;
    uint256 recordCount;
    bytes32 plateCommitment;
}

struct MaintenanceRecord {
    uint256 mileage;
    uint256 timestamp;
    address garage;
    MaintenanceType maintenanceType;
    bytes32 detailsHash;
}
```

Le véhicule conserve un indicateur d’existence, le dernier kilométrage déclaré, un compteur et l’engagement de matricule. Un relevé conserve kilométrage, heure de bloc, adresse du garage, type et empreinte. Ni la marque, ni le nom du garage, ni les octets de la facture ne figurent dans ces structures. Le tableau des interventions permet de restituer l’historique, tandis que la structure véhicule évite de le parcourir pour déterminer le dernier kilométrage.

`MaintenanceType` suit l’ordre `OilChange` (0, vidange), `PeriodicInspection` (1, révision), `BrakeRepair` (2, freins), `TireChange` (3, pneus), `EngineRepair` (4, moteur), `Other` (5, autre). Le frontend utilise le même ordre dans `frontend/src/utils/maintenanceTypes.js`. Changer cet ordre donnerait une autre signification aux valeurs déjà conservées.

### 4.2. État du registre

`admin` est une adresse `public immutable` fixée à la construction. Solidity génère le lecteur `admin()`. Le mapping public `authorizedGarages` fournit aussi un lecteur automatique. Une entrée jamais autorisée vaut `false`. `vehicles[id]` donne la structure associée au passeport. `usedPlateCommitments[c]` indique si cette valeur d’engagement a déjà servi. `maintenanceRecords[id][0]` désigne la première intervention du véhicule. Les trois derniers mappings sont privés au sens de l’interface Solidity. Le stockage d’une chaîne publique reste observable.

Deux engagements calculés avec des sels différents peuvent correspondre à la même plaque. L’unicité d’un engagement est assurée sur chaîne. L’unicité de la matricule normalisée dans l’application dépend également de l’index HMAC unique de SQLite. Un contrat isolé ne peut pas deviner cette matricule.

### 4.3. Constructeur et migration

Source : [blockchain/contracts/VehicleRegistry.sol · L86](../blockchain/contracts/VehicleRegistry.sol#L86)

```solidity
constructor(address previousRegistry, address[] memory migratingGarages) {
    admin = msg.sender;
    if (migratingGarages.length > 0) {
        VehicleRegistry previous = VehicleRegistry(previousRegistry);
        require(previous.admin() == msg.sender, "Different registry admin");
        for (uint256 i = 0; i < migratingGarages.length; i++) {
            address garage = migratingGarages[i];
            require(previous.authorizedGarages(garage), "Garage not authorized");
            require(!authorizedGarages[garage], "Duplicate garage");
            authorizedGarages[garage] = true;
            emit GarageAuthorized(garage);
        }
    }
}
```

Le constructeur s’exécute une fois à la création du contrat. `msg.sender` est l’appelant immédiat de cette création. Avec le déploiement local ordinaire, c’est le compte déployeur. La branche de migration s’exécute si une liste de garages est fournie. Elle contrôle l’administrateur du registre antérieur, l’autorisation existante et l’absence de doublon, puis active chaque adresse et émet `GarageAuthorized`. Les véhicules et les interventions restent dans leur ancien registre. Une liste vide permet un premier déploiement.

### 4.4. Permissions et vocabulaire d’exécution

`onlyAdmin` exige `msg.sender == admin`. `onlyAuthorizedGarage` consulte `authorizedGarages[msg.sender]`. Dans un modificateur, `_;` désigne le point d’exécution du corps de la fonction. Un appel direct par un autre logiciel subit les mêmes contrôles que l’interface AutoTrust. Le compte administrateur ne dispose du droit d’entretien que s’il est lui-même autorisé comme garage.

`require(condition, message)` interrompt l’appel si la condition échoue. `emit` inscrit un événement dans les logs d’une exécution réussie. `block.timestamp` est l’horodatage du bloc, en secondes Unix. `storage` désigne ici une référence à l’état persistant, `memory` une copie ou construction temporaire. `external` expose une fonction aux appels externes. `view` impose une lecture sans modification de l’état. `immutable` fixe la valeur à la construction. Une lecture ordinaire par `eth_call` ne nécessite ni signature ni transaction minée.

### 4.5. Sept fonctions métier, du formulaire au contrat

Les sept fiches suivantes identifient l’appelant, le moment, les entrées, la sortie EVM et l’effet observable. Chaque extrait provient de `blockchain/contracts/VehicleRegistry.sol`. Pour les écritures sans valeur de retour Solidity, ethers fournit d’abord une réponse de transaction puis un reçu. Ce sont deux objets différents.

#### 4.5.1. registerVehicle

**Objectif et appel.** Après la réservation HTTP de la Clio, l’administrateur signe `registerVehicle(vehicleId, plateCommitment)`. Ces deux `bytes32` viennent du backend. Aucun autre rôle ne peut créer ce véhicule. La fonction n’a pas de retour Solidity.

Source : [blockchain/contracts/VehicleRegistry.sol · L140](../blockchain/contracts/VehicleRegistry.sol#L140)

```solidity
require(plateCommitment != bytes32(0), "Invalid plate commitment");
require(!usedPlateCommitments[plateCommitment], "Plate commitment already used");
usedPlateCommitments[plateCommitment] = true;

vehicles[vehicleId] = Vehicle({
    exists: true,
    lastMileage: 0,
    recordCount: 0,
    plateCommitment: plateCommitment
});
```

Les contrôles antérieurs rejettent un identifiant nul ou déjà enregistré. Les lignes reproduites refusent l’engagement nul ou réutilisé, le marquent consommé, puis initialisent le véhicule avec zéro intervention et un dernier kilométrage initial de zéro. La suite émet `VehicleRegistered`. `frontend/src/services/vehicleRegistration.js` transmet le reçu à la confirmation HTTP. Le backend vérifie l’identité du registre, du signataire et de l’engagement. L’inscription de la Clio ne déclare donc encore aucun kilomètre mesuré.

#### 4.5.2. authorizeGarage

**Objectif et appel.** Depuis la gestion des garages, l’administrateur signe `authorizeGarage(address garage)` pour accréditer un portefeuille. La fonction ne retourne aucune valeur Solidity.

Source : [blockchain/contracts/VehicleRegistry.sol · L94](../blockchain/contracts/VehicleRegistry.sol#L94)

```solidity
            require(!authorizedGarages[garage], "Duplicate garage");
            authorizedGarages[garage] = true;
            emit GarageAuthorized(garage);
        }
    }
}
```

Un contrôle précédent interdit l’adresse nulle. La condition reproduite rejette une seconde autorisation déjà active, l’affectation rend les futures maintenances possibles, puis `emit` produit la preuve. Après confirmation, le frontend envoie le nom et le hash de transaction à Express. La signature de Garage A à sa prochaine connexion pourra donner le rôle `GARAGE`, en fonction de l’état alors lu par `/auth/me`.

#### 4.5.3. revokeGarage

**Objectif et appel.** L’administrateur peut suspendre Garage A via `revokeGarage(address garage)`. Le contrat n’accepte qu’une adresse actuellement autorisée et ne retourne aucune valeur Solidity.

Source : [blockchain/contracts/VehicleRegistry.sol · L186](../blockchain/contracts/VehicleRegistry.sol#L186)

```solidity
function revokeGarage(
    address garage
) external onlyAdmin {

    require(
        authorizedGarages[garage],
        "Garage not authorized"
    );

    authorizedGarages[garage] = false;

    emit GarageRevoked(garage);
}
```

Le contrôle évite une révocation redondante. L’affectation à `false` interdit le prochain entretien et l’événement rend la révocation indexable. Les interventions signées avant la révocation conservent leur garage d’origine. La page de gestion attend le reçu puis demande une synchronisation `PATCH` qui relit le statut actuel.

#### 4.5.4. addMaintenance

**Objectif et appel.** Après réception du justificatif, le garage autorisé signe `addMaintenance(bytes32 vehicleId, uint256 mileage, MaintenanceType maintenanceType, bytes32 detailsHash)`. Pour la première vidange du scénario, les entrées comprennent 35 000, le type 0 et le SHA-256 du PDF. La fonction écrit sans valeur de retour Solidity.

Source : [blockchain/contracts/VehicleRegistry.sol · L233](../blockchain/contracts/VehicleRegistry.sol#L233)

```solidity
MaintenanceRecord memory newRecord =
    MaintenanceRecord({
        mileage: mileage,
        timestamp: block.timestamp,
        garage: msg.sender,
        maintenanceType: maintenanceType,
        detailsHash: detailsHash
    });

maintenanceRecords[vehicleId].push(newRecord);

vehicle.lastMileage = mileage;

vehicle.recordCount++;
```

Le contrat charge `Vehicle storage`, exige l’existence du véhicule, un kilométrage strictement positif et non décroissant, puis une empreinte non nulle. Il construit l’enregistrement avec l’heure de bloc et l’appelant réel. `push` ajoute le relevé, l’affectation actualise le dernier kilométrage et l’incrément actualise le compteur. `MaintenanceAdded` permet au frontend de vérifier le reçu exact et au backend de relier un fichier au relevé.

#### 4.5.5. getVehicleInfo

**Objectif et appel.** Toute personne connaissant `bytes32 vehicleId` peut demander la synthèse. L’API vérifie une liaison de matricule avec ce lecteur. Le formulaire garage contrôle aussi le kilométrage avant la saisie.

Source : [blockchain/contracts/VehicleRegistry.sol · L281](../blockchain/contracts/VehicleRegistry.sol#L281)

```solidity
return (
    vehicle.exists,
    vehicle.lastMileage,
    vehicle.recordCount,
    vehicle.plateCommitment
);
```

La lecture de `vehicles[vehicleId]` est précédée, avant le retour, du contrôle `require(vehicle.exists, ...)`. Une référence absente provoque une erreur d’appel. Une référence valide retourne le tuple `(exists, lastMileage, recordCount, plateCommitment)`. Après deux relevés du scénario, le kilométrage retourné serait 48 000 et le compteur 2.

#### 4.5.6. getMaintenanceCount

**Objectif et appel.** Pour un identifiant `bytes32`, tout lecteur peut demander le nombre d’entrées avant de construire une chronologie. Le frontend confronte le résultat au `recordCount` de la synthèse au même bloc.

Source : [blockchain/contracts/VehicleRegistry.sol · L293](../blockchain/contracts/VehicleRegistry.sol#L293)

```solidity
function getMaintenanceCount(
    bytes32 vehicleId
) external view returns (uint256) {

    require(
        vehicles[vehicleId].exists,
        "Vehicle does not exist"
    );

    return maintenanceRecords[vehicleId].length;
}
```

La fonction `external view` vérifie l’existence du véhicule et retourne la longueur du tableau, de type `uint256`. Une Clio enregistrée sans entretien retourne zéro. Une référence inconnue déclenche le contrôle d’existence. Le backend indexe par événements et n’a pas besoin d’appeler ce compteur à chaque écriture.

#### 4.5.7. getMaintenanceRecord

**Objectif et appel.** Dans le passeport, tout lecteur demande `getMaintenanceRecord(bytes32 vehicleId, uint256 index)` pour chaque position souhaitée. Le backend expose également un wrapper de lecture dans son service Ethereum.

Source : [blockchain/contracts/VehicleRegistry.sol · L323](../blockchain/contracts/VehicleRegistry.sol#L323)

```solidity
        index < maintenanceRecords[vehicleId].length,
        "Invalid record index"
    );

    return maintenanceRecords[vehicleId][index];
}
```

Le premier contrôle exige l’existence du véhicule. Le contrôle de borne reproduit exige un index strictement inférieur à la longueur. Le retour copie en `memory` une structure `MaintenanceRecord`. Après deux visites, l’index 1 retourne la révision à 48 000 km avec son garage et son empreinte. L’index 2 est alors invalide. Le rapprochement avec les logs fournit ensuite le hash de transaction, absent de la structure.

### 4.6. Portée exacte de la règle anti-fraude

Après 35 000, 48 000 et 62 000 km, `vehicle.lastMileage` vaut 62 000. Proposer 55 000 rend `mileage >= vehicle.lastMileage` faux. L’EVM annule les effets de l’appel. Aucun nouveau relevé ni événement de maintenance ne subsiste, le dernier kilométrage et le compteur sont inchangés. Si la transaction a été incluse avec échec, son reçu indique `status = 0` et du gas peut avoir été consommé. Un rejet de simulation ou un refus de signature peut intervenir avant toute inclusion. Deux interventions à 62 000 sont permises. Un premier relevé mensonger de 35 000 ou une hausse excessive peut également passer ces conditions.

### 4.7. Événements et indexation

| Événement | Déclencheur et arguments métier | Traitement du backend |
|---|---|---|
| `VehicleRegistered` | Administrateur après inscription. `vehicleId`, `plateCommitment`, `registeredBy` indexés, `timestamp`. | Journal et identité technique. Le listener tente aussi de confirmer une réservation compatible. |
| `GarageAuthorized` | Administrateur, ou constructeur lors d’une migration. `garage` indexé. | Création ou actualisation de l’identité garage et mise à jour de la fiche déjà existante. |
| `GarageRevoked` | Administrateur après retrait. `garage` indexé. | Synchronisation au bloc de l’événement sans écraser un statut plus récent. |
| `MaintenanceAdded` | Garage après validation. `vehicleId` et `garage` indexés, `mileage`, `timestamp`, `maintenanceType`, `detailsHash`. | Ajout du relevé, rattachement éventuel de la pièce et confirmation de son statut. |

Un argument `indexed` devient un sujet filtrable dans le log. `transactionHash`, index du log, numéro et hash du bloc appartiennent à l’enveloppe Ethereum. Pour retrouver la transaction, on lit ces références dans le log et on interroge le reçu. Dans `backend/services/blockchainListener.js`, le polling vise le bloc `finalized`, par tranches de 500 blocs, triés par numéro puis index. La pause normale est de quatre secondes. Après une panne, le délai de reprise double de 1 à 30 secondes. Le curseur est en mémoire. Au redémarrage, la relecture part de `START_BLOCK` et les clés uniques rendent la répétition idempotente.

### 4.8. Compilation, déploiements et valeur des tests

Solidity décrit le programme. Le compilateur produit le bytecode à déployer et l’ABI qui décrit l’encodage des appels, retours et événements. `blockchain/hardhat.config.ts` fixe 0.8.39 et prévoit un profil de production optimisé à 200 exécutions. Ignition reçoit `previousRegistry` et `migratingGarages`, avec adresse nulle et liste vide par défaut. Le frontend embarque `frontend/src/contracts/VehicleRegistry.json`, le backend lit l’artifact généré sous `blockchain/artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json`.

| Élément | Référence vérifiable |
|---|---|
| Réseau local prévu | Hardhat Local, chain ID 31337 (`0x7a69`), RPC `http://127.0.0.1:8545` |
| Journal Ignition `chain-31337` | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| Journal Ignition `plates-31337-v2` | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` |
| Configuration frontend et backend examinée | Les deux variables d’adresse courante contiennent `0x5FbDB2315678afecb367f032d93F642f64180aa3`. |
| Dernier contrôle de disponibilité | Connexion refusée sur 8545 et 4000. Le bytecode et les autorisations actuels ne peuvent pas être recertifiés à cette étape. |

Les deux journaux ont la même valeur de chain ID. Le fichier `blockchain/deployment-info.md` appelle la première adresse « ancien registre » et la seconde « registre avec engagement ». Sur une autre instance locale, le premier déploiement du même compte peut recevoir à nouveau la première adresse avec le bytecode actuel. Les tests isolés reproduisent cette possibilité. Un historique SQLite contenant les deux adresses documente une indexation passée. Pour la démonstration, contrôler la présence du bytecode et la compatibilité ABI du registre courant avec la procédure en partie 12 avant de conclure qu’une adresse est incorrecte.

Les comptes financés de Hardhat permettent de tester signatures et gas localement. Sur Ethereum public, validateurs, conditions de finalité, coût, visibilité et persistance dépassent le contrôle du poste de démonstration. Le profil Sepolia existe, mais aucun journal fourni ne démontre un déploiement public du registre. Les tests du registre couvrent notamment refus des engagements vides ou réutilisés, restrictions de rôle, migration d’agréments, monotonie et révocation.

<a id="chapitre-5"></a>

## 5. Backend Express et API REST

### 5.1. Cycle de vie du serveur

Node.js exécute le JavaScript hors du navigateur. Express 5 associe une méthode HTTP et un chemin à une succession de fonctions. `backend/server.js` ouvre le port configuré, lance le listener après la mise en écoute et demande son arrêt sur SIGINT ou SIGTERM. `backend/app.js` construit l’application, monte les routeurs et ajoute le traitement des erreurs. Cette séparation permet aux tests de donner directement l’application à Supertest sans occuper le port de démonstration.

Le serveur est le processus qui reçoit les connexions. L’API REST est le contrat d’échange proposé au client. Par exemple, `GET /api/v1/vehicles/:vehicleId` représente la lecture d’une ressource ; `PATCH /api/v1/admin/vehicles/:publicId` modifie partiellement sa fiche. Helmet ajoute les en-têtes de protection. CORS autorise l’origine `http://localhost:5173`. La limite JSON est 100 kb et la limite globale est de 100 requêtes par fenêtre de quinze minutes. Les recherches publiques ont aussi un plafond de 20 par minute.

### 5.2. Du chemin HTTP à l’écriture métier

| Dossier sous `backend/` | Responsabilité et point de lecture |
|---|---|
| `routes/` | Déclare chemins, méthodes et ordre des middlewares. Les routes admin incluent certains traitements directement. |
| `controllers/` | Valide les paramètres avec Zod, appelle un service et choisit corps et statut HTTP. |
| `services/` | Contient règles métier, accès préparés à SQLite, preuves Ethereum, gestion des sessions et cryptographie. |
| `database/` | Contient connexion, schéma, migrations et script d’initialisation. |
| `middleware/` | JWT et rôles, Multer, réponse pour route inconnue, traduction des erreurs. |
| `utils/` et `config/` | Validation des formats, SHA-256, configuration RPC et environnement. |
| `uploads/` | Reçoit les octets des pièces sous un nom généré. L’accès passe par le contrôleur de téléchargement. |

Pour déposer une facture, `documentRoutes.js` impose d’abord `authenticate` et `requireGarage`, puis `upload`. `submitDocument` valide les champs multipart et appelle `createDocument`. Ce service vérifie le véhicule sur chaîne, calcule le hash, écrit le fichier, puis ses métadonnées en transaction SQL. Le contrôleur rend le JSON. Une exception Zod remonte au gestionnaire d’erreurs de `app.js`. Une erreur de limite de fichier devient 413, un format incompatible 415 et une absence de droit 403.

### 5.3. Contrat HTTP des 23 routes

Toutes les routes du tableau portent le préfixe `/api/v1`. ADMIN et GARAGE signifient JWT valide et vérification de la permission métier sur le registre. Les exemples de réponse qui suivent illustrent les schémas : les jetons, UUID, adresses, dates et empreintes entre chevrons sont des emplacements à remplacer. Les nombres du scénario sont pédagogiques. Aucun résultat métier personnel n’est reproduit.

| Méthode | Route relative | Fonction | Accès |
|---|---|---|---|
| GET | `/health` | Vie du serveur | Public |
| POST | `/auth/nonce` | Défi de connexion | Public |
| POST | `/auth/verify` | Vérification et session | Public |
| GET | `/auth/me` | Profil Ethereum courant | JWT |
| GET | `/blockchain/status` | État du registre | Public |
| POST | `/vehicles/reservations` | Réserver une matricule | ADMIN |
| POST | `/vehicles/reservations/:reservationId/confirm` | Confirmer l’inscription | ADMIN |
| POST | `/vehicles` | Confirmer par métadonnées | ADMIN |
| GET | `/vehicles/lookup` | Recherche vérifiée | Public |
| GET | `/vehicles/public/:publicId` | Résolution du passeport | Public |
| GET | `/vehicles/:vehicleId` | Métadonnées par bytes32 | Public |
| GET | `/maintenance/:vehicleId` | Historique indexé du véhicule | Public, JWT facultatif |
| GET | `/maintenance` | Interventions du garage connecté | GARAGE |
| POST | `/garages` | Nommer un garage agréé | ADMIN |
| GET | `/garages` | Annuaire des garages | Public |
| PATCH | `/garages/:walletAddress/status` | Synchroniser l’agrément | ADMIN |
| POST | `/documents` | Dépôt du justificatif | GARAGE |
| GET | `/documents/:id/download` | Télécharger la pièce | JWT et accès au fichier |
| GET | `/documents/:id/verify` | Intégrité du fichier serveur | Public |
| GET | `/admin/dashboard` | Indicateurs SQLite | ADMIN |
| GET | `/admin/vehicles` | Catalogue paginé | ADMIN |
| PATCH | `/admin/vehicles/:publicId` | Corriger la fiche | ADMIN |
| DELETE | `/admin/vehicles/:publicId` | Archiver la fiche | ADMIN |

#### 5.3.1. Vie du serveur

**GET `/health`** · Public. ConnectionStatus vérifie le nom et l’état. Cette route répond même si Ethereum est indisponible.

**Exemple de requête.** `GET /api/v1/health` avec sans paramètres.

**Réponse 200.** `{"service":"AutoTrust","status":"ok"}`

Source : [backend/app.js · L28](../backend/app.js#L28)

```javascript
app.get('/api/v1/health', (_req, res) => {
  res.json({ service: 'AutoTrust', status: 'ok' });
});
```

#### 5.3.2. Défi de connexion

**POST `/auth/nonce`** · Public. authService demande un défi. Le serveur normalise l’adresse et remplace le défi antérieur de ce portefeuille.

**Exemple de requête.** `POST /api/v1/auth/nonce` avec `{"address":"<garage>"}`.

**Réponse 200.** `{"address":"<garage>","nonce":"<aléa>","chainId":31337,"expiresAt":1790000300,"message":"<message exact>"}`

Source : [backend/controllers/authController.js · L6](../backend/controllers/authController.js#L6)

```javascript
const challenge = issueNonce(req.body?.address);
console.info('[auth/nonce]', { address: challenge.address });
res.set('Cache-Control', 'no-store').json(challenge);
```

#### 5.3.3. Vérification et session

**POST `/auth/verify`** · Public. authService transmet la signature du message reçu. Le serveur consomme le défi valide et renvoie un jeton de session.

**Exemple de requête.** `POST /api/v1/auth/verify` avec `{"address":"<garage>","signature":"<signature>"}`.

**Réponse 200.** `{"token":"<JWT>","tokenType":"Bearer","expiresIn":900}`

Source : [backend/controllers/authController.js · L12](../backend/controllers/authController.js#L12)

```javascript
const session = verifyWallet(req.body?.address, req.body?.signature);
res.set('Cache-Control', 'no-store').json(session);
```

#### 5.3.4. Profil Ethereum courant

**GET `/auth/me`** · JWT. AuthContext restaure ou établit le profil après vérification. Le rôle de cet exemple suppose une autorisation effective au bloc consulté.

**Exemple de requête.** `GET /api/v1/auth/me` avec en-tête Authorization: Bearer <JWT>.

**Réponse 200.** `{"address":"<garage>","role":"GARAGE","chainId":31337}`

Source : [backend/controllers/authController.js · L18](../backend/controllers/authController.js#L18)

```javascript
const { admin, authorizedGarage, contractAddress, block } = await getWalletPermissions(address);
const role = address.toLowerCase() === admin.toLowerCase() ? 'ADMIN' : authorizedGarage ? 'GARAGE' : 'USER';
console.info('[auth/me]', { address, admin, authorizedGarage, role, chainId, contractAddress, block });
res.set('Cache-Control', 'no-store').json({ address, role, chainId });
```

#### 5.3.5. État du registre

**GET `/blockchain/status`** · Public. Sonde du backend. En échec, 503 ou 504 avec connected=false, chainId=null, expectedChainId et error. Le composant React teste séparément son propre RPC et /health.

**Exemple de requête.** `GET /api/v1/blockchain/status` avec sans paramètres.

**Réponse 200.** `{"connected":true,"chainId":31337,"contractAddress":"<registre>"}`

Source : [backend/controllers/blockchainController.js · L9](../backend/controllers/blockchainController.js#L9)

```javascript
const connection = await checkConnection();
return res.json({ connected: true, ...connection });
```

#### 5.3.6. Réserver une matricule

**POST `/vehicles/reservations`** · ADMIN. submitVehicle joint Idempotency-Key (UUID). La réservation dure 30 minutes. Une reprise valide conserve l’identité, et une réservation concurrente incompatible est refusée.

**Exemple de requête.** `POST /api/v1/vehicles/reservations` avec `{"registrationNumber":"230TUN2384","brand":"Renault","model":"Clio","year":2021}`.

**Réponse 201.** `{"reservationId":"<uuid-r>","vehicleId":"<id32>","plateCommitment":"<c32>","expiresAt":1790001800,"status":"pending"}`

Source : [backend/controllers/vehicleController.js · L37](../backend/controllers/vehicleController.js#L37)

```javascript
const key = z.uuid().optional().parse(req.get('Idempotency-Key'));
res.status(201).set('Cache-Control', 'no-store').json(reserveVehicle(input, key));
```

#### 5.3.7. Confirmer l’inscription

**POST `/vehicles/reservations/:reservationId/confirm`** · ADMIN. submitVehicle peut reprendre cette étape sans signer une seconde inscription. L’API vérifie le reçu, les topics, l’administrateur et la date de minage par rapport à l’expiration.

**Exemple de requête.** `POST /api/v1/vehicles/reservations/:reservationId/confirm` avec URL avec <uuid-r>, corps {"transactionHash":"<tx>"}.

**Réponse 200.** `{"public_id":"<uuid-p>","brand":"Renault","model":"Clio","year":2021,"status":"confirmed","vehicleId":"<id32>","transactionHash":"<tx>"}`

Source : [backend/controllers/vehicleController.js · L42](../backend/controllers/vehicleController.js#L42)

```javascript
const id = z.uuid().parse(req.params.reservationId);
const { transactionHash } = z.strictObject({ transactionHash: hash }).parse(req.body);
res.set('Cache-Control', 'no-store').json(await confirmReservation(id, transactionHash, req.user.address));
```

#### 5.3.8. Confirmer par métadonnées

**POST `/vehicles`** · ADMIN. Entrée de compatibilité. createVehicle exige une réservation et des métadonnées correspondantes. Le formulaire actuel emploie la route de confirmation explicite.

**Exemple de requête.** `POST /api/v1/vehicles` avec `{"vehicleId":"<id32>","brand":"Renault","model":"Clio","year":2021,"transactionHash":"<tx>"}`.

**Réponse 201.** `{"public_id":"<uuid-p>","status":"confirmed","vehicleId":"<id32>","brand":"Renault","model":"Clio","year":2021,"additionalInfo":null,"transactionHash":"<tx>"}`

Source : [backend/controllers/vehicleController.js · L12](../backend/controllers/vehicleController.js#L12)

```javascript
const input = registration.parse(req.body);
res.status(201).json(await createVehicle(input, req.user.address));
```

#### 5.3.9. Recherche vérifiée

**GET `/vehicles/lookup`** · Public. lookupPlate appelle la route et ouvre le public_id. HMAC, authentification du sel, recalcul de l’engagement et lecture du contrat protègent l’association. Fiche inconnue 404, incohérence 409.

**Exemple de requête.** `GET /api/v1/vehicles/lookup?registrationNumber=230TUN2384`.

**Réponse 200.** `{"public_id":"<uuid-p>","brand":"Renault","model":"Clio","year":2021,"status":"confirmed"}`

Source : [backend/controllers/vehicleController.js · L48](../backend/controllers/vehicleController.js#L48)

```javascript
const { registrationNumber } = z.strictObject({ registrationNumber: z.string().max(64) }).parse(req.query);
res.json(await lookupVehicle(registrationNumber));
```

#### 5.3.10. Résolution du passeport

**GET `/vehicles/public/:publicId`** · Public. VehicleHistoryPage puis le formulaire garage résolvent l’identifiant technique du registre. La branche historique exige un registre compatible et l’absence des champs d’association de plaque.

**Exemple de requête.** `GET /api/v1/vehicles/public/:publicId` avec UUID public dans le chemin.

**Réponse 200.** `{"public_id":"<uuid-p>","brand":"Renault","model":"Clio","year":2021,"status":"confirmed","vehicleId":"<id32>","contractAddress":"<registre>","transactionHash":"<tx>"}`

Source : [backend/controllers/vehicleController.js · L53](../backend/controllers/vehicleController.js#L53)

```javascript
res.set('Cache-Control', 'no-store').json(await publicVehicle(z.uuid().parse(req.params.publicId)));
```

#### 5.3.11. Métadonnées par bytes32

**GET `/vehicles/:vehicleId`** · Public. Employée pour les anciens liens et la fiche garage. Le SELECT filtre les fiches en attente et archivées. Il ne revalide pas ici le reçu sur Ethereum.

**Exemple de requête.** `GET /api/v1/vehicles/:vehicleId` avec vehicleId non nul dans le chemin.

**Réponse 200.** `{"public_id":"<uuid-p>","status":"confirmed","vehicleId":"<id32>","brand":"Renault","model":"Clio","year":2021,"additionalInfo":null,"transactionHash":"<tx>"}`

Source : [backend/controllers/vehicleController.js · L18](../backend/controllers/vehicleController.js#L18)

```javascript
res.json(getVehicle(vehicleId));
```

#### 5.3.12. Historique indexé du véhicule

**GET `/maintenance/:vehicleId`** · Public, JWT facultatif. getPassportExtras obtient le complément. Chaque ligne porte mileage, garageWallet, maintenanceType, detailsHash, transactionHash, logIndex et blockTimestamp. Un JWT valide donne éventuellement description et documentId à l’admin ou au garage concerné.

**Exemple de requête.** `GET /api/v1/maintenance/:vehicleId` avec vehicleId dans le chemin ; Bearer facultatif.

**Réponse 200.** `{"vehicleId":"<id32>","source":"Copie des événements blockchain indexés dans SQLite.","records":[]}`

Source : [backend/controllers/vehicleController.js · L23](../backend/controllers/vehicleController.js#L23)

```javascript
res.vary('Authorization').set('Cache-Control', 'private, no-store');
res.json(await getMaintenance(vehicleId, req.user?.walletAddress));
```

#### 5.3.13. Interventions du garage connecté

**GET `/maintenance`** · GARAGE. getGarageHistory vérifie aussi le portefeuille de chaque ligne. Le backend compare l’adresse normalisée à la session et filtre en SQL. Un autre garage reçoit 403.

**Exemple de requête.** `GET /api/v1/maintenance?garageWallet=<garage>`.

**Réponse 200.** `{"garageWallet":"<garage>","source":"Copie des événements blockchain indexés dans SQLite.","records":[]}`

Source : [backend/controllers/vehicleController.js · L29](../backend/controllers/vehicleController.js#L29)

```javascript
const address = req.user.walletAddress;
if (garageWallet !== address) throw new HttpError(403, 'Accès réservé aux interventions de votre garage.');
res.set('Cache-Control', 'no-store').json(getGarageMaintenance(address));
```

#### 5.3.14. Nommer un garage agréé

**POST `/garages`** · ADMIN. synchronizeGarage transmet le reçu après authorizeGarage. Le backend exige GarageAuthorized et vérifie que le statut courant est encore compatible. Un doublon de fiche donne 409.

**Exemple de requête.** `POST /api/v1/garages` avec `{"walletAddress":"<garage>","name":"Garage A","transactionHash":"<tx>"}`.

**Réponse 201.** `{"walletAddress":"<garage>","name":"Garage A","status":"authorized","createdAt":"<date ISO>"}`

Source : [backend/controllers/garageController.js · L10](../backend/controllers/garageController.js#L10)

```javascript
res.status(201).json(await createGarage(registration.parse(req.body)));
```

#### 5.3.15. Annuaire des garages

**GET `/garages`** · Public. GarageManagementPage lit l’annuaire puis relit authorizedGarages pour les adresses. La requête SQL réunit les fiches nommées et les identités indexées éligibles sans fiche.

**Exemple de requête.** `GET /api/v1/garages` avec sans paramètres.

**Réponse 200.** `[{"walletAddress":"<garage>","name":"Garage A","status":"authorized","createdAt":"<date ISO>"}]`

Source : [backend/controllers/garageController.js · L14](../backend/controllers/garageController.js#L14)

```javascript
res.json(listGarages());
```

#### 5.3.16. Synchroniser l’agrément

**PATCH `/garages/:walletAddress/status`** · ADMIN. garageSync réutilise le reçu d’autorisation ou de révocation. Le service tient compte du bloc du dernier statut. Un corps contenant seulement un statut ne permet aucune synchronisation.

**Exemple de requête.** `PATCH /api/v1/garages/:walletAddress/status` avec URL avec <garage>, corps {"transactionHash":"<tx>"}.

**Réponse 200.** `{"walletAddress":"<garage>","name":"Garage A","status":"revoked","createdAt":"<date ISO>"}`

Source : [backend/controllers/garageController.js · L18](../backend/controllers/garageController.js#L18)

```javascript
const { walletAddress } = garageParams.parse(req.params);
const { transactionHash } = statusUpdate.parse(req.body);
res.json(await syncGarageStatus(walletAddress, transactionHash));
```

#### 5.3.17. Dépôt du justificatif

**POST `/documents`** · GARAGE. uploadProof compare l’empreinte locale à celle de la réponse. Le contrôleur nomme le champ id ; le service React le conserve sous documentId. 200 correspond à la réutilisation admise d’un dépôt identique en attente.

**Exemple de requête.** `POST /api/v1/documents` avec multipart/form-data avec file, vehicleId et description facultative.

**Réponse 201 ou 200.** `{"id":"<uuid-d>","vehicleId":"<id32>","documentHash":"<sha32>","mimeType":"application/pdf","sizeBytes":1024,"createdAt":"<date SQLite>","status":"pending"}`

Source : [backend/controllers/documentController.js · L10](../backend/controllers/documentController.js#L10)

```javascript
const fields = uploadFields.parse(req.body);
const { reused, ...document } = await createDocument(fields.vehicleId, req.user.address, req.file, fields.description);
res.status(reused ? 200 : 201).set('Cache-Control', 'no-store').json(document);
```

#### 5.3.18. Télécharger la pièce

**GET `/documents/:id/download`** · JWT et accès au fichier. VehicleHistoryPage demande un arraybuffer. Le service autorise le déposant ou l’administrateur et ouvre le fichier nommé côté serveur. Le corps de succès est le fichier. Exemple JSON en cas de refus : {"error":"Accès à ce justificatif refusé."}.

**Exemple de requête.** `GET /api/v1/documents/:id/download` avec UUID du document et Bearer.

**Réponse 200.** `[flux binaire]`

Source : [backend/controllers/documentController.js · L17](../backend/controllers/documentController.js#L17)

```javascript
const { handle, filename, mimeType } = await openDownload(id, req.user.address);
try {
  res.set('Cache-Control', 'private, no-store').attachment(filename).type(mimeType);
  await pipeline(handle.createReadStream(), res);
```

#### 5.3.19. Intégrité du fichier serveur

**GET `/documents/:id/verify`** · Public. Le serveur recalcule SHA-256 et le compare à DOCUMENTS. mismatch signifie contenu différent, missing donne 404 pour le fichier disparu. Le passeport compare localement au hash Ethereum et n’appelle pas cette route.

**Exemple de requête.** `GET /api/v1/documents/:id/verify` avec UUID du document dans le chemin.

**Réponse 200.** `{"id":"<uuid-d>","status":"confirmed","valid":true,"integrity":"intact"}`

Source : [backend/controllers/documentController.js · L28](../backend/controllers/documentController.js#L28)

```javascript
const result = await verifyDocument(id);
res.status(result.integrity === 'missing' ? 404 : 200).set('Cache-Control', 'no-store').json(result);
```

#### 5.3.20. Indicateurs SQLite

**GET `/admin/dashboard`** · ADMIN. Exemple d’un catalogue vide. AdminDashboardPage complète ces deux décomptes et les huit événements récents au maximum par les lectures du registre.

**Exemple de requête.** `GET /api/v1/admin/dashboard` avec Bearer administrateur.

**Réponse 200.** `{"registeredGarages":0,"vehicles":0,"recentMaintenance":[]}`

Source : [backend/routes/adminRoutes.js · L35](../backend/routes/adminRoutes.js#L35)

```javascript
registeredGarages: db.prepare('SELECT COUNT(*) FROM GARAGES').pluck().get(),
vehicles: db.prepare("SELECT COUNT(*) FROM VEHICLES WHERE status != 'pending' AND archived_at IS NULL").pluck().get(),
```

#### 5.3.21. Catalogue paginé

**GET `/admin/vehicles`** · ADMIN. VehicleManagementPage recherche par plaque, bytes32 du passeport, ou adresse 20 octets d’un garage intervenant. Pagination par 20 pour le catalogue. La plaque déclenche une vérification de son engagement.

**Exemple de requête.** `GET /api/v1/admin/vehicles?q=230TUN2384&page=1`.

**Réponse 200.** `{"vehicles":[{"public_id":"<uuid-p>","vehicleId":"<id32>","brand":"Renault","model":"Clio","year":2021,"status":"confirmed"}],"page":1,"pages":1,"total":1}`

Source : [backend/routes/adminRoutes.js · L17](../backend/routes/adminRoutes.js#L17)

```javascript
const { q, page } = vehicleListQuery.parse(req.query);
res.json(await listAdminVehicles(q, page));
```

#### 5.3.22. Corriger la fiche

**PATCH `/admin/vehicles/:publicId`** · ADMIN. Le formulaire envoie au moins un champ parmi brand, model, year. La modification est locale. En entrée invalide, le middleware répond en JSON, par exemple {"error":"Données de requête invalides.","fields":["year"]}.

**Exemple de requête.** `PATCH /api/v1/admin/vehicles/:publicId` avec URL avec <uuid-p>, corps {"model":"Clio","year":2020}.

**Réponse 204.** `[corps vide]`

Source : [backend/routes/adminRoutes.js · L23](../backend/routes/adminRoutes.js#L23)

```javascript
updateVehicleMetadata(id, vehiclePatch.parse(req.body));
res.status(204).end();
```

#### 5.3.23. Archiver la fiche

**DELETE `/admin/vehicles/:publicId`** · ADMIN. La recherche publique et le catalogue masquent la ligne. Le programme ne supprime aucun événement. Si la fiche demandée est absente, exemple de réponse 404 : {"error":"Fiche véhicule introuvable."}.

**Exemple de requête.** `DELETE /api/v1/admin/vehicles/:publicId` avec UUID public dans le chemin ; confirmation dans la page.

**Réponse 204.** `[corps vide]`

Source : [backend/routes/adminRoutes.js · L28](../backend/routes/adminRoutes.js#L28)

```javascript
archiveVehicle(z.uuid().parse(req.params.publicId));
res.status(204).end();
```

### 5.4. Authentification et rôles

`issueNonce` génère 32 octets aléatoires et enregistre, pour l’adresse normalisée, le défi et son expiration à cinq minutes. Un nouveau défi remplace l’ancien. Le message contient l’origine, l’adresse, une intention de connexion, l’URI, la version, le chain ID, le nonce et les deux dates ISO. Les sauts de ligne font partie des octets signés.

Source : [backend/services/authService.js · L17](../backend/services/authService.js#L17)

```javascript
function signingMessage(address, nonce, expiresAt) {
  return [
    `${appOrigin} wants you to sign in with your Ethereum account:`,
    address,
    '',
    'Sign in to AutoTrust.',
    '',
    `URI: ${appOrigin}`,
    'Version: 1',
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${new Date((expiresAt - nonceLifetime) * 1000).toISOString()}`,
    `Expiration Time: ${new Date(expiresAt * 1000).toISOString()}`,
  ].join('\n');
```

Le navigateur vérifie le contexte du défi, puis appelle `signer.signMessage(challenge.message)` sur le texte exact. MetaMask signe un message personnel Ethereum (préfixe EIP-191). Cette signature n’inscrit aucune transaction. Le serveur reconstruit le texte avec le nonce stocké, récupère le signataire avec `verifyMessage` et compare les adresses normalisées. Il prépare un JWT HS256 de 900 secondes, puis exige qu’un DELETE conditionnel consomme exactement un défi encore valide avant de rendre le jeton. Deux vérifications concurrentes ne peuvent ainsi recevoir chacune un jeton pour le même défi.

Source : [backend/services/authService.js · L70](../backend/services/authService.js#L70)

```javascript
const consumed = db.prepare(`
  DELETE FROM WALLET_NONCES WHERE wallet_address = ? AND nonce = ? AND expires_at > unixepoch()
`).run(address, challenge.nonce);
if (consumed.changes !== 1) throw new HttpError(401, inactiveNonce);

return { token, tokenType: 'Bearer', expiresIn: tokenLifetime };
```

Le JWT porte l’adresse comme `sub`, l’origine comme `iss` et une expiration. `authenticate` vérifie signature, algorithme, émetteur, expiration et adresse, puis initialise `req.user`. `currentUser` lit `admin()` et `authorizedGarages(address)` au même numéro de bloc. Priorité à ADMIN, ensuite GARAGE si le booléen vaut vrai, sinon USER. Une panne RPC produit une erreur. Le frontend refuse un profil incompatible avec le compte connecté. `ProtectedRoute` guide la navigation ; une requête HTTP directe passe encore par les permissions du backend et une écriture directe par celles du contrat.

À la déconnexion, le navigateur efface le JWT de `sessionStorage`. Les changements de compte et de chaîne invalident aussi la session. L’effacement du navigateur ne révoque pas côté serveur un jeton déjà copié : la durée courte et les contrôles métier à chaque opération limitent cette fenêtre.

<a id="chapitre-6"></a>

## 6. SQLite et le modèle de données

### 6.1. Où vivent les données ?

SQLite est un moteur relationnel embarqué. Le processus Express ouvre un fichier via le module natif `better-sqlite3`. Le chemin par défaut est `backend/database/autotrust.sqlite`, résolu par rapport à `connection.js`. La variable effectivement lue pour le remplacer est `AUTOTRUST_DB_PATH`. Les requêtes synchrones retournent une ligne avec `get`, toutes les lignes avec `all` ou le bilan d’écriture avec `run`. Les valeurs sont liées aux paramètres préparés. La connexion est réutilisée tant qu’elle est ouverte.

Source : [backend/database/connection.js · L15](../backend/database/connection.js#L15)

```javascript
const db = new Database(process.env.AUTOTRUST_DB_PATH || databasePath);
try {
  db.pragma('foreign_keys = ON');
  const mode = db.prepare('PRAGMA journal_mode = WAL').pluck().get();
  if (mode !== 'wal') {
    throw new Error('Impossible d’activer le mode WAL.');
  }
```

À la première ouverture, SQLite crée le fichier si nécessaire. La fonction lit `schema.sql` et applique les créations conditionnelles. Les migrations reconstruisent au besoin les anciennes relations, ajoutent des colonnes, attribuent les UUID publics et créent les index uniques. La vérification des clés étrangères est momentanément suspendue pour la reconstruction, puis réactivée avant de retourner la connexion. Une exception entraîne la fermeture de la connexion. `journal_mode=WAL` conserve provisoirement les pages modifiées dans un journal séparé ; des lecteurs peuvent consulter un instantané pendant qu’un écrivain travaille. Copier uniquement le fichier principal pendant une écriture risquerait d’omettre les dernières pages validées.

MySQL ou PostgreSQL exécutent habituellement un serveur indépendant auquel les clients se connectent. SQLite simplifie le déploiement sur un poste IGL4. En contrepartie, ses écritures concurrentes se sérialisent et les appels synchrones occupent le processus Node pendant la requête. Le découpage des lots du listener et les index réduisent cette charge. Une montée en charge multi-instance demanderait de revoir la coordination du stockage.

### 6.2. Dictionnaire des huit tables applicatives

Les inventaires ci-dessous reprennent `backend/database/schema.sql`. `PK` désigne une clé primaire, `FK` une clé étrangère déclarée, `NN` une valeur obligatoire et `UQ` une unicité. Les symboles V, G, H, T, P et D désignent dans les exemples un vehicleId, une adresse garage, une empreinte de fichier, un hash de transaction, un UUID public et un UUID de document. Ces exemples sont des projections fictives de lignes, pas des valeurs à insérer. `sqlite_sequence` est une table interne créée par SQLite pour l’auto-incrément.

#### 6.2.1. VEHICLES — fiche, réservation et recherche

| Colonne | Type et contraintes | Sens |
|---|---|---|
| vehicle_id | TEXT PK NN, NOCASE, CHECK | 0x et 64 chiffres hexadécimaux, sans caractère nul. Référence du registre. |
| brand, model | TEXT NN chacun | Marque et modèle publics. |
| year | INTEGER | Année, validée par l’API. |
| transaction_hash | TEXT | Transaction de l’inscription confirmée. |
| created_at, archived_at | TEXT | Création par défaut CURRENT_TIMESTAMP et date d’archivage facultative. |
| additional_info | TEXT | Complément descriptif hors chaîne. |
| public_id | TEXT, index UQ | UUID utilisé dans l’URL publique. |
| registration_lookup_hash | TEXT, index UQ | HMAC de recherche en hexadécimal. |
| plate_salt, plate_commitment | TEXT chacun | Enveloppe chiffrée du sel et engagement Ethereum. |
| registry_address | TEXT, NOCASE | Contrat auquel la fiche est rattachée. |
| reservation_id, expires_at | TEXT index UQ, INTEGER | Clé de reprise et échéance Unix en secondes. |
| status | TEXT NN, CHECK | pending, confirmed ou legacy_unmapped, cette dernière valeur par défaut. |

`reserveVehicle` insère la ligne pending. `confirmReservation` vérifie le reçu et renseigne transaction_hash. `findVehicleByPlate` interroge l’index HMAC. `updateVehicleMetadata` et `archiveVehicle` corrigent ou masquent la fiche. Le déclencheur après insertion crée l’identité correspondante dans REGISTRY_VEHICLES. Aucune FK directe ne lie ces deux tables. Exemple : V, P, Renault, Clio, 2021, confirmed, T. L’engagement n’atteste ni la marque ni l’année.

#### 6.2.2. GARAGES — annuaire métier

`wallet_address TEXT PK NN COLLATE NOCASE` identifie le garage. `name TEXT NN`, `status TEXT NN`, `created_at TEXT DEFAULT CURRENT_TIMESTAMP` et `status_block INTEGER` portent sa fiche et le bloc de synchronisation. `createGarage` l’insère après preuve d’autorisation ; `listGarages` remonte les fiches et `syncGarageStatus` actualise leur statut. Le listener met à jour une fiche existante. Un trigger crée l’identité technique associée. Exemple : G, « Garage A », authorized, bloc B. Le nom du garage ne prouve pas son identité juridique.

#### 6.2.3. DOCUMENTS — métadonnées d’une pièce

| Colonne | Type et contraintes | Sens |
|---|---|---|
| id | TEXT PK NN | UUID du dépôt. |
| vehicle_id | TEXT, NOCASE, FK | Référence REGISTRY_VEHICLES.vehicle_id. Nullable en SQL ; obligatoire dans l’API de dépôt. |
| uploader_wallet | TEXT NN, NOCASE | Adresse du déposant, sans FK garage déclarée. |
| original_name, storage_name | TEXT NN chacun | Nom reçu et nom aléatoire sur disque. |
| document_hash | TEXT NN UQ | SHA-256 des octets en format bytes32. |
| maintenance_description | TEXT | Complément fourni hors chaîne. |
| mime_type, size_bytes | TEXT NN, INTEGER NN | Type contrôlé et taille en octets. |
| status, created_at | TEXT NN, TEXT | pending ou confirmed selon le flux applicatif ; date par défaut CURRENT_TIMESTAMP. |

`createDocument` écrit la pièce et ses métadonnées. `verifyDocument` et `openDownload` retrouvent le fichier via son nom privé. Le listener ou le trigger `match_document_after_upload` relie l’enregistrement à la maintenance. Exemple : D, V, G, facture.pdf, nom aléatoire, H, application/pdf, 1024, pending. Le PDF lui-même n’est pas un BLOB dans la base.

#### 6.2.4. REGISTRY_VEHICLES — identité technique du véhicule

Une colonne `vehicle_id TEXT PK NN COLLATE NOCASE`. `makeBatchWriter` crée cette identité sur VehicleRegistered ou MaintenanceAdded ; `createDocument` et le trigger de la fiche la créent aussi si nécessaire. Le but est de rendre possibles les FK des interventions et des fichiers même si l’interface n’a pas encore publié une fiche descriptive. Exemple : V, sans marque ni modèle. La seule présence de V dans cette table ne constitue pas un reçu Ethereum.

#### 6.2.5. REGISTRY_GARAGES — identité technique du garage

`wallet_address TEXT PK NN COLLATE NOCASE`, `status TEXT`, `status_block INTEGER`. Le listener crée l’identité avant d’enregistrer une intervention ou synchronise le statut à la lecture d’un événement du registre. `listGarages` peut ainsi présenter un garage agréé dont la fiche nominale manque. Exemple : G, authorized, B. La table possède des liens FK entrants depuis MAINTENANCE_RECORDS, aucun depuis uploader_wallet.

#### 6.2.6. BLOCKCHAIN_EVENTS — journal local des logs

`transaction_hash TEXT NN COLLATE NOCASE` et `log_index INTEGER NN` forment la PK composite. Les autres colonnes obligatoires sont `chain_id INTEGER`, `contract_address TEXT COLLATE NOCASE`, `block_number INTEGER`, `block_hash TEXT`, `event_name TEXT` et `args_json TEXT`. `getContractEvents` décode les arguments ; `makeBatchWriter` les sérialise en JSON et journalise les événements. Exemple : T, index 0, chaîne 31337, registre R, bloc B, hash de bloc BH, MaintenanceAdded, arguments de la vidange. Chain ID et adresse sont informatifs, hors clé primaire. Fusionner arbitrairement plusieurs réseaux dans ce fichier sortirait de l’hypothèse de l’indexeur.

#### 6.2.7. MAINTENANCE_RECORDS — vue de lecture indexée

| Colonne | Type et contraintes | Sens |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | Identifiant interne SQLite. |
| vehicle_id | TEXT NN, NOCASE, FK | Vers REGISTRY_VEHICLES.vehicle_id. |
| garage_wallet | TEXT NN, NOCASE, FK | Vers REGISTRY_GARAGES.wallet_address. |
| mileage, maintenance_type | INTEGER NN chacun | Kilométrage et ordinal de l’énumération. |
| details_hash | TEXT NN | Empreinte du justificatif reçue dans l’événement. |
| transaction_hash, log_index | TEXT NN NOCASE, INTEGER NN | Couple UQ identifiant un événement. |
| block_timestamp | INTEGER NN | Secondes Unix fournies par le registre. |
| description, document_id | TEXT, TEXT FK | Texte facultatif et référence facultative à DOCUMENTS.id. |

`makeBatchWriter` enregistre la maintenance. `getMaintenance` et `getGarageMaintenance` la lisent selon le véhicule ou le portefeuille. Un relevé peut exister sans pièce locale, par exemple si le contrat est appelé directement. Le code conserve un kilométrage dépassant l’entier SQLite signé en texte hexadécimal grâce au typage dynamique de SQLite. Les API de maintenance le relisent avec BigInt et rendent les grandes valeurs en chaîne pour préserver la précision. Exemple : V, 35000, G, 0, H, T, index 0, D.

#### 6.2.8. WALLET_NONCES — défis de connexion

`wallet_address TEXT PK NN COLLATE NOCASE`, `nonce TEXT NN` et `expires_at INTEGER NN`. `issueNonce` insère ou remplace le défi de l’adresse ; `verifyWallet` vérifie sa validité puis le supprime conditionnellement. Exemple : G, défi symbolique N, échéance E. Une ligne peut concerner un acheteur, l’administrateur ou un garage. Aucun FK ni rôle dans cette table. Elle ne conserve ni JWT ni clé privée.

### 6.3. Relations, index et ordre d’arrivée

```mermaid
erDiagram
  REGISTRY_VEHICLES ||--o{ MAINTENANCE_RECORDS : vehicule
  REGISTRY_GARAGES ||--o{ MAINTENANCE_RECORDS : garage
  REGISTRY_VEHICLES o|--o{ DOCUMENTS : vehicule
  DOCUMENTS o|--o{ MAINTENANCE_RECORDS : justificatif
  VEHICLES
  GARAGES
  BLOCKCHAIN_EVENTS
  WALLET_NONCES
```

Figure 3. Les traits représentent uniquement les clés étrangères déclarées. Les deux identités techniques permettent l’indexation avant la création d’une fiche métier. Les quatre tables isolées dans ce dessin possèdent des correspondances applicatives ou des triggers, sans FK déclarée vers les autres entités.

Le lien entre journal et interventions est logique, par `(transaction_hash, log_index)`. L’identité d’un garage peut précéder sa dénomination. Un document peut être présent avant son événement : le listener compare véhicule, déposant et hash. Si l’événement est déjà indexé, un trigger fait la même association après insertion du document. Une pièce peut techniquement être référencée depuis plusieurs interventions. Les colonnes de liaison document_id et details_hash ne sont pas uniques dans MAINTENANCE_RECORDS.

L’index unique sur `DOCUMENTS.document_hash` est implicite dans `UNIQUE`. Des index explicites accélèrent `DOCUMENTS(vehicle_id)`, les recherches de maintenance par véhicule et par garage, le tri récent et la paire `(vehicle_id, details_hash COLLATE NOCASE)`. Trois index uniques créés dans `connection.js` portent sur public_id, registration_lookup_hash et reservation_id. Une transaction immédiate réserve l’écriture dès le début de l’opération ; clés uniques et vérifications d’état règlent les reprises concurrentes.

### 6.4. Autorité de chaque stockage

Sur Ethereum, l’état et les événements établissent quelle adresse a enregistré quel relevé et quelle empreinte. Sur disque vivent les octets de la facture. En SQLite vivent l’index, la description, le nom déclaré, le lien confidentiel de recherche et les références aux fichiers. Les écritures de ces trois systèmes n’ont pas de transaction atomique commune. Les statuts pending/confirmed et la reprise d’indexation rendent cet écart visible.

La timeline publique est construite à partir des entrées effectivement lues dans `getMaintenanceRecord`. `passportTimeline` associe ensuite les données locales au garage, à l’empreinte, au kilométrage, à l’horodatage et au type. Lorsqu’un log est identifié, la transaction et son index précisent la correspondance. Une ligne ajoutée seulement en SQLite ne crée donc pas une intervention dans le passeport. En revanche, les tableaux de bord qui affichent la copie locale dépendent de son intégrité et de sa fraîcheur.

<a id="chapitre-7"></a>

## 7. Frontend React et parcours par rôle

### 7.1. Point d’entrée et navigation

React décompose l’interface en composants dont l’affichage dépend des données et des états de chargement ou d’erreur. Vite sert l’application en développement et construit les fichiers distribuables. `frontend/src/main.jsx` monte `App` dans `root` sous `StrictMode`. `frontend/src/App.jsx` met `BrowserRouter`, `Suspense` et `AuthProvider` autour des routes. Les écrans secondaires sont chargés à la demande. Les layouts rendent leurs enfants avec `Outlet` ; le layout garage leur transmet les données relatives au portefeuille.

### 7.2. Pages, appels et résultats

Tous les chemins de fichiers mentionnés dans cette section partent de `frontend/src/pages/`. Les API sont relatives à `/api/v1`.

**Accueil — `public/HomePage.jsx`, `/`.** Le visiteur découvre les étapes de vérification, les avantages et les liens vers `/search` et `/login`. La navigation publique donne accès aux parcours de recherche et de connexion. La présentation n’utilise aucune transaction signée.

**Connexion — `public/LoginPage.jsx`, `/login`.** L’utilisateur déclenche `signIn`, lit le défi dans MetaMask et voit soit un message d’erreur, soit une redirection pilotée par le profil. `authService` appelle `/auth/nonce`, `/auth/verify` et `/auth/me`. ADMIN est dirigé vers `/admin`, GARAGE vers `/garage`, USER vers `/search`. Le changement de compte invalide la tentative en cours.

**Recherche — `public/SearchVehiclePage.jsx`, `/search`.** L’acheteur saisit la matricule. `lookupPlate` normalise la saisie et interroge `/vehicles/lookup`. La page distingue saisie invalide, absence de fiche et indisponibilité. Elle ouvre `/vehicle/<public_id>` sur une réponse confirmed. La vérification du contrat pour cette recherche est effectuée par Express. Aucun compte connecté n’est requis.

**Passeport — `public/VehicleHistoryPage.jsx`, `/vehicle/:publicId`.** `/vehicles/public/:publicId` fournit métadonnées, vehicleId et registre. Un ancien lien bytes32 tente de résoudre l’UUID via `/vehicles/:vehicleId`. `getPassportHistory` lit la synthèse et le compteur au même bloc, contrôle leur cohérence puis lit les enregistrements par groupes de douze et revérifie le hash du bloc. `getPassportEvents` recherche les logs par plages ; `getPassportExtras` appelle `/maintenance/:vehicleId`. La page affiche chronologie, kilométrages, garages, empreintes et transactions disponibles. Le visiteur peut comparer un fichier local. Un téléchargement exige l’autorisation de l’API.

**Tableau administrateur — `admin/AdminDashboardPage.jsx`, `/admin`.** L’admin actualise les fiches SQLite et les dernières interventions via `/admin/dashboard`, puis obtient le bloc courant et le nombre d’agréments via `getRegistryHead` et `countAuthorizedGarages`. Ce dernier calcule les autorisations à partir des logs d’octroi et de retrait. Les erreurs des différentes sources sont rendues séparément. Les actions rapides ouvrent le catalogue ou les formulaires.

**Gestion des garages — `admin/GarageManagementPage.jsx`, `/admin/garages` et `/admin/garages/nouveau`.** Lecture de `GET /garages`, puis `isAuthorizedGarage` pour les lignes. Les fenêtres d’action recueillent nom et adresse ou demandent une confirmation. `authorizeGarage` et `revokeGarage` attendent le reçu. `garageSync.js` appelle ensuite `POST /garages` ou `PATCH /garages/:adresse/status` et permet de reprendre une synchronisation HTTP.

**Inscription — `admin/VehicleRegistrationPage.jsx`, `/admin/vehicles/new`.** L’admin saisit la plaque et les métadonnées. `submitVehicle` réserve les références par HTTP, récupère une éventuelle transaction existante, signe `registerVehicle` si nécessaire et confirme la réservation. L’interface affiche les références de la fiche et distingue reprise HTTP et nouvelle transaction. Le service garde le brouillon de la session, qui peut contenir la matricule en clair.

**Catalogue — `admin/VehicleManagementPage.jsx`, `/admin/vehicles`.** `GET /admin/vehicles` présente liste et pagination. Le champ q accepte plaque, identifiant technique ou adresse d’un garage intervenant. Les boutons de ligne appellent PATCH pour marque, modèle ou année et DELETE pour archiver la fiche. Ces actions changent des métadonnées locales. L’alias `/admin/vehicules` redirige vers ce catalogue.

**Tableau garage — `garage/GarageDashboardPage.jsx`, `/garage`.** `GarageLayout` relit `isAuthorizedGarage` et `getGarageHistory` appelle `GET /maintenance?garageWallet=…`. La page affiche avertissements, compteurs dérivés des lignes privées, dernier kilométrage déclaré, interventions récentes et liens. L’action principale ouvre `/garage/maintenance/new`. Un garage nouvellement autorisé peut légitimement avoir un historique vide.

**Ajout d’une maintenance — `garage/AddMaintenancePage.jsx`.** La page résout une matricule puis vérifie le passeport technique retourné, contrôle l’agrément, le dernier kilométrage et la description, lit le justificatif et l’envoie en FormData à `/documents`. `submitMaintenance` fait signer le tuple par MetaMask. Après vérification du reçu, l’écran consulte les interventions du garage pour l’indexation. Le fichier, la transaction et l’index ont chacun un état propre.

**Détail garage — `garage/GarageMaintenancePages.jsx`, `/garage/vehicules/:reference`.** `GarageVehiclePage` filtre les lignes déjà autorisées pour le garage courant par UUID ou vehicleId. `VehicleFile` appelle `/vehicles/:vehicleId`. Une ancre de transaction et de log sélectionne l’intervention ; la page affiche description si disponible, date, kilométrage et transaction, avec un lien vers le passeport public.

**Refus et page inconnue — `public/AccessDeniedPage.jsx` et `public/NotFoundPage.jsx`.** La première offre un retour à l’authentification après refus de rôle. La seconde assure la route générique `*` avec navigation de retour. Ces pages ne modifient ni la base ni le registre.

### 7.3. Composants et services transverses

`frontend/src/context/AuthContext.jsx` porte le profil issu de l’API, l’attente et les erreurs. `components/layout/ProtectedRoute.jsx` redirige l’utilisateur absent vers la connexion et le mauvais rôle vers `/access-denied`. `pages/public/PublicNavigation.jsx` rassemble en-tête et pied de page publics. `layouts/AdminLayout.jsx` contient la barre latérale de l’administration ; `layouts/GarageLayout.jsx` rafraîchit l’agrément et l’historique du portefeuille. Ces éléments de navigation sont intégrés aux layouts.

`frontend/src/services/api.js` fixe l’URL depuis VITE_API_BASE_URL, le délai à 15 secondes, vérifie l’origine de destination et ajoute le JWT aux requêtes autorisées. `walletService.js` sélectionne MetaMask, demande le compte et le bon réseau. `contractService.js` gère l’ABI, les deux types de providers, les reçus et les événements. `authService.js` signe le défi exact, conserve le jeton en session et écoute les changements du portefeuille. Le diagnostic `components/ui/ConnectionStatus.jsx` vérifie séparément `/health`, le RPC et l’existence du contrat. Ce composant existe, mais aucun import par une page ou un layout routé n’a été trouvé. Un bytecode présent ne garantit pas à lui seul la bonne version du registre.

### 7.4. Ce que MetaMask signe et ce que le reçu prouve

Source : [frontend/src/services/walletService.js · L141](../frontend/src/services/walletService.js#L141)

```javascript
const wallet = requireWallet()
const address = await getWalletAddress(wallet)
if (!address) throw new Error('Aucun compte MetaMask connecté.')
const provider = new BrowserProvider(wallet, HARDHAT_CHAIN_ID, { cacheTimeout: -1 })
try {
  const signer = await provider.getSigner(address)
  if (!sameWalletAddress(await signer.getAddress(), await getWalletAddress(wallet))) {
    throw new Error('Le compte MetaMask a changé. Recommencez la connexion.')
  }
  return { address, provider, signer }
```

`window.ethereum` ou la découverte d’un fournisseur injecté permet de communiquer avec l’extension. `eth_accounts` donne les comptes exposés et `eth_requestAccounts` demande l’accès si nécessaire. `ensureHardhatNetwork` vérifie le chain ID 31337, demande le changement, puis l’ajout du réseau si MetaMask ne le connaît pas. `BrowserProvider` adapte cette interface à ethers v6. `getSigner(address)` cible le compte autorisé et `getAddress()` permet de vérifier que le compte n’a pas changé.

Le code appelle une méthode sur un `Contract` connecté au signer. ethers encode les paramètres et utilise le mécanisme d’envoi du signer (`sendTransaction` dans le modèle ethers). L’application ne construit aucune clé privée. Le service compare un hash de bloc entre le RPC de lecture et MetaMask, verrouille la soumission par compte et fournit le nonce `pending` du RPC. `wait(1)` attend une confirmation. Un nonce de transaction est un compteur de compte ; le défi aléatoire de connexion n’a aucun effet sur ce compteur.

Pour une maintenance, `recoverMaintenance` relit le reçu du hash soumis. Il contrôle le bloc canonique, le garage, le contrat, le statut et l’événement assorti au véhicule, au kilométrage, au type et à l’empreinte. Pour un hash de remplacement, il vérifie aussi données d’appel et nonce. Un reçu d’échec produit `failed` ; un reçu absent, ambigu ou en attente possède son propre état. La présence d’une ancienne ligne SQLite ne valide pas la tentative affichée. Le scénario de la figure 2 illustre ces frontières.

<a id="chapitre-8"></a>

## 8. Hachage, engagements et preuves documentaires

### 8.1. Que mesure une empreinte ?

Une fonction de hachage cryptographique transforme une suite d’octets de longueur variable en une empreinte de taille fixe. Deux lectures des mêmes octets donnent le même résultat. Retrouver une entrée à partir de sa seule empreinte est réputé impraticable pour des données suffisamment imprévisibles. Trouver deux entrées distinctes ayant la même empreinte est également conçu pour être irréalisable en pratique. Comme le nombre de sorties est fini, l’unicité mathématique absolue serait une affirmation excessive.

Pour `facture.pdf`, le calcul couvre le contenu binaire. Renommer le même fichier conserve son empreinte. Réexporter le PDF avec un octet de métadonnée différent change normalement le SHA-256, même si la page reste visuellement identique. Un chiffrement utilise une clé et permet de retrouver le contenu par déchiffrement. Une empreinte, elle, permet de tester une copie candidate. Un fichier perdu ne se reconstruit pas à partir de son hash.

### 8.2. SHA-256 du justificatif, du dépôt à la comparaison

Source : [backend/utils/fileHash.js · L3](../backend/utils/fileHash.js#L3)

```javascript
export async function fileHash(source) {
  const digest = createHash('sha256');
  if (Buffer.isBuffer(source)) {
    digest.update(source);
  } else {
    for await (const chunk of source) digest.update(chunk);
  }
  return `0x${digest.digest('hex')}`;
}
```

Multer place les octets du fichier accepté dans `req.file.buffer`. `createDocument` transmet ce buffer à `fileHash`. Le hash natif reçoit soit le buffer entier, soit les blocs d’un flux de relecture. `digest('hex')` produit 64 caractères hexadécimaux, puisque chaque octet s’écrit sur deux caractères. Le préfixe 0x rend l’empreinte directement représentable comme `bytes32` pour ethers. Le SHA-256 est stocké en SQLite et retourné au navigateur sous `documentHash`.

Le frontend calcule **également** SHA-256. Lors du dépôt, `frontend/src/services/maintenanceSubmission.js` lit `file.arrayBuffer()`, exécute `sha256(data)` et compare son calcul à la réponse du backend. React place ensuite cette valeur dans `detailsHash` de `addMaintenance`. Le contrat enregistre l’empreinte fournie et exige qu’elle soit non nulle. Il ne lit pas le PDF et ne recalcule pas son contenu.

Source : [frontend/src/pages/public/VehicleHistoryPage.jsx · L39](../frontend/src/pages/public/VehicleHistoryPage.jsx#L39)

```javascript
const hash = sha256(new Uint8Array(bytes))
if (hash !== record.hash) {
  setResult({ hash, message: 'Empreinte différente de celle inscrite sur Ethereum.' })
  return
}
```

Dans le passeport, les octets proviennent soit du fichier choisi localement, soit d’un téléchargement autorisé. Le navigateur les hache et compare à `record.hash` extrait de l’intervention Ethereum. La route serveur `/documents/:id/verify` effectue une autre vérification utile pour l’exploitation : fichier stocké contre empreinte SQLite. Une base modifiée et un fichier remplacé ensemble pourraient s’accorder lors de ce second contrôle ; la comparaison à la chaîne apporte l’ancrage indépendant. Aucune des deux comparaisons ne vérifie à elle seule la sincérité de la facture.

### 8.3. Keccak-256 et bytes32

Ethereum emploie Keccak-256, de la famille des fonctions « éponge ». Le bourrage de Keccak Ethereum diffère de SHA3-256 standardisé. Les deux résultats ne sont donc pas substituables. Le service `plateCrypto.js` appelle explicitement `keccak256` sur un encodage ABI. D’autres usages Ethereum interviennent à travers ethers, notamment le sélecteur des méthodes, les sujets d’événements et l’identifiant de transaction. Dans les tests, `ethers.id(texte)` peut fournir des identifiants déterministes pour un scénario. Le service applicatif de réservation utilise `hexlify(randomBytes(32))` pour le nouveau vehicleId.

`bytes32` désigne un contenant de 32 octets. Les trois champs Solidity vehicleId, plateCommitment et detailsHash ont cette représentation mais des origines différentes. Remplacer l’empreinte du PDF par le hash de sa transaction fournirait une valeur de la bonne taille et casserait la vérification documentaire.

### 8.4. De 230TUN2384 à un identifiant recherchable

Source : [backend/services/plateCrypto.js · L11](../backend/services/plateCrypto.js#L11)

```javascript
export const generatePlateSalt = () => hexlify(randomBytes(32));
export const plateCommitment = (plate, salt) => keccak256(AbiCoder.defaultAbiCoder().encode(['string', 'bytes32'], [plate, salt]));
export const lookupHash = plate => createHmac('sha256', key('PLATE_LOOKUP_SECRET')).update(plate, 'utf8').digest('hex');
```

Soit P la saisie après `normalizeRegistrationNumber` de `shared/registrationNumber.mjs`. Le code accepte lettres et chiffres ASCII et séparateurs autorisés, enlève les espaces et tirets et passe en majuscules. La longueur normalisée admise est de 2 à 16 caractères. Ainsi « 230-tun 2384 » et « 230TUN2384 » produisent P = « 230TUN2384 ». Cette validation générique n’atteste pas l’attribution officielle d’une matricule tunisienne.

| Valeur | Calcul et emplacement | Conservation et usage |
|---|---|---|
| Index privé de recherche | Backend : `HMAC-SHA256(K_lookup, UTF8(P))`, encodé en hex sans préfixe. | `VEHICLES.registration_lookup_hash`, index unique. Déterministe pour répondre aux recherches exactes. |
| Sel S | Backend : 32 octets cryptographiquement aléatoires par véhicule. | Conservé sous forme chiffrée et authentifiée dans `VEHICLES.plate_salt`. |
| Engagement C | Backend : `Keccak256(ABI.encode(["string","bytes32"],[P,S]))`. | `plate_commitment` en SQLite et `plateCommitment` dans le contrat et son événement. |
| Identifiants de référence | Backend : `hexlify(randomBytes(32))` pour V et `randomUUID()` pour l’UUID public. | V adresse le véhicule dans le mapping. L’UUID identifie sa page publique. |

`encryptSalt` génère un IV aléatoire de 12 octets et chiffre les 32 octets de S avec AES-256-GCM. Le champ stocké est le Base64 de `IV || tag || ciphertext`. Les données d’authentification associées lient la ligne à la sérialisation JSON de `[public_id, vehicle_id, registration_lookup_hash, plate_commitment, registry_address]`. `PLATE_SALT_ENCRYPTION_KEY` et `PLATE_LOOKUP_SECRET` sont des clés distinctes de 32 octets fournies au backend. La recherche vérifie l’enveloppe, recalcule C à partir de la plaque saisie et compare avec le contrat.

Une plaque a un domaine de recherche réduit. Un hash simple ou un hash accompagné d’un sel public permettrait encore de tester des hypothèses. Un sel différent dissocie les engagements publics ; sa conservation chiffrée limite les essais hors ligne depuis les seules données publiées. Le HMAC fournit au serveur la détermination nécessaire à la recherche avec une clé gardée hors de SQLite. La route publique reste un canal de consultation pour quiconque propose une plaque : limitation de débit, gestion des journaux HTTP et politique d’accès influencent la confidentialité réelle. La plaque passe en clair applicatif dans l’URL de recherche et dans le brouillon de session de l’administrateur. Les garanties portent sur les valeurs inscrites au contrat et dans les colonnes dédiées.

### 8.5. Hash d’une transaction

Le hash d’une transaction Ethereum identifie ses données signées et encodées. Sa représentation usuelle est `0x` suivi de 64 caractères hexadécimaux. Avec le bon RPC et le bon historique, il permet de rechercher la transaction, le reçu, le statut, le bloc et les logs. Une transaction en attente peut déjà avoir un hash, une transaction en échec aussi. Pour attribuer une intervention, AutoTrust lit le statut et cherche le log attendu à l’adresse du registre. Une accélération par remplacement peut changer le hash et garder le même nonce.

<a id="chapitre-9"></a>

## 9. Adresse, clé publique, clé privée et hash

### 9.1. Comment identifier un compte ?

Une adresse Ethereum est une valeur de 20 octets, soit 40 caractères hexadécimaux après 0x. Exemple **fictif demandé**, sans lien avec le déploiement : `0x1234567890abcdef1234567890abcdef12345678`. Elle peut recevoir de l’ETH ou identifier l’appelant d’une transaction. Pour un compte externe, la clé publique est un point de la courbe secp256k1, dérivé de la clé privée. L’adresse prend les 20 derniers octets du Keccak-256 des coordonnées de cette clé publique non compressée, sans l’octet de préfixe. La casse de contrôle EIP-55 aide à détecter des erreurs de transcription. Les adresses de contrats ont aussi 20 octets, avec un autre processus de dérivation.

### 9.2. Qui possède la capacité de signer ?

Une clé privée de compte Ethereum est un entier secret valide dans l’intervalle de secp256k1, couramment sérialisé sur 32 octets. Exemple **volontairement masqué et inutilisable** : `0xABCDEF...EXEMPLE_FICTIF`. MetaMask utilise cette clé pour produire une signature ECDSA. La signature et le message permettent d’en vérifier l’origine et de récupérer l’adresse signataire. Le navigateur reçoit l’adresse, la signature ou une réponse de transaction. Le backend ne conserve aucune clé privée Ethereum. Il possède toutefois ses propres secrets applicatifs, notamment les clés JWT et matricule.

| Critère | Adresse publique | Clé privée |
|---|---|---|
| Confidentialité | Publique, mais corrélable aux activités. | Secrète. |
| Fonction | Identifier un compte ou une cible de transaction. | Prouver le contrôle du compte par signature. |
| Communication | Peut être donnée à l’administrateur pour agréer le garage. | Doit rester sous le contrôle du détenteur. |
| Utilisation AutoTrust | Comparaison avec admin(), mapping des garages, auteur du relevé. | Signature du défi de connexion ou de la maintenance via MetaMask. |
| Risque d’exposition | Profilage des activités du garage. | Un tiers peut signer avec tous les droits du compte. |

### 9.3. Lire correctement les chaînes 0x

| Élément | Taille | Signification dans le projet |
|---|---|---|
| Adresse Ethereum | 20 octets | Garage, administrateur, contrat. |
| Clé privée Ethereum | Représentation usuelle de 32 octets | Signer dans le portefeuille. |
| SHA-256 | 32 octets | Vérifier le contenu d’une facture. |
| HMAC-SHA256 | 32 octets | Retrouver la ligne associée à une plaque. |
| Keccak-256 | 32 octets | Engagement de plaque après encodage ABI. |
| Hash de transaction | 32 octets | Retrouver reçu, bloc et logs. |
| bytes32 | 32 octets | Type Solidity, par exemple l’identifiant véhicule aléatoire. |

`0x` indique la base hexadécimale. À titre de notation fictive, `0x` suivi de 40 chiffres `1` a la taille d’une adresse ; suivi de 64 chiffres `2`, il a la taille d’un bytes32. Cette seconde longueur convient aussi à un hash, une clé sérialisée et un identifiant aléatoire. Seul le contexte du champ établit la signification. Un UUID public du passeport utilise encore un autre format, avec tirets.

<a id="chapitre-10"></a>

## 10. Garanties, risques et corrections possibles

| Situation | Garantie ou comportement actuel | Limite et piste d’évolution |
|---|---|---|
| Garage saisissant un kilométrage inexact | Auteur rattaché à l’adresse et baisse refusée. | Un relevé initial ou croissant peut être faux. Croiser avec un contrôle technique ou un relevé matériel signé. |
| Garage hors du réseau | Seules les adresses agréées peuvent alimenter le registre. | Des entretiens manquent. Qualifier la couverture et intégrer davantage de partenaires. |
| Pièce hors chaîne perdue | Le hash engagé et l’intervention restent consultables. | Le contenu ne peut pas être reconstruit par hachage. Sauvegarder fichiers, base et clés de manière cohérente. |
| Clé privée compromise | La signature identifie quel compte a agi. | Un voleur peut utiliser les mêmes droits. Révocation pour un garage ; aucune rotation native de l’admin immutable. Étudier gouvernance et récupération. |
| RPC indisponible | Le backend signale l’échec, le listener reprend depuis son curseur et le passeport indique l’indisponibilité. | Une réponse HTTP de santé seule ne valide pas Ethereum. Prévoir supervision et providers fiables. |
| SQLite altérée | Comparaison des engagements et construction de la timeline depuis la chaîne. | Marque, modèle et année restent éditables et certains écrans utilisent les index locaux. Séparer droits, sauvegardes et audit des corrections. |
| Erreur dans une intervention minée | Absence de méthode de suppression et conservation de l’auteur. | Pas de mécanisme natif de rectification formelle. Prévoir une nouvelle écriture qui référence l’ancienne avec motif et signature. |
| Publication sur une chaîne ouverte | Consultation indépendante du programme et des empreintes. | Adresses, dates, régularité et kilométrages peuvent être corrélés. Réduire les données exposées et évaluer les conséquences pour la vie privée. |
| Défi rejoué, rôle ou JWT falsifié | Expiration, défi consommé, vérification HS256, autorisation en chaîne. | Un JWT copié reste exploitable jusqu’à expiration, sous réserve des permissions métier. Le stockage web reste sensible aux scripts de l’origine. |
| Fichier trompeur | Un seul fichier PDF/JPEG/PNG, limite de 5 Mio, signatures de format, nom aléatoire, accès au téléchargement contrôlé. | Les marqueurs de structure ne constituent ni un antivirus, ni une vérification comptable de la facture. |

Le backend consulte Ethereum en lecture avec `JsonRpcProvider`, limite le délai RPC à cinq secondes et contrôle l’ID du réseau et le bytecode. Le portefeuille du garage reste l’auteur de la transaction. Un jeton authentifie une session HTTP et n’autorise aucun serveur à signer à la place de son détenteur. Contrôler l’agrément protège la fonction métier ; on ne déduit pas l’identité civile d’un simple contrôle cryptographique.

<a id="chapitre-11"></a>

## 11. Étude de cas — une Renault Clio sur trois visites

### 11.1. Enregistrement et publication

Scénario pédagogique imposé, distinct du jeu d’essai automatisé. L’administrateur choisit la Clio de 2021, matricule 230TUN2384. La réservation HTTP calcule le HMAC, crée V et P, protège le sel et retourne V et l’engagement C. L’admin signe `registerVehicle(V,C)`, attend le reçu, puis envoie sa référence à Express. La vérification de VehicleRegistered permet d’afficher la fiche. En parallèle métier, l’admin autorise Garage A avec `authorizeGarage(G)` puis synchronise la fiche nominale après confirmation. Les deux inscriptions peuvent être préparées indépendamment avant la première intervention.

### 11.2. Visites et justificatifs

| Visite fictive | Données signées par G | Conséquence observable |
|---|---|---|
| 1 • Vidange | V, 35 000, type 0, H1 | Premier relevé accepté. lastMileage = 35 000, recordCount = 1. |
| 2 • Révision | V, 48 000, type 1, H2 | Nouveau document et nouvelle intervention. recordCount = 2. |
| 3 • Réparation des freins | V, 62 000, type 2, H3 | recordCount = 3. L’index peut être brièvement en retard. |
| Tentative suivante | V, 55 000, type valide, H4 | Le formulaire signale une baisse. Une tentative directe au contrat échoue également. |

À chaque visite, React contrôle l’autorisation et l’existence du véhicule. Le garage dépose sa facture ; React calcule son hash local et Express vérifie les octets et calcule son propre SHA-256. Le portefeuille signe l’appel qui contient la valeur commune. Le registre inscrit l’auteur réel et la date du bloc. Le listener lit MaintenanceAdded, écrit le journal et l’intervention en transaction SQLite puis confirme la pièce compatible. Les symboles H1 à H4 représentent les empreintes de fichiers distincts, sans inventer de reçus.

L’acheteur entre la plaque. Express recalcule le HMAC et l’engagement, vérifie C dans le contrat et rend l’UUID P. Le navigateur ouvre le passeport et lit les trois entrées. Si l’acheteur possède la troisième facture, il peut en hacher une copie et comparer à H3 sans compte MetaMask. Le quatrième kilométrage ne figure dans aucun historique on-chain. Si un fichier avait déjà été déposé avant un échec de transaction, sa présence hors chaîne ne constituerait pas une quatrième visite.

```mermaid
sequenceDiagram
  actor A as Admin
  participant B as API / SQLite
  participant E as Registre
  actor G as Garage A
  actor U as Acheteur
  A->>B: Réserver la plaque, Clio 2021
  B-->>A: V et engagement C
  A->>E: registerVehicle(V,C)
  A->>B: Confirmer le reçu
  A->>E: authorizeGarage(G)
  A->>B: Rattacher le nom au reçu
  loop 35 000 puis 48 000 puis 62 000 km
    G->>B: Déposer la facture
    B-->>G: Empreinte Hi
    G->>E: Signer le relevé et Hi
    B->>E: Relire MaintenanceAdded
    B->>B: Indexer la visite et le document
  end
  G->>E: Essai direct à 55 000 km
  E-->>G: Revert, dernier relevé 62 000
  U->>B: Chercher 230TUN2384
  B->>E: Contrôler C
  B-->>U: UUID public P
  U->>E: Lire les trois interventions
```

Figure 4. La flèche de tentative directe illustre le contrôle d’autorité du contrat. Dans le formulaire normal, la validation frontale peut arrêter la saisie avant l’envoi.

<a id="chapitre-12"></a>

## 12. Installation, démarrage et vérification

### 12.1. Préparer les trois paquets

Les commandes ci-dessous sont à lancer depuis la racine dans PowerShell. Les trois `package-lock.json` permettent une installation reproductible avec `npm ci`. Le projet a été testé ici avec Node 26.13.1. Vérifier la compatibilité des versions installées avec Hardhat 3, Vite 8 et le module natif better-sqlite3. Le README initial décrit une autre génération du projet.

```powershell
npm.cmd --prefix blockchain ci
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
Push-Location blockchain
npx.cmd hardhat compile
npx.cmd hardhat test
Pop-Location
```

`npm init` initialise un nouveau manifeste. `git init` crée un dépôt Git. Ces commandes servent à l’amorçage d’un projet vierge. Les manifestes et le dépôt existent ici. `npm install` installe ou ajoute des dépendances et peut actualiser le verrou. `npm ci` installe les versions verrouillées. `npx hardhat compile` produit bytecode et ABI ; `npx hardhat test` exécute les suites sur un réseau de test.

### 12.2. Nœud et déploiement

Dans un premier terminal, depuis `blockchain`, `npx.cmd hardhat node` démarre le RPC sur `127.0.0.1:8545`. Si le réseau de démonstration fonctionne déjà, utiliser cette instance. Un nœud Hardhat éphémère nouvellement démarré peut avoir le même chain ID avec un autre historique. Les journaux Ignition ne restaurent aucune donnée blockchain.

**Premier déploiement sur une instance neuve uniquement.** Dans un autre terminal situé dans `blockchain`, utiliser un identifiant de déploiement propre à cette instance. Exemple de commande d’installation :

```powershell
npx.cmd hardhat ignition deploy ignition/modules/VehicleRegistry.ts --network localhost --deployment-id demo-igl4
```

Ignition exécute le module, attend le reçu de création et consigne l’adresse sous `ignition/deployments/<deployment-id>/deployed_addresses.json`. Si le registre est déjà présent, reprendre ses références et vérifier le réseau. Un redéploiement change l’identité du registre et ne récupère pas les véhicules précédents. Après une évolution effective du contrat, aligner l’ABI utilisée par le frontend sur l’artifact compilé. Le service backend lit son artifact à l’exécution. Les deux tableaux ABI du dépôt ont été comparés et sont identiques.

### 12.3. Configuration effective

| Emplacement | Paramètres utiles et valeur attendue |
|---|---|
| `backend/.env` | PORT=4000 par défaut, RPC_URL=http://127.0.0.1:8545, CONTRACT_ADDRESS=adresse vérifiée, START_BLOCK=bloc initial du suivi, LEGACY_CONTRACT_ADDRESS pour les anciennes fiches. |
| Secrets exclusivement backend | JWT_SECRET d’au moins 32 octets ; PLATE_LOOKUP_SECRET et PLATE_SALT_ENCRYPTION_KEY, deux clés distinctes de 32 octets chacune en hexadécimal. Garder les valeurs existantes pour conserver la recherche et le déchiffrement. |
| `frontend/.env` | VITE_API_BASE_URL=http://localhost:4000/api/v1, VITE_RPC_URL=http://127.0.0.1:8545, VITE_CONTRACT_ADDRESS et, si utile, VITE_LEGACY_CONTRACT_ADDRESS. Les variables VITE sont exposées au navigateur. |
| Valeurs fixées dans les sources | Chain ID 31337, origine autorisée http://localhost:5173, limite 5 Mio dans Multer et dossier backend/uploads. La surcharge de base lue est AUTOTRUST_DB_PATH. |

Aucun `.env.example` des trois composants n’a été retrouvé dans la copie examinée. Pour une installation vierge, créer les fichiers locaux avec les paramètres de ce tableau et des secrets générés localement, puis conserver une sauvegarde sécurisée des clés de matricule. Pour la configuration existante, seule la concordance des valeurs publiques est à vérifier. Un nom comme `DATABASE_PATH`, `CHAIN_ID` ou `VITE_CHAIN_ID` présent dans un fichier local n’a d’effet que s’il est effectivement lu par le module correspondant.

### 12.4. API, interface et contrôles de lecture

```powershell
# Terminal serveur, depuis la racine
node backend/database/initDatabase.js
npm.cmd --prefix backend run dev
```

```powershell
# Terminal navigateur, depuis la racine
npm.cmd --prefix frontend run dev
```

`npm run dev` déclenche Nodemon pour Express et Vite dans le frontend. `npm run start` existe dans le backend et lance `node server.js` sans surveillance. L’ouverture de la base initialise déjà le schéma à la demande. Le port 5173 sert les pages, 4000 fournit les données et les fichiers, 8545 exécute les lectures et transactions Ethereum. Pour le parcours complet, laisser fonctionner les trois services. Configurer Hardhat Local dans MetaMask sur 31337 avec le même RPC. Le portefeuille n’est nécessaire que pour les parcours de signature.

```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
Invoke-RestMethod http://localhost:4000/api/v1/blockchain/status
$rpc = 'http://127.0.0.1:8545'
function Lire-Rpc($methode, [array]$arguments) {
  $requete = @{jsonrpc='2.0'; id=1; method=$methode; params=$arguments}
  (Invoke-RestMethod -Uri $rpc -Method Post -ContentType 'application/json' -Body ($requete | ConvertTo-Json -Depth 6 -Compress))
}
Lire-Rpc 'eth_chainId' @()
$registre = Read-Host 'Adresse publique du registre configure'
Lire-Rpc 'eth_getCode' @($registre, 'latest')
```

Le chain ID attendu est `0x7a69`. Le code déployé doit être différent de `0x`. Pour aller au-delà de la présence de code, depuis `backend` lancer `node` puis saisir les instructions suivantes, une ligne après l’autre. Le contrôle de version utilise un passeport réellement inscrit sur le registre à tester. Il évite d’imprimer des secrets ou d’envoyer une transaction.

```javascript
const service = await import('./services/contractService.js')
await service.checkConnection()
await service.getAdmin()
await service.getVehicleInfo('REMPLACER_PAR_UN_VEHICLE_ID_BYTES32_EXISTANT')
```

Pour un passeport de la version actuelle, le retour décodé contient `plateCommitment`. Une erreur pour un véhicule inconnu ne suffit pas à identifier une version du contrat. En cas de doute sur une adresse, corroborer ABI, paramètres du constructeur, reçu de déploiement et historique du nœud. Pour rejouer les tests applicatifs depuis la racine, utiliser `npm.cmd --prefix backend test` puis `npm.cmd --prefix frontend test`. Ce dernier nécessite un Chrome compatible avec Playwright et son fournisseur de test n’ouvre pas une vraie extension MetaMask.

<a id="chapitre-13"></a>

## 13. Préparation à la soutenance

### 13.1. Généralités

**Q01. Quel problème résout AutoTrust ?**

Lors d’une vente, l’acheteur connaît rarement tous les ateliers visités. AutoTrust lui donne un historique de déclarations signées et une méthode de comparaison des factures. Pour la Clio, il peut retrouver la visite à 48 000 km ; un entretien réalisé hors réseau peut manquer.

**Q02. Pourquoi ce sujet convient-il au contexte tunisien ?**

La matricule est un point d’entrée concret qu’un acheteur peut saisir devant le véhicule. La normalisation permet plusieurs écritures de 230TUN2384. Cette commodité ne constitue ni un accès au registre national des immatriculations ni une étude statistique de la fraude.

**Q03. Qui peut faire quoi ?**

L’administrateur inscrit un véhicule et agrée les garages. Le garage enregistre l’intervention sous sa propre adresse. Le public consulte le passeport. La mise en vente ne confère aucun rôle propriétaire dans ce contrat, même si le cadrage l’envisageait.

**Q04. Quel avantage défendriez-vous face à une base centrale ?**

Un tiers disposant du contrat et d’un accès au réseau peut relire le relevé et vérifier sa règle de monotonie sans demander une attestation au vendeur. Une base SQL reste adaptée au nom et à l’année. La démonstration locale dépend néanmoins de l’exploitant du nœud.

### 13.2. Blockchain

**Q05. Qu’est-ce qu’une blockchain dans cette démonstration ?**

C’est une succession de blocs qui ordonne les transactions et permet d’en recalculer l’état. Deux maintenances du même véhicule sont exécutées dans un ordre déterminé. Hardhat simule ce mécanisme sans reproduire la décentralisation d’un réseau public.

**Q06. Pourquoi Ethereum et Solidity ?**

L’EVM permet aux participants d’exécuter le même programme. Solidity exprime les droits, les conditions de kilométrage et l’état typé du véhicule. Une application React ou un autre client subit les mêmes règles, à condition de viser le même déploiement.

**Q07. Qu’est-ce qu’un contrat intelligent ?**

C’est du code déployé à une adresse, doté d’un état persistant. VehicleRegistry ajoute un élément au tableau d’entretiens après validation de l’appel. Il ne peut pas, par lui-même, lire le disque du backend ou observer le compteur du véhicule.

**Q08. À quoi servent Hardhat et Ignition ?**

Hardhat compile et exécute des réseaux de test. Ignition décrit l’instance à créer et conserve le résultat de déploiement. Le module permet notamment de reprendre certains agréments ; un journal de déploiement ne contient pas une sauvegarde du réseau.

**Q09. Qu’est-ce que l’ABI ?**

Elle définit la représentation des méthodes, arguments, retours et événements. ethers s’en sert pour appeler registerVehicle avec deux bytes32. Une ABI correspondant à un ancien contrat peut mal décoder la réponse, même si du bytecode existe à l’adresse.

**Q10. Pourquoi émettre un événement ?**

Le log indique qu’un fait métier a eu lieu dans une transaction. MaintenanceAdded permet de trouver le relevé par véhicule et par garage, puis d’indexer la transaction. Sa lecture peut précéder l’indexation SQL ; la date et le hash proviennent du réseau.

**Q11. Comment empêcher un garage ordinaire d’écrire ?**

Le modificateur vérifie authorizedGarages[msg.sender] dans le contrat au moment de l’appel. Falsifier un rôle dans l’interface laisserait cette condition intacte. Une adresse révoquée échoue aussi, même avec une session web encore ouverte.

**Q12. Pourquoi accepter un kilométrage égal ?**

Deux opérations physiques peuvent avoir lieu sans déplacement entre elles, par exemple vidange et freins dans la même visite. Le contrat accepte l’égalité et refuse la baisse. Il exige séparément un kilométrage positif et ne borne pas la hausse.

**Q13. Que représente le gas ?**

Le gas mesure les ressources d’exécution, notamment les écritures en stockage. Ajouter un relevé implique une transaction payée par le signataire sur un réseau public. Le coût pédagogique en ETH de test ne prédit pas le coût d’un réseau réel.

**Q14. Pourquoi un hash de transaction ne suffit-il pas ?**

Il peut déjà exister avant le minage ou désigner un appel en échec. AutoTrust vérifie le reçu, le contrat et les arguments de MaintenanceAdded. Un index SQL, même présent, ne remplace pas l’identification de cette tentative précise.

### 13.3. Frontend

**Q15. Pourquoi React et Vite ?**

Les composants React permettent de faire évoluer l’affichage de dépôt à attente puis confirmation sans recharger la page. Vite sert les modules et construit l’application. Aucun des deux ne décide de l’autorisation métier d’un garage.

**Q16. Quel rôle joue React Router ?**

Il associe une URL à une page et imbrique les espaces privés dans leurs layouts. /vehicle/:publicId ouvre le rapport public, /garage ouvre un espace protégé. Une redirection client améliore l’ergonomie mais ne protège pas une API appelée directement.

**Q17. Comment React communique-t-il avec Ethereum ?**

Un JsonRpcProvider permet les lectures. Pour écrire, React utilise un Contract connecté au signer d’un BrowserProvider. Le garage signe addMaintenance dans MetaMask. Une panne du RPC peut interrompre même une lecture publique.

**Q18. Comment fonctionne une connexion ?**

Le navigateur demande un défi avec l’adresse sélectionnée, signe le texte retourné et obtient un JWT après vérification. AuthContext demande ensuite /auth/me. Si le portefeuille change entre-temps, la tentative ou la session est invalidée.

**Q19. Pourquoi l’acheteur n’a-t-il pas besoin de MetaMask ?**

La recherche HTTP et les lectures eth_call ne modifient aucun état. Il peut comparer un PDF qu’il possède à l’empreinte affichée dans son navigateur. Il a cependant besoin du backend pour résoudre l’UUID ou la plaque dans le parcours normal.

**Q20. Quelle différence entre reçu et indexation à l’écran ?**

Un reçu réussi avec l’événement attendu prouve l’inscription pour cette transaction. Le listener doit encore atteindre le bloc finalisé et écrire dans SQLite. Le tableau du garage peut donc accuser un retard sans qu’une nouvelle signature soit nécessaire.

### 13.4. Backend

**Q21. Pourquoi Node.js et Express ?**

Node offre crypto, les flux et les accès fichiers utilisés pour les justificatifs. Express chaîne validation, autorisation et contrôleur sur une route. Une panne dans le stockage de la pièce peut provoquer une erreur HTTP même si le serveur répond à /health.

**Q22. Qu’apporte une API REST ?**

Elle définit des opérations reproductibles entre composants. POST /documents crée une référence, GET /documents/:id/download lit le contenu sous contrôle d’accès. Un client doit respecter les différents formats de réponse, dont le téléchargement binaire et le 204 vide.

**Q23. Quelle différence entre route, contrôleur et service ?**

La route choisit le traitement et ses protections. Le contrôleur valide l’entrée et forme la réponse. Le service prend la décision métier, par exemple vérifier le reçu d’agrément avant de créer la fiche. Certaines routes admin réalisent directement le traitement court.

**Q24. Pourquoi utiliser un JWT ?**

La preuve de possession du portefeuille est coûteuse en interaction humaine. Un JWT permet d’autoriser les requêtes HTTP pendant quinze minutes après signature du défi. Il identifie le portefeuille ; les autorisations sensibles sont relues sur chaîne.

**Q25. Comment le défi empêche-t-il un rejeu ?**

Un défi est aléatoire, rattaché à une adresse et expirant. Le serveur exige que la suppression conditionnelle consomme exactement une ligne. Représenter la même signature échoue après la première réussite, même si le message signé est resté visible.

**Q26. Comment l’indexeur survit-il à une panne RPC ?**

Il reprend à son curseur en mémoire après une pause croissante. Au redémarrage, il relit depuis START_BLOCK et déduplique par transaction et log. Si START_BLOCK exclut des blocs historiques, le code ne peut pas indexer des événements qu’il ne parcourt jamais.

**Q27. Pourquoi relire l’agrément après le reçu ?**

Un garage peut être autorisé puis révoqué avant la synchronisation de sa fiche. Le service compare l’effet du log à l’état actuel et évite de reculer le statut local avec un bloc plus ancien. Cela limite une discordance temporelle réelle entre deux systèmes.

### 13.5. Base de données

**Q28. Pourquoi SQLite et où se trouve la base ?**

Un moteur embarqué suffit pour le prototype et rend les tests reproductibles. La connexion ouvre backend/database/autotrust.sqlite ou AUTOTRUST_DB_PATH. Les fichiers WAL peuvent contenir des écritures récentes ; l’exploitation doit en tenir compte pour les sauvegardes.

**Q29. Pourquoi conserver deux identités techniques ?**

Le listener peut recevoir une intervention alors que le nom du garage manque encore. REGISTRY_GARAGES et REGISTRY_VEHICLES permettent des clés étrangères stables. Une identité SQL seule ne confirme ni l’agrément actuel ni la sincérité du relevé.

**Q30. Pourquoi ne pas tout publier sur chaîne ?**

Factures, noms de fichiers et texte libre consommeraient du stockage et pourraient exposer des personnes. AutoTrust garde le fichier hors chaîne et engage une valeur de 32 octets. Le prix de cette séparation est la nécessité de sauvegarder les octets localement.

**Q31. Comment distingue-t-on différence de contenu et doublon d’événement ?**

Deux octets différents influencent l’empreinte du document. Une répétition du même événement, elle, conserve le couple transaction_hash/log_index. Le service utilise une unicité par hash pour les documents et une autre par événement pour les interventions.

**Q32. Effacer la fiche efface-t-il les visites ?**

L’API admin marque archived_at. Le catalogue et la recherche cessent d’exposer cette fiche. Le test navigateur confirme que le compteur d’interventions du contrat reste accessible après archivage avec l’identifiant technique.

### 13.6. Cryptographie

**Q33. Qu’est-ce que SHA-256 et où est-il calculé ?**

Il produit 32 octets depuis le contenu binaire. Express utilise createHash sur le buffer ou le flux ; le navigateur utilise ethers.sha256 pour une comparaison indépendante. Le lecteur peut ainsi tester une facture fournie par le vendeur sans la téléverser.

**Q34. Qu’est-ce que Keccak-256 ?**

C’est le hachage utilisé par Ethereum et par le backend pour l’engagement de matricule. Les paramètres d’encodage importent, notamment ABI.encode(string, bytes32). Substituer SHA3-256 ou concaténer librement les champs donnerait un résultat différent.

**Q35. Pourquoi employer un sel aléatoire ?**

Le sel individualise l’engagement et rend moins utile un dictionnaire préparé à partir des plaques seules. Il est chiffré côté serveur et authentifié dans le contexte de la fiche. Sa perte empêcherait de revérifier la liaison via la recherche.

**Q36. Pourquoi un HMAC en plus du sel ?**

Une recherche exacte a besoin d’une valeur déterministe calculable par le serveur. Le HMAC utilise une clé secrète pour cette fonction. L’engagement salé est publiable et vérifiable avec son ouverture, mais ne constitue pas l’index efficace d’une recherche par plaque.

**Q37. Quelle différence entre une adresse et un hash ?**

L’adresse fait 20 octets et identifie un compte ou un contrat. Le hash du PDF fait 32 octets et identifie un contenu candidat. Tous deux peuvent commencer par 0x ; leur longueur et le champ applicatif guident leur interprétation.

**Q38. Quelle différence entre clé publique, adresse et clé privée ?**

La clé privée crée la signature. La clé publique permet sa vérification, et l’adresse du compte est dérivée de la clé publique. L’API compare l’adresse récupérée au garage annoncé. Connaître l’adresse publique ne permet pas de générer sa signature.

**Q39. Que se passe-t-il si une clé privée est partagée ?**

Un tiers peut signer des opérations attribuées au même compte. Pour un garage, l’administrateur peut révoquer l’adresse et examiner les dernières déclarations. La révocation n’efface pas les opérations déjà minées et ne récupère pas le secret.

**Q40. Peut-on retrouver une facture à partir du hash ?**

On peut reconnaître la bonne copie en la hachant, mais le hash ne contient pas les octets du fichier. Si le serveur perd le PDF et qu’une copie existe chez le garage, celle-ci peut encore être vérifiée. Sans copie, l’empreinte seule ne permet aucune restitution.

### 13.7. Questions critiques

**Q41. Le premier kilométrage est-il garanti ?**

Le premier relevé est accepté s’il est positif et respecte les autres contrôles. Le contrat n’observe pas le compteur physique. Une première visite à 35 000 km prouve donc la déclaration de ce chiffre par un compte agréé à cette date.

**Q42. Comment identifier un garage malhonnête ?**

Les événements permettent d’attribuer des déclarations à une adresse et de les comparer à des factures ou contrôles externes. Le registre bloque une diminution. Il ne possède aucun détecteur automatique des hausses anormales ni de score de confiance.

**Q43. Que reste-t-il si le backend est indisponible ?**

Avec le vehicleId, l’adresse du contrat, l’ABI et un RPC disponible, un lecteur peut encore interroger le registre. Le parcours public par plaque et UUID dépend de l’API, de même que les téléchargements et l’ouverture de nouvelles sessions.

**Q44. Comment corriger un entretien erroné ?**

Les fonctions du contrat actuel ne permettent pas de modifier une entrée minée. On peut corriger certaines métadonnées hors chaîne, mais pas réécrire les 62 000 km. Une évolution serait un événement de rectification qui référence l’entrée originale et garde son auteur.

**Q45. Que prouve un essai automatisé vert ?**

Il démontre le comportement couvert sous ses préconditions. Le test navigateur compare réellement une facture à une empreinte sur un RPC isolé, avec un portefeuille injecté de test. Il ne certifie ni la sélection courante de MetaMask ni la disponibilité du poste de démonstration.

**Q46. Comment passer du prototype à une plateforme partagée ?**

Il faudrait une politique d’agrément vérifiant l’identité réelle, une infrastructure RPC durable, des sauvegardes, une gouvernance de correction et une évaluation de confidentialité. Un testnet public permettrait d’abord de vérifier coûts et délais, sans prétendre à une exploitation nationale.

<a id="chapitre-14"></a>

## 14. Glossaire alphabétique

| Terme | Définition et exemple AutoTrust |
|---|---|
| ABI | Description des fonctions et événements d’un contrat. L’ABI de VehicleRegistry permet à ethers de décoder MaintenanceAdded. |
| Adresse Ethereum | Identifiant de 20 octets. Le mapping d’agrément utilise l’adresse du garage comme clé. |
| API | Interface exposant des opérations à un client. POST /documents reçoit la pièce jointe du garage. |
| Backend | Processus serveur chargé des données et des règles HTTP. Express vérifie le défi signé avant de délivrer le JWT. |
| Bloc | Ensemble ordonné de transactions. Le passeport relit plusieurs valeurs au même numéro de bloc. |
| Blockchain | Registre d’état et de transactions organisé en blocs liés. AutoTrust y inscrit les relevés de kilométrage. |
| BrowserProvider | Adaptateur ethers pour un portefeuille injecté. React l’utilise pour obtenir le signer de MetaMask. |
| bytes32 | Type Solidity de 32 octets. Le contrat l’utilise pour detailsHash et pour vehicleId. |
| Commitment (engagement) | Valeur à laquelle on se lie avant une vérification ultérieure. Le backend peut rouvrir l’engagement en recalculant la valeur avec plaque et sel. |
| Contrat intelligent | Programme exécuté dans l’EVM. VehicleRegistry applique les règles d’agrément. |
| Ethereum | Réseau et protocole exécutant les transactions EVM. Hardhat simule localement le réseau utilisé pendant la soutenance. |
| ethers.js | Bibliothèque JavaScript d’interaction avec Ethereum. verifyMessage récupère l’adresse d’un signataire. |
| Event (événement) | Log émis pendant l’exécution réussie d’un contrat. GarageRevoked informe le listener d’un retrait. |
| EVM | Machine virtuelle Ethereum. Elle évalue le require de non-diminution à chaque ajout. |
| Frontend | Interface exécutée dans le navigateur. La page publique transforme une matricule en lien vers le passeport. |
| Gas | Unité de coût des opérations EVM. Ajouter un relevé consomme du gas pour les écritures. |
| Hash | Empreinte de taille fixe d’une entrée. Un fichier de facture produit une empreinte indépendamment de son nom. |
| HMAC | Code d’authentification à clé secrète basé sur un hachage. Le backend retrouve une plaque par HMAC-SHA256. |
| JWT | Jeton web signé contenant des déclarations. AutoTrust vérifie son sujet, son émetteur et son échéance. |
| Keccak-256 | Hachage de 256 bits employé par Ethereum. L’engagement de matricule utilise Keccak sur un encodage ABI. |
| Mapping | Association clé-valeur en Solidity. vehicles[V] contient le kilométrage et le compteur du passeport V. |
| MetaMask | Portefeuille exposant un fournisseur Ethereum au navigateur. Le garage y approuve le message de connexion et les transactions. |
| Middleware | Fonction Express exécutée dans la chaîne de traitement. requireAdmin vérifie le droit avant le contrôleur. |
| Nonce | Valeur distinguant une opération. Le défi d’authentification est aléatoire ; le nonce de transaction ordonne les envois d’un compte. |
| Off-chain | Information conservée hors de l’état Ethereum. Le PDF se trouve dans backend/uploads. |
| On-chain | Information inscrite sur Ethereum. Le garage et le dernier kilométrage figurent dans l’état du contrat. |
| Reçu | Résultat d’une transaction incluse avec son statut et ses logs. Le formulaire contrôle le reçu de la maintenance soumise. |
| RPC | Interface d’appel à distance du nœud. eth_getCode renseigne sur la présence de bytecode à une adresse. |
| Sel | Aléa ajouté à un calcul d’engagement. AutoTrust en génère 32 octets pour chaque nouveau véhicule. |
| SHA-256 | Hachage produisant 256 bits. Le contrôleur documentaire permet de comparer un fichier stocké à son empreinte. |
| Signature numérique | Preuve cryptographique de contrôle d’une clé sur un message. Le défi signé lie l’adresse à la session. |
| Smart contract | Terme anglais pour contrat intelligent. L’ABI permet d’appeler le smart contract depuis React. |
| Solidity | Langage source des contrats EVM. Les structures Vehicle et MaintenanceRecord y sont déclarées. |
| SQLite | Moteur SQL embarqué. La table WALLET_NONCES y matérialise la courte durée des défis. |
| Transaction hash | Identifiant cryptographique d’une transaction. Le listener l’associe à l’index de log pour éviter les doublons. |
| Vite | Serveur de développement et outil de construction du frontend. Il expose à React les paramètres VITE du registre. |
| Wallet | Portefeuille qui contrôle les signatures d’un compte. Le wallet du garage reste distinct du provider de lecture. |
| WAL | Journal d’écriture anticipée de SQLite. AutoTrust l’active lors de l’ouverture de la base. |

<a id="chapitre-15"></a>

## 15. Conclusion et perspectives

AutoTrust montre comment vérifier une déclaration de maintenance depuis une information familière à l’acheteur. La matricule permet de retrouver une fiche locale, l’engagement relie cette recherche au registre et la lecture du contrat restitue les interventions signées. Le point défendable devant le jury est précis : avec le bon registre et des lectures fiables, on peut attribuer un relevé à un compte autorisé au moment de l’écriture, contrôler la succession des valeurs enregistrées et comparer un document candidat à l’empreinte engagée.

Le projet associe trois compétences d’ingénierie. Solidity et les tests fixent des règles communes aux clients. Express, SQLite et la cryptographie applicative permettent la recherche, les sessions, la gestion des pièces et la reprise après interruption. React fait apparaître la différence entre demande de signature, reçu et indexation. Ces trois états expliquent pourquoi une panne du catalogue peut se réparer sans signer une seconde transaction.

Les extensions suivantes relèvent de travaux futurs :

| Perspective | Apport envisagé et condition technique |
|---|---|
| QR code du passeport | Encoder l’URL contenant l’UUID public ; conserver une vérification contre la substitution physique de l’étiquette. |
| Testnet public | Valider disponibilité et finalité avec des validateurs indépendants ; maintenir une configuration explicite par réseau. |
| Pièces dans IPFS | Distribuer des copies adressées par contenu ; organiser chiffrement, droits, épinglage et disponibilité. |
| Identité des garages | Vérifier l’établissement et lier ses justificatifs professionnels à un portefeuille révocable. |
| Transfert de propriété | Définir le titulaire, son consentement et une procédure de récupération avant d’ajouter des écritures au contrat. |
| Partenaires automobiles | Gouverner les échanges avec garages, assureurs ou contrôles techniques et traiter la qualité des données sources. |
| Kilométrages plus fiables | Recouper les relevés avec des contrôles indépendants et prévoir une procédure de contestation qui conserve la trace initiale. |

Aucun essai isolé ne permet de conclure à la disponibilité continue du réseau de démonstration ou à l’identité juridique d’un garage. Les journaux de déploiement, les tests exécutés et les limites de l’observation locale sont indiqués en parties 1 et 4 pour que l’étudiant puisse distinguer ce qu’il peut reproduire, ce qu’il peut vérifier en direct et ce qui reste à développer.
