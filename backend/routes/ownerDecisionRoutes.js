import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { getDatabase } from '../database/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import { ownerDashboard, canAccessOwner } from '../services/ownerDashboard.js';
import { findOwnerProfile, ownerProfile, saveOwner } from '../services/ownerIdentity.js';
import {
  accessReview,
  prepareReview,
  submitReview,
  reviewStatus,
  reviewDocument,
} from '../controllers/ownerDecisionController.js';

const router = Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.use(authenticate);
router.get('/dashboard', async (req, res) => res.json(await ownerDashboard(req.user.address)));
router.route('/profile')
  .all(async (req, _res, next) => {
    if (!(await canAccessOwner(req.user.address))) {
      throw new HttpError(403, 'Aucun véhicule enregistré pour ce portefeuille.');
    }
    next();
  })
  .get((req, res) => {
    res.json({ owner: findOwnerProfile(getDatabase(), req.user.address) });
  })
  .put((req, res) => {
    const wallet = req.user.address;
    const profile = ownerProfile.parse(req.body);
    const db = getDatabase();
    const owner = db.transaction(() => {
      saveOwner(db, { ...profile, wallet });
      return findOwnerProfile(db, wallet);
    }).immediate();
    res.json({ owner });
  });
router.get('/requests/:requestId', accessReview);
router.post('/requests/:requestId/typed-data', prepareReview);
router.post('/requests/:requestId/submit', submitReview);
router.get('/requests/:requestId/document', reviewDocument);
router.get('/requests/:requestId/status', reviewStatus);
export default router;
