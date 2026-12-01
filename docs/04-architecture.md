
# Architecture Technique du Projet AutoTrust

## 1. Présentation générale

AutoTrust est une application décentralisée (DApp) destinée à
garantir la traçabilité de l'historique de maintenance des
véhicules d'occasion et à réduire les risques de fraude au
kilométrage.

L'application repose sur trois composants principaux :

- Frontend : React.js pour l'interface utilisateur.
- Backend : Node.js et Express.js pour la gestion des données,
  des documents et des API REST.
- Blockchain : Ethereum et Solidity pour garantir
  la traçabilité et l'intégrité des enregistrements.

Les utilisateurs interagissent avec l'application selon
leurs rôles : administrateur, garage agréé, propriétaire
ou acheteur potentiel.

---

## 2. Architecture globale

L'architecture générale est organisée en plusieurs couches.

### 2.1. Couche Frontend

Technologie : React.js avec Vite.

Responsabilités :

- Afficher les interfaces utilisateur.
- Gérer la navigation entre les différentes pages.
- Proposer les formulaires d'enregistrement des véhicules.
- Proposer les formulaires d'ajout des interventions.
- Afficher l'historique des véhicules.
- Permettre la recherche publique d'un véhicule.
- Communiquer avec le backend via les API REST.
- Communiquer avec la blockchain à l'aide d'ethers.js.
- Permettre la connexion des utilisateurs avec MetaMask.

Les interfaces sont organisées selon quatre rôles :

- Administrateur.
- Garage agréé.
- Propriétaire.
- Acheteur potentiel.

### 2.2. Couche Backend

Technologies : Node.js et Express.js.

Base de données : SQLite.

Responsabilités :

- Fournir les API REST au frontend.
- Gérer les informations complémentaires des véhicules.
- Gérer les informations des garages.
- Recevoir et stocker les factures et justificatifs.
- Calculer les empreintes numériques SHA-256 des documents.
- Fournir les documents aux utilisateurs autorisés.
- Écouter les événements émis par le smart contract.
- Synchroniser les informations des transactions avec la
  base de données.

Le backend ne remplace pas la blockchain. Il assure
principalement la gestion des données complémentaires et
des documents.

Il ne doit jamais conserver les clés privées des garages
ni signer les transactions à leur place.

### 2.3. Couche Blockchain

Technologies :

- Ethereum.
- Solidity.
- Hardhat.
- MetaMask.
- ethers.js.

Le smart contract principal est :

VehicleRegistry.sol

Ses responsabilités :

- Enregistrer les véhicules.
- Gérer les garages agréés.
- Autoriser ou désactiver les garages.
- Enregistrer les interventions.
- Associer un propriétaire au véhicule et vérifier son consentement pour chaque garage.
- Vérifier la cohérence des kilométrages.
- Conserver l'historique des interventions.
- Émettre des événements blockchain.

Les anciennes interventions ne peuvent pas être modifiées
ou supprimées directement.

En cas d'erreur, une correction doit être enregistrée
comme une nouvelle opération traçable.

---

## 3. Architecture de communication

Le système repose sur les interactions suivantes :

1. Les utilisateurs accèdent au système depuis React.
2. React communique avec le backend pour récupérer ou
   enregistrer les informations complémentaires.
3. Le backend stocke les documents et calcule leurs
   empreintes numériques.
4. React utilise MetaMask pour demander la signature
   des transactions.
5. Le smart contract vérifie les autorisations et
   les règles métier.
6. Ethereum conserve les enregistrements validés.
7. Le backend écoute les événements blockchain et
   actualise les métadonnées des transactions dans SQLite.
8. Les utilisateurs peuvent consulter l'historique du
   véhicule depuis l'interface React.

---

## 4. Diagramme de l'architecture globale

