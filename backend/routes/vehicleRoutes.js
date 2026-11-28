import { Router } from 'express';
import { registerVehicle, showMaintenance, showVehicle } from '../controllers/vehicleController.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';

const router = Router();
router.post('/vehicles', authenticate, requireAdmin, registerVehicle);
router.get('/vehicles/:vehicleId', showVehicle);
router.get('/maintenance/:vehicleId', showMaintenance);

export default router;
