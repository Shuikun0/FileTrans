const express = require("express");
const QRCode = require("qrcode");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const net = require("net");
const dns = require("dns").promises;
const { pipeline } = require("stream/promises");
const { Readable, Transform } = require("stream");

const PORT = process.env.PORT || 3847;
const UPLOAD_DIR = path.join(__dirname, "uploads");
const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500MB
const FILE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const metaPath = path.join(UPLOAD_DIR, "_meta.json");

function loadMeta() {
  try {
    return JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch {
    return { files: [] };
  }
}

function saveMeta(meta) {
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
}

function getLocalIP() {
  try {
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      for (const net of iface) {
        if (net.family === "IPv4" && !net.internal) {
          return net.address;
        }
      }
    }
  } catch {
    // sandbox or restricted environments may block networkInterfaces
  }
  return "127.0.0.1";
}

function cleanupExpired() {
  const meta = loadMeta();
  const now = Date.now();
  const kept = [];

  for (const file of meta.files) {
    if (now - file.uploadedAt > FILE_TTL_MS) {
      const filePath = path.join(UPLOAD_DIR, file.storedName);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } else {
      kept.push(file);
    }
  }

  if (kept.length !== meta.files.length) {
    meta.files = kept;
    saveMeta(meta);
  }
}

setInterval(cleanupExpired, 60 * 60 * 1000);
cleanupExpired();

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename(_req, file, cb) {
    const id = crypto.randomBytes(8).toString("hex");
    const ext = path.extname(file.originalname);
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
});

function isPrivateIP(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1") return true;
    if (lower.startsWith("fe80:")) return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (lower.startsWith("::ffff:")) {
      const v4 = lower.slice(7);
      if (net.isIPv4(v4)) return isPrivateIP(v4);
    }
  }
  return false;
}

async function assertPublicUrl(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error("链接格式无效");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("仅支持 http / https 链接");
  }

  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) {
    throw new Error("不允许访问本地地址");
  }

  if (net.isIP(host)) {
    if (isPrivateIP(host)) throw new Error("不允许访问内网地址");
    return url;
  }

  const { address } = await dns.lookup(host);
  if (isPrivateIP(address)) throw new Error("不允许访问内网地址");
  return url;
}

function parseFilename(contentDisposition, urlPath) {
  if (contentDisposition) {
    const star = contentDisposition.match(/filename\*=UTF-8''([^;\s]+)/i);
    if (star) {
      try {
        return decodeURIComponent(star[1]);
      } catch {
        return star[1];
      }
    }
    const quoted = contentDisposition.match(/filename="([^"]+)"/i);
    if (quoted) return quoted[1];
    const plain = contentDisposition.match(/filename=([^;\s]+)/i);
    if (plain) return plain[1].replace(/['"]/g, "");
  }

  const base = path.basename(decodeURIComponent(urlPath.split("?")[0]));
  if (base && base !== "/") return base;
  return `download-${Date.now()}`;
}

function registerFile(name, storedName, size, source = "desktop") {
  const meta = loadMeta();
  const entry = {
    id: path.parse(storedName).name,
    name,
    storedName,
    size,
    source,
    uploadedAt: Date.now(),
  };
  meta.files.push(entry);
  saveMeta(meta);
  return {
    id: entry.id,
    name: entry.name,
    size: entry.size,
    source: entry.source,
  };
}

function getUploadSource(req) {
  return req.get("x-source") === "mobile" ? "mobile" : "desktop";
}

async function downloadFromUrl(urlString) {
  let current = urlString.trim();
  const maxRedirects = 8;

  for (let i = 0; i <= maxRedirects; i++) {
    const url = await assertPublicUrl(current);
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": "FileTrans/1.0" },
      signal: AbortSignal.timeout(120000),
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location) throw new Error("重定向缺少目标地址");
      current = new URL(location, url).href;
      continue;
    }

    if (!res.ok) {
      throw new Error(`下载失败：HTTP ${res.status}`);
    }

    const contentLength = Number(res.headers.get("content-length") || 0);
    if (contentLength > MAX_FILE_SIZE) {
      throw new Error(`文件超过 ${MAX_FILE_SIZE / 1024 / 1024}MB 限制`);
    }

    const filename = parseFilename(
      res.headers.get("content-disposition"),
      url.pathname
    );
    const id = crypto.randomBytes(8).toString("hex");
    const ext = path.extname(filename) || "";
    const storedName = `${id}${ext}`;
    const destPath = path.join(UPLOAD_DIR, storedName);

    if (!res.body) throw new Error("无法读取响应内容");

    let size = 0;
    const limiter = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        if (size > MAX_FILE_SIZE) {
          cb(new Error(`文件超过 ${MAX_FILE_SIZE / 1024 / 1024}MB 限制`));
          return;
        }
        cb(null, chunk);
      },
    });
    const writeStream = fs.createWriteStream(destPath);

    try {
      await pipeline(Readable.fromWeb(res.body), limiter, writeStream);
    } catch (err) {
      writeStream.destroy();
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      throw err;
    }

    const file = registerFile(filename, storedName, size);
    return file;
  }

  throw new Error("重定向次数过多");
}