```mermaid
flowchart TD

    A["Administrateur"]
    G["Garage agréé"]
    P["Propriétaire"]
    U["Acheteur potentiel"]

    A --> F["Frontend React"]
    G --> F
    P -->|"Autoriser ou révoquer un garage pour son véhicule"| F
    U --> F

    F -->|"Lecture et écriture des données"| API["Backend Node.js / Express"]

    API --> DB[("Base de données SQLite")]
    API --> DOC["Stockage des factures et justificatifs"]

    F -->|"Connexion et signature"| MM["MetaMask"]
    MM -->|"Transactions signées"| SC["Smart Contract Solidity"]

    F -->|"Lecture publique"| SC

    SC --> ETH["Blockchain Ethereum / Hardhat"]

    ETH -->|"Événements blockchain"| LISTENER["Blockchain Event Listener"]

    LISTENER --> API
```

---

## 5. Organisation du stockage des données

Le système utilise deux types de stockage.

### 5.1. Données stockées sur la blockchain

Les données suivantes sont conservées dans le smart contract :

- Identifiant unique du véhicule sous forme de bytes32.
- Adresse du propriétaire, engagement de la plaque et permissions par véhicule et garage.
- Dernier kilométrage enregistré.
- Nombre d'interventions.
- Kilométrage de chaque intervention.
- Date de chaque enregistrement.
- Adresse Ethereum du garage.
- Type d'intervention.
- Empreinte numérique du justificatif.

Ces données permettent de garantir la traçabilité
des interventions.

### 5.2. Données stockées hors blockchain

Les données suivantes sont conservées dans SQLite ou
dans un système de stockage documentaire :

- Marque du véhicule.
- Modèle du véhicule.
- Année de fabrication.
- Informations complémentaires du véhicule.
- Description détaillée des interventions.
- Factures et justificatifs PDF.
- Photos des interventions.
- Informations complémentaires des garages.
- Références des transactions blockchain.

Les informations personnelles ne sont pas enregistrées
directement sur la blockchain.

### 5.3. Vérification de l'intégrité des documents

Lorsqu'un garage télécharge une facture :

1. Le backend reçoit le document.
2. Il calcule son empreinte numérique avec SHA-256.
3. Le document est stocké hors blockchain.
4. L'empreinte est transmise au frontend.
5. Le garage signe une transaction qui enregistre
   cette empreinte dans le smart contract.
6. Lors d'une vérification ultérieure, le système
   recalcule l'empreinte du document.
7. Le résultat est comparé à l'empreinte blockchain.

Une empreinte différente indique que le document
ne correspond plus à la preuve enregistrée.

---

## 6. Diagramme de séquence : ajout d'une intervention

Le scénario suivant représente le déroulement d'une
intervention effectuée par un garage agréé.

```mermaid
sequenceDiagram

    actor Propriétaire
    actor Garage
    participant Front as Frontend React
    participant API as Backend Express
    participant DB as SQLite
    participant MM as MetaMask
    participant SC as Smart Contract
    participant ETH as Blockchain Ethereum

    Propriétaire->>MM: Autorise un garage agréé pour ce véhicule
    MM->>SC: authorizeGarageForVehicle(vehicleId, garage)
    Garage->>Front: Remplit le formulaire
    Front->>API: Envoie les informations et le document

    API->>API: Calcule SHA-256 du document
    API->>DB: Stocke le document et les métadonnées
    API-->>Front: Retourne l'empreinte numérique

    Front->>MM: Demande la signature de la transaction
    MM->>SC: addMaintenance()

    SC->>SC: Vérifie le véhicule
    SC->>SC: Vérifie agrément global et permission du propriétaire
    SC->>SC: Vérifie le kilométrage

    alt Toutes les conditions sont respectées
        SC->>ETH: Enregistre l'intervention
        ETH-->>SC: Confirme la transaction
        SC-->>MM: Émet l'événement MaintenanceAdded
        MM-->>Front: Transaction confirmée
        ETH-->>API: Événement MaintenanceAdded
        API->>DB: Actualise le statut et le hash de transaction
        Front-->>Garage: Intervention enregistrée
    else Une condition n'est pas respectée
        SC-->>MM: Transaction rejetée
        MM-->>Front: Affiche l'erreur
        Front-->>Garage: Intervention non enregistrée
    end
```

