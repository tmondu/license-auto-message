/* Server kiểm tra mã kích hoạt cho extension. Chỉ dùng module có sẵn của Node (>= 18), không cần npm install.
 *
 * Biến môi trường:
 *   ADMIN_KEY  (bắt buộc) khóa quản trị, dùng cho /admin/*
 *   DATA_DIR   thư mục lưu licenses.json (mặc định ./data). Trên Railway hãy gắn Volume và đặt DATA_DIR=/data
 *   PORT       Railway tự đặt
 *
 * Mỗi mã: { code, label, createdAt, expiresAt, revoked, maxPages, pageIds[], lastSeen, checks }
 * Lần kiểm tra đầu tiên mã được GẮN vào ID Page của khách; Page khác dùng mã đó sẽ bị từ chối.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "";
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "licenses.json");

if (!ADMIN_KEY || ADMIN_KEY.length < 12) {
  console.error("Thiếu ADMIN_KEY (>= 12 ký tự). Dừng.");
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });

let db = { licenses: {} };
try {
  db = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch (_) {
  /* chưa có file: bắt đầu rỗng */
}
function save() {
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, FILE);
}

const DAY = 86400000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // bỏ các ký tự dễ nhầm: 0 O 1 I
function newCode() {
  const part = () => Array.from(crypto.randomBytes(4), (b) => ALPHABET[b % ALPHABET.length]).join("");
  return "EXA-" + part() + "-" + part() + "-" + part();
}
const normCode = (c) => String(c || "").trim().toUpperCase();

// Giới hạn tần suất theo IP để chống dò mã.
const hits = new Map();
function limited(ip, max) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > max;
}
setInterval(() => hits.clear(), 10 * 60000).unref();

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "content-type,x-admin-key",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 20000) {
        reject(new Error("quá lớn"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error("JSON sai"));
      }
    });
  });
}

function adminOk(req) {
  const k = String(req.headers["x-admin-key"] || "");
  const a = Buffer.from(k);
  const b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verify(codeIn, pageIdIn) {
  const code = normCode(codeIn);
  const pageId = String(pageIdIn || "").trim();
  const lic = db.licenses[code];
  if (!lic) return { ok: false, reason: "Mã không đúng." };
  if (lic.revoked) return { ok: false, reason: "Mã đã bị thu hồi. Liên hệ nhà cung cấp." };
  if (lic.expiresAt && Date.now() > lic.expiresAt) return { ok: false, reason: "Mã đã hết hạn. Liên hệ nhà cung cấp để gia hạn." };
  if (!pageId) return { ok: false, reason: "Không xác định được Page đang mở. Hãy mở hộp thư của Page rồi thử lại." };
  if (!lic.pageIds.includes(pageId)) {
    if (lic.pageIds.length >= lic.maxPages) {
      return { ok: false, reason: "Mã này đã được dùng cho Page khác." };
    }
    lic.pageIds.push(pageId);
  }
  lic.lastSeen = Date.now();
  lic.checks = (lic.checks || 0) + 1;
  save();
  return { ok: true, expiresAt: lic.expiresAt || null };
}

const server = http.createServer(async (req, res) => {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const url = new URL(req.url, "http://x");
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });

    if (req.method === "POST" && url.pathname === "/verify") {
      if (limited(ip, 30)) return send(res, 429, { ok: false, reason: "Thử quá nhiều lần, đợi một phút." });
      const b = await readBody(req);
      return send(res, 200, verify(b.code, b.pageId));
    }

    if (url.pathname.startsWith("/admin/")) {
      if (limited(ip, 60)) return send(res, 429, { ok: false, error: "quá nhiều yêu cầu" });
      if (!adminOk(req)) return send(res, 401, { ok: false, error: "sai khóa quản trị" });

      if (req.method === "GET" && url.pathname === "/admin/list") {
        const list = Object.values(db.licenses).map((l) => ({
          ...l,
          createdAt: new Date(l.createdAt).toISOString(),
          expiresAt: l.expiresAt ? new Date(l.expiresAt).toISOString() : null,
          lastSeen: l.lastSeen ? new Date(l.lastSeen).toISOString() : null,
        }));
        return send(res, 200, { ok: true, licenses: list });
      }

      const b = await readBody(req);
      if (req.method === "POST" && url.pathname === "/admin/create") {
        const days = Number(b.days);
        let code = newCode();
        while (db.licenses[code]) code = newCode();
        db.licenses[code] = {
          code,
          label: String(b.label || ""),
          createdAt: Date.now(),
          expiresAt: days > 0 ? Date.now() + days * DAY : null, // days = 0 -> không hết hạn
          revoked: false,
          maxPages: Math.max(1, Number(b.maxPages) || 1),
          pageIds: [],
          lastSeen: null,
          checks: 0,
        };
        save();
        return send(res, 200, { ok: true, license: db.licenses[code] });
      }

      const lic = db.licenses[normCode(b.code)];
      if (!lic) return send(res, 404, { ok: false, error: "không tìm thấy mã" });
      if (url.pathname === "/admin/revoke") lic.revoked = true;
      else if (url.pathname === "/admin/restore") lic.revoked = false;
      else if (url.pathname === "/admin/unbind") lic.pageIds = []; // cho phép gắn sang Page khác
      else if (url.pathname === "/admin/extend") {
        const base = Math.max(Date.now(), lic.expiresAt || 0);
        lic.expiresAt = base + (Number(b.days) || 30) * DAY;
      } else return send(res, 404, { ok: false, error: "không có lệnh này" });
      save();
      return send(res, 200, { ok: true, license: lic });
    }

    send(res, 404, { ok: false });
  } catch (e) {
    send(res, 400, { ok: false, error: String(e && e.message ? e.message : e) });
  }
});

server.listen(PORT, () => console.log("License server chạy ở cổng " + PORT + ", dữ liệu: " + FILE));
