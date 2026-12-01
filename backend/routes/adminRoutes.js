import { Router } from 'express';
import { z } from 'zod';
import { getDatabase } from '../database/connection.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';
import { archiveVehicle, listAdminVehicles, updateVehicleMetadata } from '../services/vehicleService.js';
import { findOwnerProfile } from '../services/ownerProfiles.js';
import { vehicleMetadata, walletAddress } from '../utils/validation.js';

const router = Router();
const vehicleListQuery = z.strictObject({
  q: z.string().trim().max(66).default(''),
  page: z.coerce.number().int().positive().default(1),
});
const vehiclePatch = vehicleMetadata.partial().refine(input => Object.keys(input).length > 0, 'Aucun champ à modifier.');

router.get('/owners/:address', authenticate, requireAdmin, (req, res) => {
  const address = walletAddress.parse(req.params.address);
  res.set('Cache-Control', 'private, no-store').json({ profile: findOwnerProfile(getDatabase(), address) ?? null });
});

router.get('/vehicles', authenticate, requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { q, page } = vehicleListQuery.parse(req.query);
  res.json(await listAdminVehicles(q, page));
});

router.patch('/vehicles/:publicId', authenticate, requireAdmin, (req, res) => {
  const id = z.uuid().parse(req.params.publicId);
  updateVehicleMetadata(id, vehiclePatch.parse(req.body));
  res.status(204).end();
});

router.delete('/vehicles/:publicId', authenticate, requireAdmin, (req, res) => {
  archiveVehicle(z.uuid().parse(req.params.publicId));
  res.status(204).end();
});

router.get('/dashboard', authenticate, requireAdmin, (_req, res) => {
  const db = getDatabase();
  const overview = db.transaction(() => ({
    registeredGarages: db.prepare('SELECT COUNT(*) FROM GARAGES').pluck().get(),
    vehicles: db.prepare("SELECT COUNT(*) FROM VEHICLES WHERE status != 'pending' AND archived_at IS NULL").pluck().get(),
    recentMaintenance: db.prepare(`
      SELECT v.public_id, m.vehicle_id AS vehicleId, v.brand, v.model, m.garage_wallet AS garageWallet,
        g.name AS garageName, m.maintenance_type AS maintenanceType,
        CAST(m.mileage AS TEXT) AS mileage, m.block_timestamp AS blockTimestamp,
        m.transaction_hash AS transactionHash, m.log_index AS logIndex
      FROM MAINTENANCE_RECORDS AS m
      LEFT JOIN VEHICLES AS v ON v.vehicle_id = m.vehicle_id AND v.archived_at IS NULL
      LEFT JOIN GARAGES AS g ON g.wallet_address = m.garage_wallet
      ORDER BY m.block_timestamp DESC, m.id DESC LIMIT 8
    `).all(),
  }))();
  res.set('Cache-Control', 'no-store').json(overview);
});

export default router;
