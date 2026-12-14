'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { abrirCaja } = require('./caja.js');
const { servidor } = require('./server.js');

const pedido = {
  clave:'venta-ejemplo-0001',
  lineas:[{ id:1, cantidad:2 },{ id:4, cantidad:1 }],
  efectivo:1000
};

function cajaPrueba(t) {
  const caja = abrirCaja();
  t.after(()=>caja.cerrar());
  return caja;
}
test('Se calcula el precio del lado del servidor y se conserva el detalle', t => {
  const caja = cajaPrueba(t);
  const venta = caja.vender({ ...pedido, total:5 });
  assert.equal(venta.total,890);
  assert.equal(venta.cambio,110);
  assert.equal(venta.lineas[0].nombre,'Campesino');
  assert.equal(caja.productos()[0].stock,16);
  assert.deepEqual(caja.recibo(venta.id),venta);
});

test('Un segundo artículo sin existencias revierte toda la venta', t => {
  const caja = cajaPrueba(t);
  const antes = caja.productos();
  assert.throws(()=>caja.vender({...pedido,lineas:[pedido.lineas[0],{id:4,cantidad:16}]}), /Existencias/);
  assert.deepEqual(caja.productos(),antes);
  assert.deepEqual(caja.ventas(),[]);
});

test('La caja se recupera después de un pago incompleto', t => {
  const caja = cajaPrueba(t);
  assert.throws(()=>caja.vender({...pedido,efectivo:889}),/efectivo/);
  assert.equal(caja.productos()[0].stock,18);
  assert.equal(caja.vender(pedido).id,1);
});

test('Reintentar el mismo pedido no duplica la venta', t => {
  const caja = cajaPrueba(t);
  const antes = caja.vender(pedido);
  assert.deepEqual(caja.vender({...pedido,lineas:pedido.lineas.slice().reverse()}),antes);
  assert.throws(()=>caja.vender({...pedido,efectivo:900}),/clave/);
  assert.equal(caja.ventas().length,1);
  assert.equal(caja.productos()[0].stock,16);
});

test('Una anulación devuelve las unidades exactamente una vez', t => {
  const caja = cajaPrueba(t);
  const antes = caja.productos();
  const { id } = caja.vender(pedido);
  assert.ok(caja.anular(id).anulada);
  caja.anular(id);
  assert.deepEqual(caja.productos(),antes);
  assert.ok(caja.vender(pedido).anulada);
  assert.throws(()=>caja.anular(88),/No existe/);
});

test('Valida productos, unidades y reposiciones', t => {
  const caja = cajaPrueba(t);
  for (const lineas of [[], [null], [{id:99,cantidad:1}], [{id:1,cantidad:0.5}], [...pedido.lineas,...pedido.lineas]]) {
    assert.throws(()=>caja.vender({...pedido,lineas}));
  }
  assert.throws(()=>caja.reponer(1,-5));
  assert.throws(()=>caja.reponer(100,1));
  assert.equal(caja.reponer(1,4)[0].stock,22);
});

test('La API procesa dos envíos idénticos y rechaza orígenes externos', async t => {
  const caja = cajaPrueba(t);
  const app = servidor(caja);
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const url = 'http://127.0.0.1:' + app.address().port;
  const enviar = (ruta, data, headers={}) => fetch(url + ruta, {
    method:'POST', headers:{'Content-Type':'application/json', ...headers},body:JSON.stringify(data)
  });
  assert.equal((await enviar('/api/ventas',pedido,{Origin:'https://example.invalid'})).status,403);
  assert.equal((await enviar('/api/ventas',pedido,{'Content-Type':'text/plain'})).status,415);
  const respuestas = await Promise.all([enviar('/api/ventas',pedido),enviar('/api/ventas',pedido)]);
  assert.ok(respuestas.every(r=>r.status===201));
  const [a,b]=await Promise.all(respuestas.map(r=>r.json()));
  assert.equal(a.id,b.id);
  assert.equal((await (await fetch(url+'/api/ventas')).json()).length,1);
  assert.equal((await fetch(url+'/data/miga.sqlite')).status,404);
  const anulada=await (await enviar('/api/ventas/'+a.id+'/anular',{})).json();
  assert.ok(anulada.anulada);
});
