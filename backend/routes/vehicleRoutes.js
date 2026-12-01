import { Contract } from 'ethers';
import { rateLimit } from 'express-rate-limit';
import { Router } from 'express';
import { confirm, lookup, publicPassport, reserve, registerVehicle, showGarageMaintenance, showMaintenance, showVehicle } from '../controllers/vehicleController.js';
import { authenticate, requireAdmin, requireGarage } from '../middleware/authenticate.js';

import { z } from 'zod';
import { findVehicleByPlate, publicVehicle } from '../services/vehicleReservation.js';
import { readRegistry } from '../services/contractService.js';
import { HttpError } from '../middleware/errorHandler.js';
import { upload } from '../middleware/upload.js';
import { submitDocument } from '../controllers/documentController.js';

const router = Router();
router.get('/garage/vehicles/lookup',authenticate,requireGarage,async (req,res)=>{
  const vehicle=await findVehicleByPlate(z.string().max(64).parse(req.query.registrationNumber));
  if (!vehicle) throw new HttpError(404,'Aucun véhicule trouvé');
  res.set('Cache-Control','private, no-store').json(vehicle);
});
router.post('/garage/maintenance',authenticate,requireGarage,upload,submitDocument);
router.get('/vehicles/public/:publicId/history',async (req,res)=>{
  const vehicle=await publicVehicle(z.uuid().parse(req.params.publicId));
  const offset=z.coerce.number().int().nonnegative().safe().parse(req.query.offset ?? 0);
  const result=await readRegistry(async (active,provider)=>{
    const contract=active.attach(vehicle.contractAddress);
    const head=await provider.getBlock('latest'), at={blockTag:head.number};
    const count=await contract.getMaintenanceCount(vehicle.vehicleId,at);
    let reader = contract;
    try { await contract.registryVersion(at); }
    catch (error) {
      if (!['BAD_DATA','CALL_EXCEPTION'].includes(error.code)) throw error;
      reader = new Contract(contract.target,['function getMaintenanceRecord(bytes32,uint256) view returns(tuple(uint256 mileage,uint256 timestamp,address garage,uint8 maintenanceType,bytes32 detailsHash))'],provider);
    }
    const records=[];
    const end=BigInt(offset)+50n;
    for (let i=BigInt(offset);i<count && i<end;i++) {
      const r=await reader.getMaintenanceRecord(vehicle.vehicleId,i,at);
      records.push({recordIndex:String(i),mileage:String(r.mileage),garage:r.garage,
        timestamp:Number(r.timestamp),maintenanceType:Number(r.maintenanceType),detailsHash:r.detailsHash,
        status:r.status == null ? 'HISTORICAL' : ['PENDING','APPROVED','REJECTED','EXPIRED','HISTORICAL'][Number(r.status)]});
    }
    if ((await provider.getBlock(head.number))?.hash!==head.hash) throw new HttpError(409,'Le bloc a changé.');
    return {blockHash:head.hash,total:String(count),records};
  });
  res.json(result);
});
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
