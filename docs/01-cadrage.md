
# AutoTrust
## Passeport numérique pour véhicules d'occasion

### 1. Présentation du projet

AutoTrust est une application décentralisée (DApp)
basée sur la blockchain Ethereum.

Elle permet aux garages agréés d'enregistrer les
interventions effectuées sur les véhicules d'occasion,
ainsi que les kilométrages relevés.

Les enregistrements sont conservés sur la blockchain
afin de garantir leur traçabilité et empêcher leur
modification rétroactive.

L'application permet aux propriétaires et aux acheteurs
potentiels de consulter l'historique d'un véhicule.

### 2. Problématique

Le marché des véhicules d'occasion est exposé à
plusieurs risques :

- La falsification des compteurs kilométriques.
- La création de faux carnets d'entretien.
- L'absence d'un historique fiable des réparations.
- Le manque de confiance entre acheteur et vendeur.

### 3. Objectif principal

Développer un passeport numérique pour chaque véhicule
permettant de consulter son historique de maintenance
et de vérifier la cohérence des kilométrages enregistrés.

### 4. Solution proposée

L'application repose sur trois composants :

- Frontend : interface web React.
- Backend : API Node.js et base de données SQLite.
- Blockchain : smart contract Solidity sur Ethereum.

### 5. Résultat attendu

Un acheteur peut rechercher un véhicule et consulter
son historique.

L’administrateur associe le véhicule au portefeuille de son propriétaire. Celui-ci choisit les garages agréés qui peuvent intervenir sur ce véhicule.

Le smart contract bloque les opérations non autorisées
et les kilométrages inférieurs au dernier relevé validé.
