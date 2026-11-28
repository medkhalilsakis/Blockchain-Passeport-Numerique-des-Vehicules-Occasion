import multer from 'multer';
import { ZodError } from 'zod';

const clientMessages = {
  'entity.parse.failed': 'Corps JSON invalide.',
  'entity.too.large': 'Corps de requête trop volumineux.',
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Le fichier dépasse 5 Mio.' });
    return res.status(400).json({ error: 'Le formulaire doit contenir un fichier file et un champ vehicleId.' });
  }

  if (error instanceof ZodError) {
    const fields = error.issues.map(issue => issue.path.join('.') || 'body');
    return res.status(400).json({ error: 'Données de requête invalides.', fields });
  }

  const code = error.status ?? error.statusCode;
  const status = Number.isInteger(code) && code >= 400 && code <= 599 ? code : 500;

  if (status >= 500) {
    console.error(error);
    const message = error instanceof HttpError ? error.message : 'Erreur interne du serveur.';
    return res.status(status).json({ error: message });
  }

  const message = error instanceof HttpError ? error.message : clientMessages[error.type];
  return res.status(status).json({ error: message ?? 'Requête refusée.' });
}
