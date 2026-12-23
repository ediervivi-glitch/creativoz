// Se ejecuta sola cada vez que Netlify publica una versión nueva.
// Si cambió el número de versión (public/version.json), avisa a todos los usuarios registrados.
import { store, notificar, telsTodos, hoyMadrid } from "../lib/comun.mjs";

export default async () => {
  try {
    const base = process.env.URL || "https://creativoz.netlify.app";
    const v = await (await fetch(base + "/version.json?t=" + Date.now(), { cache: "no-store" })).json();
    const s = store();
    // Retira de los móviles los avisos de cultos que ya pasaron (una vez al día como mucho)
    const hoy = hoyMadrid();
    if ((await s.get("limpiado", { type: "text" })) !== hoy) {
      await s.set("limpiado", hoy);
      const tags = [];
      for (let i = 1; i <= 7; i++) {
        const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date(Date.now() - i * 864e5));
        tags.push("recordatorio-" + f, "faltan-" + f);
      }
      const subs = (await s.get("subs", { type: "json" })) || {};
      // title/body/tag por si algún móvil tiene aún la versión antigua: sustituye al aviso viejo
      await notificar(Object.keys(subs), { cerrar: tags, soloPush: true, caduca: 3600, title: "CreatiVoz",
        body: "Ese culto ya pasó. Toca para ver los próximos.", tag: tags[0], url: "/" });
    }
    if ((await s.get("version", { type: "text" })) === v.v) return new Response("sin cambios de versión");
    await s.set("version", v.v);
    const notas = (v.notas || []).slice(0, 3).join(" · ");
    const n = await notificar(await telsTodos(), {
      title: `✨ Nueva actualización de CreatiVoz (v${v.v})`,
      body: notas ? `Novedades: ${notas}` : "Abre la app para ver las novedades.",
      url: "/", tag: "actualizacion", caduca: 120,
    });
    return new Response("avisos enviados: " + n);
  } catch (e) {
    return new Response("error: " + e.message, { status: 500 });
  }
};
