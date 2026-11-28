import { Router } from 'express';
import { checkDocument, downloadDocument, submitDocument } from '../controllers/documentController.js';
import { authenticate, requireGarage } from '../middleware/authenticate.js';
import { upload } from '../middleware/upload.js';

const router = Router();
router.post('/', authenticate, requireGarage, upload, submitDocument);
router.get('/:id/download', authenticate, downloadDocument);
router.get('/:id/verify', checkDocument);

export default router;
