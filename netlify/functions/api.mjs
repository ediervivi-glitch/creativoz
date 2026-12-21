// CreatiVoz · Proyección y sonido: cuentas del equipo y apuntes, guardados en Netlify Blobs
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

const store = () => getStore({ name: "creativoz", consistency: "strong" });
const vacio = () => ({ horas: { "0": "11:00", "2": "20:00", "4": "20:00", "6": "19:00" }, disp: {}, tel: {} });
const igual = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const fallo = (error, status = 400) => json({ ok: false, error }, status);

function movil(t) {
  let d = String(t || "").trim(); const plus = d.startsWith("+"); d = d.replace(/\D/g, "");
  if (!plus && d.startsWith("00")) d = d.slice(2);
  else if (!plus && d.length === 9 && /^[6789]/.test(d)) d = "34" + d;
  return d.length >= 8 && d.length <= 15 ? d : "";
}
const limpiaNombre = (n) => String(n || "").trim().replace(/\s+/g, " ").slice(0, 60);

// Lee y escribe una clave con reintento si otra persona guardó a la vez
async function modificar(clave, inicial, fn) {
  const s = store();
  for (let i = 0; i < 6; i++) {
    const act = await s.getWithMetadata(clave, { type: "json" });
    const datos = (act && act.data) || inicial();
    const res = await fn(datos);
    if (res && res.noGuardar) return res;
    const opts = act && act.etag ? { onlyIfMatch: act.etag } : { onlyIfNew: true };
    const r = await s.setJSON(clave, datos, opts);
    if (!r || r.modified !== false) return res;
  }
  throw new Error("ocupado");
}

async function secreto() {
  const s = store(); let k = await s.get("secreto", { type: "text" });
  if (!k) { await s.set("secreto", crypto.randomBytes(32).toString("hex"), { onlyIfNew: true }); k = await s.get("secreto", { type: "text" }); }
  return k;
}
const hashClave = (clave, sal) => crypto.scryptSync(String(clave), sal, 32).toString("hex");
async function firmar(tel) {
  const exp = Date.now() + 120 * 864e5, cuerpo = tel + "." + exp;
  return cuerpo + "." + crypto.createHmac("sha256", await secreto()).update(cuerpo).digest("hex");
}
async function usuarioDe(req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [tel, exp, firma] = t.split(".");
  if (!tel || !exp || !firma || Date.now() > +exp) return null;
  const esperada = crypto.createHmac("sha256", await secreto()).update(tel + "." + exp).digest("hex");
  if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null;
  const us = (await store().get("usuarios", { type: "json" })) || {};
  const u = us[tel];
  return u && u.estado === "aprobado" ? u : null;
}
const publico = (u) => ({ nombre: u.nombre, tel: u.tel, admin: !!u.admin, estado: u.estado, creado: u.creado });

function arreglar(s) { s.horas = s.horas || {}; s.disp = s.disp || {}; s.tel = s.tel || {}; return s; }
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
function limpiar(s) { const t = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10); for (const k of Object.keys(s.disp)) if (k < t) delete s.disp[k]; }

export default async (req) => {
  const ruta = new URL(req.url).pathname.replace(/^\/api\//, "").replace(/\/$/, "");
  let body = {};
  if (req.method === "POST") { try { body = JSON.parse(await req.text()); } catch { return fallo("Datos no válidos"); } }

  try {
    // Registro: la primera persona que se registra es la administradora y entra directamente
    if (ruta === "registro" && req.method === "POST") {
      const nombre = limpiaNombre(body.nombre), tel = movil(body.tel), clave = String(body.clave || "");
      if (nombre.length < 2) return fallo("Escribe tu nombre.");
      if (!tel) return fallo("Escribe un móvil válido.");
      if (clave.length < 6) return fallo("La contraseña debe tener al menos 6 caracteres.");
      const sal = crypto.randomBytes(16).toString("hex"), hash = hashClave(clave, sal);
      const res = await modificar("usuarios", () => ({}), (us) => {
        if (us[tel]) return { noGuardar: true, error: "Ese móvil ya está registrado." };
        const primero = !Object.keys(us).length;
        us[tel] = { nombre, tel, sal, hash, estado: primero ? "aprobado" : "pendiente", admin: primero, creado: Date.now() };
        return { primero };
      });
      if (res.error) return fallo(res.error, 409);
      if (res.primero) return json({ ok: true, token: await firmar(tel), usuario: publico({ nombre, tel, admin: true, estado: "aprobado" }) });
      return json({ ok: true, pendiente: true });
    }

    if (ruta === "entrar" && req.method === "POST") {
      const tel = movil(body.tel), us = (await store().get("usuarios", { type: "json" })) || {}, u = us[tel];
      if (!u || hashClave(body.clave || "", u.sal) !== u.hash) return fallo("Móvil o contraseña incorrectos.", 401);
      if (u.estado !== "aprobado") return fallo("Tu cuenta está pendiente de aprobación por el administrador.", 403);
      return json({ ok: true, token: await firmar(tel), usuario: publico(u) });
    }

    // A partir de aquí, solo personas registradas y aprobadas
    const yo = await usuarioDe(req);
    if (!yo) return fallo("Inicia sesión para continuar.", 401);

    if (ruta === "yo") return json({ ok: true, usuario: publico(yo) });

    if (ruta === "estado") {
      if (req.method === "GET") return json({ ok: true, state: arreglar((await store().get("estado", { type: "json" })) || vacio()) });
      const s = await modificar("estado", vacio, (s) => { arreglar(s); aplicar(s, body.ops); limpiar(s); return s; });
      return json({ ok: true, state: s });
    }

    if (ruta === "usuarios") {
      if (!yo.admin) return fallo("Solo el administrador puede hacer esto.", 403);
      if (req.method === "GET") {
        const us = (await store().get("usuarios", { type: "json" })) || {};
        return json({ ok: true, usuarios: Object.values(us).map(publico).sort((a, b) => b.creado - a.creado) });
      }
      const tel = movil(body.tel), acc = body.accion;
      const res = await modificar("usuarios", () => ({}), (us) => {
        const u = us[tel]; if (!u) return { noGuardar: true, error: "No existe ese usuario." };
        if (tel === yo.tel) return { noGuardar: true, error: "No puedes cambiar tu propia cuenta." };
        if (acc === "aprobar") u.estado = "aprobado";
        else if (acc === "borrar") delete us[tel];
        else if (acc === "admin") u.admin = !u.admin;
        else return { noGuardar: true, error: "Acción no válida." };
        return {};
      });
      if (res.error) return fallo(res.error);
      return json({ ok: true });
    }
    return fallo("No encontrado", 404);
  } catch (e) {
    return fallo("Error del servidor, inténtalo de nuevo.", 500);
  }
};

export const config = { path: "/api/*" };
