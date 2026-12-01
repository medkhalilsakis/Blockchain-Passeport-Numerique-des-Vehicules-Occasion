# Guide pratique d’ethers.js v6

Ce guide présente les fonctionnalités principales d’ethers.js pour interagir avec Ethereum depuis JavaScript. Il cible la version 6 utilisée par les projets du dépôt. Il ne remplace pas l’API de référence, qui inventorie toutes les classes et fonctions.

## 1. Installation et import

Dans un projet Node.js ou frontend qui utilise npm :

```powershell
npm install ethers
```

En ESM, les éléments nécessaires s’importent directement depuis `ethers` :

```js
import {
  BrowserProvider,
  Contract,
  ContractFactory,
  JsonRpcProvider,
  Wallet,
  formatEther,
  parseEther,
} from 'ethers';
```

En v6, la plupart des classes et utilitaires sont exportés depuis le paquet principal. [Guide de démarrage officiel](https://docs.ethers.org/v6/getting-started/) · [Guide de migration v5 vers v6](https://docs.ethers.org/v6/migrating/#migrate-importing)

## 2. Les quatre objets fondamentaux

- **Provider** : connexion en lecture à un réseau Ethereum; il permet notamment de lire des blocs, soldes, transactions et événements.
- **Signer** : représente un compte autorisé à signer des messages et à envoyer des transactions.
- **Wallet** : type de signer qui utilise une clé privée.
- **Contract** : interface JavaScript construite à partir de l’adresse et de l’ABI d’un contrat déployé.

Un contrat connecté à un `Provider` sert principalement aux lectures. Connecté à un `Signer`, il peut aussi envoyer des transactions qui changent l’état de la blockchain. [Documentation des providers](https://docs.ethers.org/v6/api/providers/) · [Documentation des contrats](https://docs.ethers.org/v6/api/contract/) · [Documentation des wallets](https://docs.ethers.org/v6/api/wallet/)

## 3. Se connecter à Ethereum

### 3.1 Avec MetaMask dans le navigateur

`BrowserProvider` enveloppe le fournisseur injecté par MetaMask, conforme à EIP-1193. Le compte n’est demandé qu’au moment où l’application obtient un signer.

```js
import { BrowserProvider } from 'ethers';

if (!window.ethereum) {
  throw new Error('MetaMask ou un portefeuille compatible est requis.');
}

const provider = new BrowserProvider(window.ethereum);
const network = await provider.getNetwork();

// Exemple pour le réseau Hardhat local.
if (network.chainId !== 31337n) {
  throw new Error(`Réseau incorrect : chainId=${network.chainId}`);
}

const signer = await provider.getSigner();
console.log('Compte connecté :', await signer.getAddress());
```

Ne demandez la connexion au portefeuille qu’en réponse à une action claire de l’utilisateur. Le portefeuille conserve la clé privée et demande une approbation avant les opérations protégées. [Démarrage : connexion à MetaMask](https://docs.ethers.org/v6/getting-started/#starting-connecting) · [BrowserProvider](https://docs.ethers.org/v6/api/providers/#BrowserProvider)

### 3.2 Avec un nœud JSON-RPC

Un RPC local est utile pour les scripts, les tests et les nœuds de développement comme Hardhat.

```js
import { JsonRpcProvider } from 'ethers';

const provider = new JsonRpcProvider('http://127.0.0.1:8545');
const network = await provider.getNetwork();

console.log('Chain ID :', network.chainId);
console.log('Bloc courant :', await provider.getBlockNumber());
```

Le provider donne accès à l’état de la chaîne. Une URL RPC publique de production devrait être configurée sans exposer de clé d’API dans du code public. [JsonRpcProvider](https://docs.ethers.org/v6/api/providers/jsonrpc/#JsonRpcProvider) · [Provider](https://docs.ethers.org/v6/api/providers/#Provider)

### 3.3 Lire un solde

Les montants retournés par ethers sont des entiers en wei, généralement sous forme de `bigint`.

```js
import { formatEther } from 'ethers';

const account = '0x0000000000000000000000000000000000000000';
const balanceWei = await provider.getBalance(account);

console.log(balanceWei); // bigint
console.log(formatEther(balanceWei), 'ETH');
```

Un ETH vaut `10^18` wei. N’utilisez pas les nombres flottants JavaScript pour calculer des montants de tokens ou d’ETH. [Unités et lecture d’état](https://docs.ethers.org/v6/getting-started/#starting-display)

## 4. Signer et envoyer des transactions

### 4.1 Envoyer de l’ETH

```js
import { parseEther } from 'ethers';

const tx = await signer.sendTransaction({
  to: '0x0000000000000000000000000000000000000000',
  value: parseEther('0.01'),
});

console.log('Transaction envoyée :', tx.hash);
const receipt = await tx.wait();

if (!receipt || receipt.status !== 1) {
  throw new Error('La transaction n’a pas été confirmée avec succès.');
}
```

`parseEther` convertit une chaîne lisible en wei. `wait()` attend l’inclusion de la transaction et retourne son reçu; une transaction révoquée peut tout de même consommer des frais. [Envoi de transactions](https://docs.ethers.org/v6/getting-started/#starting-blockchain) · [TransactionResponse.wait](https://docs.ethers.org/v6/api/providers/#TransactionResponse)

### 4.2 Utiliser `Wallet` dans un script de développement

Un wallet peut signer localement et peut être associé à un provider pour envoyer des transactions. Réservez les clés de test aux réseaux locaux ou de test.

```js
import { JsonRpcProvider, Wallet } from 'ethers';

const provider = new JsonRpcProvider('http://127.0.0.1:8545');
const privateKey = process.env.TEST_PRIVATE_KEY;

if (!privateKey) {
  throw new Error('TEST_PRIVATE_KEY est requis pour ce script local.');
}

const wallet = new Wallet(privateKey, provider);
console.log('Adresse :', wallet.address);
```

Dans une application web normale, préférez le signer de MetaMask : la clé privée ne doit pas être copiée dans le frontend. [Wallet](https://docs.ethers.org/v6/api/wallet/#Wallet) · [Signers](https://docs.ethers.org/v6/api/providers/#Signer)

### 4.3 Signer et vérifier un message

Une signature de message prouve qu’un compte a signé le message; elle ne constitue pas à elle seule une autorisation métier ou une transaction blockchain.

```js
import { verifyMessage } from 'ethers';

const message = 'Connexion à AutoTrust';
const signature = await signer.signMessage(message);
const recoveredAddress = verifyMessage(message, signature);

console.log('Signataire :', recoveredAddress);
```

Pour des données structurées, ethers fournit aussi `signTypedData` et `verifyTypedData`, basés sur EIP-712. Le domaine signé devrait inclure les éléments attendus par l’application, comme le nom, la version, le réseau et le contrat vérificateur. [Hashing et vérification](https://docs.ethers.org/v6/api/hashing/#verifyMessage) · [Données EIP-712](https://docs.ethers.org/v6/api/hashing/#TypedDataEncoder)

## 5. Convertir unités et grands nombres

En v6, les valeurs entières Ethereum sont des `bigint`. Les fonctions `parseUnits` et `formatUnits` convertissent entre chaînes décimales et unités entières.

```js
import { formatUnits, parseUnits } from 'ethers';

const amount = parseUnits('12.34', 6); // 12340000n, par exemple pour 6 décimales
console.log(formatUnits(amount, 6));   // '12.34'
```

Les opérations arithmétiques sur `bigint` restent entières :

```js
const total = 1_000_000n + 250_000n;
const enoughFunds = total >= 1_250_000n;
```

`JSON.stringify` ne sérialise pas directement les `bigint`; convertissez-les en chaîne avant de les envoyer dans une réponse JSON. [Fonctions d’unités](https://docs.ethers.org/v6/getting-started/#starting-display) · [Migration vers bigint](https://docs.ethers.org/v6/migrating/#migrate-bigint)

## 6. Appeler un contrat intelligent

Pour créer un `Contract`, il faut :

1. l’adresse du contrat sur le réseau choisi;
2. son ABI, qui décrit les méthodes, événements et erreurs à encoder/décoder;
3. un `Provider` pour lire, ou un `Signer` pour demander des écritures.

Cet ABI est un exemple abrégé. Remplacez-le par l’ABI correspondant exactement au contrat déployé.

```js
import { Contract } from 'ethers';

const address = '0x0000000000000000000000000000000000000000';
const abi = [
  'function ownerOf(bytes32 vehicleId) view returns (address)',
  'function registerVehicle(bytes32 vehicleId, uint256 mileage)',
  'event VehicleRegistered(bytes32 indexed vehicleId, address indexed owner)',
];

const registryReadOnly = new Contract(address, abi, provider);
const registryWithWallet = registryReadOnly.connect(signer);
```

L’ABI peut être un tableau JSON issu du compilateur Solidity ou une liste de signatures lisibles. Il suffit d’inclure les éléments du contrat que l’application utilise. [ABI](https://docs.ethers.org/v6/api/abi/) · [Création d’un Contract](https://docs.ethers.org/v6/api/contract/#BaseContract)

### 6.1 Lire une méthode `view` / `pure`

```js
const owner = await registryReadOnly.ownerOf(vehicleId);
console.log('Propriétaire :', owner);
```

### 6.2 Envoyer une transaction d’écriture

```js
const tx = await registryWithWallet.registerVehicle(vehicleId, 85_000n);
console.log('Transaction :', tx.hash);

const receipt = await tx.wait();
if (!receipt || receipt.status !== 1) {
  throw new Error('L’enregistrement a échoué.');
}
```

L’appel à la méthode soumet une transaction; les changements d’état ne sont effectifs qu’après inclusion. Un utilisateur peut refuser la signature dans son portefeuille. [Méthodes de contrat](https://docs.ethers.org/v6/api/contract/#BaseContractMethod) · [Reçus de transaction](https://docs.ethers.org/v6/api/providers/#TransactionReceipt)

### 6.3 Simuler, estimer le gas et préparer une transaction

Les méthodes exposent des opérations annexes en v6 :

```js
const gasEstimate =
  await registryWithWallet.registerVehicle.estimateGas(vehicleId, 85_000n);

const unsignedTx =
  await registryWithWallet.registerVehicle.populateTransaction(vehicleId, 85_000n);

console.log('Gas estimé :', gasEstimate);
console.log('Destination :', unsignedTx.to);
```

Pour simuler explicitement un appel sans envoyer de transaction, une méthode dispose de `.staticCall(...)`. L’estimation ou la simulation ne garantit pas que la transaction réussira ensuite : l’état et les conditions du réseau peuvent changer. [Opérations des méthodes de contrat](https://docs.ethers.org/v6/api/contract/#BaseContractMethod) · [Migration des opérations de contrat](https://docs.ethers.org/v6/migrating/#migrate-contracts)

## 7. Déployer un contrat

Le déploiement nécessite l’ABI, le bytecode compilé et un signer autorisé à payer le gas.

```js
import { ContractFactory } from 'ethers';

const factory = new ContractFactory(abi, bytecode, signer);
const contract = await factory.deploy(/* arguments du constructeur */);

await contract.waitForDeployment();
console.log('Contrat déployé à :', await contract.getAddress());
```

`deploy` retourne l’instance avant que le déploiement soit confirmé; `waitForDeployment()` attend la présence du contrat sur le réseau. Dans ce dépôt, le déploiement de démonstration est réalisé avec Hardhat Ignition; cet exemple illustre l’API ethers. [ContractFactory](https://docs.ethers.org/v6/api/contract/#ContractFactory) · [Attente du déploiement](https://docs.ethers.org/v6/api/contract/#BaseContract-waitForDeployment)

## 8. Suivre et relire les événements

Les événements sont décrits dans l’ABI. On peut écouter les nouveaux événements, puis arrêter le listener lorsqu’il n’est plus nécessaire.

```js
const onRegistered = (vehicleId, owner, event) => {
  console.log('Véhicule :', vehicleId);
  console.log('Propriétaire :', owner);
  console.log('Transaction :', event.log.transactionHash);
};

await registryReadOnly.on('VehicleRegistered', onRegistered);

// Plus tard, au démontage du composant ou à la fin du traitement :
await registryReadOnly.off('VehicleRegistered', onRegistered);
```

Pour lire l’historique d’un événement :

```js
const logs = await registryReadOnly.queryFilter(
  registryReadOnly.filters.VehicleRegistered(),
  fromBlock,
  'latest',
);

for (const log of logs) {
  console.log(log.args.vehicleId, log.args.owner, log.transactionHash);
}
```

Un événement ne peut être décodé que si son fragment est dans l’ABI. Pour une interface, pensez à retirer les listeners lors du démontage afin d’éviter les abonnements en double. [Événements et filtres de contrats](https://docs.ethers.org/v6/api/contract/#BaseContract-on) · [Historique via queryFilter](https://docs.ethers.org/v6/api/contract/#BaseContract-queryFilter)

## 9. Adresses, hash, ABI et utilitaires

### 9.1 Valider et normaliser une adresse

```js
import { getAddress, isAddress } from 'ethers';

if (!isAddress(inputAddress)) {
  throw new Error('Adresse Ethereum invalide.');
}

const checksummedAddress = getAddress(inputAddress);
```

`getAddress` produit une adresse avec checksum et rejette un checksum mixte incorrect. [Utilitaires d’adresse](https://docs.ethers.org/v6/api/address/)

### 9.2 Hasher des données

```js
import {
  id,
  keccak256,
  solidityPackedKeccak256,
  toUtf8Bytes,
} from 'ethers';

const textHash = id('identifiant texte'); // UTF-8 puis keccak256
const bytesHash = keccak256(toUtf8Bytes('document à hacher'));

// Doit correspondre exactement à l’encodage Solidity voulu.
const packedHash = solidityPackedKeccak256(
  ['address', 'uint256'],
  [checksummedAddress, 42n],
);
```

`keccak256` prend des octets (`BytesLike`); pour une chaîne UTF-8, utilisez `toUtf8Bytes` ou `id`. N’utilisez pas un encodage packed avec plusieurs champs de longueur variable sans comprendre les ambiguïtés d’encodage; alignez toujours le calcul avec le contrat Solidity. Un hash n’est pas du chiffrement : une donnée prévisible peut être devinée et son hash comparé. [Fonctions de hachage](https://docs.ethers.org/v6/api/crypto/#about-crypto-hashing) · [Hashing Solidity](https://docs.ethers.org/v6/api/hashing/#solidityPackedKeccak256)

### 9.3 Encoder et décoder l’ABI directement

```js
import { AbiCoder } from 'ethers';

const coder = AbiCoder.defaultAbiCoder();
const encoded = coder.encode(['address', 'uint256'], [checksummedAddress, 42n]);
const decoded = coder.decode(['address', 'uint256'], encoded);

console.log(decoded[0], decoded[1]);
```

En général, `Contract` fait cet encodage et décodage automatiquement; `AbiCoder` est utile pour des formats personnalisés ou du traitement de données bas niveau. [AbiCoder et Interface](https://docs.ethers.org/v6/api/abi/)

## 10. ENS

Les providers qui prennent en charge ENS peuvent résoudre un nom en adresse ou faire une recherche inverse :

```js
const address = await provider.resolveName('vitalik.eth');
if (!address) {
  throw new Error('Nom ENS non résolu.');
}

const name = await provider.lookupAddress(address);
console.log(address, name);
```

La résolution dépend du réseau et de la prise en charge ENS par le provider. Elle n’est généralement pas disponible sur un nœud Hardhat local vierge. [Adresses et ENS](https://docs.ethers.org/v6/api/address/) · [Provider](https://docs.ethers.org/v6/api/providers/#Provider)

## 11. Comprendre et traiter les erreurs

Les erreurs ethers exposent un `code` exploitable en plus du message. `isError` permet de traiter certains cas explicitement.

```js
import { isError } from 'ethers';

try {
  const tx = await registryWithWallet.registerVehicle(vehicleId, 85_000n);
  await tx.wait();
} catch (error) {
  if (isError(error, 'ACTION_REJECTED')) {
    console.log('Signature refusée dans le portefeuille.');
  } else if (isError(error, 'CALL_EXCEPTION')) {
    console.error('Le contrat a rejeté l’opération :', error.shortMessage);
  } else {
    throw error;
  }
}
```

Ne transformez pas toutes les erreurs en succès silencieux : affichez une explication adaptée à l’utilisateur et conservez les détails utiles au diagnostic. Parmi les codes courants : `ACTION_REJECTED`, `CALL_EXCEPTION`, `INSUFFICIENT_FUNDS`, `NETWORK_ERROR` et `TIMEOUT`. [Codes d’erreur ethers](https://docs.ethers.org/v6/api/utils/errors/) · [isError](https://docs.ethers.org/v6/api/utils/errors/#isError)

## 12. Différences fréquentes entre ethers v5 et v6

| Ethers v5 | Ethers v6 |
|---|---|
| `ethers.providers.Web3Provider(window.ethereum)` | `new BrowserProvider(window.ethereum)` |
| `BigNumber` | `bigint` |
| `ethers.utils.parseEther(...)` | `parseEther(...)` |
| `contract.callStatic.method(...)` | `contract.method.staticCall(...)` |
| `provider.sendTransaction(...)` | `provider.broadcastTransaction(...)` |

En v6, les imports sont modernisés, les grands nombres utilisent `bigint`, et les opérations annexes des méthodes de contrat sont accessibles directement sur ces méthodes. [Guide officiel de migration v5 vers v6](https://docs.ethers.org/v6/migrating/)

## 13. Sécurité et bonnes pratiques

- Ne mettez jamais une clé privée ou une phrase de récupération dans le frontend, le dépôt Git, une capture d’écran ou des journaux.
- Pour une application web, laissez MetaMask ou un portefeuille matériel gérer les clés; le signer demande à l’utilisateur d’approuver les opérations.
- N’utilisez que des comptes de test sur Hardhat ou les testnets. Les clés des comptes préfinancés Hardhat sont publiques et réservées au développement.
- Vérifiez le `chainId`, l’adresse du contrat et l’ABI avant toute écriture.
- Montrez à l’utilisateur l’action, les paramètres et le résultat de la transaction; gérez le refus de signature et les transactions échouées.
- Ne stockez pas de données confidentielles sur une blockchain publique. Hasher une donnée prévisible ne la rend pas secrète.

Ces pratiques découlent du modèle Provider/Signer et du cycle des transactions documentés par ethers. [Démarrage et sécurité des signers](https://docs.ethers.org/v6/getting-started/) · [Wallets](https://docs.ethers.org/v6/api/wallet/)

## Références officielles

- [Documentation complète ethers.js v6](https://docs.ethers.org/v6/)
- [Getting Started](https://docs.ethers.org/v6/getting-started/)
- [Providers](https://docs.ethers.org/v6/api/providers/)
- [Contracts](https://docs.ethers.org/v6/api/contract/)
- [Wallets](https://docs.ethers.org/v6/api/wallet/)
- [ABI](https://docs.ethers.org/v6/api/abi/)
- [Utilities](https://docs.ethers.org/v6/api/utils/)
- [Addresses et ENS](https://docs.ethers.org/v6/api/address/)
- [Hashing](https://docs.ethers.org/v6/api/hashing/)
- [Errors](https://docs.ethers.org/v6/api/utils/errors/)
- [Migration v5 vers v6](https://docs.ethers.org/v6/migrating/)
