import { Router } from 'express';
import { registerGarage, showGarages, updateGarageStatus } from '../controllers/garageController.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';

const router = Router();
router.post('/', authenticate, requireAdmin, registerGarage);
router.get('/', showGarages);
router.patch('/:walletAddress/status', authenticate, requireAdmin, updateGarageStatus);

export default router;
