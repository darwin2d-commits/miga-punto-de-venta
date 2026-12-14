# Miga · Punto de venta

Caja local para una panadería ficticia. Permite armar pedidos, registrar efectivo, comprobar el cambio, imprimir recibos, reponer productos y anular ventas completas. Está pensada para practicar transacciones en SQLite desde una aplicación web.

![Vista de la aplicación con datos de ejemplo](vista.png)

## Ejecutar

Con Node.js 24.19 o posterior, abre una terminal en esta carpeta y ejecuta `node server.js`. Visita [http://127.0.0.1:3456](http://127.0.0.1:3456). No hay paquetes que instalar.

Prueba añadir dos panes campesinos y un croissant. Al ingresar $10, el total es $8,90 y el cambio $1,10. Pulsa **Registrar venta** y revisa el recibo. Al anular la operación desde **Ventas**, se restauran las tres unidades.

## Integridad de datos

- **Precios en centavos**. El navegador envía identificadores y cantidades. El servidor busca los precios y guarda una copia de cada línea en el recibo.
- **Transacciones**. SQLite usa `BEGIN IMMEDIATE` para serializar las ventas. Si falta efectivo o un artículo está agotado, se revierten todos los cambios de la operación.
- **Reintentos**. Cada pedido tiene una clave única. Repetir el mismo contenido con la misma clave devuelve el recibo existente. Reutilizar la clave con otro contenido produce HTTP 409.
- **Anulación**. Se guarda la fecha de anulación y se devuelve el stock una sola vez. El recibo permanece en el historial.

## API local

Las solicitudes POST usan `Content-Type: application/json`. Los importes se expresan en centavos de dólar.

| Método | Ruta | Entrada o resultado |
| --- | --- | --- |
| GET | `/api/productos` | Catálogo y existencias |
| POST | `/api/productos/1/reponer` | `{"cantidad":5}` |
| GET | `/api/ventas` | Últimas 100 operaciones |
| GET | `/api/ventas/1` | Detalle del recibo |
| POST | `/api/ventas` | `{"clave":"pedido-demo-001","efectivo":1000,"lineas":[{"id":1,"cantidad":2},{"id":4,"cantidad":1}]}` |
| POST | `/api/ventas/1/anular` | `{}` |

## Pruebas y alcance

Ejecuta `node --test`. Las pruebas utilizan bases en memoria y un puerto local temporal. Cubren errores, reintentos simultáneos, anulaciones y validación de entrada.

La aplicación guarda los datos en `data/miga.sqlite`. Solo funciona en el equipo local y carece de usuarios, permisos y conciliación bancaria. El catálogo de demostración se define en `caja.js`. No procesa pagos reales ni emite comprobantes fiscales.
