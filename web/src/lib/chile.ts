// Fechas y horas de Chile para las pantallas comerciales, sin depender del huso del equipo.
export const TZ = "America/Santiago";
export const diaDe = (s: string | number | Date) => new Date(s).toLocaleDateString("en-CA", { timeZone: TZ });
export const horaDe = (s: string | number) => new Date(s).toLocaleTimeString("es", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const masDias = (d: string, n: number) => new Date(+new Date(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const diasHasta = (d: string, hoy: string) => Math.round((+new Date(`${d}T12:00:00Z`) - +new Date(`${hoy}T12:00:00Z`)) / 864e5);
/** «lunes 5 de enero» */
export const diaLargo = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "");
/** Día y hora de Chile → instante (Chile cambia entre -3 y -4 según la época) */
export function instante(dia: string, hora: string): string | null {
  const t = Date.parse(`${dia}T${hora}:00Z`);
  for (const h of [3, 4]) { const x = t + h * 36e5; if (!isNaN(x) && diaDe(x) === dia && horaDe(x) === hora) return new Date(x).toISOString(); }
  return null;
}
/** Mañana, 3 días, 1 semana. Si cae domingo, pasa al lunes */
export function enDias(n: number, hoy = diaDe(Date.now())) { const d = masDias(hoy, n); return new Date(`${d}T12:00:00Z`).getUTCDay() === 0 ? masDias(d, 1) : d; }
/** Enlace de WhatsApp solo si el teléfono trae el código de país */
export const wa = (tel: string | null | undefined, texto?: string) => { const n = (tel ?? "").replace(/[^\d+]/g, ""); return /^\+\d{8,15}$/.test(n) ? `https://wa.me/${n.slice(1)}${texto ? `?text=${encodeURIComponent(texto)}` : ""}` : null; };
