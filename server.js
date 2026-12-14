'use strict';
const { createServer } = require('node:http');
const { readFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { abrirCaja, ErrorCaja } = require('./caja.js');

async function leer(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new ErrorCaja('Envía un objeto JSON.', 415);
  }
  const partes = [];
  let longitud = 0;
  for await (const parte of req) {
    longitud += parte.length;
    if (longitud > 8192) throw new ErrorCaja('El pedido es demasiado extenso.',413);
    partes.push(parte);
  }
  try {
    const datos = JSON.parse(Buffer.concat(partes).toString());
    if (datos && typeof datos === 'object' && !Array.isArray(datos)) return datos;
  } catch { /* La respuesta es la misma para todos los cuerpos inválidos. */ }
  throw new ErrorCaja('JSON incorrecto.');
}

function servidor(caja) {
  const archivos = new Map([
    ['/', ['index.html','text/html']],
    ['/app.js', ['app.js','text/javascript']],
    ['/miga.css', ['miga.css','text/css']]
  ]);
  return createServer(async (req,res) => {
    function json(data, status = 200) {
      res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    }
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
    const origen = '127.0.0.1:' + req.socket.localPort;
    if (req.headers.host !== origen || (req.headers.origin && req.headers.origin !== 'http://' + origen))
      return json({ error: 'Abre la dirección local indicada.' },403);
    const ruta = req.url;
    try {
      if (req.method === 'GET') {
        if (archivos.has(ruta)) {
          const [nombre,tipo] = archivos.get(ruta);
          res.setHeader('Content-Type',tipo+'; charset=utf-8');
          return res.end(readFileSync(join(__dirname,nombre)));
        }
        if (ruta === '/api/productos') return json(caja.productos());
        if (ruta === '/api/ventas') return json(caja.ventas());
        const venta = ruta.match(/^\/api\/ventas\/(\d{1,12})$/);
        if (venta) return json(caja.recibo(+venta[1]));
      }
      if (req.method === 'POST') {
        const datos = await leer(req);
        if (ruta === '/api/ventas') return json(caja.vender(datos),201);
        const anular = ruta.match(/^\/api\/ventas\/(\d{1,12})\/anular$/);
        if (anular) return json(caja.anular(+anular[1]));
        const reponer = ruta.match(/^\/api\/productos\/(\d{1,12})\/reponer$/);
        if (reponer) return json(caja.reponer(+reponer[1], datos.cantidad));
      }
      json({error:'Ruta desconocida.'},404);
    } catch (e) {
      if (e instanceof ErrorCaja) return json({error:e.message}, e.status);
      console.error(e);
      json({error:'Error al procesar la operación.'},500);
    }
  });
}

if (require.main === module) {
  mkdirSync(join(__dirname,'data'),{ recursive:true });
  const caja = abrirCaja(join(__dirname,'data','miga.sqlite'));
  const app = servidor(caja);
  app.listen(3456,'127.0.0.1', () => console.log('Miga · http://127.0.0.1:3456'));
  process.once('SIGINT', () => app.close(() => caja.cerrar()));
}
module.exports = { servidor };
