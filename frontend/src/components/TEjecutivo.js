// components/TEjecutivo.js — Vista ejecutiva: el mes completo (o acumulado del mes en curso), su evolución y las localidades.
// Lee un resumen mensual muy liviano (/api/ejecutivo) que el backend arma desde Registros, Foxtrot y Rechazos.
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { fp as fpBase, isT } from '../utils/helpers';
import { PARAMS_DEFAULT as P } from '../simulacion/engine';
import { Tile, Contar, Variacion, Barra, Evolucion, Spark, Seccion } from './ejec/ui';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const mesLargo = (m) => `${MESES_LARGO[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const suma = (m, n) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const hoyMes = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

const CAP_BULTOS = P.palletsPorCamion * P.bultosPorPallet;          // capacidad de un camión en bultos
// Formatos a prueba de vacíos: un mes puede no tener alguna fuente (Registros, Foxtrot, Rechazos) y el dato queda en null
const ok = (n) => n != null && Number.isFinite(Number(n));
const f0 = (n) => (ok(n) ? Math.round(n).toLocaleString('es-AR') : '—');
const f1 = (n) => (ok(n) ? Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : '—');
const fp = (n) => (ok(n) ? fpBase(n) : '—');
const div = (a, b) => (b ? a / b : null);
// Plata abreviada para totales grandes: $878.769.042 → $878,8 M
const fpC = (n) => {
  if (!ok(n)) return '—';
  const x = Math.abs(n);
  if (x >= 1e6) return `$${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (x >= 1e4) return `$${Math.round(n / 1e3).toLocaleString('es-AR')} mil`;
  return fp(n);
};
// "TANDIL (TANDIL)" → "Tandil"; "JUAN N FERNANDEZ (TANDIL)" → "Juan N Fernandez"
const lindo = (k) => String(k).replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase());
const zonaDe = (k) => { const z = /\(([^)]*)\)\s*$/.exec(String(k)); const zz = z ? lindo(z[1]) : ''; return zz && zz !== lindo(k) ? zz : ''; }; // no repite «Tandil (Tandil)»
const OCUP_META = 75; // ocupación razonable para estimar cuántos camiones harían falta
const NIVEL_OCUP = { ok: 'Buena', aviso: 'Media', mal: 'Baja', nd: '' };
const listaY = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
// "sube 3,1% contra Mayo" / "igual que Mayo"
const cambio = (act, prev, mesNombre) => {
  if (!ok(act) || !ok(prev) || !prev) return null;
  const p = ((act - prev) / Math.abs(prev)) * 100;
  if (Math.abs(p) < 0.5) return `igual que ${mesNombre}`;
  return `${p > 0 ? 'sube' : 'baja'} ${f1(Math.abs(p))}% contra ${mesNombre}`;
};

// Suma varias filas (por ejemplo las localidades de una zona)
function juntar(filas) {
  if (!filas.length) return null;
  const o = { rep: 0, dias: 0, bul: 0, bol: 0, cos: 0, rec: 0, per: 0, hc: 0, ha: 0, km: 0, fx: 0 };
  filas.forEach((f) => { Object.keys(o).forEach((k) => { if (k === 'dias') o.dias = Math.max(o.dias, f.dias || 0); else o[k] += f[k] || 0; }); if (f.rch) o.rch = f.rch; if (f.fac) o.fac = f.fac;
    // romaneo por localidad (clientes, kilos, días): sirve para zonas en meses sin Registros
    if (f.ro) { o.ro = o.ro || { pa: 0, kg: 0, dias: 0 }; o.ro.pa += f.ro.pa || 0; o.ro.kg += f.ro.kg || 0; o.ro.dias = Math.max(o.ro.dias, f.ro.dias || 0); } });
  return o;
}
// Indicadores derivados de una fila de resumen
function ind(a) {
  if (!a || (!a.rep && !a.fr && !a.rch && !a.ro)) return null;
  const hayReg = a.rep > 0;
  const bulCam = hayReg ? div(a.bul, a.rep) : null;
  const ro = !hayReg && !a.fr && a.ro ? a.ro : null; // sin Registros ni Foxtrot: se usa el romaneo del ruteador
  return {
    hayReg, deRomaneo: !!ro, camiones: a.rep || a.fr || (ro ? ro.rt : 0), pdv: a.fcl || (ro ? ro.pa : 0), deFoxtrot: !hayReg && !!a.fr,
    bulCam, bolCam: hayReg ? div(a.bol, a.rep) : null, camDia: hayReg ? div(a.rep, a.dias) : null,
    ocup: bulCam != null ? (bulCam / CAP_BULTOS) * 100 : ro && ro.cp ? (ro.pl / ro.cp) * 100 : null,
    ocupKg: bulCam != null && P.capacidadKg ? ((bulCam * P.kgPorBulto) / P.capacidadKg) * 100 : null,
    cosBul: hayReg ? div(a.cos, a.bul) : null, cosCam: hayReg ? div(a.cos, a.rep) : null, cosPdv: hayReg ? div(a.cos, a.bol) : null,
    jornada: a.fx ? a.hc / a.fx : a.fr && a.fh ? a.fh / a.fr : null,
    horas: a.fx ? a.hc + a.ha : a.fh || (ro && ro.h) || null, soloChofer: !a.fx && !!a.fh,
    rechPct: a.rch && a.bul ? (a.rch.bul / a.bul) * 100 : null,
    pesoT: ro ? ro.kg / 1000 : (a.bul * P.kgPorBulto) / 1000,
  };
}

