const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const EXT_OK = { jpg: ['.jpg', '.jpeg'], png: ['.png'], webp: ['.webp'] };
const MAX_BYTES = 5 * 1024 * 1024;
const FILENAME_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

function makeUpload(uploadDir) {
  fs.mkdirSync(uploadDir, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.${TYPES[file.mimetype]}`),
    }),
    limits: { fileSize: MAX_BYTES, files: 1 },
    fileFilter: (req, file, cb) => {
      const ext = TYPES[file.mimetype];
      const ok = ext && EXT_OK[ext].includes(path.extname(file.originalname).toLowerCase());
      cb(ok ? null : new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'picture'), Boolean(ok));
    },
  }).single('picture');
}

/** Check the file's first bytes really are JPEG / PNG / WebP. */
function hasImageMagic(filePath, ext) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  if (ext === 'jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === 'png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (ext === 'webp') return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

module.exports = { makeUpload, hasImageMagic, FILENAME_RE, MAX_BYTES };
