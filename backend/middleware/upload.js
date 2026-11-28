import multer from 'multer';
import { HttpError } from './errorHandler.js';

const pngHeader = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');
const jpegHeader = Buffer.from([0xff, 0xd8, 0xff]);
const jpegScan = Buffer.from([0xff, 0xda]);
const jpegEnd = Buffer.from([0xff, 0xd9]);

const formats = new Map([
  ['application/pdf', bytes => /^%PDF-\d\.\d\s/.test(bytes.toString('latin1', 0, 12))
    && bytes.includes('%%EOF', Math.max(0, bytes.length - 1024))],
  ['image/png', bytes => bytes.subarray(0, pngHeader.length).equals(pngHeader)
    && bytes.includes(pngEnd, 33)],
  ['image/jpeg', bytes => {
    const scan = bytes.indexOf(jpegScan, 2);
    return bytes.subarray(0, 3).equals(jpegHeader) && scan !== -1 && bytes.lastIndexOf(jpegEnd) > scan;
  }],
]);

const receive = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { files: 1, fields: 2, parts: 3, fileSize: 5 * 1024 * 1024, fieldSize: 4096, fieldNameSize: 32 },
  fileFilter(_req, file, done) {
    if (!formats.has(file.mimetype)) return done(new HttpError(415, 'Formats acceptés : PDF, JPEG et PNG.'));
    if (/[\\/\p{Cc}\p{Cf}]/u.test(file.originalname)) return done(new HttpError(400, 'Nom de fichier invalide.'));
    done(null, true);
  },
}).single('file');

export function upload(req, res, next) {
  if (!req.is('multipart/form-data')) throw new HttpError(415, 'Un formulaire multipart/form-data est requis.');
  receive(req, res, error => {
    if (error instanceof multer.MulterError || error instanceof HttpError) return next(error);
    if (error) return next(new HttpError(400, 'Formulaire multipart illisible.'));
    if (!req.file) return next(new HttpError(400, 'Le champ file doit contenir un fichier.'));
    if (!formats.get(req.file.mimetype)(req.file.buffer)) {
      return next(new HttpError(415, 'Le contenu du fichier ne correspond pas au type annoncé.'));
    }
    next();
  });
}
