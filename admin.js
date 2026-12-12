/* Công cụ quản lý mã (chạy trên máy anh).
 *   set SERVER_URL=https://xxx.up.railway.app   set ADMIN_KEY=...
 *   node admin.js create "Tên khách" 30        (30 ngày; 0 = không hết hạn)  [maxPages mặc định 1]
 *   node admin.js list
 *   node admin.js revoke EXA-XXXX-XXXX-XXXX
 *   node admin.js restore EXA-...
 *   node admin.js unbind EXA-...               (cho phép đổi sang Page khác)
 *   node admin.js extend EXA-... 30            (gia hạn thêm 30 ngày)
 */
const base = (process.env.SERVER_URL || "").replace(/\/$/, "");
const key = process.env.ADMIN_KEY || "";
if (!base || !key) {
  console.error("Cần đặt SERVER_URL và ADMIN_KEY (biến môi trường).");
  process.exit(1);
}
const [cmd, a, b, c] = process.argv.slice(2);

async function call(method, p, body) {
  const r = await fetch(base + p, {
    method,
    headers: { "content-type": "application/json", "x-admin-key": key },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || "lỗi " + r.status);
  return j;
}

(async () => {
  if (cmd === "create") {
    const j = await call("POST", "/admin/create", { label: a, days: Number(b || 30), maxPages: Number(c || 1) });
    console.log("Mã mới:", j.license.code);
    console.log("Hết hạn:", j.license.expiresAt ? new Date(j.license.expiresAt).toLocaleString() : "không hết hạn");
  } else if (cmd === "list") {
    const j = await call("GET", "/admin/list");
    j.licenses.forEach((l) =>
      console.log(
        [l.code, l.label, l.revoked ? "THU HỒI" : "ok", "hết hạn " + (l.expiresAt || "-"), "page " + (l.pageIds.join(",") || "-"), "lần kiểm tra " + l.checks, "thấy lần cuối " + (l.lastSeen || "-")].join(" | ")
      )
    );
  } else if (["revoke", "restore", "unbind"].includes(cmd)) {
    await call("POST", "/admin/" + cmd, { code: a });
    console.log("Xong:", cmd, a);
  } else if (cmd === "extend") {
    const j = await call("POST", "/admin/extend", { code: a, days: Number(b || 30) });
    console.log("Hết hạn mới:", new Date(j.license.expiresAt).toLocaleString());
  } else {
    console.log("Lệnh: create | list | revoke | restore | unbind | extend (xem đầu file)");
  }
})().catch((e) => {
  console.error("LỖI:", e.message);
  process.exit(1);
});
