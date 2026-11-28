import { rateLimit } from 'express-rate-limit';
import { Router } from 'express';
import { confirm, lookup, publicPassport, reserve, registerVehicle, showGarageMaintenance, showMaintenance, showVehicle } from '../controllers/vehicleController.js';
import { authenticate, requireAdmin, requireGarage } from '../middleware/authenticate.js';

const router = Router();
router.post('/vehicles', authenticate, requireAdmin, registerVehicle);
router.post('/vehicles/reservations', authenticate, requireAdmin, reserve);
router.post('/vehicles/reservations/:reservationId/confirm', authenticate, requireAdmin, confirm);
router.get('/vehicles/lookup', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
  rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'Trop de recherches. Réessayez dans une minute.' } }), lookup);
router.get('/vehicles/public/:publicId', publicPassport);
router.get('/vehicles/:vehicleId', showVehicle);
router.get('/maintenance', authenticate, requireGarage, showGarageMaintenance);
router.get('/maintenance/:vehicleId', (req, res, next) => {
  if (req.get('Authorization')) return authenticate(req, res, next);
  next();
}, showMaintenance);

export default router;
