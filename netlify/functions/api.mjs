// CreatiVoz · Proyección y sonido: cuentas del equipo y apuntes, guardados en Netlify Blobs
import crypto from "node:crypto";
import { parseICS } from "../lib/ical.mjs";
import { ADMINS, store, modificar, esAdmin, notificar, telsAdmins, vapid, cuando, RN, avisoVencido, cerrarEnMoviles, inicioCulto, telsTodos, archivarUjieres } from "../lib/comun.mjs";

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
// Cuentas de ordenador: se entra con un nombre de usuario (sin móvil) y solo desde un PC
const nombreUsuario = (t) => { const v = String(t || "").trim().toLowerCase(); return /^[a-z][a-z0-9._-]{2,29}$/.test(v) ? v : ""; };
const esMovilReq = (req) => req.headers.get("sec-ch-ua-mobile") === "?1" || /Mobi|Android|iPhone|iPad|iPod|Windows Phone|Opera Mini/i.test(req.headers.get("user-agent") || "");
const SOLO_PC = "Esta cuenta solo se puede usar desde un ordenador.";
async function usuarioDe(req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [tel, exp, firma] = t.split(".");
  if (!tel || !exp || !firma || Date.now() > +exp) return null;
  const esperada = crypto.createHmac("sha256", await secreto()).update(tel + "." + exp).digest("hex");
  if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null;
  const us = (await store().get("usuarios", { type: "json" })) || {};
  const u = us[tel];
  if (u && ADMINS.includes(tel)) u.estado = "aprobado";
  if (u && u.soloPc && esMovilReq(req)) return null;
  return u && u.estado === "aprobado" ? u : null;
}
const publico = (u) => ({ nombre: u.nombre, tel: u.tel, admin: esAdmin(u), fijo: ADMINS.includes(u.tel), estado: u.estado, creado: u.creado, soloPc: !!u.soloPc });
const avisar = async (...a) => { try { await notificar(...a); } catch (e) {} };
// Cuando se aprueba o rechaza una solicitud, su aviso desaparece de la campana y de los móviles de los administradores
async function retirarSolicitud(tel, nombre) {
  try {
    const admins = await telsAdmins(), ahora = Date.now();
    await modificar("buzon", () => ({}), (b) => {
      for (const t of admins) for (const a of b[t] || []) {
        if (a.tag === "registro-" + tel || (/^Nueva solicitud/.test(a.title) && (!a.tag || a.tag === "registro") && String(a.body).startsWith(nombre + " "))) a.caduca = ahora;
      }
    });
    await cerrarEnMoviles(admins, ["registro-" + tel, "registro"]);
  } catch (e) {}
}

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
    // Registro: queda pendiente hasta que un administrador lo apruebe (los administradores fijos entran directamente)
    // Formulario público de ujieres: registra una visita nueva
    if (ruta === "ujieres/visita" && req.method === "POST") {
      if (body.web) return json({ ok: true }); // campo trampa contra spam
      const txt = (v, n) => String(v || "").trim().replace(/\s+/g, " ").slice(0, n);
      const nombre = txt(body.nombre, 80);
      if (nombre.length < 2) return fallo("Escribe el nombre y apellidos de la persona.");
      let telV = String(body.tel || "").replace(/\D/g, "");
      if (telV && (telV.length < 9 || telV.length > 15)) return fallo("Escribe un móvil válido (o déjalo vacío).");
      if (telV.length === 9) telV = "34" + telV;
      const v = { id: crypto.randomBytes(6).toString("hex"), t: Date.now(), nombre, tel: telV, culto: txt(body.culto, 10) };
      await modificar("visitas", () => [], (l) => { l.unshift(v); if (l.length > 3000) l.length = 3000; });
      return json({ ok: true });
    }

    if (ruta === "registro" && req.method === "POST") {
      const nombre = limpiaNombre(body.nombre), tel = movil(body.tel), clave = String(body.clave || "");
      if (nombre.split(" ").filter((w) => w.replace(/[^\p{L}]/gu, "").length >= 2).length < 2) return fallo("Escribe tu nombre y tu apellido.");
      if (!tel) return fallo("Escribe un móvil válido.");
      if (clave.length < 6) return fallo("La contraseña debe tener al menos 6 caracteres.");
      const bloqueados = (await store().get("bloqueados", { type: "json" })) || {};
      if (bloqueados[tel]) return fallo("Este número no puede registrarse. Habla con el administrador.", 403);
      const sal = crypto.randomBytes(16).toString("hex"), hash = hashClave(clave, sal);
      const res = await modificar("usuarios", () => ({}), (us) => {
        if (us[tel]) return { noGuardar: true, error: "Ese móvil ya está registrado." };
        const fijo = ADMINS.includes(tel);
        us[tel] = { nombre, tel, sal, hash, estado: fijo ? "aprobado" : "pendiente", creado: Date.now() };
        return { fijo };
      });
      if (res.error) return fallo(res.error, 409);
      if (res.fijo) return json({ ok: true, token: await firmar(tel), usuario: publico({ nombre, tel, estado: "aprobado" }) });
      await avisar(await telsAdmins(), { title: "Nueva solicitud de registro", body: `${nombre} · +${tel} quiere unirse al equipo. Toca para aprobarle o rechazarle.`, url: "/?usuarios", tag: "registro-" + tel });
      return json({ ok: true, pendiente: true });
    }

    if (ruta === "entrar" && req.method === "POST") {
      const us = (await store().get("usuarios", { type: "json" })) || {};
      const tel = /[a-z]/i.test(String(body.tel || "")) ? nombreUsuario(body.tel) : movil(body.tel), u = us[tel];
      if (!u || hashClave(body.clave || "", u.sal) !== u.hash) return fallo("Usuario o contraseña incorrectos.", 401);
      if (u.soloPc && esMovilReq(req)) return fallo(SOLO_PC, 403);
      if (u.estado !== "aprobado" && !ADMINS.includes(tel)) return fallo("Tu cuenta está pendiente de aprobación por el administrador.", 403);
      return json({ ok: true, token: await firmar(tel), usuario: publico(u) });
    }

    // Restablecer la contraseña con el código que da un administrador
    if (ruta === "restablecer" && req.method === "POST") {
      const tel = movil(body.tel), codigo = String(body.codigo || "").replace(/\D/g, ""), clave = String(body.clave || "");
      if (clave.length < 6) return fallo("La contraseña nueva debe tener al menos 6 caracteres.");
      const res = await modificar("usuarios", () => ({}), (us) => {
        const u = us[tel], r = u && u.reset;
        // Recuperación del administrador principal: código guardado en Netlify (variable RECUPERACION)
        const maestra = String(process.env.RECUPERACION || "").replace(/\D/g, "");
        if (u && ADMINS.includes(tel) && maestra.length >= 6 && codigo === maestra) {
          u.sal = crypto.randomBytes(16).toString("hex"); u.hash = hashClave(clave, u.sal); delete u.reset;
          return { u: { ...u } };
        }
        if (!r || Date.now() > r.exp) return { noGuardar: true, error: "No hay ningún código válido para ese móvil. Pide uno nuevo al administrador." };
        if (r.intentos >= 5) { delete u.reset; return { error: "Demasiados intentos. Pide un código nuevo al administrador." }; }
        if (hashClave(codigo, r.sal) !== r.hash) { r.intentos = (r.intentos || 0) + 1; return { error: "Código incorrecto." }; }
        u.sal = crypto.randomBytes(16).toString("hex"); u.hash = hashClave(clave, u.sal); delete u.reset;
        return { u: { ...u } };
      });
      if (res.error) return fallo(res.error, 400);
      if (res.u.estado !== "aprobado" && !ADMINS.includes(tel)) return json({ ok: true, pendiente: true });
      return json({ ok: true, token: await firmar(tel), usuario: publico(res.u) });
    }

    // A partir de aquí, solo personas registradas y aprobadas
    const yo = await usuarioDe(req);
    if (!yo) return fallo("Inicia sesión para continuar.", 401);

    if (ruta === "yo") { const c = (await store().get("config", { type: "json" })) || {}; return json({ ok: true, usuario: publico(yo), grupoWa: c.grupoWa || "" }); }

    // Enlace del grupo de WhatsApp del equipo (lo pone el administrador)
    if (ruta === "grupo-wa") {
      if (!esAdmin(yo)) return fallo("Solo el administrador puede hacer esto.", 403);
      let url = String(body.url || "").trim();
      const m = /https:\/\/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,40})/.exec(url);
      if (url && !m) return fallo("Pega el enlace de invitación del grupo (empieza por https://chat.whatsapp.com/).");
      url = m ? "https://chat.whatsapp.com/" + m[1] : "";
      await modificar("config", () => ({}), (c) => { c.grupoWa = url; });
      return json({ ok: true, grupoWa: url });
    }

    // Eventos del Google Calendar de la iglesia, por día (se guardan 10 minutos)
    if (ruta === "cal-eventos") {
      const c = (await store().get("config", { type: "json" })) || {};
      const cid = c.calendario === undefined ? "proyeccionysonido2025@gmail.com" : c.calendario;
      if (!cid) return json({ ok: true, eventos: {}, aviso: "sin-calendario" });
      const cache = await store().get("calcache", { type: "json" });
      if (cache && cache.cid === cid && Date.now() - cache.t < 10 * 60e3) return json({ ok: true, eventos: cache.eventos || {}, aviso: cache.aviso || "" });
      const hoy = new Date(), desde = new Date(hoy - 7 * 864e5).toISOString().slice(0, 10), hasta = new Date(+hoy + 70 * 864e5).toISOString().slice(0, 10);
      let eventos = {}, aviso = "";
      try {
        const r = await fetch(`https://calendar.google.com/calendar/ical/${encodeURIComponent(cid)}/public/basic.ics`, { signal: AbortSignal.timeout(8000) });
        const txt = r.ok ? await r.text() : "";
        if (!r.ok || !txt.includes("BEGIN:VCALENDAR")) aviso = "privado";
        else eventos = parseICS(txt, desde, hasta);
      } catch (e) { aviso = "error"; }
      if (aviso === "error" && cache && cache.cid === cid) return json({ ok: true, eventos: cache.eventos || {}, aviso: "" });
      await store().setJSON("calcache", { t: Date.now(), cid, eventos, aviso });
      return json({ ok: true, eventos, aviso });
    }

    // Calendario de Google de la iglesia (se ve en la cuenta del ordenador)
    if (ruta === "calendario") {
      if (!yo.soloPc && !esAdmin(yo)) return fallo("Solo disponible en la cuenta del ordenador.", 403);
      if (req.method === "GET") { const c = (await store().get("config", { type: "json" })) || {}; return json({ ok: true, url: c.calendario === undefined ? "proyeccionysonido2025@gmail.com" : c.calendario }); }
      let url = String(body.url || "").trim();
      const m = /src=["']([^"']+)["']/.exec(url); if (m) url = m[1];
      url = url.replace(/&amp;/g, "&");
      let cid = "";
      if (/^[^\s/@]+@[^\s/@]+\.[a-z.]+$/i.test(url)) { cid = url; url = ""; }
      if (url) try {
        const u = new URL(url);
        if (u.hostname !== "calendar.google.com") throw 0;
        cid = u.searchParams.get("src") || u.searchParams.get("cid") || "";
        if (!cid) { const p = /\/calendar\/(?:embed|ical)\/([^/]+)/.exec(u.pathname); if (p) cid = decodeURIComponent(p[1]); }
      } catch (e) { if (url) return fallo("Pega el enlace o el código para insertar de Google Calendar."); }
      if (url && !cid) return fallo("No encuentro el calendario en ese enlace. Usa el «Código para insertar» o la «URL pública» del calendario.");
      if (/^[A-Za-z0-9+/=_-]{20,}$/.test(cid) && !cid.includes("@")) { try { const d = Buffer.from(cid, "base64").toString("utf8"); if (d.includes("@")) cid = d; } catch (e) {} }
      await modificar("config", () => ({}), (c) => { c.calendario = cid; });
      try { await store().delete("calcache"); } catch (e) {}
      return json({ ok: true, url: cid });
    }

    // Apartado «Ujieres»: solo para las cuentas de ordenador
    if (ruta === "ujieres/visitas") {
      if (!yo.soloPc) return fallo("Este apartado solo está disponible en la cuenta del ordenador.", 403);
      if (req.method === "GET") { await archivarUjieres(); return json({ ok: true, visitas: (await store().get("visitas", { type: "json" })) || [] }); }
      const id = String(body.id || ""), acc = body.accion;
      await modificar("visitas", () => [], (l) => {
        const i = l.findIndex((x) => x.id === id); if (i < 0) return;
        if (acc === "contactado") l[i].contactado = !l[i].contactado;
        else if (acc === "editar") { const n = String(body.nombre || "").trim().replace(/\s+/g, " ").slice(0, 80); if (n.length >= 2) l[i].nombre = n;
          if (body.tel !== undefined) { let t = String(body.tel || "").replace(/\D/g, ""); if (t.length === 9) t = "34" + t; l[i].tel = t.length >= 9 && t.length <= 15 ? t : ""; } }
        else if (acc === "borrar") l.splice(i, 1);
      });
      return json({ ok: true });
    }

    // Registros archivados a las 17:00 que el ordenador aún tiene que guardar en su carpeta
    if (ruta === "ujieres/archivo") {
      if (!yo.soloPc) return fallo("Este apartado solo está disponible en la cuenta del ordenador.", 403);
      await archivarUjieres();
      if (req.method === "GET") { const a = (await store().get("ujarchivo", { type: "json" })) || []; return json({ ok: true, lotes: a.filter((x) => !x.bajado) }); }
      const id = String(body.id || "");
      await modificar("ujarchivo", () => [], (a) => { const x = a.find((y) => y.id === id); if (x) x.bajado = Date.now(); });
      return json({ ok: true });
    }

    if (ruta === "buscar" && req.method === "POST") {
      const t = movil(body.tel), u = ((await store().get("usuarios", { type: "json" })) || {})[t];
      return json({ ok: true, nombre: u && u.estado === "aprobado" ? u.nombre : null, tel: t });
    }
    if (ruta === "equipo") {
      const us = (await store().get("usuarios", { type: "json" })) || {};
      const nombres = Object.values(us).filter((u) => !u.soloPc && (u.estado === "aprobado" || ADMINS.includes(u.tel))).map((u) => u.nombre).sort((a, b) => a.localeCompare(b, "es"));
      return json({ ok: true, nombres });
    }
    if (ruta === "buzon") {
      const us = (await store().get("usuarios", { type: "json" })) || {};
      const pendientes = Object.values(us).filter((u) => u.estado !== "aprobado");
      // Una solicitud solo se muestra mientras siga pendiente (también las antiguas sin etiqueta)
      // Los avisos de apuntes solo se muestran mientras esa persona siga apuntada
      const est = (await store().get("estado", { type: "json" })) || {};
      const apuntado = (k, r, n) => (((est.disp || {})[k] || {})[r] || []).some((x) => igual(x, n));
      const sigue = (a) => {
        let m = /^apunte-(\d{4}-\d{2}-\d{2})([ps])-(.+)$/.exec(a.tag || "");
        if (m) return apuntado(m[1], m[2], m[3]);
        m = /^teapuntan-(\d{4}-\d{2}-\d{2})([ps])$/.exec(a.tag || "");
        if (m) return apuntado(m[1], m[2], yo.nombre);
        m = /^recordatorio-(\d{4}-\d{2}-\d{2})$/.exec(a.tag || "");
        if (m) return apuntado(m[1], "p", yo.nombre) || apuntado(m[1], "s", yo.nombre);
        if (!/^Nueva solicitud/.test(a.title)) return true;
        m = /^registro-(\d+)$/.exec(a.tag || "");
        if (m) return !!us[m[1]] && us[m[1]].estado !== "aprobado";
        return pendientes.some((u) => String(a.body).startsWith(u.nombre + " "));
      };
      return json({ ok: true, avisos: (((await store().get("buzon", { type: "json" })) || {})[yo.tel] || []).filter((a) => !avisoVencido(a) && sigue(a)) });
    }
    if (ruta === "push-clave") return json({ ok: true, clave: (await vapid()).publicKey });
    if (ruta === "suscribir" && req.method === "POST") {
      const sub = body.sub;
      if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys) return fallo("Suscripción no válida.");
      const limpia = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh || ""), auth: String(sub.keys.auth || "") } };
      await modificar("subs", () => ({}), (s) => {
        for (const t of Object.keys(s)) { s[t] = s[t].filter((x) => x.endpoint !== limpia.endpoint); if (!s[t].length) delete s[t]; }
        s[yo.tel] = [...(s[yo.tel] || []), limpia].slice(-5);
      });
      return json({ ok: true });
    }
    if (ruta === "desuscribir" && req.method === "POST") {
      const ep = String((body.sub && body.sub.endpoint) || "");
      await modificar("subs", () => ({}), (s) => { for (const t of Object.keys(s)) { s[t] = s[t].filter((x) => x.endpoint !== ep); if (!s[t].length) delete s[t]; } });
      return json({ ok: true });
    }
    if (ruta === "prueba" && req.method === "POST") {
      const n = await notificar([yo.tel], { title: "🔔 Notificaciones activadas", body: "Así te llegarán los avisos de CreatiVoz en este dispositivo.", url: "/", tag: "prueba", soloPush: true });
      return json({ ok: true, enviadas: n });
    }

    if (ruta === "estado") {
      if (req.method === "GET") return json({ ok: true, state: arreglar((await store().get("estado", { type: "json" })) || vacio()) });
      // Solo los administradores pueden borrar a alguien ya apuntado
      if (!esAdmin(yo) && Array.isArray(body.ops)) body.ops = body.ops.filter((o) => o.t !== "rem");
      const s = await modificar("estado", vacio, (s) => { arreglar(s); aplicar(s, body.ops); limpiar(s); return s; });
      const hoy = new Date().toISOString().slice(0, 10);
      const cambios = (Array.isArray(body.ops) ? body.ops : []).filter((o) => (o.t === "add" || o.t === "rem") && RN[o.r] && o.k >= hoy).slice(0, 5);
      if (cambios.length) {
        const destino = (await telsAdmins()).filter((t) => t !== yo.tel);
        const usAll = Object.values((await store().get("usuarios", { type: "json" })) || {});
        // Si se quita a alguien, sus avisos de ese culto desaparecen de los móviles (la campana ya los oculta sola)
        for (const o of cambios.filter((o) => o.t === "rem")) {
          const u = usAll.find((x) => igual(x.nombre, o.n));
          const sigueEseDia = ["p", "s"].some((r) => ((s.disp[o.k] || {})[r] || []).some((x) => igual(x, o.n)));
          if (u) { try { await cerrarEnMoviles([u.tel], ["teapuntan-" + o.k + o.r, ...(sigueEseDia ? [] : ["recordatorio-" + o.k])]); } catch (e) {} }
          try { await cerrarEnMoviles(await telsAdmins(), ["apunte-" + o.k + o.r + "-" + String(o.n).toLowerCase()]); } catch (e) {}
        }
        const telDe = (n) => { const u = usAll.find((x) => igual(x.nombre, n)); return (u && u.tel) || (s.tel || {})[String(n).toLowerCase()] || ""; };
        // Si alguien apunta a otra persona registrada, a esa persona le llega una notificación
        for (const o of cambios.filter((o) => o.t === "add" && !igual(o.n, yo.nombre))) {
          const u = usAll.find((x) => igual(x.nombre, o.n) && x.estado === "aprobado");
          if (u) await avisar([u.tel], { title: "📅 Te han apuntado a un culto", body: `${yo.nombre} te ha apuntado a ${RN[o.r]} el ${cuando(o.k, s.horas)}. ¡Gracias por servir!`, url: "/", tag: "teapuntan-" + o.k + o.r, caducaEn: inicioCulto(o.k, s.horas) + 3 * 3600e3 });
        }
        for (const o of cambios) {
          await avisar(destino, o.t === "add"
            ? { title: "✅ Nueva inscripción al culto", body: `${o.n}${telDe(o.n) ? " (+" + telDe(o.n) + ")" : ""} se ha apuntado a ${RN[o.r]} el ${cuando(o.k, s.horas)}.${igual(o.n, yo.nombre) ? "" : " Le apuntó " + yo.nombre + "."}`, url: "/", tag: "apunte-" + o.k + o.r + "-" + String(o.n).toLowerCase(), caducaEn: inicioCulto(o.k, s.horas) + 3 * 3600e3 }
            : { title: "❌ Baja", body: `${o.n} ya no puede estar en ${RN[o.r]} el ${cuando(o.k, s.horas)}.`, url: "/", tag: "apunte-" + o.k + o.r , caducaEn: inicioCulto(o.k, s.horas) + 3 * 3600e3 });
        }
      }
      return json({ ok: true, state: s });
    }

    if (ruta === "usuarios") {
      if (!esAdmin(yo)) return fallo("Solo el administrador puede hacer esto.", 403);
      if (req.method === "GET") {
        const us = (await store().get("usuarios", { type: "json" })) || {};
        const bl = (await store().get("bloqueados", { type: "json" })) || {};
        return json({ ok: true, usuarios: Object.values(us).map(publico).sort((a, b) => b.creado - a.creado),
          bloqueados: Object.entries(bl).map(([tel, x]) => ({ tel, nombre: x.nombre, t: x.t })).sort((a, b) => b.t - a.t) });
      }
      const acc = body.accion;
      if (acc === "crearpc") {
        const usuario = nombreUsuario(body.usuario), nombre = limpiaNombre(body.nombre) || usuario, clave = String(body.clave || "");
        if (!usuario) return fallo("El usuario debe tener entre 3 y 30 letras o números, empezando por una letra.");
        if (clave.length < 6) return fallo("La contraseña debe tener al menos 6 caracteres.");
        const sal = crypto.randomBytes(16).toString("hex");
        const r = await modificar("usuarios", () => ({}), (us) => {
          if (us[usuario]) return { noGuardar: true, error: "Ya existe una cuenta con ese usuario." };
          us[usuario] = { nombre, tel: usuario, sal, hash: hashClave(clave, sal), estado: "aprobado", soloPc: true, creado: Date.now(), adminPor: undefined };
          delete us[usuario].adminPor;
          return {};
        });
        if (r.error) return fallo(r.error, 409);
        return json({ ok: true });
      }
      const tel = /[a-z]/i.test(String(body.tel || "")) ? nombreUsuario(body.tel) : movil(body.tel);
      // Corregir el nombre de una persona registrada (también en sus apuntes)
      if (acc === "renombrar") {
        const nuevo = limpiaNombre(body.nombre);
        if (nuevo.split(" ").filter((w) => w.replace(/[^\p{L}0-9]/gu, "").length >= 2).length < 1 || nuevo.length < 2) return fallo("Escribe el nombre correctamente.");
        let viejo = "";
        const r = await modificar("usuarios", () => ({}), (us) => {
          const u = us[tel]; if (!u) return { noGuardar: true, error: "No existe ese usuario." };
          if (Object.values(us).some((x) => x.tel !== tel && igual(x.nombre, nuevo))) return { noGuardar: true, error: "Ya hay otra persona con ese nombre." };
          viejo = u.nombre; u.nombre = nuevo; return {};
        });
        if (r.error) return fallo(r.error);
        if (viejo && viejo !== nuevo) {
          await modificar("estado", vacio, (s) => {
            arreglar(s);
            for (const k of Object.keys(s.disp)) for (const ro of ["p", "s"]) s.disp[k][ro] = (s.disp[k][ro] || []).map((x) => (igual(x, viejo) ? nuevo : x));
            const t = s.tel[viejo.toLowerCase()]; if (t) { delete s.tel[viejo.toLowerCase()]; s.tel[nuevo.toLowerCase()] = t; }
            return s;
          });
        }
        return json({ ok: true });
      }
      if (acc === "desbloquear") {
        await modificar("bloqueados", () => ({}), (bl) => { delete bl[tel]; });
        return json({ ok: true });
      }
      const res = await modificar("usuarios", () => ({}), (us) => {
        const u = us[tel]; if (!u) return { noGuardar: true, error: "No existe ese usuario." };
        if (tel === yo.tel) return { noGuardar: true, error: "No puedes cambiar tu propia cuenta." };
        if (ADMINS.includes(tel) && acc !== "aprobar" && acc !== "codigo") return { noGuardar: true, error: "Esta cuenta es administradora fija." };
        const antes = { nombre: u.nombre, pendiente: u.estado !== "aprobado" };
        if (acc === "codigo") {
          const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0"), sal = crypto.randomBytes(16).toString("hex");
          u.reset = { sal, hash: hashClave(codigo, sal), exp: Date.now() + 864e5, intentos: 0, por: yo.tel };
          return { codigo, nombre: u.nombre };
        }
        if (acc === "aprobar") { u.estado = "aprobado"; return antes; }
        else if (acc === "borrar") { delete us[tel]; return antes; }
        else if (acc === "admin") { if (u.adminPor) delete u.adminPor; else u.adminPor = yo.tel; delete u.admin; }
        else return { noGuardar: true, error: "Acción no válida." };
        return {};
      });
      if (res.error) return fallo(res.error);
      if (acc === "codigo") return json({ ok: true, codigo: res.codigo, nombre: res.nombre, tel });
      if (acc === "borrar") await modificar("bloqueados", () => ({}), (bl) => { bl[tel] = { nombre: res.nombre, t: Date.now(), por: yo.tel }; });
      if ((acc === "aprobar" || acc === "borrar") && res.pendiente) await retirarSolicitud(tel, res.nombre);
      if (acc === "aprobar") await avisar([tel], { title: "¡Bienvenido a CreatiVoz!", body: "Tu cuenta ha sido aprobada. Ya puedes apuntarte a los cultos.", url: "/", tag: "aprobado" });
      // Aviso a todo el equipo: hay una persona nueva
      if (acc === "aprobar" && res.pendiente) await avisar((await telsTodos()).filter((t) => t !== tel), { title: "👋 Nuevo en el equipo", body: `${res.nombre} se ha registrado en CreatiVoz. ¡Dale la bienvenida!`, url: "/", tag: "nuevo-" + tel, caducaEn: Date.now() + 3 * 864e5 });
      return json({ ok: true });
    }
    return fallo("No encontrado", 404);
  } catch (e) {
    return fallo("Error del servidor, inténtalo de nuevo.", 500);
  }
};

export const config = { path: "/api/*" };
