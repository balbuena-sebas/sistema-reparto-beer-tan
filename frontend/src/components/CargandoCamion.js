// components/CargandoCamion.js — Indicador de carga: un camión recibe las cajas, cierra la puerta y sale.
// Es solo un SVG con animación CSS (sin imágenes ni librerías): pesa casi nada y respeta "reducir movimiento".
import React from 'react';

export default function CargandoCamion({ texto = 'Cargando…', chico = false }) {
  return (
    <div className={`bt-camion ${chico ? 'bt-camion-chico' : ''}`} role="status" aria-live="polite">
      <svg viewBox="0 0 240 96" aria-hidden="true" focusable="false">
        <line className="bt-ruta" x1="0" y1="82" x2="240" y2="82" />
        <g className="bt-cam">
          {/* caja de carga */}
          <rect x="22" y="22" width="96" height="46" rx="3" className="bt-caja-c" />
          {/* cajas que entran */}
          <rect className="bt-cj bt-cj1" x="30" y="48" width="22" height="18" rx="2" />
          <rect className="bt-cj bt-cj2" x="56" y="48" width="22" height="18" rx="2" />
          <rect className="bt-cj bt-cj3" x="82" y="48" width="22" height="18" rx="2" />
          <rect className="bt-cj bt-cj4" x="43" y="29" width="22" height="18" rx="2" />
          <rect className="bt-cj bt-cj5" x="69" y="29" width="22" height="18" rx="2" />
          {/* puerta trasera: sube abierta y baja al cerrar */}
          <rect className="bt-puerta" x="19" y="22" width="5" height="46" rx="1.5" />
          {/* cabina */}
          <path className="bt-cabina" d="M120 32h26l16 17v19h-42z" />
          <path className="bt-vidrio" d="M127 38h15l9 10h-24z" />
          {/* chasis y ruedas */}
          <rect x="18" y="68" width="146" height="6" rx="2" className="bt-chasis" />
          <g className="bt-rueda" style={{ transformOrigin: '48px 76px' }}><circle cx="48" cy="76" r="8" /><line x1="48" y1="70" x2="48" y2="82" /></g>
          <g className="bt-rueda" style={{ transformOrigin: '138px 76px' }}><circle cx="138" cy="76" r="8" /><line x1="138" y1="70" x2="138" y2="82" /></g>
        </g>
      </svg>
      {texto && <div className="bt-camion-tx">{texto}</div>}
    </div>
  );
}
