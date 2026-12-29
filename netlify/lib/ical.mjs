// Lee el calendario público de Google (formato iCal) y devuelve los eventos por día (hora de Madrid)
const TZ = "Europe/Madrid";
const fmtFecha = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const fmtHora = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const des = (v) => String(v || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();

function fecha(valor, params) {
  const v = String(valor || "").trim();
  if (/^\d{8}$/.test(v) || params.VALUE === "DATE") {
    const d = v.slice(0, 8); return { dia: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, hora: "", ms: Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), 12) };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/.exec(v);
  if (!m) return null;
  if (m[7] === "Z") {
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    return { dia: fmtFecha.format(new Date(ms)), hora: fmtHora.format(new Date(ms)), ms };
  }
  // Hora local (TZID=Europe/Madrid o sin zona): se toma tal cual
  return { dia: `${m[1]}-${m[2]}-${m[3]}`, hora: `${m[4]}:${m[5]}`, ms: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) };
}

export function parseICS(txt, desde, hasta) {
  const lineas = String(txt).replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const evs = []; let cur = null;
  for (const l of lineas) {
    if (l === "BEGIN:VEVENT") { cur = { ex: [] }; continue; }
    if (l === "END:VEVENT") { if (cur) evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = l.indexOf(":"); if (i < 0) continue;
    const [nombre, ...ps] = l.slice(0, i).split(";"), valor = l.slice(i + 1);
    const params = Object.fromEntries(ps.map((p) => p.split("=")));
    if (nombre === "DTSTART") cur.inicio = fecha(valor, params);
    else if (nombre === "SUMMARY") cur.titulo = des(valor);
    else if (nombre === "DESCRIPTION") cur.desc = des(valor);
    else if (nombre === "LOCATION") cur.lugar = des(valor);
    else if (nombre === "STATUS") cur.estado = valor.trim();
    else if (nombre === "RRULE") cur.rrule = Object.fromEntries(valor.split(";").map((p) => p.split("=")));
    else if (nombre === "EXDATE") valor.split(",").forEach((x) => { const f = fecha(x, params); if (f) cur.ex.push(f.dia); });
    else if (nombre === "RECURRENCE-ID") cur.recId = fecha(valor, params);
  }
  const porDia = {};
  const poner = (dia, e, hora) => {
    if (dia < desde || dia > hasta || e.ex.includes(dia)) return;
    (porDia[dia] = porDia[dia] || []).push({ titulo: e.titulo || "(Sin título)", hora, desc: (e.desc || "").slice(0, 400), lugar: (e.lugar || "").slice(0, 120) });
  };
  const DIAS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  for (const e of evs) {
    if (!e.inicio || e.estado === "CANCELLED") continue;
    if (!e.rrule || e.recId) { poner(e.inicio.dia, e, e.inicio.hora); continue; }
    // Repeticiones sencillas: diarias o semanales
    const r = e.rrule, int = Math.max(1, +(r.INTERVAL || 1)), hastaR = r.UNTIL ? fecha(r.UNTIL, {}) : null, max = +(r.COUNT || 0);
    const [y, mo, d] = e.inicio.dia.split("-").map(Number); let t = Date.UTC(y, mo - 1, d, 12), n = 0;
    const dias = r.BYDAY ? r.BYDAY.split(",").map((x) => DIAS.indexOf(x.slice(-2))) : [new Date(t).getUTCDay()];
    const inicioSemana = t - new Date(t).getUTCDay() * 864e5;
    for (let k = 0; k < 800; k++, t += 864e5) {
      const dia = new Date(t).toISOString().slice(0, 10);
      if (dia > hasta || (hastaR && dia > hastaR.dia) || (max && n >= max)) break;
      const sem = Math.floor((t - inicioSemana) / (7 * 864e5)), diasDesde = Math.round((t - Date.UTC(y, mo - 1, d, 12)) / 864e5);
      const toca = r.FREQ === "DAILY" ? diasDesde % int === 0 : r.FREQ === "WEEKLY" ? sem % int === 0 && dias.includes(new Date(t).getUTCDay()) : k === 0;
      if (toca) { n++; poner(dia, e, e.inicio.hora); }
      if (r.FREQ !== "DAILY" && r.FREQ !== "WEEKLY") break;
    }
  }
  for (const k of Object.keys(porDia)) porDia[k].sort((a, b) => (a.hora || "").localeCompare(b.hora || ""));
  return porDia;
}
