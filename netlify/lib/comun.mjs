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
  if (aviso.caduca && !aviso.caducaEn) aviso.caducaEn = Date.now() + aviso.caduca * 1000;
  if (aviso.caducaEn && aviso.caducaEn <= Date.now()) return 0;
  // Buzón dentro de la app: así cualquier dispositivo ve el aviso aunque no admita notificaciones
  if (!aviso.soloPush) {
    const item = { t: Date.now(), title: aviso.title, body: aviso.body, url: aviso.url || "/", tag: aviso.tag || "" };
    if (aviso.caducaEn) item.caduca = aviso.caducaEn;
    try { await modificar("buzon", () => ({}), (b) => { for (const t of tels) b[t] = [item, ...(b[t] || [])].slice(0, 30); }); } catch (e) {}
  }
  const subs = (await store().get("subs", { type: "json" })) || {};
  const k = await vapid();
  webpush.setVapidDetails("mailto:avisos@creativoz.app", k.publicKey, k.privateKey);
  const caducadas = [];
  let enviadas = 0;
  await Promise.all(tels.flatMap((tel) => (subs[tel] || []).map(async (sub) => {
    try { await webpush.sendNotification(sub, JSON.stringify(aviso), { TTL: aviso.caducaEn ? Math.max(60, Math.round((aviso.caducaEn - Date.now()) / 1000)) : 86400, urgency: "high" }); enviadas++; }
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

// Fecha "AAAA-MM-DD" y hora "HH:MM" de Madrid → instante (ms)
export function madridMs(fecha, hhmm) {
  const [y, m, d] = fecha.split("-").map(Number), [hh, mm] = String(hhmm || "23:59").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(guess));
  const g = (t) => +p.find((x) => x.type === t).value;
  const comoMadrid = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"));
  return guess - (comoMadrid - guess);
}
// Hora de inicio del culto de ese día (ms)
export function inicioCulto(fecha, horas) {
  const [y, m, d] = fecha.split("-").map(Number), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return madridMs(fecha, (horas || {})[dow] || "20:00");
}
// Quita de los móviles las notificaciones con esas etiquetas (sin guardar nada en la campana)
export async function cerrarEnMoviles(tels, tags) {
  return notificar(tels, { cerrar: tags, soloPush: true, caduca: 3600 });
}

export const hoyMadrid = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
// ¿Este aviso de la campana ya no vale? (avisos de un culto que ya pasó, aunque sean antiguos)
export function avisoVencido(a, ahora = Date.now()) {
  if (a.caduca) return a.caduca <= ahora;
  const m = /^(?:recordatorio|faltan|apunte)-(\d{4}-\d{2}-\d{2})/.exec(a.tag || "");
  if (m) return m[1] < hoyMadrid();
  if (/^✨ Nueva actualización|^Aplicación actualizada/.test(a.title)) return a.t + 120000 <= ahora;
  if (/Mañana tienes culto/.test(a.title)) return a.t + 30 * 3600e3 <= ahora;
  if (/^⚠️ (Hoy hay culto|Último aviso)/.test(a.title)) return a.t + 16 * 3600e3 <= ahora;
  // Apuntes y bajas antiguos sin etiqueta: se quitan al día siguiente
  if (/Nuevo apunte|Nueva inscripción|^❌ Baja/.test(a.title)) return a.t + 864e5 <= ahora;
  return false;
}

// Ujieres: a las 17:00 (Madrid) las visitas anteriores salen de la lista y pasan al archivo,
// agrupadas por día, hasta que el ordenador las guarda en la carpeta «registro ujieres».
export async function archivarUjieres(ahora = Date.now()) {
  const hoy = hoyMadrid(), corte = madridMs(hoy, "17:00");
  if (ahora < corte) return 0;
  const s = store();
  if ((await s.get("ujcorte", { type: "text" })) === hoy) return 0;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" });
  let salen = [];
  await modificar("visitas", () => [], (l) => { salen = l.filter((v) => v.t < corte); const quedan = l.filter((v) => v.t >= corte); l.length = 0; l.push(...quedan); });
  if (salen.length) {
    const porDia = {};
    for (const v of salen) (porDia[fmt.format(new Date(v.t))] ||= []).push(v);
    await modificar("ujarchivo", () => [], (a) => {
      for (const [dia, vs] of Object.entries(porDia)) a.push({ id: dia + "-" + ahora.toString(36), dia, t: ahora, visitas: vs.sort((x, y) => x.t - y.t), bajado: 0 });
      // Lo ya guardado en el ordenador se borra del servidor a los 90 días
      const lim = ahora - 90 * 864e5; for (let i = a.length - 1; i >= 0; i--) if (a[i].bajado && a[i].bajado < lim) a.splice(i, 1);
    });
  }
  await s.set("ujcorte", hoy);
  return salen.length;
}
