// components/ejec/MapaEntregas.js — Mapa de las entregas reales del mes (según el romaneo del ruteador).
// Un círculo por cliente: el tamaño es el peso entregado y el color la localidad. Se carga solo cuando se pide.
// Barra propia: tipo de mapa, recentrar, recargar (vuelve a pedir los datos y rearma el mapa) y pantalla completa.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../api/client';
import { isT } from '../../utils/helpers';
import { PARAMS_DEFAULT as P } from '../../simulacion/engine';
import { COLORES, crearMapa, cambiarVista, pintarEntregas, encuadrarPuntos } from '../../simulacion/mapa';

const f0 = (n) => Math.round(n).toLocaleString('es-AR');
const ESPERA_MS = 30000; // si el servidor no contesta en 30 s se corta y se ofrece reintentar

export default function MapaEntregas({ mes, zona }) {
  const marco = useRef(null); const caja = useRef(null); const mapRef = useRef(null);
  const [datos, setDatos] = useState(null); const [error, setError] = useState(''); const [sinMapa, setSinMapa] = useState('');
  const [ocultas, setOcultas] = useState([]); const [vista, setVista] = useState('calle');
  const [intento, setIntento] = useState(0); const [completa, setCompleta] = useState(false);

  // Datos del mes (con tiempo máximo de espera)
  useEffect(() => {
    let vivo = true; const ctl = new AbortController();
    const corte = setTimeout(() => ctl.abort(), ESPERA_MS);
    setDatos(null); setError(''); setOcultas([]);
    apiFetch(`/api/ejecutivo/mapa?mes=${mes}`, { signal: ctl.signal })
      .then((r) => { if (vivo) setDatos(r); })
      .catch((e) => { if (vivo) setError(ctl.signal.aborted ? 'El servidor tardó demasiado en responder.' : (e.message || 'No se pudo cargar')); })
      .finally(() => clearTimeout(corte));
    return () => { vivo = false; clearTimeout(corte); ctl.abort(); };
  }, [mes, intento]);

  // Localidades ordenadas por peso: a las más grandes les toca el color más fuerte
  const locs = useMemo(() => {
    const m = new Map();
    ((datos && datos.data) || []).filter((p) => zona === 'todas' || (zona === 'tandil') === isT(p.l)).forEach((p) => {
      const o = m.get(p.l) || { nombre: p.l, kg: 0, n: 0 }; o.kg += p.kg; o.n += 1; m.set(p.l, o);
    });
    return [...m.values()].sort((a, b) => b.kg - a.kg).map((l, i) => ({ ...l, color: COLORES[i % COLORES.length] }));
  }, [datos, zona]);
  const puntos = useMemo(() => {
    const col = new Map(locs.map((l) => [l.nombre, l.color]));
    return ((datos && datos.data) || []).filter((p) => col.has(p.l) && !ocultas.includes(p.l)).map((p) => ({
      lat: p.la, lon: p.lo, kg: p.kg, color: col.get(p.l), titulo: p.n || `Cliente ${p.c}`,
      detalle: `${p.l} · ${p.v} visita${p.v === 1 ? '' : 's'} · ${f0(p.kg)} kg${p.ch ? ` · ${p.ch}` : ''}` }));
  }, [datos, locs, ocultas]);

  // El mapa se rearma en cada recarga (si quedó trabado, esto lo destraba)
  useEffect(() => {
    if (!caja.current) return undefined;
    setSinMapa(''); setVista('calle');
    const map = crearMapa(caja.current, P.deposito, (m) => setSinMapa(m || 'No cargó el mapa base'));
    mapRef.current = map;
    return () => { clearTimeout(map._vigia); map._removed = true; map.remove(); mapRef.current = null; };
  }, [intento]);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    pintarEntregas(map, puntos);
    if (!ocultas.length) encuadrarPuntos(map, puntos, P.deposito);
  }, [puntos, ocultas.length, intento]);

  // Pantalla completa del bloque entero (mapa + leyenda)
  useEffect(() => {
    const al = () => { const si = document.fullscreenElement === marco.current; setCompleta(si); setTimeout(() => mapRef.current && mapRef.current.resize(), 60); };
    document.addEventListener('fullscreenchange', al);
    return () => document.removeEventListener('fullscreenchange', al);
  }, []);
  const pantallaCompleta = () => {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (marco.current && marco.current.requestFullscreen) marco.current.requestFullscreen();
    } catch { /* el navegador no lo permite */ }
  };

  const alternar = (n) => setOcultas((o) => (o.includes(n) ? o.filter((x) => x !== n) : [...o, n]));
  const soloEsta = (n) => setOcultas(locs.map((l) => l.nombre).filter((x) => x !== n));
  const cambiar = (v) => { setVista(v); const map = mapRef.current; if (map) cambiarVista(map, v, () => pintarEntregas(map, puntos)); };
  const recentrar = () => { const map = mapRef.current; if (map) encuadrarPuntos(map, puntos, P.deposito); };
  const recargar = useCallback(() => setIntento((i) => i + 1), []);
  const kgTotal = puntos.reduce((s, p) => s + p.kg, 0);

  return (
    <div className={`ej-mapa ${completa ? 'completa' : ''}`} ref={marco}>
      <div className="ej-mapa-barra">
        <div className="ej-seg" role="group" aria-label="Tipo de mapa">
          {[['calle', 'Calle'], ['hib', 'Satélite']].map(([k, lb]) => <button key={k} className={vista === k ? 'on' : ''} onClick={() => cambiar(k)}>{lb}</button>)}
        </div>
        <div className="ej-mapa-acc">
          <button className="ej-btn" onClick={recentrar} disabled={!puntos.length} title="Volver a encuadrar todos los clientes">Recentrar</button>
          <button className="ej-btn" onClick={recargar} title="Vuelve a pedir los datos y rearma el mapa">↻ Recargar</button>
          <button className="ej-btn" onClick={pantallaCompleta} title="Pantalla completa">{completa ? 'Salir de pantalla completa' : '⛶ Pantalla completa'}</button>
        </div>
      </div>
      <div ref={caja} className="ej-mapa-lienzo" role="img" aria-label="Mapa de entregas del mes" key={intento} />
      {!datos && !error && <div className="ej-cargando">Cargando entregas…</div>}
      {error && (
        <div className="ej-op mal"><span className="ic">⚠️</span>
          <span style={{ flex: 1 }}>{error}</span>
          <button className="ej-btn" onClick={recargar}>Reintentar</button>
        </div>
      )}
      {sinMapa && <div className="ej-op"><span className="ic">ℹ️</span><span style={{ flex: 1 }}>El mapa base no cargó ({sinMapa}). Se muestra un fondo simple.</span><button className="ej-btn" onClick={recargar}>Reintentar</button></div>}
      {datos && !datos.data.length && <div className="ej-vacio">No hay romaneos cargados de este mes. Se suben desde Importar.</div>}
      {datos && datos.data.length > 0 && (
        <>
          <div className="ej-mapa-pie">
            <span>{f0(puntos.length)} clientes · {f0(kgTotal / 1000)} t · {datos.dias} días de romaneo · el tamaño del círculo es el peso entregado</span>
            {ocultas.length > 0 && <button className="ej-btn" onClick={() => setOcultas([])}>Mostrar todas</button>}
          </div>
          <div className="ej-chips" aria-label="Localidades (tocá para ocultar o mostrar; doble clic para ver solo esa)">
            {locs.map((l) => (
              <button key={l.nombre} className={ocultas.includes(l.nombre) ? '' : 'on'} onClick={() => alternar(l.nombre)} onDoubleClick={() => soloEsta(l.nombre)}
                title={`${l.n} clientes · ${f0(l.kg)} kg · doble clic: ver solo esta`} aria-pressed={!ocultas.includes(l.nombre)}>
                <i className="ej-punto" style={{ background: l.color }} /> {l.nombre}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
