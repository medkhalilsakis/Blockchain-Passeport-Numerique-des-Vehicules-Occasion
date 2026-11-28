import { Router } from 'express';
import { getBlockchainStatus } from '../controllers/blockchainController.js';

const router = Router();
router.get('/status', getBlockchainStatus);

export default router;
