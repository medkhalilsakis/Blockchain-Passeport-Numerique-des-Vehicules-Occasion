import { port } from './config/env.js';
import app from './app.js';
import { startBlockchainListener, stopBlockchainListener } from './services/blockchainListener.js';

const server = app.listen(port, process.env.HOST || undefined, (error) => {
  if (error) {
    console.error('Démarrage du serveur AutoTrust impossible.', error);
    process.exitCode = 1;
    return;
  }

  console.info(`AutoTrust écoute sur le port ${server.address().port}.`);
  startBlockchainListener().catch(error => {
    console.error('Démarrage de l’indexeur impossible.', error.message);
    process.exitCode = 1;
    server.close();
  });
});

function shutdown() {
  server.close();
  void stopBlockchainListener();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
