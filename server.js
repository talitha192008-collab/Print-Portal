require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const path = require("path");

const required = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_TOKEN"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}
const app = express();
app.set("trust proxy", 1);
app.use(helmet());
const allowedOrigins = (process.env.FRONTEND_ORIGIN || "").split(",").map(s => s.trim()).filter(Boolean);
app.use(cors({
  origin(origin, cb) {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error("Origin not allowed"));
  }
}));
app.use(express.json({ limit: "100kb" }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const bucket = process.env.SUPABASE_BUCKET || "print-pdfs";
const maxBytes = (Number(process.env.MAX_FILE_MB) || 20) * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1 },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (file.mimetype !== "application/pdf" || ext !== ".pdf") return cb(new Error("Only PDF files are accepted."));
    cb(null, true);
  }
});
const orderLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: "draft-7", legacyHeaders: false });
const adminAuth = (req, res, next) => {
  const token = req.get("x-admin-token");
  const expected = process.env.ADMIN_TOKEN;
  if (!token || token.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
};

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true, service: "print-portal-api" }); }
  catch { res.status(503).json({ ok: false, error: "Database unavailable" }); }
});

app.post("/api/orders", orderLimiter, upload.single("pdf"), async (req, res) => {
  let uploadedPath;
  try {
    if (!req.file) return res.status(400).json({ error: "Please attach a PDF file." });
    const { customerName, phone, email, copies, paperSize, printType, sides, notes } = req.body;
    const count = Number(copies || 1);
    if (!customerName?.trim() || !phone?.trim()) return res.status(400).json({ error: "Name and phone are required." });
    if (!/^[0-9+\-\s]{8,16}$/.test(phone.trim())) return res.status(400).json({ error: "Enter a valid phone number." });
    if (!Number.isInteger(count) || count < 1 || count > 100) return res.status(400).json({ error: "Copies must be between 1 and 100." });
    if (!["A4","A3"].includes(paperSize) || !["bw","color"].includes(printType) || !["single","double"].includes(sides)) {
      return res.status(400).json({ error: "Invalid print options." });
    }
    const id = crypto.randomUUID();
    uploadedPath = `${new Date().toISOString().slice(0,10)}/${id}.pdf`;
    const { error: storageError } = await supabase.storage.from(bucket).upload(uploadedPath, req.file.buffer, {
      contentType: "application/pdf", upsert: false
    });
    if (storageError) throw storageError;
    const result = await pool.query(
      `INSERT INTO orders
       (customer_name, phone, email, copies, paper_size, print_type, sides, notes, file_path, original_filename, file_size)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id, status, created_at`,
      [customerName.trim().slice(0,120), phone.trim().slice(0,30), (email || "").trim().slice(0,160) || null,
       count, paperSize, printType, sides, (notes || "").trim().slice(0,1000) || null,
       uploadedPath, path.basename(req.file.originalname).slice(0,200), req.file.size]
    );
    res.status(201).json({ message: "Order submitted successfully.", order: result.rows[0] });
  } catch (err) {
    if (uploadedPath) await supabase.storage.from(bucket).remove([uploadedPath]).catch(() => {});
    console.error("Order creation failed:", err.message);
    res.status(500).json({ error: "Could not submit order. Please try again." });
  }
});

app.get("/api/admin/orders", adminAuth, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, customer_name, phone, email, copies, paper_size, print_type, sides, notes,
       original_filename, file_size, status, payment_status, created_at
       FROM orders ORDER BY created_at DESC LIMIT 300`
    );
    res.json({ orders: result.rows });
  } catch (err) { console.error(err); res.status(500).json({ error: "Could not load orders." }); }
});

app.patch("/api/admin/orders/:id", adminAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { status, paymentStatus } = req.body || {};
  const statuses = ["pending","accepted","printing","ready","completed","cancelled"];
  const payments = ["unpaid","paid"];
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid order ID." });
  if (!statuses.includes(status) && !payments.includes(paymentStatus)) return res.status(400).json({ error: "No valid update supplied." });
  try {
    const result = await pool.query(
      `UPDATE orders SET
       status = COALESCE($2, status),
       payment_status = COALESCE($3, payment_status),
       updated_at = NOW()
       WHERE id = $1
       RETURNING id, status, payment_status`,
      [id, statuses.includes(status) ? status : null, payments.includes(paymentStatus) ? paymentStatus : null]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Order not found." });
    res.json({ order: result.rows[0] });
  } catch (err) { console.error(err); res.status(500).json({ error: "Could not update order." }); }
});

app.get("/api/admin/orders/:id/pdf", adminAuth, async (req, res) => {
  try {
    const result = await pool.query("SELECT file_path FROM orders WHERE id = $1", [Number(req.params.id)]);
    if (!result.rowCount) return res.status(404).json({ error: "Order not found." });
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(result.rows[0].file_path, 60);
    if (error) throw error;
    res.json({ url: data.signedUrl, expiresIn: 60 });
  } catch (err) { console.error(err); res.status(500).json({ error: "Could not create PDF link." }); }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "PDF exceeds the upload size limit." : "Invalid upload." });
  if (err.message === "Only PDF files are accepted.") return res.status(400).json({ error: err.message });
  console.error(err.message);
  res.status(500).json({ error: "Server error." });
});
const port = process.env.PORT || 10000;
app.listen(port, () => console.log(`Print Portal API listening on ${port}`));
