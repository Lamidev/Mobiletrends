const cloudinary = require("cloudinary").v2;
const multer = require("multer");
require("dotenv").config();

// Enforce environment variables without hardcoded fallback secrets
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

const storage = new multer.memoryStorage();

async function imageUploadUtil(file) {
  const result = await cloudinary.uploader.upload(file, {
    resource_type: "image",
  });

  return result;
}

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB max per image
    files: 3,
  },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_IMAGE_MIMES.has(String(file.mimetype || "").toLowerCase())) {
      return cb(null, true);
    }
    return cb(
      new Error("Unsupported file type. Only JPEG, PNG, WebP, and AVIF images are allowed.")
    );
  },
});

module.exports = { upload, imageUploadUtil };
