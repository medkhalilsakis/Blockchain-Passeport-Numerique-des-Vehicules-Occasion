import { Router } from 'express';
import { getDatabase } from '../database/connection.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';

const router = Router();

router.get('/dashboard', authenticate, requireAdmin, (_req, res) => {
  const db = getDatabase();
  const overview = db.transaction(() => ({
    registeredGarages: db.prepare('SELECT COUNT(*) FROM GARAGES').pluck().get(),
    vehicles: db.prepare("SELECT COUNT(*) FROM VEHICLES WHERE status != 'pending'").pluck().get(),
    recentMaintenance: db.prepare(`
      SELECT v.public_id, m.vehicle_id AS vehicleId, v.brand, v.model, m.garage_wallet AS garageWallet,
        g.name AS garageName, m.maintenance_type AS maintenanceType,
        CAST(m.mileage AS TEXT) AS mileage, m.block_timestamp AS blockTimestamp,
        m.transaction_hash AS transactionHash, m.log_index AS logIndex
      FROM MAINTENANCE_RECORDS AS m
      LEFT JOIN VEHICLES AS v ON v.vehicle_id = m.vehicle_id
      LEFT JOIN GARAGES AS g ON g.wallet_address = m.garage_wallet
      ORDER BY m.block_timestamp DESC, m.id DESC LIMIT 8
    `).all(),
  }))();
  res.set('Cache-Control', 'no-store').json(overview);
});

export default router;
