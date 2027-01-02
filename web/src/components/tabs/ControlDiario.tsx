// Comercial. 02-01-2027 (Agustín): una sola vista, «En vivo». Resumen, Grabaciones, Closers y datos, Seguimientos, Cómo levantar cada métrica, Revisar,
// 1 a 1, Anuncios y objeciones y Candidatos salieron de la pantalla; su código sigue en Gestion, ClosersDatos, Grabaciones, MetasMes y Protocolos,
// y el Resumen está en git (commit bd1feaf). Próximo paso pedido: filtrar por fechas.
import { useCallback, useState } from "react";
import { Modal } from "../Modal";
import { FormResultado } from "../ResultadoLlamada";
import { diaDe, diaLargo, horaDe } from "../../lib/chile";
import { EnVivo } from "./EnVivo";

/** 02-01-2027 (Agustín): quienes salieron no se nombran en la pantalla. Sus llamadas pasadas siguen contando, como «Equipo anterior» */
const SALIERON = new Set(["Carlos", "Natalia", "Carmenza", "Diana", "Jenny", "Mileces", "Sin closer"]);
export const sinBajas = <T extends { closer: string }>(xs: T[]): T[] => xs.map((x) => (SALIERON.has(x.closer) ? { ...x, closer: "Equipo anterior" } : x));

export interface Tramo { tramo: "dia" | "sem" | "serie" | "sem_ant" | "mes"; clave: string; citas: number; asistio: number; no_vino: number; sin_resultado: number; por_venir: number; oferta: number; oferta_sin_dato: number; cierres: number; sin_fecha: number; pidio_pago: number; pago_sin_dato: number }
export interface Llamada {
  id: string; contact_id: string; nombre: string; inicio: string; closer: string; producto: string; ingresos: string | null;
  resultado: "asistio" | "no_vino" | "sin_resultado" | "por_venir" | "en_curso" | "reprogramada"; oferta: boolean | null; cerro: boolean;
  objecion: string | null; etapa: string | null; proxima: string | null; seguimiento: string | null; sin_fecha: boolean;
  minuto_precio: number | null; pidio_pago: boolean | null; frase: string | null; cobrado: number | null; grabacion: string | null; cargada: string | null;
  vino_cargado: "asistio" | "no_vino" | "reprogramada" | null; oferta_cargada: boolean | null; objecion_cargada: string | null; proxima_cargada: string | null;
}
interface Pendiente { id: string; contact_id: string; nombre: string; inicio: string; closer: string; producto: string; ingresos: string | null; etapa: string | null; falta: string }
export interface Agenda { id: string; contact_id: string; nombre: string; creada: string; llamada: string; closer: string; producto: string; ingresos: string | null; cancelada: boolean; minutos: number | null; setter: string | null; confirmada: string | null; confirmo: boolean | null; decide: string | null; nota: string | null }
export interface Datos {
  dia: string; ahora: string; sync_ghl: string | null; sync_hoja: string | null; tramos: Tramo[]; llamadas: Llamada[]; pendientes: Pendiente[]; agendas: Agenda[];
  canceladas: number; ventas: { n: number; vendido: number; cobrado: number };
  rol: "manager" | "closer" | "setter"; yo?: string; ventas_mes: { closer: string; n: number; vendido: number; cobrado: number }[]; agendas_mes: number;
}

export function ControlDiario({ reloadKey, alCargar }: { reloadKey: number; alCargar: () => void }) {
  const [n, setN] = useState(0);
  const [carga, setCarga] = useState<Llamada | null>(null);
  const recargar = useCallback(() => { setN((x) => x + 1); alCargar(); }, [alCargar]);
  return (
    <div className="tab-col cd">
      <div className="cd-cab"><h1>En vivo</h1><span className="muted">Hora de Chile · se actualiza solo cada minuto</span></div>
      <EnVivo recarga={n + reloadKey} cargar={setCarga} />
      {carga && <Modal titulo="¿Qué pasó con esta llamada?" sub={<><b>{carga.nombre}</b> · {diaLargo(diaDe(carga.inicio))}, {horaDe(carga.inicio)} · {carga.closer}</>} onClose={() => setCarga(null)}>
        <FormResultado citaId={carga.id} alGuardar={() => { setCarga(null); recargar(); }} /></Modal>}
    </div>
  );
}
