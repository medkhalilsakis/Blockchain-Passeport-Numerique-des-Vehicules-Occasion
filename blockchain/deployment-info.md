# AutoTrust - Informations de déploiement

Les adresses ci-dessous documentent les anciens registres. Le déploiement avec propriétaires utilise un journal distinct. Voir [le guide de migration](../docs/06-registre-proprietaires.md).

## Réseau
Hardhat Local

## Chain ID
31337

## RPC URL
http://127.0.0.1:8545

## Smart Contract
VehicleRegistry

## Ancien registre (passeports historiques)
0x5FbDB2315678afecb367f032d93F642f64180aa3

## Registre avec engagement de matricule

0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9

Déploiement Ignition local `plates-31337-v2`. Les adresses concernent cette instance du réseau Hardhat.
La recherche utilise les variables backend `PLATE_LOOKUP_SECRET` et `PLATE_SALT_ENCRYPTION_KEY`
(deux clés distinctes de 32 octets encodées en hexadécimal). Conserver ces clés avec les sauvegardes SQLite.
`LEGACY_CONTRACT_ADDRESS` et `VITE_LEGACY_CONTRACT_ADDRESS` désignent le registre historique.

## ABI
artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json
