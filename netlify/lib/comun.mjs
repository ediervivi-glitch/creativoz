// Código compartido por las funciones de CreatiVoz
import { getStore } from "@netlify/blobs";
import webpush from "web-push";

// Administradores fijos (móvil con prefijo de país). Pueden dar permisos de admin a otros desde la app.
export const ADMINS = ["34711739021"];

export const store = () => getStore({ name: "creativoz", consistency: "strong" });
export const NDIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const RN = { p: "proyección", s: "sonido" };
export const esAdmin = (u) => !!u && (ADMINS.includes(u.tel) || !!u.adminPor);

export function cuando(k, horas) {
  const [y, m, d] = k.split("-").map(Number), dt = new Date(Date.UTC(y, m - 1, d)), dow = dt.getUTCDay();
  const h = (horas || {})[dow];
  return `${NDIA[dow]} ${d} ${MES[m - 1]}${h ? " a las " + h : ""}`;
}

// Lee y escribe una clave con reintento si otra persona guardó a la vez
export async function modificar(clave, inicial, fn) {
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

// Claves de notificaciones (se crean solas la primera vez)
export async function vapid() {
  const s = store();
  let k = await s.get("vapid", { type: "json" });
  if (!k) {
    await s.setJSON("vapid", webpush.generateVAPIDKeys(), { onlyIfNew: true });
    k = await s.get("vapid", { type: "json" });
  }
  return k;
}

// Envía una notificación a todos los dispositivos de esos móviles
export async function notificar(tels, aviso) {
  tels = [...new Set(tels.filter(Boolean))];
  if (!tels.length) return 0;
  // Buzón dentro de la app: así cualquier dispositivo ve el aviso aunque no admita notificaciones
  if (!aviso.soloPush) {
    const item = { t: Date.now(), title: aviso.title, body: aviso.body, url: aviso.url || "/" };
    if (aviso.caduca) item.caduca = Date.now() + aviso.caduca * 1000;
    try { await modificar("buzon", () => ({}), (b) => { for (const t of tels) b[t] = [item, ...(b[t] || [])].slice(0, 30); }); } catch (e) {}
  }
  const subs = (await store().get("subs", { type: "json" })) || {};
  const k = await vapid();
  webpush.setVapidDetails("mailto:avisos@creativoz.netlify.app", k.publicKey, k.privateKey);
  const caducadas = [];
  let enviadas = 0;
  await Promise.all(tels.flatMap((tel) => (subs[tel] || []).map(async (sub) => {
    try { await webpush.sendNotification(sub, JSON.stringify(aviso), { TTL: aviso.caduca || 86400, urgency: "high" }); enviadas++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) caducadas.push(sub.endpoint); }
  })));
  if (caducadas.length) {
    await modificar("subs", () => ({}), (s) => {
      for (const t of Object.keys(s)) { s[t] = s[t].filter((x) => !caducadas.includes(x.endpoint)); if (!s[t].length) delete s[t]; }
    });
  }
  return enviadas;
}

export async function telsAdmins() {
  const us = (await store().get("usuarios", { type: "json" })) || {};
  return Object.values(us).filter((u) => u.estado === "aprobado" && esAdmin(u)).map((u) => u.tel);
}

export async function telsTodos() {
  const us = (await store().get("usuarios", { type: "json" })) || {};
  return Object.values(us).filter((u) => u.estado === "aprobado" || ADMINS.includes(u.tel)).map((u) => u.tel);
}
