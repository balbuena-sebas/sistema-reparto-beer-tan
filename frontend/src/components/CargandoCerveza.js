// components/CargandoCerveza.js — Indicador de carga: un cajón que se llena de botellas.
// La animación (Lottie, public/loader-cerveza.json) y el reproductor se bajan recién cuando hacen falta;
// mientras llegan —o si fallan— se ve un círculo girando, así la pantalla nunca queda vacía.
import React, { useEffect, useRef, useState } from 'react';

export default function CargandoCerveza({ texto = 'Cargando…', chico = false }) {
  const caja = useRef(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    let anim = null; let vivo = true;
    // La animación pesa ~400 KB: solo se baja si la espera se alarga, para no frenar la carga normal de la página
    const espera = setTimeout(async () => {
      try {
        const [mod, datos] = await Promise.all([
          import('lottie-web/build/player/lottie_light'),
          fetch(`${process.env.PUBLIC_URL || ''}/loader-cerveza.json`).then((r) => { if (!r.ok) throw new Error('sin animación'); return r.json(); }),
        ]);
        if (!vivo || !caja.current) return;
        const lottie = mod.default || mod;
        const quieto = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        anim = lottie.loadAnimation({ container: caja.current, renderer: 'svg', loop: true, autoplay: !quieto, animationData: datos,
          rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
        if (quieto) anim.goToAndStop(120, true);
        setListo(true);
      } catch { /* queda el círculo */ }
    }, 1500);
    return () => { vivo = false; clearTimeout(espera); if (anim) anim.destroy(); };
  }, []);

  return (
    <div className={`bt-carga ${chico ? 'bt-carga-chico' : ''}`} role="status" aria-live="polite">
      <div ref={caja} className="bt-carga-anim" style={listo ? undefined : { display: 'none' }} />
      {!listo && <span className="bt-spin" aria-hidden="true" />}
      {texto && <div className="bt-carga-tx">{texto}</div>}
    </div>
  );
}
