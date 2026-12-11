# VenezuelaDept · Catálogo

Catálogo web de VenezuelaDept: Vol. 1 (6 diseños) en Oversize, Boxy Fit, NFL, Hoodie, Mono y Chemise.
El cliente arma su pedido y lo envía al WhatsApp de la tienda como **imagen** (ticket) con el **total verificado**.

- Datos de la tienda, precios y productos: al inicio de `index.html` (`TIENDA`, `CORTES`, `PRENDAS`, `COLECCIONES`).
- Fotos: `fotos/vol1/`.
- Pedidos: cada pedido se guarda en Firebase (`pedidos`) y su imagen en el servidor de Nodo Link; el total se recalcula en el servidor con la lista oficial de precios.
- Seguridad: el sitio es estático (nadie puede cambiar precios desde el link); `firestore.rules` solo permite crear pedidos, no leerlos ni modificarlos.

Hecho por Nodo Link.