---

## 7. Flux de consultation du passeport numérique

L'acheteur potentiel n'a pas besoin de connecter MetaMask
pour consulter l'historique public d'un véhicule.

Le fonctionnement est le suivant :

1. L'acheteur accède à la page de recherche.
2. Il saisit l'identifiant du véhicule.
3. Le frontend interroge le smart contract en lecture seule.
4. Le système récupère les informations du véhicule et
   ses interventions.
5. Le backend fournit les descriptions et les justificatifs
   auxquels l'utilisateur est autorisé à accéder.
6. Le frontend affiche le passeport numérique.
7. L'acheteur peut vérifier les empreintes des justificatifs.

```mermaid
flowchart TD

    A["Acheteur potentiel"] --> B["Page de recherche React"]

    B --> C["Saisie de l'identifiant du véhicule"]

    C --> D["Lecture du Smart Contract"]

    D --> E["Récupération de l'historique blockchain"]

    B --> F["API Backend"]

    F --> G["Récupération des informations complémentaires"]

    E --> H["Fusion des informations"]
    G --> H

    H --> I["Affichage du passeport numérique"]

    I --> J["Vérification des kilométrages"]
    I --> K["Consultation des interventions"]
    I --> L["Vérification des justificatifs"]
```

---

## 8. Technologies utilisées

| Composant | Technologie | Utilisation |
|---|---|---|
| Frontend | React.js | Interface utilisateur |
| Outil frontend | Vite | Initialisation et exécution |
| Design | CSS / Bootstrap | Présentation des pages |
| Backend | Node.js | Environnement serveur |
| API | Express.js | Gestion des requêtes |
| Base de données | SQLite | Données complémentaires |
| Blockchain | Ethereum | Registre décentralisé |
| Smart contract | Solidity | Règles métier |
| Environnement de test | Hardhat | Compilation, tests et déploiement |
| Portefeuille | MetaMask | Signature des transactions |
| Communication Blockchain | ethers.js | Interaction avec Ethereum |
| Empreinte documentaire | SHA-256 | Vérification des justificatifs |

---

## 9. Organisation générale du projet

Le projet sera organisé selon la structure suivante :

```text
AutoTrust/
│
├── blockchain/
│   ├── contracts/
│   │   └── VehicleRegistry.sol
│   ├── test/
│   │   └── VehicleRegistry.ts
│   ├── ignition/
│   │   └── modules/
│   ├── scripts/
│   └── hardhat.config.ts
│
├── backend/
│   ├── controllers/
│   ├── routes/
│   ├── services/
│   ├── database/
│   ├── uploads/
│   ├── server.js
│   └── .env
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── assets/
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── package.json
│
├── docs/
│   ├── 01-cadrage.md
│   ├── 02-fonctionnalites.md
│   ├── 03-regles-metier.md
│   └── 04-architecture.md
│
├── README.md
└── .gitignore
```

---

## 10. Conclusion

L'architecture d'AutoTrust repose sur la collaboration entre
une interface web, un backend et une blockchain Ethereum.

Le frontend facilite l'utilisation de l'application.

Le backend permet de gérer les données complémentaires et
les justificatifs numériques.

La blockchain garantit la traçabilité des interventions,
l'application des permissions et la protection de
l'historique contre les modifications rétroactives.

Cette architecture permet de proposer un passeport numérique
vérifiable pour les véhicules d'occasion et de contribuer
à la réduction des risques de fraude au kilométrage.
```

## Ce que tu dois faire maintenant

1. Ouvre `04-architecture.md` dans VS Code.
2. Copie et colle tout le contenu.
3. Enregistre avec `Ctrl + S`.
4. Vérifie que les diagrammes Mermaid s'affichent correctement dans l'aperçu Markdown de VS Code (extension Mermaid Markdown Syntax Highlighting ou Markdown Preview Mermaid Support).

<badge color="success">Livrable 04 prêt</badge>

Tu disposes maintenant des quatre documents de conception nécessaires pour passer à la préparation de l'environnement technique et à la création du smart contract.