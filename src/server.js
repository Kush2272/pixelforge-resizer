const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const morgan = require("morgan");
const multer = require("multer");
const sharp = require("sharp");
const { PDFDocument } = require("pdf-lib");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

const IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const SUPPORTED_MIME_TYPES = new Set([...IMAGE_MIME_TYPES, "application/pdf"]);
const OUTPUT_FORMATS = new Set(["jpeg", "png", "webp"]);
const REQUESTED_IMAGE_FORMATS = new Set(["auto", "jpeg", "png", "webp"]);
const IMAGE_MODES = new Set(["dimensions", "compress"]);

app.use(helmet());
app.use(morgan("tiny"));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/resize", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded." });
    }

    if (!SUPPORTED_MIME_TYPES.has(req.file.mimetype)) {
      return res.status(400).json({
        error: "Unsupported file type. Upload JPEG, PNG, WEBP, or PDF.",
      });
    }

    if (req.file.mimetype === "application/pdf") {
      return await resizePdf(req, res);
    }

    return await resizeImage(req, res);
  } catch (error) {
    return next(error);
  }
});

async function resizeImage(req, res) {
  const imageMode = (req.body.imageMode || "dimensions").toLowerCase();
  const width = parsePositiveInt(req.body.width, "width");
  const height = parsePositiveInt(req.body.height, "height");
  const quality = parseQuality(req.body.quality);
  const requestedFormat = (req.body.format || "auto").toLowerCase();
  const sourceFormat = formatFromMimeType(req.file.mimetype);
  let outputFormat = requestedFormat === "auto" ? sourceFormat : requestedFormat;

  if (!IMAGE_MODES.has(imageMode)) {
    return res.status(400).json({
      error: "Invalid image mode. Allowed: dimensions, compress.",
    });
  }

  if (!REQUESTED_IMAGE_FORMATS.has(requestedFormat)) {
    return res.status(400).json({
      error: "Invalid output format. Allowed formats: auto, jpeg, png, webp.",
    });
  }

  if (imageMode === "dimensions" && !width && !height) {
    return res.status(400).json({
      error: "Set at least one dimension (width or height).",
    });
  }

  const imagePipeline = sharp(req.file.buffer);
  if (imageMode === "dimensions") {
    imagePipeline.resize({
      width: width || null,
      height: height || null,
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  let resizedBuffer = await encodeImage(imagePipeline, outputFormat, quality);
  if (imageMode === "compress") {
    resizedBuffer = await compressToSmaller(
      req.file.buffer,
      outputFormat,
      quality,
      req.file.buffer.length
    );

    if (requestedFormat === "auto" && resizedBuffer.length >= req.file.buffer.length) {
      resizedBuffer = req.file.buffer;
      outputFormat = sourceFormat;
      res.setHeader("X-Resize-Note", "Could not reduce further. Returned original file.");
    }
  }

  const originalBaseName = path.parse(req.file.originalname).name;
  const outputFilename = `${sanitizeFilename(originalBaseName)}-resized.${outputFormat}`;

  res.setHeader("Content-Type", mimeTypeForImageFormat(outputFormat));
  res.setHeader("Content-Disposition", `attachment; filename="${outputFilename}"`);
  return res.send(resizedBuffer);
}

async function resizePdf(req, res) {
  const scale = parseScale(req.body.scale);
  if (scale === null) {
    return res.status(400).json({
      error: "Invalid scale. Use a number between 0.1 and 1.",
    });
  }

  const sourcePdf = await PDFDocument.load(req.file.buffer);
  const pages = sourcePdf.getPages();

  if (pages.length === 0) {
    return res.status(400).json({ error: "PDF has no pages." });
  }

  for (const page of pages) {
    const { width, height } = page.getSize();
    page.scaleContent(scale, scale);
    page.scaleAnnotations(scale, scale);
    page.setSize(width * scale, height * scale);
  }

  const outputBuffer = await sourcePdf.save();
  const originalBaseName = path.parse(req.file.originalname).name;
  const outputFilename = `${sanitizeFilename(originalBaseName)}-resized.pdf`;

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${outputFilename}"`);
  return res.send(Buffer.from(outputBuffer));
}

function parsePositiveInt(value, fieldName) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }

  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) {
    const err = new Error(`Invalid ${fieldName}. Enter a number from 1 to 10000.`);
    err.status = 400;
    throw err;
  }
  return parsed;
}

function parseQuality(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return 80;
  }
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100) {
    const err = new Error("Invalid quality. Enter a number from 1 to 100.");
    err.status = 400;
    throw err;
  }
  return parsed;
}

function parseScale(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return 0.8;
  }
  const parsed = Number.parseFloat(String(value));
  if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 1) {
    return null;
  }
  return parsed;
}

function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9-_]/g, "-").replace(/-+/g, "-");
}

function mimeTypeForImageFormat(format) {
  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}

function formatFromMimeType(mimeType) {
  switch (mimeType) {
    case "image/jpeg":
      return "jpeg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "jpeg";
  }
}

async function compressToSmaller(inputBuffer, format, quality, originalSize) {
  let bestBuffer = await encodeImage(sharp(inputBuffer), format, quality);
  if (bestBuffer.length < originalSize) {
    return bestBuffer;
  }

  for (let q = quality - 10; q >= 30; q -= 10) {
    const candidate = await encodeImage(sharp(inputBuffer), format, q);
    if (candidate.length < bestBuffer.length) {
      bestBuffer = candidate;
    }
    if (bestBuffer.length < originalSize) {
      break;
    }
  }

  return bestBuffer;
}

async function encodeImage(pipeline, format, quality) {
  if (format === "jpeg") {
    return pipeline.jpeg({ quality, mozjpeg: true, progressive: true }).toBuffer();
  }
  if (format === "png") {
    return pipeline
      .png({
        quality,
        compressionLevel: 9,
        effort: 10,
        palette: true,
      })
      .toBuffer();
  }
  if (format === "webp") {
    return pipeline.webp({ quality, effort: 6 }).toBuffer();
  }
  return pipeline.toFormat(format, { quality }).toBuffer();
}

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: "File too large. Maximum size is 25 MB." });
  }

  const status = err.status || 500;
  const response = {
    error: status === 500 ? "Unexpected server error." : err.message,
  };

  if (process.env.NODE_ENV !== "production") {
    response.details = err.message;
  }

  return res.status(status).json(response);
});

app.use((_req, res) => {
  res.status(404).json({ error: "Not found." });
});

app.listen(PORT, () => {
  console.log(`Resizer app running at http://localhost:${PORT}`);
});
