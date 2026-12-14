'use strict';

const $ = id => document.getElementById(id);
const usd = n => '$' + (n / 100).toFixed(2);
const fecha = iso => new Date(iso).toLocaleString('es-EC', { dateStyle:'medium',timeStyle:'short' });
const carrito = new Map();
let productos = [], filtro = 'Todo', clave = crypto.randomUUID(), ocupado = false;
let ventaActual;

async function api(ruta, datos) {
  const response = await fetch('/api/' + ruta, datos === undefined ? {} : {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(datos)
  });
  const resultado = await response.json();
  if (!response.ok) throw new Error(resultado.error);
  return resultado;
}
function nodo(tipo, texto, clase='') {
  const n = document.createElement(tipo);
  n.textContent = texto;
  n.className = clase;
  return n;
}
function boton(nombre, accion) {
  const b = nodo('button',nombre);
  b.onclick = accion;
  return b;
}

function dibujarMenu() {
  const categorias = ['Todo', ...new Set(productos.map(p=>p.categoria))];
  $('filtros').replaceChildren(...categorias.map(nombre => {
    const b = boton(nombre,()=> { filtro = nombre; dibujarMenu(); });
    b.setAttribute('aria-pressed',nombre === filtro);
    return b;
  }));
  const visibles = productos.filter(p=>filtro === 'Todo' || p.categoria === filtro);
  $('productos').replaceChildren(...visibles.map(p=>{
    const b = boton('',()=> ajustar(p,1));
    b.className = 'tarjeta';
    const dibujo = nodo('span','', 'arte forma' + p.id);
    dibujo.setAttribute('aria-hidden','true');
    dibujo.append(nodo('i',''));
    b.append(dibujo,nodo('strong',p.nombre),nodo('span',usd(p.precio)),nodo('small',p.stock ? p.stock + ' disp.' : 'Agotado'));
    b.disabled = ocupado || (carrito.get(p.id) || 0) >= Math.min(p.stock, 999);
    return b;
  }));
}
function ajustar(p, diferencia) {
  if (ocupado) return;
  const cantidad = (carrito.get(p.id) || 0) + diferencia;
  if (cantidad > 0) carrito.set(p.id,cantidad);
  else carrito.delete(p.id);
  clave = crypto.randomUUID();
  pintar();
}
function total() {
  return productos.reduce((s,p)=>s + p.precio * (carrito.get(p.id)||0),0);
}
function recibido() {
  const n = $('efectivo').value.trim().match(/^(\d{1,6})(?:[.,](\d{1,2}))?$/);
  return n ? Number(n[1])*100 + Number((n[2] || '').padEnd(2,'0')) : NaN;
}
function cambio() {
  const valor = recibido() - total();
  $('cambio').textContent = valor >= 0 ? usd(valor) : '—';
  $('registrar').disabled = ocupado || !carrito.size || !(valor >= 0) || recibido()>10000000;
}
function pintar() {
  dibujarMenu();
  $('carrito').replaceChildren();
  if (!carrito.size) {
    const vacio = nodo('li','','vacio');
    vacio.append(nodo('strong','Tu pedido está vacío'), nodo('span','Elige un producto para comenzar.'));
    $('carrito').append(vacio);
  }
  for (const [id,cantidad] of carrito) {
    const p = productos.find(p=>p.id === id);
    const item = nodo('li','','linea');
    const info = nodo('div',p.nombre);
    info.append(nodo('small',usd(p.precio) + ' c/u'));
    const restar = boton('−',()=>ajustar(p,-1));
    const sumar = boton('+',()=>ajustar(p,1));
    restar.setAttribute('aria-label','Quitar una unidad de '+p.nombre);
    sumar.setAttribute('aria-label','Añadir una unidad de '+p.nombre);
    sumar.disabled = ocupado || cantidad >= Math.min(p.stock,999);
    restar.disabled = ocupado;
    item.append(info,restar,nodo('span',cantidad),sumar,nodo('strong',usd(cantidad*p.precio)));
    $('carrito').append(item);
  }
  $('total').textContent = usd(total());
  $('vaciar').disabled = !carrito.size || ocupado;
  $('exacto').disabled = !carrito.size || ocupado;
  $('efectivo').disabled = ocupado;
  $('reponer').disabled = ocupado;
  $('historial').disabled = ocupado;
  cambio();
}
async function actualizar() {
  try {
    productos = await api('productos');
    pintar();
  } catch(e) {
    $('mensaje').textContent = 'No se pudo actualizar el catálogo. Comprueba la conexión local.';
  }
}
function limpiar() {
  carrito.clear();
  $('efectivo').value = '';
  clave = crypto.randomUUID();
  pintar();
}

