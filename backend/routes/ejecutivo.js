// routes/ejecutivo.js — Resumen mensual liviano para la vista ejecutiva.
// Guarda UNA fila chica por mes y localidad (clave '*' = total del mes). Se calcula desde registros,
// foxtrot y rechazos, y se conserva aunque más adelante se archiven o borren los datos diarios.
const express = require('express');
const router = express.Router();
const { query } = require('../db');
const { descomprimirSafe } = require('../compress');

let tablaLista = false;
async function asegurarTabla() {
  if (tablaLista) return;
  await query(`
    CREATE TABLE IF NOT EXISTS ejecutivo_mensual (
      mes        TEXT NOT NULL,
      clave      TEXT NOT NULL,
      datos      JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (mes, clave)
    )`);
  tablaLista = true;
}

const VERSION = 2;   // subir cuando cambie el cálculo: los meses guardados con una versión vieja se recalculan
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const sumaMes = (mes, n) => { const [y, m] = mes.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const mesHoy = () => new Date().toISOString().slice(0, 7);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const vacio = () => ({ rep: 0, dias: 0, bul: 0, bol: 0, cos: 0, rec: 0, per: 0, hc: 0, ha: 0, km: 0, fx: 0, _f: new Set() });

// ── Romaneo del ruteador (ruteo_dias): camiones, entregas, bultos, pallets, km y horas reales por día ──
let _ubic = null, _ubicT = 0;
async function cargarUbicaciones() {
  if (_ubic && Date.now() - _ubicT < 120000) return _ubic;
  try {
    const r = await query(`SELECT datos_gz FROM sim_estado WHERE clave = 'ubicaciones'`);
    if (!r.rows.length) return new Map();
    const filas = await descomprimirSafe(r.rows[0].datos_gz, []);
    const m = new Map();
    (filas || []).forEach((f) => { if (Array.isArray(f)) m.set(Number(f[0]), { nombre: f[3], loc: String(f[4] || '').trim() }); });
    _ubic = m; _ubicT = Date.now();
    return m;
  } catch { return new Map(); }
}
async function diasRomaneo(ini, fin) {
  try {
    const r = await query(`SELECT TO_CHAR(fecha,'YYYY-MM-DD') AS f, datos_gz FROM ruteo_dias WHERE fecha >= $1::date AND fecha < $2::date ORDER BY fecha`, [ini, fin]);
    const out = [];
    for (const x of r.rows) { const d = await descomprimirSafe(x.datos_gz, null); if (d && Array.isArray(d.rutas)) out.push({ f: x.f, d }); }
    return out;
  } catch { return []; }   // la tabla puede no existir todavía
}

// Calcula el resumen de un mes a partir de los datos diarios, usando las fuentes que existan
// (Registros, Foxtrot, Rechazos). Devuelve null solo si no hay ninguna.
async function calcularMes(mes) {
  const ini = `${mes}-01`;
  const fin = `${sumaMes(mes, 1)}-01`;
  const regs = (await query(
    `SELECT fecha, chofer, ay1, ay2, localidad, bultos, costo_reparto, n_recargas, destinos_gz
       FROM registros WHERE fecha >= $1::date AND fecha < $2::date`, [ini, fin])).rows;

  const fox = (await query(
    `SELECT fecha, chofer_mapeado, imported_customers, total_journey_seconds, total_driven_meters
       FROM foxtrot_rutas WHERE fecha >= $1::date AND fecha < $2::date`, [ini, fin])).rows;
  const foxMap = new Map();
  let fr = 0, fcl = 0, fseg = 0, fm = 0;
  fox.forEach((f) => {
    fr += 1; fcl += Number(f.imported_customers) || 0; fseg += Number(f.total_journey_seconds) || 0; fm += Number(f.total_driven_meters) || 0;
    if (!f.chofer_mapeado) return;
    const k = `${new Date(f.fecha).toISOString().slice(0, 10)}|${norm(f.chofer_mapeado)}`;
    const o = foxMap.get(k) || { seg: 0, m: 0 };
    o.seg += Number(f.total_journey_seconds) || 0; o.m += Number(f.total_driven_meters) || 0;
    foxMap.set(k, o);
  });
  // Si el detalle de Foxtrot ya no está, los KPI livianos por chofer lo conservan
  if (!fr) {
    const k = (await query(`SELECT datos_json FROM kpis_mensuales WHERE mes = $1 AND source = 'foxtrot'`, [mes])).rows;
    k.forEach((x) => { const d = x.datos_json || {}; fr += Number(d.rutas) || 0; fcl += Number(d.clientes_total) || 0; fm += Number(d.km_reales) || 0; });
  }

  const total = vacio();
  const porLoc = new Map();
  for (const r of regs) {
    const f = new Date(r.fecha).toISOString().slice(0, 10);
    const loc = String(r.localidad || 'Sin localidad').trim() || 'Sin localidad';
    const destinos = await descomprimirSafe(r.destinos_gz, []);
    const nAy = (String(r.ay1 || '').trim() ? 1 : 0) + (String(r.ay2 || '').trim() ? 1 : 0);
    const fx = foxMap.get(`${f}|${norm(r.chofer)}`);
    if (!porLoc.has(loc)) porLoc.set(loc, vacio());
    for (const a of [total, porLoc.get(loc)]) {
      a.rep += 1; a._f.add(f);
      a.bul += Number(r.bultos) || 0;
      a.bol += Array.isArray(destinos) ? destinos.length : 0;
      a.cos += Number(r.costo_reparto) || 0;
      a.rec += Number(r.n_recargas) || 0;
      a.per += 1 + nAy;
      if (fx) { a.hc += fx.seg; a.ha += fx.seg * nAy; a.km += fx.m / 1000; a.fx += 1; }
    }
  }
  const cierra = (a) => ({ rep: a.rep, dias: a._f.size, bul: Math.round(a.bul), bol: a.bol, cos: Math.round(a.cos), rec: a.rec, per: a.per,
    hc: Math.round(a.hc / 36) / 100, ha: Math.round(a.ha / 36) / 100, km: Math.round(a.km), fx: a.fx, v: VERSION });   // horas con 2 decimales

  // Romaneo: fuente real de camiones, entregas (PDV), bultos, pallets, km y horas de ruta
  const dias = await diasRomaneo(ini, fin);
  let ro = null; const roLoc = new Map();
  if (dias.length) {
    const ubic = await cargarUbicaciones();
    ro = { dias: dias.length, rt: 0, pa: 0, bu: 0, km: 0, h: 0, kg: 0, pl: 0, cp: 0 };
    for (const { f, d } of dias) {
      d.rutas.forEach((r) => {
        ro.rt += 1; ro.bu += Number(r.bultos) || 0; ro.km += Number(r.km) || 0; ro.pl += Number(r.pallets) || 0; ro.cp += Number(r.cap) || 0; ro.kg += Number(r.kg) || 0;
        if (Number.isFinite(r.ini) && Number.isFinite(r.fin) && r.fin > r.ini) ro.h += (r.fin - r.ini) / 60;
      });
      (d.paradas || []).forEach((p) => {
        ro.pa += 1;
        const u = ubic.get(Number(p[2])); const loc = (u && u.loc) || 'Sin localidad';
        const o = roLoc.get(loc) || { pa: 0, kg: 0, _f: new Set() };
        o.pa += 1; o.kg += Number(p[6]) || 0; o._f.add(f); roLoc.set(loc, o);
      });
    }
    ['bu', 'km', 'h', 'kg', 'pl', 'cp'].forEach((k) => { ro[k] = Math.round(ro[k] * 10) / 10; });
  }
  const tot = cierra(total);
  if (ro) tot.ro = ro;
  // Foxtrot del mes completo (aunque no haya registros): rutas, clientes, horas de jornada y km
  if (fr) { tot.fr = fr; tot.fcl = fcl; tot.fh = Math.round(fseg / 36) / 100; tot.fkm = Math.round(fm / 1000); }
  const out = new Map([['*', tot]]);
  porLoc.forEach((a, loc) => out.set(loc, cierra(a)));
  roLoc.forEach((o, loc) => {
    if (!out.has(loc)) out.set(loc, cierra(vacio()));
    out.get(loc).ro = { pa: o.pa, kg: Math.round(o.kg), dias: o._f.size };
  });

  // Rechazos del mes (solo se guarda en el total); si el detalle ya no está, se usa el KPI liviano
  const rch = (await query(
    `SELECT COALESCE(SUM(importe_rechazado),0) AS imp, COALESCE(SUM(bultos_rechazados),0) AS bul, COUNT(*) AS n
       FROM rechazos WHERE fecha >= $1::date AND fecha < $2::date`, [ini, fin])).rows[0];
  if (Number(rch.n) > 0) tot.rch = { imp: Math.round(Number(rch.imp)), bul: Math.round(Number(rch.bul)), n: Number(rch.n) };
  else {
    const k = (await query(`SELECT datos_json FROM kpis_mensuales WHERE mes = $1 AND source = 'rechazos'`, [mes])).rows;
    if (k.length) {
      const o = { imp: 0, bul: 0, n: 0 };
      k.forEach((x) => { const d = x.datos_json || {}; o.imp += Number(d.importe_rechazado) || 0; o.bul += Number(d.bultos_rechazados) || 0; o.n += (Number(d.n_logistica) || 0) + (Number(d.n_facturacion) || 0); });
      if (o.imp || o.bul || o.n) tot.rch = { imp: Math.round(o.imp), bul: Math.round(o.bul), n: o.n };
    }
  }
  if (!regs.length && !fr && !tot.rch && !ro) return null;
  return out;
}

// Guarda el mes conservando lo que ya estaba si los datos diarios de esa parte ya no existen (archivados).
async function guardarMes(mes, nuevo) {
  const previo = new Map((await query(`SELECT clave, datos FROM ejecutivo_mensual WHERE mes = $1`, [mes])).rows.map((r) => [r.clave, r.datos]));
  for (const [clave, d] of nuevo) {
    const p = previo.get(clave);
    if (p) {
      if (!d.fx && p.fx) { d.hc = p.hc; d.ha = p.ha; d.km = p.km; d.fx = p.fx; }
      if (!d.ro && p.ro) d.ro = p.ro;
      if (clave === '*' && !d.rch && p.rch) d.rch = p.rch;
      if (clave === '*' && !d.fr && p.fr) { d.fr = p.fr; d.fcl = p.fcl; d.fh = p.fh; d.fkm = p.fkm; }
      if (p.fac && !d.fac) d.fac = p.fac;                 // facturación cargada aparte: nunca se pisa
    }
    await query(
      `INSERT INTO ejecutivo_mensual (mes, clave, datos, updated_at) VALUES ($1,$2,$3,NOW())
       ON CONFLICT (mes, clave) DO UPDATE SET datos = EXCLUDED.datos, updated_at = NOW()`, [mes, clave, JSON.stringify(d)]);
  }
}

// GET /api/ejecutivo?desde=YYYY-MM&hasta=YYYY-MM[&refrescar=1]
router.get('/', async (req, res) => {
  try {
    await asegurarTabla();
    const hoy = mesHoy();
    let hasta = MES_RE.test(req.query.hasta || '') ? req.query.hasta : hoy;
    let desde = MES_RE.test(req.query.desde || '') ? req.query.desde : sumaMes(hasta, -11);
    if (desde > hasta) [desde, hasta] = [hasta, desde];
    if (sumaMes(desde, 59) < hasta) desde = sumaMes(hasta, -59);       // tope: 5 años
    const forzar = req.query.refrescar === '1';

    if (forzar) {   // "Recalcular": se invalidan los meses del rango y se rehacen por tandas, igual que cuando faltan
      await query(`DELETE FROM ejecutivo_mensual WHERE mes >= $1 AND mes <= $2 AND clave = '_vacio'`, [desde, hasta]);
      await query(`UPDATE ejecutivo_mensual SET datos = jsonb_set(datos, '{v}', '0') WHERE mes >= $1 AND mes <= $2 AND clave = '*'`, [desde, hasta]);
    }
    const guardados = new Set((await query(`SELECT DISTINCT mes FROM ejecutivo_mensual WHERE mes >= $1 AND mes <= $2 AND clave IN ('*', '_vacio') AND COALESCE((datos->>'v')::int, 1) >= ${VERSION}`, [desde, hasta])).rows.map((r) => r.mes));
    // Se calculan pocos meses por consulta (los más nuevos primero); el resto queda "pendiente" y la pantalla vuelve a pedir.
    const TOPE = 4; let hechos = 0, pendientes = 0;
    for (let m = hasta; m >= desde; m = sumaMes(m, -1)) {
      const reciente = m >= sumaMes(hoy, -2);
      if (reciente || !guardados.has(m)) {
        if (!reciente && hechos >= TOPE) { pendientes += 1; continue; }
        const calc = await calcularMes(m);
        if (calc) await guardarMes(m, calc);
        else if (!reciente) await query(`INSERT INTO ejecutivo_mensual (mes, clave, datos) VALUES ($1, '_vacio', $2) ON CONFLICT (mes, clave) DO UPDATE SET datos = EXCLUDED.datos`, [m, JSON.stringify({ v: VERSION })]);
        if (!reciente) hechos += 1;
      }
    }
    const filas = (await query(`SELECT mes, clave, datos FROM ejecutivo_mensual WHERE mes >= $1 AND mes <= $2 AND clave <> '_vacio' ORDER BY mes, clave`, [desde, hasta])).rows;
    res.json({ ok: true, desde, hasta, pendientes, data: filas.map((f) => ({ mes: f.mes, clave: f.clave, ...f.datos })) });
  } catch (err) {
    console.error('GET /ejecutivo:', err.message);
    res.status(500).json({ ok: false, error: 'Error al calcular el resumen ejecutivo' });
  }
});

// GET /api/ejecutivo/mapa?mes=YYYY-MM — un punto por cliente con sus visitas y kg del mes (liviano)
router.get('/mapa', async (req, res) => {
  try {
    const mes = String(req.query.mes || '');
    if (!MES_RE.test(mes)) return res.status(400).json({ ok: false, error: 'Mes inválido' });
    const dias = await diasRomaneo(`${mes}-01`, `${sumaMes(mes, 1)}-01`);
    const ubic = await cargarUbicaciones();
    const por = new Map();
    dias.forEach(({ d }) => (d.paradas || []).forEach((p) => {
      const cod = Number(p[2]); if (!p[4] || !p[5]) return;
      const o = por.get(cod) || { c: cod, la: Math.round(p[4] * 1e5) / 1e5, lo: Math.round(p[5] * 1e5) / 1e5, n: p[3], v: 0, kg: 0, ch: {} };
      o.v += 1; o.kg += Number(p[6]) || 0;
      const ch = (d.rutas[p[0]] && d.rutas[p[0]].chofer) || '';
      if (ch) o.ch[ch] = (o.ch[ch] || 0) + 1;
      por.set(cod, o);
    }));
    const puntos = [...por.values()].map((o) => {
      const top = Object.entries(o.ch).sort((a, b) => b[1] - a[1])[0];
      const u = ubic.get(o.c);
      return { c: o.c, la: o.la, lo: o.lo, n: o.n, v: o.v, kg: Math.round(o.kg), ch: top ? top[0] : '', l: (u && u.loc) || 'Sin localidad' };
    });
    res.set('Cache-Control', 'private, max-age=300');
    res.json({ ok: true, mes, dias: dias.length, data: puntos });
  } catch (err) {
    console.error('GET /ejecutivo/mapa:', err.message);
    res.status(500).json({ ok: false, error: 'Error al armar el mapa' });
  }
});

module.exports = router;
