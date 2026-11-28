import { Router } from 'express';
import { registerVehicle, showGarageMaintenance, showMaintenance, showVehicle } from '../controllers/vehicleController.js';
import { authenticate, requireAdmin, requireGarage } from '../middleware/authenticate.js';

const router = Router();
router.post('/vehicles', authenticate, requireAdmin, registerVehicle);
router.get('/vehicles/:vehicleId', showVehicle);
router.get('/maintenance', authenticate, requireGarage, showGarageMaintenance);
router.get('/maintenance/:vehicleId', (req, res, next) => {
  if (req.get('Authorization')) return authenticate(req, res, next);
  next();
}, showMaintenance);

export default router;