$('vaciar').onclick = limpiar;
$('exacto').onclick = () => {
  $('efectivo').value = (total()/100).toFixed(2);
  clave = crypto.randomUUID();
  cambio();
};
$('efectivo').oninput = () => { clave = crypto.randomUUID(); cambio(); };
$('cobro').onsubmit = async event => {
  event.preventDefault();
  if ($('registrar').disabled || ocupado) return;
  ocupado = true;
  $('mensaje').textContent = '';
  pintar();
  try {
    const lineas = Array.from(carrito, ([id,cantidad])=>({ id, cantidad }));
    const venta = await api('ventas',{ clave, lineas, efectivo: recibido() });
    limpiar();
    mostrarRecibo(venta);
  } catch(e) { $('mensaje').textContent = e.message; }
  finally {
    await actualizar();
    ocupado = false;
    pintar();
  }
};

function mostrarRecibo(v) {
  ventaActual = v;
  $('errorVenta').textContent = '';
  $('numero').textContent = 'Recibo #' + v.id;
  $('fecha').textContent = fecha(v.fecha);
  $('lineas').replaceChildren(...v.lineas.map(p=>{
    const li = nodo('li','','linea');
    li.append(nodo('span',p.cantidad + ' × ' + p.nombre), nodo('strong',usd(p.cantidad * p.precio)));
    return li;
  }));
  $('sumas').replaceChildren(...[['Total',v.total],['Efectivo',v.efectivo],['Cambio',v.cambio]].map(([k,n])=>{
    const div = nodo('div',k,'linea');
    div.append(nodo('strong',usd(n)));
    return div;
  }));
  $('estado').textContent = v.anulada ? 'Anulada · ' + fecha(v.anulada) : 'Registrada';
  $('anular').hidden = Boolean(v.anulada);
  if (!$('detalle').open) $('detalle').showModal();
}
async function historial() {
  try {
    const ventas = await api('ventas');
    $('operaciones').replaceChildren(...ventas.map(v=>{
      const b = boton('Recibo #' + v.id, async()=>{
        try { mostrarRecibo(await api('ventas/'+v.id)); }
        catch(e) { $('mensaje').textContent = e.message; }
      });
      b.className = 'linea';
      b.append(nodo('span',fecha(v.fecha)), nodo('span',v.anulada ? 'Anulada' : 'Registrada'),nodo('strong',usd(v.total)));
      return b;
    }));
    if(!ventas.length) $('operaciones').textContent = 'Aún no hay ventas registradas.';
  } catch(e) { $('mensaje').textContent = e.message; }
}
function cambiar(ventas) {
  $('mensaje').textContent = '';
  $('caja').hidden = ventas;
  $('ventas').hidden = !ventas;
  $('tienda').setAttribute('aria-pressed',!ventas);
  $('historial').setAttribute('aria-pressed',ventas);
  if (ventas) historial();
  else actualizar();
}
$('tienda').onclick = () => cambiar(false);
$('historial').onclick = () => cambiar(true);
$('cerrar').onclick = () => $('detalle').close();
$('imprimir').onclick = () => window.print();
$('anular').onclick = async () => {
  if(!confirm('¿Anular la venta y devolver las unidades al catálogo?')) return;
  $('anular').disabled = true;
  try {
    const v = await api('ventas/' + ventaActual.id + '/anular',{});
    mostrarRecibo(v);
    await actualizar();
    if (!$('ventas').hidden) await historial();
  } catch(e) { $('errorVenta').textContent = e.message; }
  finally { $('anular').disabled = false; }
};

$('reponer').onclick = () => {
  $('errorStock').textContent = '';
  $('producto').replaceChildren(...productos.map(p=>new Option(p.nombre+' · '+p.stock+' uds.',p.id)));
  $('cantidad').value = '1';
  $('reposicion').showModal();
};
$('cancelar').onclick = () => $('reposicion').close();
$('entrada').onsubmit = async event => {
  event.preventDefault();
  const guardar = $('entrada').querySelector('.oscuro');
  if (guardar.disabled) return;
  guardar.disabled = true;
  try {
    productos = await api('productos/'+$('producto').value+'/reponer',{cantidad:Number($('cantidad').value)});
    pintar();
    $('reposicion').close();
  } catch(e) { $('errorStock').textContent = e.message; }
  finally { guardar.disabled = false; }
};
actualizar();
