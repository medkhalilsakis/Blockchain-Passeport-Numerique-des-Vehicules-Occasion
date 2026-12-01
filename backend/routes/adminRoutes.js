import { prepareOwnerAssignment, updateOwnerContact } from '../services/vehicleReservation.js';
import { findOwnerProfile, ownerIdentity } from '../services/ownerIdentity.js';
import { disputes } from '../services/maintenanceRequestService.js';
import { registryAddress } from '../config/ethereum.js';
import { Router } from 'express';
import { z } from 'zod';
import { getDatabase } from '../database/connection.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';
import { archiveVehicle, listAdminVehicles, updateVehicleMetadata } from '../services/vehicleService.js';
import { vehicleMetadata, walletAddress } from '../utils/validation.js';

import { registerGarage, removeGarage, showAdminGarages } from '../controllers/garageController.js';
import { reserve } from '../controllers/vehicleController.js';
const router = Router();
router.get('/garages',authenticate,requireAdmin,showAdminGarages);
router.post('/garages',authenticate,requireAdmin,registerGarage);
router.delete('/garages/:walletAddress', authenticate, requireAdmin, removeGarage);
router.post('/vehicles/reservations',authenticate,requireAdmin,reserve);
router.get('/owners/:wallet', authenticate, requireAdmin, (req, res) => {
  const wallet = walletAddress.parse(req.params.wallet);
  res.set('Cache-Control', 'private, no-store').json({ owner: findOwnerProfile(getDatabase(), wallet) });
});
const vehicleListQuery = z.strictObject({
  q: z.string().trim().max(66).default(''),
  ownership: z.enum(['OWNER_PENDING','OWNER_CONFIRMED','UNVERIFIED']).optional(),
  page: z.coerce.number().int().positive().default(1),
});
const vehiclePatch = vehicleMetadata.partial().refine(input => Object.keys(input).length > 0, 'Aucun champ à modifier.');

router.get('/vehicles', authenticate, requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { q, page, ownership } = vehicleListQuery.parse(req.query);
  res.json(await listAdminVehicles(q, page, ownership));
});

router.post('/vehicles/:publicId/owner-assignment',authenticate,requireAdmin,async(req,res)=>{
  const input=z.strictObject({owner:ownerIdentity,registrationNumber:z.string().max(64)}).parse(req.body);
  res.set('Cache-Control','no-store').json(await prepareOwnerAssignment(z.uuid().parse(req.params.publicId),input));
});

router.put('/vehicles/:publicId/owner-contact',authenticate,requireAdmin,async(req,res)=>{
  await updateOwnerContact(z.uuid().parse(req.params.publicId),ownerIdentity.parse(req.body));
  res.status(204).end();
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

router.get('/disputes',authenticate,requireAdmin,(_req,res)=>res.set('Cache-Control','no-store').json(disputes()));

router.get('/dashboard', authenticate, requireAdmin, (_req, res) => {
  const db = getDatabase();
  const overview = db.transaction(() => ({
    disputes: disputes(),
    transactions: db.prepare('SELECT action, tx, log_index AS logIndex, block_number AS blockNumber FROM AUDIT_LOGS WHERE registry=? COLLATE NOCASE ORDER BY block_number DESC,log_index DESC LIMIT 20').all(registryAddress),
    registeredGarages: db.prepare(`SELECT COUNT(*) FROM GARAGES g WHERE NOT EXISTS (
      SELECT 1 FROM REGISTRY_GARAGES r WHERE r.wallet_address = g.wallet_address AND r.archived_at IS NOT NULL
    )`).pluck().get(),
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
