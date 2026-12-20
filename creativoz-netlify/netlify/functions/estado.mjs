// CreatiVoz · Proyección y sonido: guarda los apuntes del equipo en Netlify Blobs
import { getStore } from "@netlify/blobs";

const CLAVE = "estado";
const vacio = () => ({ horas: { "0": "11:00", "2": "20:00", "4": "20:00", "6": "19:00" }, disp: {}, tel: {} });
const igual = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function arreglar(s) {
  s = s && typeof s === "object" ? s : vacio();
  s.horas = s.horas || {}; s.disp = s.disp || {}; s.tel = s.tel || {};
  return s;
}
function aplicar(s, ops) {
  for (const o of Array.isArray(ops) ? ops.slice(0, 200) : []) {
    if (o.t === "add" || o.t === "rem") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(o.k) || (o.r !== "p" && o.r !== "s") || !o.n) continue;
      const e = (s.disp[o.k] = s.disp[o.k] || { p: [], s: [] });
      e[o.r] = (e[o.r] || []).filter((x) => !igual(x, o.n));
      if (o.t === "add") e[o.r].push(String(o.n).slice(0, 80));
    } else if (o.t === "tel" && o.n) {
      s.tel[String(o.n).toLowerCase().slice(0, 80)] = String(o.v || "").replace(/\D/g, "").slice(0, 15);
    } else if (o.t === "hora" && ["0", "2", "4", "6"].includes(String(o.d))) {
      s.horas[o.d] = String(o.v || "").slice(0, 5);
    }
  }
}
function limpiar(s) {
  const t = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(s.disp)) if (k < t) delete s.disp[k];
}

export default async (req) => {
  const store = getStore({ name: "creativoz", consistency: "strong" });
  if (req.method === "GET") {
    const s = arreglar(await store.get(CLAVE, { type: "json" }));
    return json({ ok: true, state: s });
  }
  if (req.method !== "POST") return json({ ok: false, error: "método no permitido" }, 405);
  let body;
  try { body = JSON.parse(await req.text()); } catch { return json({ ok: false, error: "datos no válidos" }, 400); }

  // Varios pueden apuntarse a la vez: se reintenta si otra persona guardó justo antes.
  for (let i = 0; i < 5; i++) {
    const actual = await store.getWithMetadata(CLAVE, { type: "json" });
    let s = arreglar(actual && actual.data);
    if (body.init && !Object.keys(s.disp).length) {
      s = arreglar({ horas: body.init.horas || s.horas, disp: body.init.disp, tel: body.init.tel });
    } else {
      aplicar(s, body.ops);
    }
    limpiar(s);
    const opts = actual && actual.etag ? { onlyIfMatch: actual.etag } : { onlyIfNew: true };
    const r = await store.setJSON(CLAVE, s, opts);
    if (!r || r.modified !== false) return json({ ok: true, state: s });
  }
  return json({ ok: false, error: "ocupado, inténtalo de nuevo" }, 503);
};

export const config = { path: "/api/estado" };
