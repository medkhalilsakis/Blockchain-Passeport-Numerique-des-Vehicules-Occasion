import { Router } from 'express';
import { currentUser, requestNonce, verifySignature } from '../controllers/authController.js';
import { authenticate } from '../middleware/authenticate.js';

const router = Router();
router.post('/nonce', requestNonce);
router.post('/verify', verifySignature);
router.get('/me', authenticate, currentUser);

export default router;
