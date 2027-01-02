import { useEffect, useRef, type ReactNode } from "react";

/** Ventana al centro (hoja completa en el celular). `fija`: no se cierra con Escape ni tocando afuera, y lo de atrás queda bloqueado. */
export function Modal({ titulo, sub, onClose, fija = false, children }: { titulo: string; sub?: ReactNode; onClose?: () => void; fija?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), cerrar = useRef(onClose);
  cerrar.current = onClose;
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // El navegador puede cerrar un diálogo al segundo Escape aunque se cancele el primero
    const alCerrar = () => { if (!d.isConnected) return; if (fija) d.showModal(); else cerrar.current?.(); };
    d.addEventListener("close", alCerrar);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { d.removeEventListener("close", alCerrar); document.body.style.overflow = o; d.close(); };
  }, [fija]);
  return (
    <dialog ref={ref} className="mod" aria-label={titulo} onCancel={(e) => { if (fija) e.preventDefault(); }} onMouseDown={(e) => { if (!fija && e.target === e.currentTarget) onClose?.(); }}>
      <div className="mod-c">
        <header><div><h2>{titulo}</h2>{sub && <p>{sub}</p>}</div>{!fija && <button type="button" className="link" onClick={onClose}>Cerrar</button>}</header>
        {children}
      </div>
    </dialog>
  );
}
