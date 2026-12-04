import multer from 'multer';

const MAX_HARD_FILE_SIZE = 10 * 1024 * 1024; // 10 MB (maximum limit for PDF; photos are checked to be <= 5 MB by the service)

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_HARD_FILE_SIZE,
    files: 1,
  },
});

/** Accepts a single file in a form-data field named `file`. */
export const uploadSingleFile = upload.single('file');