const app = express();
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));

function getMobileUrl(req) {
  const ip = getLocalIP();
  const proto = req.protocol;
  return `${proto}://${ip}:${PORT}/m.html`;
}

app.get("/api/info", (req, res) => {
  const ip = getLocalIP();
  const host = req.get("host") || `${ip}:${PORT}`;
  const proto = req.protocol;
  res.json({
    port: PORT,
    localUrl: `${proto}://${ip}:${PORT}`,
    mobileUrl: getMobileUrl(req),
    host,
  });
});

app.get("/api/qrcode", async (req, res) => {
  try {
    const mobileUrl = getMobileUrl(req);
    const png = await QRCode.toBuffer(mobileUrl, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0f1117ff", light: "#ffffffff" },
    });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "no-cache");
    res.send(png);
  } catch (err) {
    res.status(500).json({ error: "二维码生成失败" });
  }
});

app.get("/api/files", (_req, res) => {
  cleanupExpired();
  const meta = loadMeta();
  res.json({
    files: meta.files
      .slice()
      .sort((a, b) => b.uploadedAt - a.uploadedAt)
      .map((f) => ({
        id: f.id,
        name: f.name,
        size: f.size,
        source: f.source || "desktop",
        uploadedAt: f.uploadedAt,
      })),
  });
});

app.post("/api/upload", upload.array("files", 20), (req, res) => {
  if (!req.files?.length) {
    return res.status(400).json({ error: "没有收到文件" });
  }

  const source = getUploadSource(req);
  const added = req.files.map((file) =>
    registerFile(file.originalname, file.filename, file.size, source)
  );

  res.json({ ok: true, files: added });
});

app.post("/api/fetch-url", async (req, res) => {
  const url = req.body?.url;
  if (!url || typeof url !== "string") {
    return res.status(400).json({ error: "请提供下载链接" });
  }

  try {
    const file = await downloadFromUrl(url);
    res.json({ ok: true, files: [file] });
  } catch (err) {
    res.status(400).json({ error: err.message || "下载失败" });
  }
});

const IMAGE_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

function isPreviewableImage(name) {
  return /\.(jpe?g|png|gif|webp|bmp|svg|heic|heif)$/i.test(name);
}

function getFileRecord(id) {
  const meta = loadMeta();
  const file = meta.files.find((f) => f.id === id);
  if (!file) return null;
  const filePath = path.join(UPLOAD_DIR, file.storedName);
  if (!fs.existsSync(filePath)) return null;
  return { file, filePath };
}

app.get("/api/preview/:id", (req, res) => {
  const record = getFileRecord(req.params.id);
  if (!record) {
    return res.status(404).json({ error: "文件不存在或已过期" });
  }

  if (!isPreviewableImage(record.file.name)) {
    return res.status(400).json({ error: "该文件不支持预览" });
  }

  const ext = path.extname(record.file.name).toLowerCase();
  const mime = IMAGE_MIME[ext] || "application/octet-stream";
  res.setHeader("Content-Type", mime);
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(record.filePath);
});

app.get("/api/download/:id", (req, res) => {
  const record = getFileRecord(req.params.id);
  if (!record) {
    return res.status(404).json({ error: "文件不存在或已过期" });
  }

  res.download(record.filePath, record.file.name);
});

app.delete("/api/files/:id", (req, res) => {
  const meta = loadMeta();
  const idx = meta.files.findIndex((f) => f.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: "文件不存在" });
  }

  const [removed] = meta.files.splice(idx, 1);
  const filePath = path.join(UPLOAD_DIR, removed.storedName);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  saveMeta(meta);
  res.json({ ok: true });
});

const server = app.listen(PORT, "0.0.0.0", () => {
  const ip = getLocalIP();
  console.log("");
  console.log("  FileTrans 已启动");
  console.log(`  电脑端: http://localhost:${PORT}`);
  console.log(`  手机端: http://${ip}:${PORT}/m.html`);
  console.log("  请确保手机和电脑在同一 WiFi");
  console.log("");
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error("");
    console.error(`  端口 ${PORT} 已被占用（可能 FileTrans 已在运行）`);
    console.error("");
    console.error("  处理方式：");
    console.error(`    1. 直接打开 http://localhost:${PORT} 使用现有服务`);
    console.error(`    2. 或结束旧进程后重试：lsof -ti :${PORT} | xargs kill`);
    console.error(`    3. 或换端口启动：PORT=3848 npm start`);
    console.error("");
    process.exit(1);
  }
  throw err;
});
