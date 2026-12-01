import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { appOrigin } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import adminRoutes from './routes/adminRoutes.js';
import authRoutes from './routes/authRoutes.js';
import blockchainRoutes from './routes/blockchainRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import garageRoutes from './routes/garageRoutes.js';
import ownerDecisionRoutes from './routes/ownerDecisionRoutes.js';
import vehicleRoutes from './routes/vehicleRoutes.js';

const app = express();

app.use(helmet());
app.use(cors({ origin: [appOrigin] }));
// Les lectures d'indexation et de suivi sont régulièrement interrogées par le navigateur.
const limits = {
  standardHeaders:'draft-7', legacyHeaders:false,
  message:{error:'Trop de requêtes. Réessayez plus tard.'},
};
app.use(rateLimit({ ...limits, windowMs:60_000, limit:120 }));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  skip:req => ['GET','HEAD','OPTIONS'].includes(req.method),
  ...limits,
}));
app.use(express.json({ limit: '100kb' }));

app.get('/api/v1/health', (_req, res) => {
  res.json({ service: 'AutoTrust', status: 'ok' });
});

app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/blockchain', blockchainRoutes);
app.use('/api/v1/documents', documentRoutes);
app.use('/api/v1/owner', ownerDecisionRoutes);
app.use('/api/v1', vehicleRoutes);
app.use('/api/v1/garages', garageRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
