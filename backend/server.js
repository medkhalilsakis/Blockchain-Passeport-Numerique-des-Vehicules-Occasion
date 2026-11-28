import { port } from './config/env.js';
import app from './app.js';

const server = app.listen(port, (error) => {
  if (error) {
    console.error('Démarrage du serveur AutoTrust impossible.', error);
    process.exitCode = 1;
    return;
  }

  console.info(`AutoTrust écoute sur le port ${server.address().port}.`);
});
