'use strict';
const { DatabaseSync } = require('node:sqlite');

class ErrorCaja extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const catalogo = [
  ['Campesino', 'Panes', 340, 18], ['Baguette', 'Panes', 180, 12],
  ['Pan de molde', 'Panes', 375, 8], ['Croissant', 'Dulces', 210, 15],
  ['Rollo de canela', 'Dulces', 295, 9], ['Galleta de cacao', 'Dulces', 145, 23],
  ['Americano', 'Bebidas', 150, 32], ['Café con leche', 'Bebidas', 225, 26],
  ['Limonada', 'Bebidas', 200, 11]
];

function abrirCaja(ruta = ':memory:') {
  const db = new DatabaseSync(ruta);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS productos(
      id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, categoria TEXT NOT NULL,
      precio INTEGER NOT NULL CHECK(precio > 0), stock INTEGER NOT NULL CHECK(stock >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ventas(
      id INTEGER PRIMARY KEY, clave TEXT UNIQUE NOT NULL, pedido TEXT NOT NULL,
      fecha TEXT NOT NULL, efectivo INTEGER NOT NULL, total INTEGER NOT NULL,
      anulada TEXT, CHECK(efectivo >= total AND total > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lineas(
      venta INTEGER REFERENCES ventas(id), producto INTEGER REFERENCES productos(id),
      nombre TEXT NOT NULL, precio INTEGER NOT NULL, cantidad INTEGER NOT NULL CHECK(cantidad > 0),
      PRIMARY KEY(venta, producto)
    ) STRICT;
  `);
  function transaccion(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const resultado = fn();
      db.exec('COMMIT');
      return resultado;
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaccion(() => {
    const insertar = db.prepare('INSERT OR IGNORE INTO productos VALUES(?,?,?,?,?)');
    catalogo.forEach((p,i) => insertar.run(i+1, ...p));
  });
  const productos = () => db.prepare('SELECT * FROM productos ORDER BY id').all();
  const ventas = () => db.prepare('SELECT id, fecha, total, anulada FROM ventas ORDER BY id DESC LIMIT 100').all();
  function recibo(id) {
    const venta = db.prepare('SELECT id, fecha, efectivo, total, anulada FROM ventas WHERE id=?').get(id);
    if (!venta) throw new ErrorCaja('No existe ese recibo.', 404);
    const lineas = db.prepare('SELECT producto, nombre, precio, cantidad FROM lineas WHERE venta=? ORDER BY producto').all(id);
    return { ...venta, cambio: venta.efectivo - venta.total, lineas };
  }

  function vender({ clave, lineas, efectivo }) {
    if (typeof clave !== 'string' || !/^[a-z0-9-]{12,64}$/i.test(clave)) throw new ErrorCaja('Identificador de venta incorrecto.');
    if (!Number.isInteger(efectivo) || efectivo < 1 || efectivo > 10000000) throw new ErrorCaja('Revisa el efectivo recibido.');
    if (!Array.isArray(lineas) || !lineas.length || lineas.length > 40) throw new ErrorCaja('Selecciona al menos un producto.');
    const vistos = new Set();
    const items = lineas.map(item => {
      const { id, cantidad } = item || {};
      if (!Number.isSafeInteger(id) || id < 1 || vistos.has(id) || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 999) {
        throw new ErrorCaja('Revisa los productos y cantidades.');
      }
      vistos.add(id);
      return { id, cantidad };
    }).sort((a,b) => a.id - b.id);
    const pedido = JSON.stringify({ items, efectivo });

    return transaccion(() => {
      const anterior = db.prepare('SELECT id, pedido FROM ventas WHERE clave=?').get(clave);
      if (anterior) {
        if (anterior.pedido !== pedido) throw new ErrorCaja('Esta clave ya corresponde a otra compra.', 409);
        return recibo(anterior.id);
      }
      let total = 0;
      const detalle = [];
      for (const { id, cantidad } of items) {
        const p = db.prepare('SELECT * FROM productos WHERE id=?').get(id);
        if (!p) throw new ErrorCaja('Producto desconocido.');
        if (p.stock < cantidad) throw new ErrorCaja('Existencias insuficientes para ' + p.nombre + '.', 409);
        db.prepare('UPDATE productos SET stock=stock-? WHERE id=?').run(cantidad,id);
        detalle.push({ ...p, cantidad });
        total += p.precio * cantidad;
      }
      if (efectivo < total) throw new ErrorCaja('El efectivo recibido no cubre el total.');
      const venta = db.prepare('INSERT INTO ventas(clave,pedido,fecha,efectivo,total) VALUES(?,?,?,?,?)')
        .run(clave, pedido, new Date().toISOString(), efectivo, total).lastInsertRowid;
      const registrar = db.prepare('INSERT INTO lineas VALUES (?,?,?,?,?)');
      for (const p of detalle) registrar.run(venta, p.id, p.nombre, p.precio, p.cantidad);
      return recibo(venta);
    });
  }

  function anular(id) {
    return transaccion(() => {
      const v = recibo(id);
      if (v.anulada) return v;
      for (const item of v.lineas) {
        db.prepare('UPDATE productos SET stock=stock+? WHERE id=?').run(item.cantidad, item.producto);
      }
      db.prepare('UPDATE ventas SET anulada=? WHERE id=?').run(new Date().toISOString(), id);
      return recibo(id);
    });
  }

  function reponer(id, cantidad) {
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 999) throw new ErrorCaja('Introduce entre 1 y 999 unidades.');
    return transaccion(() => {
      const operacion = db.prepare('UPDATE productos SET stock=stock+? WHERE id=?').run(cantidad,id);
      if (!operacion.changes) throw new ErrorCaja('Producto desconocido.',404);
      return productos();
    });
  }
  return { vender, productos, ventas, recibo, anular, reponer, cerrar: () => db.close() };
}

module.exports = { abrirCaja, ErrorCaja };
