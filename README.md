# VenezuelaDept · Catálogo

Catálogo web de VenezuelaDept: Vol. 1 (6 diseños) en Oversize, Boxy Fit, Hoodie y Chemise.
El cliente arma su pedido y lo envía al WhatsApp de la tienda como **imagen** (ticket) con el **total verificado**.

- Datos de la tienda, precios y productos: al inicio de `index.html` (`TIENDA`, `CORTES`, `PRENDAS`, `COLECCIONES`).
- Fotos: `fotos/vol1/`.
- Pedidos y pagos: se anotan en Firebase (`pedidos`, `pagos`) y el cliente comparte la imagen por WhatsApp. El sitio no depende de ningún servidor propio (GitHub Pages + Firebase).
- Imagen de cada pedido o pago: Firestore `tickets/{id}`, se abre con `pedido.html?id=…` (el enlace que llega por WhatsApp).
- Panel (`panel/`): catálogo (`panel/catalogo.html`), pedidos, pagos, negocio (ingresos, gastos y ganancia), clientes y usuarios. Requiere Firebase Authentication (correo/contraseña); permisos en `firestore.rules`.
- Fotos subidas desde el panel: Firestore `catalogo/foto-*`.
- Pedidos: solo se guardan completos (datos, entrega, referencia y capture del pago); lo exigen el formulario y `firestore.rules`.
- Agencias de MRW, Zoom y Tealca: `datos/agencias.json` (empresa → estado → ciudad → agencia), tomado de mrwve.com, zoom.red y tealca.com el 2026-12-30.
- Disponibilidad: todo se vende sin límite (se produce por encargo); se agota a mano u oculta en el catálogo. Los drops limitados llevan «Unidades del drop» y bajan solas al cobrar.
- Tasa BCV: API pública ve.dolarapi.com.
- Seguridad: el sitio es estático (nadie puede cambiar precios desde el link); `firestore.rules` solo permite crear pedidos, no leerlos ni modificarlos.

Hecho por Nodo Link.