const METRICAS = [
  { id: 'bulCam', lb: 'Bultos / camión', fmt: f0, v: (i) => i.bulCam, ref: CAP_BULTOS },
  { id: 'bolCam', lb: 'Destinos / camión', fmt: f1, v: (i) => i.bolCam },
  { id: 'ocup', lb: 'Ocupación %', fmt: (n) => `${f0(n)}%`, v: (i) => i.ocup, ref: 100 },
  { id: 'cosBul', lb: 'Costo / bulto', fmt: (n) => fp(n), v: (i) => i.cosBul, bajaBien: true },
  { id: 'camDia', lb: 'Camiones / día', fmt: f1, v: (i) => i.camDia },
  { id: 'rechPct', lb: 'Rechazos %', fmt: (n) => `${f1(n)}%`, v: (i) => i.rechPct, bajaBien: true },
  { id: 'jornada', lb: 'Jornada (h)', fmt: f1, v: (i) => i.jornada },
];

const MapaEntregas = lazy(() => import('./ejec/MapaEntregas'));
const nivelOcup = (o) => (o == null ? 'nd' : o >= 75 ? 'ok' : o >= 50 ? 'aviso' : 'mal');

export function TEjecutivo({ loggedInUser, onIr }) {
  const actual = hoyMes();
  const diaHoy = new Date().getDate();
  const elegido = useRef(false); // el usuario ya eligió un mes: no se lo cambia solo
  const [n, setN] = useState(12);
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [mes, setMes] = useState(actual);
  const [zona, setZona] = useState('todas');
  const [met, setMet] = useState('bulCam');
  const [orden, setOrden] = useState({ k: 'bul', d: -1 });
  const [abierta, setAbierta] = useState(null);
  const [buscar, setBuscar] = useState('');
  // Barra de filtros fija: se achica al bajar y queda debajo del encabezado de la app
  const [fija, setFija] = useState(false);
  const [topHead, setTopHead] = useState(0);
  useEffect(() => {
    const medir = () => { const h = document.querySelector('.app-head'); setTopHead(h ? h.offsetHeight : 0); };
    const onScroll = () => setFija((f) => (f ? window.scrollY > 90 : window.scrollY > 150)); // con margen para que no titile
    medir(); onScroll();
    window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('resize', medir);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', medir); };
  }, []);
  // Informe del mes: abre todas las secciones, saca el mapa y llama a imprimir (de ahí se puede guardar como PDF)
  const [imprimiendo, setImprimiendo] = useState(false);
  useEffect(() => {
    if (!imprimiendo) return undefined;
    const fin = () => setImprimiendo(false);
    window.addEventListener('afterprint', fin);
    const t = setTimeout(() => { window.print(); }, 900); // deja terminar las animaciones de los números
    return () => { clearTimeout(t); window.removeEventListener('afterprint', fin); };
  }, [imprimiendo]);
  const imprimir = () => { setAbierta(null); setBuscar(''); setImprimiendo(true); };
  const esAdmin = String((loggedInUser && loggedInUser.role) || '').toLowerCase() === 'admin';

  const cargar = useCallback(async (forzar = false) => {
    setCargando(true); setError('');
    try {
      // El servidor calcula unos pocos meses por vez; se vuelve a pedir hasta completar (los meses ya calculados quedan guardados)
      for (let k = 0; k < 10; k += 1) {
        const r = await apiFetch(`/api/ejecutivo?desde=${suma(actual, -(n - 1))}&hasta=${actual}${forzar && k === 0 ? '&refrescar=1' : ''}`);
        setFilas(r.data || []);
        if (!r.pendientes) break;
      }
    } catch (e) { setError(e.message || 'No se pudo cargar'); }
    setCargando(false);
  }, [n, actual]);
  useEffect(() => { cargar(false); }, [cargar]);

  // porMes[mes] = { '*': fila, Localidad: fila, ... }
  const porMes = useMemo(() => {
    const o = {};
    (filas || []).forEach((f) => { (o[f.mes] = o[f.mes] || {})[f.clave] = f; });
    return o;
  }, [filas]);
  const mesesConDatos = useMemo(() => Object.keys(porMes).filter((m) => porMes[m]['*']).sort().reverse(), [porMes]);
  const rango = useMemo(() => Array.from({ length: n }, (_, i) => suma(actual, -(n - 1 - i))), [n, actual]);

  // Al entrar se abre el último mes cerrado con datos: el mes en curso siempre está incompleto
  useEffect(() => {
    if (elegido.current || !filas) return;
    elegido.current = true;
    const cerradoConDatos = mesesConDatos.find((m) => m < actual);
    if (cerradoConDatos) setMes(cerradoConDatos);
  }, [filas, mesesConDatos, actual]);
  const elegirMes = (m) => { if (!m) return; elegido.current = true; setMes(m); setAbierta(null); };

  // Fila del período (total o suma de la zona elegida)
  const filaDe = useCallback((m) => {
    const d = porMes[m]; if (!d) return null;
    if (zona === 'todas') return d['*'] || null;
    const locs = Object.keys(d).filter((k) => k !== '*' && (zona === 'tandil') === isT(k));
    return juntar(locs.map((k) => d[k]));
  }, [porMes, zona]);

  const a = filaDe(mes), i = ind(a);
  const mesPrev = suma(mes, -1);
  const ant = ind(filaDe(mesPrev));
  const enCurso = mes === actual;
  const cerrado = !enCurso && !!ant;

  // Localidades del período
  const localidades = useMemo(() => {
    const d = porMes[mes] || {};
    const prevs = rango.map((m) => porMes[m]);
    return Object.keys(d).filter((k) => k !== '*' && (zona === 'todas' || (zona === 'tandil') === isT(k))).map((k) => {
      const fila = d[k]; const x = ind(fila);
      return { nombre: k, fila, i: x, spark: prevs.map((p) => (p && p[k] ? ind(p[k])?.bulCam ?? null : null)), sparkRo: prevs.map((p) => (p && p[k] && p[k].ro ? p[k].ro.pa : null)) };
    });
  }, [porMes, mes, zona, rango]);
  const modoRo = !!i && !i.hayReg && localidades.some((l) => l.fila.ro);
  const ordenadas = useMemo(() => {
    const k = modoRo && orden.k === 'bul' ? 'pa' : orden.k; // sin Registros, el orden por defecto es por clientes del romaneo
    const val = (l) => ({ nombre: l.nombre.toLowerCase(), rep: l.fila.rep, bul: l.fila.bul, bulCam: l.i?.bulCam, bolCam: l.i?.bolCam, ocup: l.i?.ocup, cosBul: l.i?.cosBul, jornada: l.i?.jornada, pa: l.fila.ro?.pa, kg: l.fila.ro?.kg, dias: l.fila.ro?.dias }[k]);
    const q = buscar.trim().toLowerCase();
    return localidades.filter((l) => !q || l.nombre.toLowerCase().includes(q)).sort((x, y) => { const p = val(x), q = val(y); if (p == null) return 1; if (q == null) return -1; return (p > q ? 1 : p < q ? -1 : 0) * orden.d; });
  }, [localidades, orden, buscar, modoRo]);
  const hayJornada = localidades.some((l) => ok(l.i?.jornada));

  // Oportunidades por localidad, con un ahorro estimado para ordenarlas por plata
  //  · Baja carga: si cada camión saliera al OCUP_META% de su capacidad, sobrarían camiones; ahorro = camiones que sobran × costo por camión.
  //  · Costo alto: ahorro = (costo por bulto − promedio) × bultos.
  //  · Al límite: no hay ahorro, es un riesgo (conviene prever otro camión).
  const oportunidades = useMemo(() => {
    if (!i) return [];
    const out = [];
    localidades.forEach((l) => {
      if (!l.i || !l.i.hayReg) return;
      const { rep, bul } = l.fila;
      if (rep >= 3 && l.i.ocup < 50) {
        const hacen = Math.max(1, Math.ceil(bul / (CAP_BULTOS * OCUP_META / 100)));
        const sobran = rep - hacen;
        out.push({ tipo: 'carga', l, hacen, ahorro: sobran > 0 && ok(l.i.cosCam) ? sobran * l.i.cosCam : null });
      }
      if (rep >= 2 && i.cosBul && l.i.cosBul > i.cosBul * 1.25) out.push({ tipo: 'costo', l, ahorro: (l.i.cosBul - i.cosBul) * bul, dif: (l.i.cosBul / i.cosBul - 1) * 100 });
      if (rep >= 2 && l.i.ocup > 95) out.push({ tipo: 'limite', l, ahorro: null });
    });
    return out.sort((p, q) => (q.tipo === 'limite') - (p.tipo === 'limite') || (q.ahorro || 0) - (p.ahorro || 0)).slice(0, 8);
  }, [localidades, i]);
  const ahorroTotal = useMemo(() => {
    // Una localidad puede aparecer por carga y por costo: se cuenta solo el mayor de sus ahorros
    const porLoc = {};
    oportunidades.forEach((o) => { if (o.ahorro) porLoc[o.l.nombre] = Math.max(porLoc[o.l.nombre] || 0, o.ahorro); });
    return Object.values(porLoc).reduce((s, x) => s + x, 0);
  }, [oportunidades]);
  // Avisos generales del período (no son de una localidad)
  const avisos = [];
  if (i && ant && i.bulCam && ant.bulCam && i.bulCam < ant.bulCam * 0.85) avisos.push({ t: 'aviso', ic: '📦', x: `Los bultos por camión bajaron ${f0((1 - i.bulCam / ant.bulCam) * 100)}% contra ${mesLargo(mesPrev)}.` });
  if (i && ant && i.rechPct != null && ant.rechPct != null && i.rechPct > ant.rechPct * 1.2) avisos.push({ t: 'mal', ic: '❌', x: `Los rechazos subieron a ${f1(i.rechPct)}% (antes ${f1(ant.rechPct)}%).` });
  const irALocalidad = (nombre) => {
    setAbierta(nombre); setBuscar('');
    setTimeout(() => { const el = document.getElementById(`ej-loc-${nombre}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
  };

  // Serie de los meses mostrados hasta el elegido, para las curvas de las tarjetas
  const serie = (f) => rango.filter((r) => r <= mes).map((r) => { const fi = filaDe(r); const x = ind(fi); const v = x ? f(x, fi) : null; return ok(v) ? v : null; });
  const nomPrev = (MESES_LARGO[+mesPrev.slice(5) - 1] || '').toLowerCase();

  // Resumen del mes en una frase, armado con los datos
  const resumen = (() => {
    if (!a || !i) return null;
    const out = [];
    out.push(<React.Fragment key="q">{i.hayReg
      ? <>Se hicieron <b>{f0(a.rep)} repartos</b> con <b>{f0(a.bul)} bultos</b> ({f0(i.bulCam)} por camión).</>
      : i.camiones ? <>Se hicieron <b>{f0(i.camiones)} rutas</b>{i.pdv ? <> y se atendieron <b>{f0(i.pdv)} puntos de venta</b></> : null}.</>
        : i.pdv ? <>Se atendieron <b>{f0(i.pdv)} puntos de venta</b>{a.ro && a.ro.kg ? <> con <b>{f1(a.ro.kg / 1000)} t</b> entregadas</> : null}.</> : null}</React.Fragment>);
    if (ok(i.cosBul)) {
      const c = ant && cambio(i.cosBul, ant.cosBul, nomPrev);
      out.push(<React.Fragment key="c"> El reparto costó <b>{fpC(a.cos)}</b>, o sea <b>{fp(i.cosBul)} por bulto</b>{c ? ` (${c})` : ''}.</React.Fragment>);
    }
    if (ok(i.ocup)) out.push(<React.Fragment key="o"> Los camiones salieron al <b>{f0(i.ocup)}% de su capacidad</b>{i.ocup < 50 ? ', por debajo de lo conveniente' : i.ocup < 75 ? ', un nivel aceptable' : ', bien aprovechados'}.</React.Fragment>);
    if (ok(i.rechPct)) out.push(<React.Fragment key="r"> Se rechazó el <b>{f1(i.rechPct)}% de los bultos</b>{ant && ok(ant.rechPct) ? ` (${f1(ant.rechPct)}% en ${nomPrev})` : ''}.</React.Fragment>);
    const bajas = localidades.filter((l) => l.i && l.fila.rep >= 3 && ok(l.i.ocup) && l.i.ocup < 50).sort((x, y) => y.fila.rep - x.fila.rep);
    if (bajas.length) out.push(<React.Fragment key="f"> Para mirar: <b>{bajas.length === 1 ? '1 localidad sale' : `${bajas.length} localidades salen`} con menos de la mitad de carga</b>; la de más viajes es {lindo(bajas[0].nombre)} ({bajas[0].fila.rep} camiones al {f0(bajas[0].i.ocup)}%).</React.Fragment>);
    return out;
  })();

  const m = METRICAS.find((x) => x.id === met) || METRICAS[0];
  const valDe = (mm) => { const x = ind(filaDe(mm)); const v = x ? m.v(x) : null; return ok(v) ? v : null; };
  const mesAnio = suma(mes, -12);
  const vMes = valDe(mes), vAnio = valDe(mesAnio);
  const puntos = rango.map((r) => { const x = ind(filaDe(r)); const v = x ? m.v(x) : null; return { etiqueta: MESES[+r.slice(5) - 1], valor: v != null && Number.isFinite(v) ? v : null, mes: r }; });

  // Exporta la tabla de localidades tal como se ve (filtro y orden) a un CSV que abre Excel
  const exportarCSV = () => {
    const num = (n, d = 0) => (ok(n) ? Number(n).toFixed(d).replace('.', ',') : '');
    if (modoRo) {
      const filasRo = [['Localidad', 'Clientes entregados', 'Kilos', 'Días con entregas']];
      ordenadas.forEach((l) => filasRo.push([l.nombre, l.fila.ro?.pa ?? '', num(l.fila.ro?.kg), l.fila.ro?.dias ?? '']));
      return descargarCSV(filasRo);
    }
    const filas = [['Localidad', 'Camiones', 'Bultos', 'Bultos por camión', 'Destinos por camión', 'Ocupación %', 'Costo por bulto', 'Jornada (h)', 'Costo total', 'Días']];
    ordenadas.forEach((l) => filas.push([l.nombre, l.fila.rep, num(l.fila.bul), num(l.i?.bulCam), num(l.i?.bolCam, 1), num(l.i?.ocup), num(l.i?.cosBul, 2), num(l.i?.jornada, 1), num(l.fila.cos), l.fila.dias]));
    return descargarCSV(filas);
  };
  const descargarCSV = (filas) => {
    const csv = '\ufeff' + filas.map((f) => f.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `localidades-${mes}${zona !== 'todas' ? '-' + zona : ''}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const clic = (k) => setOrden((o) => (o.k === k ? { k, d: -o.d } : { k, d: k === 'nombre' ? 1 : -1 }));
  const Th = ({ k, children }) => <th onClick={() => clic(k)} aria-sort={orden.k === k ? (orden.d > 0 ? 'ascending' : 'descending') : 'none'}>{children}{orden.k === k ? (orden.d > 0 ? ' ▲' : ' ▼') : ''}</th>;

  const selMeses = useMemo(() => { const s = new Set([...mesesConDatos, actual]); return [...s].sort().reverse(); }, [mesesConDatos, actual]);
  const fuentes = [
    { nombre: 'Registros', ok: !!(a && a.rep), detalle: a && a.rep ? `${a.rep} repartos` : 'Sin registros de reparto en este mes' },
    { nombre: 'Foxtrot', ok: !!(a && (a.fx || a.fr)), detalle: a && a.fr ? `${a.fr} rutas de Foxtrot` : 'Sin datos de Foxtrot en este mes' },
    { nombre: 'Romaneo', ok: !!(a && a.ro), detalle: a && a.ro ? `${a.ro.dias} días · ${a.ro.rt} rutas planificadas` : 'Sin romaneos de este mes' },
    { nombre: 'Rechazos', ok: !!(a && a.rch), detalle: a && a.rch ? `${a.rch.n} líneas con rechazo` : 'Sin datos de Rechazos en este mes' },
    { nombre: 'Facturación', ok: !!(a && a.fac), detalle: 'Facturación por camión (se carga desde Importar)' },
  ];
  const faltan = fuentes.filter((f) => !f.ok);

  return (
    <div className="ej">
      <div className="ej-print-head" aria-hidden="true">
        <div><b>Beer Tan SA</b> · Informe ejecutivo de reparto</div>
        <div>{mesLargo(mes)}{enCurso ? ` (parcial, al día ${diaHoy})` : ''} · Zona: {zona === 'todas' ? 'todas' : zona === 'tandil' ? 'Tandil' : 'Las Flores'} · Generado el {new Date().toLocaleDateString('es-AR')}</div>
      </div>
      <div className={`ej-head ${fija ? 'fija' : ''}`} style={{ top: topHead }}>
        <div>
          <h2>Resumen ejecutivo</h2>
          <p>{enCurso ? <><span className="ej-parcial">Parcial</span> {mesLargo(mes)} hasta el día {diaHoy}{a && a.dias ? ` · ${a.dias} días con reparto` : ''}</> : `Mes completo · ${mesLargo(mes)}`}</p>
        </div>
        <div className="ej-ctrl">
          <select className="ej-sel" value={mes} onChange={(e) => elegirMes(e.target.value)} aria-label="Mes">
            {selMeses.map((x) => <option key={x} value={x}>{mesLargo(x)}{x === actual ? ` (parcial, al día ${diaHoy})` : ''}</option>)}
          </select>
          <div className="ej-seg" role="group" aria-label="Zona">
            {[['todas', 'Todas'], ['tandil', 'Tandil'], ['flores', 'Las Flores']].map(([k, lb]) => <button key={k} className={zona === k ? 'on' : ''} onClick={() => { setZona(k); setAbierta(null); }}>{lb}</button>)}
          </div>
          <button className="ej-btn ej-btn-inf" onClick={imprimir} disabled={!a || imprimiendo} title="Arma una versión para imprimir o guardar como PDF">🖨 Informe del mes</button>
          {esAdmin && <button className="ej-btn" onClick={() => cargar(true)} disabled={cargando} title="Vuelve a calcular todos los meses mostrados">{cargando ? 'Calculando…' : '↻ Recalcular'}</button>}
        </div>
      </div>

      {error && <div className="ej-card" role="alert"><b>No se pudo cargar el resumen.</b> <span style={{ color: '#6b7280' }}>{error}</span> <button className="ej-btn" onClick={() => cargar(false)}>Reintentar</button></div>}
      {!filas && !error && <div className="ej-cargando">Calculando el resumen…</div>}

      {filas && !a && !error && <div className="ej-card ej-vacio">No hay datos de {mesLargo(mes)}{zona !== 'todas' ? ' para esta zona' : ''}. Elegí otro mes.</div>}

      {a && i && (
        <>
          {resumen && resumen.length > 0 && (
            <div className="ej-resumen">
              <span className="ej-resumen-et">En pocas palabras</span>
              <p>{resumen}</p>
            </div>
          )}

          <div className="ej-grid ej-grid-hero">
            {ok(i.cosBul) && (
              <Tile clase="hero" idx={0} icono="💰" etiqueta="Costo por bulto" detalle={`Total ${fpC(a.cos)} · ${fpC(i.cosCam)} por camión`}
                variacion={ant ? <Variacion actual={i.cosBul} previo={ant.cosBul} mejorSiBaja /> : null}
                tendencia={<Spark area valores={serie((x) => x.cosBul)} titulo="Costo por bulto, últimos meses" />}>
                <Contar valor={i.cosBul} fmt={(x) => fp(x)} />
              </Tile>
            )}
            {ok(i.ocup) && (
              <Tile clase="hero" idx={1} icono="🏭" etiqueta="Ocupación de bodega" tono={nivelOcup(i.ocup)} ayuda={`Bultos por camión sobre la capacidad (${P.palletsPorCamion} pallets ≈ ${f0(CAP_BULTOS)} bultos)`}
                detalle={i.hayReg ? `Peso ${f0(i.ocupKg)}% del máximo de ${f1(P.capacidadKg / 1000)} t` : 'Según el romaneo del ruteador'}
                variacion={ant && ok(ant.ocup) ? <Variacion actual={i.ocup} previo={ant.ocup} /> : null}
                tendencia={<Spark area valores={serie((x) => x.ocup)} titulo="Ocupación, últimos meses" />}>
                <Contar valor={i.ocup} fmt={(x) => `${f0(x)}%`} /><Barra pct={i.ocup} etiqueta="Ocupación" />
              </Tile>
            )}
            {(ok(i.rechPct) || a.rch) && (
              <Tile clase="hero" idx={2} icono="❌" etiqueta="Rechazos" tono={i.rechPct == null ? 'base' : i.rechPct > 3 ? 'mal' : 'ok'}
                detalle={`${fpC(a.rch?.imp)} · ${f0(a.rch?.bul)} bultos rechazados${i.rechPct == null ? ' (el % necesita los Registros)' : ''}`}
                variacion={ant && ok(i.rechPct) && ok(ant.rechPct) ? <Variacion actual={i.rechPct} previo={ant.rechPct} mejorSiBaja /> : null}
                tendencia={<Spark area valores={serie((x) => x.rechPct)} titulo="Rechazos, últimos meses" />}>
                {ok(i.rechPct) ? <Contar valor={i.rechPct} fmt={(x) => `${f1(x)}%`} /> : <Contar valor={a.rch.bul} fmt={(x) => `${f0(x)} bultos`} />}
              </Tile>
            )}
            {i.hayReg && (
              <Tile clase="hero" idx={3} icono="📦" etiqueta="Bultos entregados" detalle={`${f0(i.bulCam)} por camión · ${f1(i.pesoT)} t`}
                variacion={cerrado ? <Variacion actual={a.bul} previo={filaDe(mesPrev)?.bul} /> : null}
                tendencia={<Spark area valores={serie((x, fi) => (x.hayReg ? fi.bul : null))} titulo="Bultos, últimos meses" />}>
                <Contar valor={a.bul} />
              </Tile>
            )}
          </div>

          <div className="ej-grid ej-grid-chica">
            {!!i.camiones && <Tile clase="chica" idx={4} icono="🚛" etiqueta={i.deFoxtrot || i.deRomaneo ? 'Rutas' : 'Repartos'} detalle={i.hayReg ? `${f1(i.camDia)} por día · ${a.dias} días · ${f0(a.bol)} destinos` : i.deRomaneo ? 'Del romaneo del ruteador' : 'De Foxtrot'}><Contar valor={i.camiones} /></Tile>}
            {!!i.pdv && <Tile clase="chica" idx={5} icono="🧾" etiqueta="PDV atendidos" detalle={`${f1(i.pdv / (a.fr || i.camiones || 1))} por ruta`}><Contar valor={i.pdv} /></Tile>}
            {ok(i.horas) && <Tile clase="chica" idx={6} icono="⏱️" etiqueta="Horas de personal" ayuda="Jornada real de Foxtrot del chofer, y la misma jornada por cada ayudante del camión"
              detalle={a.fx ? `Chofer ${f0(a.hc)} h · ayudantes ${f0(a.ha)} h` : i.soloChofer ? 'Solo choferes' : 'Estimadas del romaneo'}><Contar valor={i.horas} fmt={(x) => `${f0(x)} h`} /></Tile>}
            {!!a.fac && <Tile clase="chica" idx={7} icono="🧮" etiqueta="Costo / facturación" detalle={`Facturación ${fpC(a.fac)}`}><Contar valor={(a.cos / a.fac) * 100} fmt={(x) => `${f1(x)}%`} /></Tile>}
          </div>

          {faltan.length > 0 && (
            <div className="ej-faltan" role="note">
              <span className="ic" aria-hidden="true">ⓘ</span>
              <span>Sin datos de <b>{listaY(faltan.map((f) => f.nombre))}</b> en {mesLargo(mes)}: lo que depende de eso no se muestra.</span>
              {esAdmin && onIr && <button className="ej-btn" onClick={() => onIr('importar')}>Importar datos</button>}
            </div>
          )}


          <Seccion id="alertas" forzarAbierta={imprimiendo} titulo="Oportunidades del mes"
            sub={<>Ordenadas por ahorro estimado: camiones que sobrarían si salieran al {OCUP_META}% de carga, o costo por bulto llevado al promedio. Tocá una para ver la localidad.</>}
            acciones={ahorroTotal > 0 && <span className="ej-ahorro-tot" title="Suma del mayor ahorro de cada localidad. Es una estimación.">Hasta <b>{fpC(ahorroTotal)}</b> por mes</span>}>
            {oportunidades.length > 0 ? (
              <div className="ej-scroll">
                <table className="ej-tabla ej-optabla">
                  <thead><tr><th>Localidad</th><th>Ahorro estimado</th><th>Qué pasa</th><th>Dato</th><th>Camiones</th></tr></thead>
                  <tbody>
                    {oportunidades.map((o, k) => (
                      <tr key={`${o.tipo}-${o.l.nombre}`} style={{ '--i': k }} tabIndex={0} onClick={() => irALocalidad(o.l.nombre)} onKeyDown={(e) => { if (e.key === 'Enter') irALocalidad(o.l.nombre); }}>
                        <td className="nom">{lindo(o.l.nombre)}{zona === 'todas' && zonaDe(o.l.nombre) && <span className="ej-zona">{zonaDe(o.l.nombre)}</span>}</td>
                        <td className="ej-ahorro">{o.ahorro ? fpC(o.ahorro) : o.tipo === 'limite' ? <span className="ej-nd">prever otro camión</span> : '—'}</td>
                        <td>{o.tipo === 'carga' ? <span className="ej-tipo aviso">Baja carga</span> : o.tipo === 'costo' ? <span className="ej-tipo mal">Costo alto</span> : <span className="ej-tipo mal">Al límite</span>}</td>
                        <td className="ej-dato">
                          {o.tipo === 'costo'
                            ? <>{fp(o.l.i.cosBul)} por bulto <small>+{f0(o.dif)}% vs promedio</small></>
                            : <span className="ej-dato-barra"><Barra pct={o.l.i.ocup} etiqueta="Ocupación" /><span>{f0(o.l.i.ocup)}%</span></span>}
                        </td>
                        <td>{o.tipo === 'carga' && o.hacen < o.l.fila.rep ? <>{o.l.fila.rep} <span className="ej-flecha">→</span> <b>{o.hacen}</b></> : o.l.fila.rep}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="ej-op ok"><span className="ic">✅</span><span>Sin oportunidades marcadas: ocupación y costos dentro de lo normal en este período.</span></div>}
            {avisos.length > 0 && <div className="ej-ops" style={{ marginTop: 10 }}>{avisos.map((o, k) => <div key={k} className={`ej-op ${o.t}`}><span className="ic">{o.ic}</span><span>{o.x}</span></div>)}</div>}
          </Seccion>

          <Seccion id="evolucion" forzarAbierta={imprimiendo} titulo={imprimiendo ? `Evolución: ${m.lb}` : 'Evolución mes a mes'} sub="Tocá un mes para verlo arriba. La línea punteada es la capacidad; la otra, el promedio de los meses con datos."
            acciones={<div className="ej-seg" role="group" aria-label="Cantidad de meses">{[6, 12, 24].map((x) => <button key={x} className={n === x ? 'on' : ''} onClick={() => setN(x)}>{x} meses</button>)}</div>}>
            <div className="ej-chips" role="tablist">{METRICAS.map((x) => <button key={x.id} role="tab" aria-selected={met === x.id} className={met === x.id ? 'on' : ''} onClick={() => setMet(x.id)}>{x.lb}</button>)}</div>
            <Evolucion puntos={puntos} fmt={m.fmt} sel={rango.indexOf(mes)} onSel={(idx) => { const r = rango[idx]; if (porMes[r]) elegirMes(r); }} linea={m.ref} lineaEt={m.ref ? 'Capacidad' : undefined} />
            {vMes != null && (
              <div className="ej-evo-pie">
                <b>{m.lb}</b> en {mesLargo(mes)}: <b>{m.fmt(vMes)}</b>
                {vAnio != null
                  ? <> · {mesLargo(mesAnio)}: {m.fmt(vAnio)} <Variacion actual={vMes} previo={vAnio} mejorSiBaja={!!m.bajaBien} sufijo="vs un año antes" /></>
                  : null}
              </div>
            )}
          </Seccion>

          <Seccion id="localidades" forzarAbierta={imprimiendo} titulo={`Localidades${localidades.length ? ` (${localidades.length})` : ''}`} sub={modoRo ? <>Este mes no tiene Registros cargados: se muestran los clientes y kilos entregados según el romaneo del ruteador.</> : 'Tocá una para ver su detalle. Ordená con los títulos de las columnas.'}
            acciones={localidades.length > 0 && (
              <>
                <input className="ej-buscar" type="search" placeholder="Buscar localidad…" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar localidad" />
                <button className="ej-btn" onClick={exportarCSV} title="Descarga la tabla en un archivo que abre Excel">↓ Exportar CSV</button>
              </>
            )}>
            {localidades.length ? (ordenadas.length ? (modoRo ? (
              <div className="ej-scroll">
                <table className="ej-tabla">
                  <thead><tr><Th k="nombre">Localidad</Th><Th k="pa">Clientes</Th><Th k="kg">Toneladas</Th><Th k="dias">Días</Th><th style={{ cursor: 'default' }}>Tendencia</th></tr></thead>
                  <tbody>
                    {ordenadas.map((l) => {
                      const ro = l.fila.ro || {};
                      const part = a.ro && a.ro.pa ? ((ro.pa || 0) / a.ro.pa) * 100 : 0;
                      return (
                        <tr key={l.nombre} style={{ cursor: 'default' }}>
                          <td className="nom">{lindo(l.nombre)}{zona === 'todas' && zonaDe(l.nombre) && <span className="ej-zona">{zonaDe(l.nombre)}</span>}</td>
                          <td className="ej-part" title={`${f1(part)}% de los clientes del período`}>{ro.pa ? f0(ro.pa) : '—'}<i style={{ width: `${Math.min(100, part)}%` }} /></td>
                          <td>{ro.kg ? f1(ro.kg / 1000) : '—'}</td>
                          <td>{ro.dias || '—'}</td>
                          <td><Spark valores={l.sparkRo} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {a.ro && (
                    <tfoot><tr><td className="nom">Total</td><td>{f0(a.ro.pa)}</td><td>{f1(a.ro.kg / 1000)}</td><td>{a.ro.dias}</td><td /></tr></tfoot>
                  )}
                </table>
              </div>
            ) : (
              <div className="ej-scroll">
                <table className="ej-tabla">
                  <thead><tr><Th k="nombre">Localidad</Th><Th k="rep">Camiones</Th><Th k="bul">Bultos</Th><Th k="bulCam">Bult./cam.</Th><Th k="bolCam">Dest./cam.</Th><Th k="ocup">Ocupación</Th><Th k="cosBul">$/bulto</Th>{hayJornada && <Th k="jornada">Jornada</Th>}<th style={{ cursor: 'default' }}>Tendencia</th></tr></thead>
                  <tbody>
                    {ordenadas.map((l) => {
                      const dif = l.i && ok(l.i.cosBul) && i.cosBul ? (l.i.cosBul / i.cosBul - 1) * 100 : null;
                      const niv = nivelOcup(l.i?.ocup);
                      const part = a.bul ? (l.fila.bul / a.bul) * 100 : 0;
                      return (
                        <React.Fragment key={l.nombre}>
                          <tr id={`ej-loc-${l.nombre}`} className={abierta === l.nombre ? 'abierta' : ''} onClick={() => setAbierta(abierta === l.nombre ? null : l.nombre)} tabIndex={0}
                            onKeyDown={(e) => { if (e.key === 'Enter') setAbierta(abierta === l.nombre ? null : l.nombre); }}>
                            <td className="nom">{lindo(l.nombre)}{zona === 'todas' && zonaDe(l.nombre) && <span className="ej-zona">{zonaDe(l.nombre)}</span>}</td>
                            <td>{l.fila.rep}</td>
                            <td className="ej-part" title={`${f1(part)}% de los bultos del período`}>{f0(l.fila.bul)}<i style={{ width: `${Math.min(100, part)}%` }} /></td>
                            <td>{l.i ? f0(l.i.bulCam) : '—'}</td><td>{l.i ? f1(l.i.bolCam) : '—'}</td>
                            <td>{l.i && ok(l.i.ocup) ? <>{f0(l.i.ocup)}% <span className={`ej-niv ${niv}`}>{NIVEL_OCUP[niv]}</span></> : '—'}</td>
                            <td>{l.i && ok(l.i.cosBul) && l.i.cosBul > 0 ? <>{fp(l.i.cosBul)}{ok(dif) && Math.abs(dif) >= 5 && <small className={`ej-dif ${dif > 0 ? 'mal' : 'ok'}`}>{dif > 0 ? '+' : '−'}{f0(Math.abs(dif))}%</small>}</> : '—'}</td>
                            {hayJornada && <td>{l.i?.jornada != null ? `${f1(l.i.jornada)} h` : '—'}</td>}
                            <td><Spark valores={l.spark} /></td>
                          </tr>
                          {abierta === l.nombre && l.i && (
                            <tr><td colSpan={hayJornada ? 9 : 8} className="ej-detalle">
                              <div className="ej-mini">
                                <div><b>{l.fila.dias}</b><span>días con reparto</span></div>
                                <div><b>{f0(l.fila.bol)}</b><span>destinos cargados</span></div>
                                <div><b>{fp(l.fila.cos)}</b><span>costo del reparto</span></div>
                                <div><b>{fp(l.i.cosCam)}</b><span>por camión</span></div>
                                <div><b>{fp(l.i.cosPdv)}</b><span>por destino</span></div>
                                <div><b>{f1(l.i.pesoT)} t</b><span>peso estimado</span></div>
                                <div><b>{l.fila.rec}</b><span>recargas</span></div>
                                <div><b>{l.fila.km ? `${f0(l.fila.km)} km` : '—'}</b><span>recorridos (Foxtrot)</span></div>
                              </div>
                            </td></tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  {i.hayReg && (
                    <tfoot><tr>
                      <td className="nom">Total{buscar.trim() ? ' del período' : ''}</td>
                      <td>{f0(a.rep)}</td><td>{f0(a.bul)}</td><td>{f0(i.bulCam)}</td><td>{f1(i.bolCam)}</td>
                      <td>{ok(i.ocup) ? `${f0(i.ocup)}%` : '—'}</td><td>{ok(i.cosBul) ? fp(i.cosBul) : '—'}</td>
                      {hayJornada && <td>{ok(i.jornada) ? `${f1(i.jornada)} h` : '—'}</td>}<td />
                    </tr></tfoot>
                  )}
                </table>
              </div>
            )) : <div className="ej-vacio">Ninguna localidad coincide con «{buscar}».</div>) : <div className="ej-vacio">Sin localidades para este período.</div>}
          </Seccion>

          {!imprimiendo && <Seccion id="mapa" titulo="Mapa de entregas" abiertaInicial={false} sub={<>Clientes entregados en {mesLargo(mes)} según el romaneo del ruteador.</>}>
            <Suspense fallback={<div className="ej-cargando">Cargando mapa…</div>}><MapaEntregas mes={mes} zona={zona} /></Suspense>
          </Seccion>}
        </>
      )}
    </div>
  );
}
