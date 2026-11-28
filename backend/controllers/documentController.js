import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { createDocument, openDownload, verifyDocument } from '../services/documentService.js';
import { vehicleId } from '../utils/validation.js';

const uploadFields = z.strictObject({ vehicleId, description: z.string().trim().min(1).max(1000).optional() });
const documentParams = z.object({ id: z.uuid().toLowerCase() });

export async function submitDocument(req, res) {
  const fields = uploadFields.parse(req.body);
  const { reused, ...document } = await createDocument(fields.vehicleId, req.user.address, req.file, fields.description);
  res.status(reused ? 200 : 201).set('Cache-Control', 'no-store').json(document);
}

export async function downloadDocument(req, res) {
  const { id } = documentParams.parse(req.params);
  const { handle, filename, mimeType } = await openDownload(id, req.user.address);
  try {
    res.set('Cache-Control', 'private, no-store').attachment(filename).type(mimeType);
    await pipeline(handle.createReadStream(), res);
  } finally {
    await handle.close();
  }
}

export async function checkDocument(req, res) {
  const { id } = documentParams.parse(req.params);
  const result = await verifyDocument(id);
  res.status(result.integrity === 'missing' ? 404 : 200).set('Cache-Control', 'no-store').json(result);
}
