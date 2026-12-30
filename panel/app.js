import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, setDoc, deleteDoc, query, where, orderBy, limit, onSnapshot, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyBkZsoiG9HCeYBKWurkcTrS7OqWIgR3UCA", authDomain: "venezuela-dept.firebaseapp.com", projectId: "venezuela-dept",
  appId: "1:19635534072:web:eb137b28b4cf4278a3e30d"
});
const auth = getAuth(app), db = getFirestore(app);
const DUENOS = ["venezueladept@gmail.com"];          // debe coincidir con firestore.rules
const TALLAS = ["S", "M", "L", "XL", "XXL"], COLORES = ["Negro", "Blanco", "Beige", "Verde", "Azul marino"];
const METODOS = ["Pago móvil", "Transferencia", "Zelle", "Binance", "Efectivo $", "Efectivo Bs", "Otro"];
const GASTOS = ["Mercancía", "Estampado", "Envíos", "Publicidad", "Alquiler y servicios", "Sueldos", "Otro"];

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const r2 = n => Math.round((+n || 0) * 100) / 100;
const M = n => (n < 0 ? "−$" : "$") + Math.abs(r2(n)).toLocaleString("es-VE", {maximumFractionDigits: 2});
const Bs = n => "Bs " + r2(n).toLocaleString("es-VE", {minimumFractionDigits: 2});
const hoy = (d = new Date()) => d.toLocaleDateString("en-CA", {timeZone: "America/Caracas"});
const fecha = t => t?.toDate ? t.toDate().toLocaleString("es-VE", {day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"}) : "—";
const numero = v => { const n = Number(String(v ?? "").trim().replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
const idNuevo = col => doc(collection(db, col)).id;

let yo = null, rol = null, vista = "inicio", subs = [], subCaja = null, cajaLista = false, tasa = null, mes = hoy().slice(0, 7), busca = "", filtro = {pedidos: "nuevo", pagos: "por verificar"};
let D = {pedidos: [], pagos: [], caja: [], usuarios: []};
let CAT = {prendas: [], lineas: [], colecciones: [], cortes: []};
const admin = () => rol === "admin";

function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("ver"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("ver"), 3500); }
const mensaje = e => e?.code === "permission-denied" ? "Sin permiso. Revisa las reglas de Firebase y tu usuario." : e?.message || String(e);

// ---------- Catálogo y SKU ----------
// El catálogo se escucha en vivo: lo que se crea u oculta allí se ve al momento en ventas.
const REF_CAT = doc(db, "catalogo", "datos");
const escucharCatalogo = () => new Promise(ok => subs.push(onSnapshot(REF_CAT, s => {
  try { if (s.exists()) CAT = JSON.parse(s.data().json); } catch (e) { toast("El catálogo guardado no se puede leer."); }
  ok(); pintar();
}, e => { toast("No se pudo leer el catálogo: " + mensaje(e)); ok(); })));
const productos = () => [
  ...(CAT.prendas || []).map(p => ({id: p.id, nombre: p.nombre, grupo: CAT.colecciones.find(c => c.id === p.col)?.nombre || "", linea: false})),
  ...(CAT.lineas || []).map(p => ({id: p.id, nombre: p.nombre, grupo: p.linea, linea: true}))
];
const nombreProd = id => productos().find(p => p.id === id)?.nombre || id;
const nombreCorte = c => c === "linea" ? "" : CAT.cortes?.find(x => x.id === c)?.nombre || c;
const colorBase = n => /negra$/i.test(n) ? "Negro" : /beige$/i.test(n) ? "Beige" : /verde$/i.test(n) ? "Verde" : /azul$/i.test(n) ? "Azul marino" : "Blanco";
const normColor = c => /^azul/i.test(c || "") ? "Azul marino" : String(c || "").trim();
const limpio = s => String(s).replace(/[\/|]/g, "-").trim();
const skuDe = (prod, corte, color, talla) => [prod, corte, color, talla].map(limpio).join("|");
const variante = x => [nombreCorte(x.corte), x.color === "único" ? "" : x.color, x.talla].filter(Boolean).join(" · ");

// Convierte los artículos de un pedido en la lista de prendas vendidas. La personalizada va aparte (se hace por encargo).
function piezas(items = []) {
  const out = {};
  const sumar = (prod, corte, color, talla, cant) => {
    if (!prod || !talla || !(cant > 0)) return;
    const k = skuDe(prod, corte, color, talla);
    out[k] ||= {sku: k, prod, nombre: nombreProd(prod), corte, color, talla, cant: 0};
    out[k].cant += cant;
  };
  for (const i of items) {
    const n = Math.max(1, Math.min(10000, Math.floor(+i.cant || 1)));
    if (i.tipo === "p") sumar(i.id, i.corte || "oversize", normColor(i.color) || colorBase(nombreProd(i.id)), i.talla, n);
    else if (i.tipo === "l") sumar(i.id, "linea", "único", i.talla, n);
    else if (i.tipo === "c") (CAT.prendas || []).filter(p => p.col === i.id && !p.oculto && (p.fotos || []).length)
      .forEach((p, k) => sumar(p.id, i.cortes?.[k] || i.corte || "oversize", normColor(i.colores?.[k]) || colorBase(p.nombre), i.tallas?.[k], n));
  }
  return Object.values(out);
}
// ---------- Drops limitados ----------
// Todo se vende sin límite (se produce por encargo), salvo las tallas que en Catálogo tengan unidades: quedan = {M: 5}.
const delCatalogo = (cat, id) => (cat.prendas || []).find(p => p.id === id) || (cat.lineas || []).find(p => p.id === id);
const textoQuedan = p => TALLAS.filter(t => p.quedan?.[t] != null).map(t => `${t} ${p.quedan[t]}`).join(" · ");
function pasanDelDrop(lista) {
  const n = {}; lista.forEach(x => (n[x.prod] ||= {})[x.talla] = (n[x.prod]?.[x.talla] || 0) + x.cant);
  return Object.entries(n).flatMap(([id, tallas]) => { const p = delCatalogo(CAT, id);
    return Object.entries(tallas).filter(([t, c]) => p?.quedan?.[t] != null && c > p.quedan[t]).map(([t]) => `${p.nombre} ${t} (quedan ${p.quedan[t]})`); });
}
// Lee el catálogo dentro de la transacción y devuelve una función que descuenta (-1) o devuelve (+1) las unidades.
// «drop» guarda cuánto salió de cada línea del pedido, para devolver exactamente eso si se cancela.
async function leerDrops(tx) {
  const s = await tx.get(REF_CAT), cat = s.exists() ? JSON.parse(s.data().json) : null;
  return (signo, lista) => {
    let cambio = false;
    const out = lista.map(x => {
      const q = cat && delCatalogo(cat, x.prod)?.quedan; if (q?.[x.talla] == null) return x;
      const n = signo < 0 ? Math.min(q[x.talla], x.cant) : x.drop || 0; if (!n) return x;
      q[x.talla] += signo * n; cambio = true;
      return signo < 0 ? {...x, drop: n} : x;
    });
    if (cambio) tx.set(REF_CAT, {json: JSON.stringify(cat), actualizado: serverTimestamp()});
    return out;
  };
}

const asiento = (tx, tipo, monto, categoria, metodo, nota, ref, dia = hoy()) => tx.set(doc(db, "caja", idNuevo("caja")),
  {tipo, monto: r2(monto), categoria, metodo: metodo || "", nota: nota || "", ref: ref || "", tasa: tasa || 0, bs: r2(monto * (tasa || 0)), fecha: dia, por: yo, creado: serverTimestamp()});

// Cobrar un pedido: descuenta el drop limitado si lo hay, anota el ingreso y (si viene) verifica el reporte de pago.
async function cobrar(pedidoId, monto, metodo, pagoId) {
  await runTransaction(db, async tx => {
    const rp = doc(db, "pedidos", pedidoId), sp = await tx.get(rp);
    const rg = pagoId && doc(db, "pagos", pagoId), sg = rg && await tx.get(rg);
    if (!sp.exists()) throw new Error("Ese pedido ya no existe");
    const p = sp.data();
    if (p.cobrado > 0 || p.estado !== "nuevo") throw new Error("Ese pedido ya fue cobrado o cancelado");
    if (sg && sg.data().estado !== "por verificar") throw new Error("Ese pago ya fue revisado");
    const drops = await leerDrops(tx), lista = drops(-1, piezas(p.items));
    asiento(tx, "ingreso", monto, "Venta", metodo, p.nombre, p.nro);
    tx.update(rp, {estado: "pagado", cobrado: r2(monto), metodoCobro: metodo, descontados: lista, actualizado: serverTimestamp(), actualizadoPor: yo});
    if (rg) tx.update(rg, {estado: "verificado", pedidoId, actualizado: serverTimestamp(), actualizadoPor: yo});
  });
}
async function cancelar(pedidoId, motivo) {
  await runTransaction(db, async tx => {
    const rp = doc(db, "pedidos", pedidoId), p = (await tx.get(rp)).data();
    if (!p || p.estado === "cancelado") throw new Error("Ya estaba cancelado");
    (await leerDrops(tx))(1, p.descontados || []);
    if (p.cobrado > 0) asiento(tx, "ingreso", -p.cobrado, "Anulación", p.metodoCobro, motivo, p.nro);
    tx.update(rp, {estado: "cancelado", motivo, cobrado: 0, descontados: [], actualizado: serverTimestamp(), actualizadoPor: yo});
  });
}
const cambiar = (col, id, datos) => setDoc(doc(db, col, id), {...datos, actualizado: serverTimestamp(), actualizadoPor: yo}, {merge: true});

// ---------- Ventana de formularios ----------
function ventana(titulo, html, boton, alEnviar, alCambiar) {
  const f = $("#fDlg"), dlg = $("#dlg");
  delete f.dataset.prod; delete f.dataset.variante;
  f.innerHTML = `<h2>${esc(titulo)}</h2>${html}<p class="rojo" id="dErr"></p><div class="fila entre"><button type="button" data-a="cerrar">Cerrar</button>${boton ? `<button class="pri" type="submit">${esc(boton)}</button>` : ""}</div>`;
  f.onsubmit = async e => {
    e.preventDefault();
    const b = f.querySelector("[type=submit]"); b.disabled = true; $("#dErr").textContent = "";
    try { if (await alEnviar(Object.fromEntries(new FormData(f)), f) !== false) { dlg.close(); toast("Guardado ✓"); } }
    catch (er) { $("#dErr").textContent = mensaje(er); }
    b.disabled = false;
  };
  f.oninput = alCambiar ? () => alCambiar(f) : null;
  if (!dlg.open) dlg.showModal();
  alCambiar?.(f);
}
const campo = (et, nombre, extra = "") => `<label>${esc(et)}<input name="${nombre}" ${extra}></label>`;
const lista = (et, nombre, ops, sel = "") => `<label>${esc(et)}<select name="${nombre}">${ops.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(t)}</option>`; }).join("")}</select></label>`;
const selectorProducto = () => lista("Producto", "prod", productos().map(p => [p.id, `${p.grupo} · ${p.nombre}`]));
const selectorVariante = () => `<div class="fila" id="varFranela">${lista("Corte", "corte", (CAT.cortes || []).map(c => [c.id, c.nombre]))}${lista("Color", "color", COLORES)}</div>`;
const rejillaTallas = () => `<div class="tallas">${TALLAS.map(t => `<label>${t}<input name="t_${t}" inputmode="numeric"></label>`).join("")}</div>`;
// al elegir producto: las líneas no tienen corte ni color; las franelas proponen el color del nombre
function ajustarVariante(f) {
  const p = productos().find(x => x.id === f.prod.value); if (!p) return;
  f.querySelector("#varFranela").hidden = p.linea;
  if (f.dataset.prod !== p.id) { f.dataset.prod = p.id; f.color.value = colorBase(p.nombre); }
}
function leerPiezas(f, v, permiteCero) {
  const p = productos().find(x => x.id === v.prod); if (!p) throw new Error("Elige un producto");
  const corte = p.linea ? "linea" : v.corte, color = p.linea ? "único" : v.color;
  const out = TALLAS.filter(t => String(v["t_" + t]).trim() !== "").map(t => {
    const cant = numero(v["t_" + t]);
    if (!Number.isInteger(cant) || cant < 0 || cant > 10000) throw new Error("Cantidad no válida en talla " + t);
    return {sku: skuDe(p.id, corte, color, t), prod: p.id, nombre: p.nombre, corte, color, talla: t, cant};
  }).filter(x => permiteCero || x.cant > 0);
  if (!out.length) throw new Error("Pon la cantidad en al menos una talla");
  return out;
}

const ACCIONES = {
  cerrar: () => $("#dlg").close(),
  salir: () => signOut(auth),
  async olvide() {
    const c = $("#fLogin").correo.value.trim(); if (!c) return $("#loginErr").textContent = "Escribe tu correo primero.";
    try { await sendPasswordResetEmail(auth, c); } catch (e) {}
    $("#loginErr").textContent = "Si el correo tiene cuenta, te llegará un enlace para cambiar la clave.";
  },
  ir(v, f) { vista = v; busca = ""; if (f) filtro[v] = f; window.scrollTo(0, 0); pintar(); if (v === "catalogo") enEditor(); },
  cobrar(id, pagoId) {
    const p = D.pedidos.find(x => x.id === id), g = D.pagos.find(x => x.id === pagoId);
    const f = pasanDelDrop(piezas(p.items));
    ventana(g || p.referencia ? "Aprobar pago" : `Cobrar pedido #${p.nro}`, `<p class="gris">Pedido #${esc(p.nro)} · ${esc(p.nombre)} · total ${M(p.total)}${!g && p.referencia ? `<br>${esc(p.pago)}, ref. <b>${esc(p.referencia)}</b>. Compáralo con el banco.` : ""}${g ? `<br>Reportó ${esc(g.monto)} por ${esc(g.metodo)}, ref. <b>${esc(g.referencia)}</b>. Compáralo con el banco.` : ""}</p>
      ${f.length ? `<p class="ambar">Ojo: este pedido pasa las unidades del drop: ${esc(f.join(", "))}.</p>` : ""}
      ${campo("Monto recibido en $", "monto", `inputmode="decimal" required value="${r2(p.total)}"`)}${lista("Método", "metodo", METODOS, METODOS.find(m => (g?.metodo || p.pago || "").startsWith(m)) || "Otro")}`,
      "Confirmar cobro", async v => { const m = numero(v.monto); if (!(m > 0)) throw new Error("Monto no válido"); await cobrar(id, m, v.metodo, pagoId); });
  },
  aprobar(pagoId) {
    const g = D.pagos.find(x => x.id === pagoId), abiertos = D.pedidos.filter(p => p.estado === "nuevo");
    if (!abiertos.length) return toast("No hay pedidos por cobrar para asociar este pago.");
    const pref = abiertos.find(p => p.nro === String(g.pedido).toUpperCase());
    ventana("¿A qué pedido corresponde?", `<p class="gris">${esc(g.nombre)} reportó ${esc(g.monto)}${g.pedido ? " del pedido #" + esc(g.pedido) : ""}.</p>${lista("Pedido", "pedido", abiertos.map(p => [p.id, `#${p.nro} · ${p.nombre} · ${M(p.total)}`]), pref?.id)}`,
      "Continuar", v => { ACCIONES.cobrar(v.pedido, pagoId); return false; });
  },
  rechazar(pagoId) {
    ventana("Rechazar pago", campo("Motivo", "motivo", 'required maxlength="200"'), "Rechazar", v => cambiar("pagos", pagoId, {estado: "rechazado", motivo: v.motivo}));
  },
  filtrar: (v, f) => { filtro[v] = f; pintar(); },
  grupo: g => ACCIONES.ir(visibles(g)[0]),
  dia: (d, v) => toast(`${d}: ${M(+v)}`),
  semana: (d, v) => { const [i, g] = v.split("|"); toast(`${d}: entró ${M(+i)} · salió ${M(+g)}`); },
  verPedido: id => detallePedido(id),
  async copiarEnvio(id) {
    const texto = datosDeEnvio(D.pedidos.find(x => x.id === id));
    try {
      await navigator.clipboard.writeText(texto);
      // con el detalle abierto, el aviso de abajo queda tapado: se dice dentro de la ventana
      if ($("#dlg").open) { $("#dErr").className = "verde"; $("#dErr").textContent = "Datos de envío copiados ✓"; } else toast("Datos de envío copiados ✓");
    }
    catch (e) { ventana("Datos de envío", `<p class="gris">Mantén presionado para copiar.</p><textarea rows="10" readonly>${esc(texto)}</textarea>`, ""); }
  },
  async estado(id, nuevo) { await cambiar("pedidos", id, {estado: nuevo}); $("#dlg").close(); toast("Pedido actualizado"); },
  cancelar(id) {
    const p = D.pedidos.find(x => x.id === id);
    ventana(`Cancelar pedido #${p.nro}`, `${p.cobrado ? `<p class="ambar">Se anula el ingreso de ${M(p.cobrado)}.</p>` : ""}${campo("Motivo", "motivo", 'required maxlength="200"')}`, "Cancelar pedido", v => cancelar(id, v.motivo));
  },

  venta() {
    const carro = [];
    const pintarCarro = () => $("#carro").innerHTML = carro.map(x => `<div>${x.cant} × ${esc(x.nombre)} <span class="gris">${esc(variante(x))}</span></div>`).join("");
    ventana("Venta en tienda", `${selectorProducto()}${selectorVariante()}${rejillaTallas()}<button type="button" id="agregar">+ Agregar a la venta</button><div id="carro"></div>
      ${campo("Cliente", "cliente", 'maxlength="80"')}${campo("Total cobrado en $", "monto", 'inputmode="decimal"')}${lista("Método", "metodo", METODOS)}`, "Registrar venta", async (v, f) => {
      if (TALLAS.some(t => v["t_" + t])) carro.push(...leerPiezas(f, v));
      if (!carro.length) throw new Error("Agrega al menos una pieza");
      const monto = numero(v.monto); if (!(monto > 0)) throw new Error("Pon el total cobrado");
      const junto = {}; carro.forEach(x => junto[x.sku] ? junto[x.sku].cant += x.cant : junto[x.sku] = {...x});
      const ls = Object.values(junto), falta = pasanDelDrop(ls);
      if (falta.length && !confirm(`Pasa las unidades del drop: ${falta.join(", ")}. ¿Registrar igual?`)) return false;
      const nro = "T" + Date.now().toString(36).slice(-5).toUpperCase(), nombre = v.cliente.trim() || "Cliente en tienda";
      await runTransaction(db, async tx => {
        const drops = await leerDrops(tx), vendidas = drops(-1, ls);
        asiento(tx, "ingreso", monto, "Venta", v.metodo, nombre, nro);
        tx.set(doc(db, "pedidos", idNuevo("pedidos")), {nro, canal: "tienda", nombre, total: r2(monto), cobrado: r2(monto), metodoCobro: v.metodo, pago: v.metodo,
          piezas: ls.reduce((s, x) => s + x.cant, 0), items: [], descontados: vendidas, estado: "entregado", creado: serverTimestamp(), actualizadoPor: yo});
      });
    }, ajustarVariante);
    $("#agregar").onclick = () => { const f = $("#fDlg"); try { carro.push(...leerPiezas(f, Object.fromEntries(new FormData(f)))); TALLAS.forEach(t => f["t_" + t].value = ""); pintarCarro(); $("#dErr").textContent = ""; } catch (e) { $("#dErr").textContent = e.message; } };
  },

  gasto() {
    ventana("Registrar gasto", `${campo("Monto en $", "monto", 'inputmode="decimal" required')}${lista("Categoría", "categoria", GASTOS)}${lista("Método", "metodo", METODOS)}${campo("Fecha", "fecha", `type="date" required value="${hoy()}" max="${hoy()}"`)}${campo("Nota", "nota", 'maxlength="200"')}`, "Guardar", async v => {
      const m = numero(v.monto); if (!(m > 0)) throw new Error("Monto no válido");
      await runTransaction(db, async tx => asiento(tx, "gasto", m, v.categoria, v.metodo, v.nota, "", v.fecha));
    });
  },
  mes(paso) {
    const d = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5) - 1 + +paso, 1)).toISOString().slice(0, 7);
    if (d > hoy().slice(0, 7)) return;
    mes = d; D.caja = []; cajaLista = false; pintar(); escucharCaja();
  },
  usuario() {
    ventana("Dar acceso a una persona", `<p class="gris">Primero crea su cuenta en Firebase → Authentication → Usuarios. Luego anota aquí el mismo correo.</p>${campo("Correo", "correo", 'type="email" required')}${campo("Nombre", "nombre", 'required maxlength="60"')}${lista("Permiso", "rol", [["vendedor", "Vendedor: pedidos, pagos y ventas"], ["admin", "Administrador: todo"]])}`,
      "Guardar", v => setDoc(doc(db, "usuarios", v.correo.trim().toLowerCase()), {nombre: v.nombre.trim(), rol: v.rol}));
  },
  async quitarUsuario(id) { if (confirm(`¿Quitar el acceso de ${id}?`)) { await deleteDoc(doc(db, "usuarios", id)); toast("Acceso quitado"); } },

};
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  try { await ACCIONES[b.dataset.a](b.dataset.id, b.dataset.x); } catch (er) { toast(mensaje(er)); }
});

// ---------- Vistas ----------
const suma = (l, tipo) => r2(l.filter(c => c.tipo === tipo).reduce((s, c) => s + c.monto, 0));
const btn = (texto, a, id = "", x = "", clase = "") => `<button type="button" class="${clase}" data-a="${a}" data-id="${esc(id)}" data-x="${esc(x)}">${esc(texto)}</button>`;
const etiqueta = e => `<span class="est ${esc(String(e).replace(/ /g, ""))}">${esc(e)}</span>`;
const tabla = (cab, filas, vacio = "Sin datos todavía.") => filas.length ? `<div class="tabla"><table><tr>${cab.map(c => `<th>${c}</th>`).join("")}</tr>${filas.map(f => `<tr>${f.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>` : `<p class="gris">${vacio}</p>`;
const enlaceTicket = u => /pedido\.html\?id=[0-9a-f]{32}$/.test(u || "") && u.startsWith(location.origin) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Ver imagen</a>` : "";
const coincide = (...v) => !busca || v.join(" ").toLowerCase().includes(busca);
const buscador = `<input id="buscar" type="search" placeholder="Buscar…">`;

// Fotos del catálogo: del repositorio o de Firestore ("fs:..."), que se piden una sola vez.
const FOTOS = {};
function miniatura(prodId, clase = "mini", linea) {
  const pr = linea ? null : (CAT.prendas || []).find(x => x.id === prodId), p = pr || (CAT.lineas || []).find(x => x.id === prodId);
  const u = p?.fotos?.filter(Boolean).at(pr ? -1 : 0); let src = "";
  if (u?.startsWith("fs:")) {
    if (FOTOS[u] === undefined) { FOTOS[u] = ""; getDoc(doc(db, "catalogo", u.slice(3))).then(s => { if (s.exists()) { FOTOS[u] = s.data().data; clearTimeout(miniatura.t); miniatura.t = setTimeout(pintar, 200); } }).catch(() => {}); }
    src = FOTOS[u];
  } else if (u) src = /^https?:/.test(u) ? u : "../" + u;
  return src ? `<img class="${clase}" src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span class="${clase}"></span>`;
}
const renglones = p => [...(p.descontados?.length ? p.descontados : piezas(p.items)),
  ...(p.items || []).filter(i => i.tipo === "x").map(i => ({nombre: "★ Personalizada", corte: i.corte || "", color: i.color || "", talla: i.talla, cant: i.cant}))];
const pagosDe = p => D.pagos.filter(g => g.pedidoId === p.id || (!g.pedidoId && String(g.pedido || "").toUpperCase() === p.nro));
const pagoPendiente = p => p.estado === "nuevo" && pagosDe(p).find(g => g.estado === "por verificar");
const telefono = p => { const t = (String(p.direccion || "").match(/Teléfono:\s*([\d+\-\s()]{7,20})/) || [])[1]?.replace(/\D/g, "") || ""; return t.startsWith("0") ? "58" + t.slice(1) : t; };
function enlaceWA(p) {
  const tel = telefono(p); if (tel.length < 10) return "";
  const que = {nuevo: "recibimos tu pedido y estamos pendientes de tu pago", pagado: "confirmamos tu pago", preparando: "estamos preparando tu pedido", entregado: "tu pedido fue entregado, ¡gracias por tu compra!", cancelado: "tu pedido fue cancelado"}[p.estado] || "";
  return `<a class="boton" target="_blank" rel="noopener noreferrer" href="https://api.whatsapp.com/send?phone=${tel}&text=${encodeURIComponent(`Hola ${p.nombre}, ${que} (#${p.nro}). VenezuelaDept`)}">WhatsApp</a>`;
}
const accionPrincipal = p => { const g = pagoPendiente(p); return g ? btn("Aprobar pago", "cobrar", p.id, g.id, "pri") : p.estado === "nuevo" ? btn(p.referencia ? "Aprobar pago" : "Cobrar", "cobrar", p.id, "", "pri")
  : p.estado === "pagado" ? btn("Preparando", "estado", p.id, "preparando", "pri") : p.estado === "preparando" ? btn("Entregado", "estado", p.id, "entregado", "pri") : ""; };
// Lo que se necesita para despachar: sale del texto "Etiqueta: valor · …" que guarda el catálogo
function datosDeEnvio(p) {
  const d = {}; let ultima = "";
  String(p.direccion || "").split(" · ").forEach(t => {
    const m = t.match(/^(Teléfono|Empresa|Destino|Agencia|Recibe|Zona|Dirección|Referencia): (.*)$/);
    if (m) d[ultima = m[1]] = m[2];
    else if (/^C\.I\. /.test(t)) d.ci = t.slice(5);
    else if (ultima) d[ultima] += " · " + t;
    else if (t) d["Dirección"] = t;
  });
  return [["Entrega", p.envio], ["Empresa", d.Empresa], ["Agencia", d.Agencia], ["Destino", d.Destino], ["Zona", d.Zona], ["Dirección", d["Dirección"]], ["Punto de referencia", d.Referencia],
    ["Recibe", d.Recibe || p.nombre], ["C.I.", d.ci || p.cedula], ["Teléfono", d["Teléfono"]]].filter(x => x[1]).map(([a, b]) => `${a}: ${b}`).join("\n");
}
const conEnvio = p => p.canal !== "tienda" && (p.envio || p.direccion);
const hora = t => t?.toDate ? t.toDate().toLocaleTimeString("es-VE", {hour: "numeric", minute: "2-digit", timeZone: "America/Caracas"}) : "";

function tarjetaPedido(p) {
  const r = renglones(p), aviso = pagoPendiente(p) || (p.estado === "nuevo" && p.referencia) ? '<span class="ambar">● Pago por revisar</span>' : p.estado === "nuevo" && p.canal !== "tienda" && vence(p) <= Date.now() ? '<span class="ambar">● Apartado vencido</span>' : "";
  return `<article class="tarjeta pedido ${esc(p.estado)}">
    <div class="abrir" data-a="verPedido" data-id="${esc(p.id)}" tabindex="0" role="button">
      <div class="fila entre"><b class="cliente">${esc(p.nombre)}</b>${etiqueta(p.estado)}</div>
      <small class="gris">#${esc(p.nro)} · ${hora(p.creado)} · ${esc(p.canal === "tienda" ? "Tienda" : p.envio || "Catálogo")}</small>
      ${r.slice(0, 3).map(x => `<div class="renglon">${miniatura(x.prod)}<div><span>${esc(x.nombre)}</span><small class="gris">${esc(variante(x))}</small></div><b>×${esc(x.cant)}</b></div>`).join("")}
      ${r.length > 3 ? `<small class="gris">+ ${r.length - 3} más</small>` : ""}
    </div>
    <div class="fila entre pie"><div><b class="total">${M(p.total)}</b><small class="gris"> ${p.cobrado ? "cobrado" : esc(p.pago)}</small><br><small>${aviso}</small></div><div class="fila">${["pagado", "preparando"].includes(p.estado) && conEnvio(p) ? btn("Copiar envío", "copiarEnvio", p.id) : ""}${accionPrincipal(p)}</div></div></article>`;
}
function porDia(l) {
  const grupos = new Map();
  l.forEach(p => { const d = p.creado?.toDate ? hoy(p.creado.toDate()) : hoy(); if (!grupos.has(d)) grupos.set(d, []); grupos.get(d).push(p); });
  return [...grupos].map(([d, ps]) => {
    const titulo = d === hoy() ? "Hoy" : d === hoy(new Date(Date.now() - 864e5)) ? "Ayer" : new Date(d + "T12:00:00Z").toLocaleDateString("es-VE", {weekday: "long", day: "numeric", month: "long", timeZone: "UTC"});
    return `<div class="fila entre dia"><h2>${esc(titulo)}</h2><small class="gris">${ps.length} · ${M(ps.reduce((s, p) => s + p.total, 0))}</small></div><div class="rejilla">${ps.map(tarjetaPedido).join("")}</div>`;
  }).join("");
}
function detallePedido(id) {
  const p = D.pedidos.find(x => x.id === id); if (!p) return;
  const dato = (t, v) => v ? `<div class="fila entre dato"><span class="gris">${t}</span><span>${v}</span></div>` : "";
  ventana(`Pedido #${p.nro}`, `<div class="fila entre"><b class="cliente">${esc(p.nombre)}</b>${etiqueta(p.estado)}</div>
    ${renglones(p).map(x => `<div class="renglon">${miniatura(x.prod, "mini grande")}<div><b>${esc(x.nombre)}</b><small class="gris">${esc(variante(x))}</small></div><b>×${esc(x.cant)}</b></div>`).join("")}
    <div>${dato("Total", `<b class="total">${M(p.total)}</b>`)}${dato("Cobrado", p.cobrado ? `${M(p.cobrado)} · ${esc(p.metodoCobro)}` : "")}${dato("Fecha", fecha(p.creado))}${dato("Cédula", esc(p.cedula))}${dato("Entrega", esc(p.envio))}${dato("Dirección", esc(p.direccion))}${dato("Forma de pago", esc(p.pago))}${dato("Referencia", p.referencia ? `<b>${esc(p.referencia)}</b>` : "")}${dato("Nota", esc(p.nota))}${dato("Motivo", esc(p.motivo))}</div>
    ${pagosDe(p).map(g => `<div class="tarjeta"><div class="fila entre"><b>Pago reportado · ${esc(g.monto)}</b>${etiqueta(g.estado)}</div><small class="gris">${esc(g.metodo)} · ref. <b>${esc(g.referencia)}</b></small>${g.estado === "por verificar" && p.estado === "nuevo" ? `<div class="fila">${btn("Rechazar", "rechazar", g.id, "", "no")}</div>` : ""}</div>`).join("")}
    <div class="fila">${conEnvio(p) ? btn("Copiar datos de envío", "copiarEnvio", p.id) : ""}${accionPrincipal(p)}${p.estado === "pagado" ? btn("Entregado", "estado", p.id, "entregado") : ""}${enlaceWA(p)}${enlaceTicket(p.url)}${p.estado !== "cancelado" ? btn("Cancelar pedido", "cancelar", p.id, "", "no") : ""}</div><div id="ticket"></div>`, "");
  // la imagen del pedido trae el capture del pago al final
  const t = enlaceTicket(p.url) && p.url.slice(-32), hueco = $("#ticket");
  if (t) getDoc(doc(db, "tickets", t)).then(s => {
    const d = s.exists() ? s.data().data : ""; if (!d.startsWith("data:image/jpeg;base64,")) return;
    const i = new Image(); i.src = d; i.alt = `Pedido #${p.nro} con el capture del pago`; hueco.replaceChildren(i);
  }).catch(() => {});
}

const PEDIDOS_F = [["nuevo", "Por cobrar"], ["preparar", "Por entregar"], ["entregado", "Entregados"], ["cancelado", "Cancelados"], ["todos", "Todos"]];
const PAGOS_F = [["por verificar", "Por revisar"], ["verificado", "Aprobados"], ["rechazado", "Rechazados"], ["todos", "Todos"]];
const enFiltro = (p, f) => f === "todos" || (f === "preparar" ? ["pagado", "preparando"].includes(p.estado) : p.estado === f);
const chips = (vistaF, opciones, l) => `<div class="chips">${opciones.map(([k, t]) => { const n = l.filter(x => enFiltro(x, k)).length; return btn(`${t}${n && k !== "todos" ? " " + n : ""}`, "filtrar", vistaF, k, filtro[vistaF] === k ? "on" : ""); }).join("")}</div>`;
// al buscar se ignora el filtro, para encontrar cualquier pedido o pago
const listado = (l, f, campos) => l.filter(x => busca ? coincide(...campos(x)) : enFiltro(x, f));
const diasAtras = n => Array.from({length: n}, (_, k) => new Date(Date.now() - (n - 1 - k) * 864e5));
const cobradosEn = () => D.pedidos.filter(p => p.cobrado > 0 && p.creado?.toDate).map(p => ({...p, dia: hoy(p.creado.toDate())}));
const sumaCobrado = l => r2(l.reduce((s, p) => s + p.cobrado, 0));
function columnas(datos) {
  const max = Math.max(...datos.map(d => d.v), 1), ancho = 100 / datos.length, iMax = datos.findIndex(d => d.v === max), ALTO = 150, BASE = 172;
  return `<svg class="graf" width="100%" height="192" role="img" aria-label="Ventas por día">
    <line class="eje" x1="0" x2="100%" y1="${BASE}" y2="${BASE}"/>
    ${datos.map((d, k) => { const h = d.v ? Math.max(4, d.v / max * ALTO) : 0, x = k * ancho; return `<g data-a="dia" data-id="${esc(d.larga)}" data-x="${d.v}"><title>${esc(d.larga)}: ${M(d.v)}</title>
      <rect class="toque" x="${x}%" y="0" width="${ancho}%" height="${BASE}"/>
      ${h ? `<rect class="barra" x="${x + ancho * .18}%" y="${BASE - h}" width="${ancho * .64}%" height="${h}" rx="4"/><rect class="barra" x="${x + ancho * .18}%" y="${BASE - Math.min(4, h)}" width="${ancho * .64}%" height="${Math.min(4, h)}"/>` : ""}
      ${d.v && (k === iMax || k === datos.length - 1) ? `<text class="val${k === 0 ? " izq" : ""}" x="${k === 0 ? 0 : x + ancho / 2}%" y="${BASE - h - 6}">${M(d.v)}</text>` : ""}
      ${(datos.length - 1 - k) % 2 === 0 ? `<text x="${x + ancho / 2}%" y="188">${esc(d.corta)}</text>` : ""}</g>`; }).join("")}</svg>`;
}
const barras = (filas, vacio) => filas.length ? filas.map(([nombre, v, texto, clase = ""]) => { const max = Math.max(...filas.map(f => f[1]), 1); return `<div class="hb"><div class="fila entre"><span>${esc(nombre)}</span><b>${esc(texto ?? v)}</b></div>
  <svg width="100%" height="8" aria-hidden="true"><rect class="pista" width="100%" height="8" rx="4"/>${v > 0 ? `<rect class="barra ${clase}" width="${Math.max(2, v / max * 100)}%" height="8" rx="4"/>` : ""}</svg></div>`; }).join("") : `<p class="gris">${vacio}</p>`;
const panelT = (titulo, cuerpo, clase = "") => `<section class="tarjeta ${clase}"><h3>${titulo}</h3>${cuerpo}</section>`;

function tablero() {
  const cob = cobradosEn(), dHoy = hoy(), esteMes = dHoy.slice(0, 7), dia = +dHoy.slice(8);
  const delMes = cob.filter(p => p.dia.startsWith(esteMes));
  const ant = new Date(Date.UTC(+esteMes.slice(0, 4), +esteMes.slice(5) - 2, 1)).toISOString().slice(0, 7);
  const antes = sumaCobrado(cob.filter(p => p.dia.startsWith(ant) && +p.dia.slice(8) <= dia)), mesV = sumaCobrado(delMes);
  const cambio = antes ? Math.round((mesV - antes) / antes * 100) : null;
  const kpi = (t, v, nota = "", clase = "") => `<div class="tarjeta kpi"><span class="gris">${t}</span><b>${v}</b><small class="${clase || "gris"}">${nota}</small></div>`;
  const serie = diasAtras(14).map(d => ({v: sumaCobrado(cob.filter(p => p.dia === hoy(d))), corta: String(+hoy(d).slice(8)),
    larga: d.toLocaleDateString("es-VE", {weekday: "short", day: "numeric", month: "short", timeZone: "America/Caracas"})}));
  const n = f => D.pedidos.filter(p => enFiltro(p, f)).length;
  const top = {}; delMes.forEach(p => (p.descontados || []).forEach(x => (top[x.prod] ||= [x.nombre, 0])[1] += x.cant));
  const tareas = [[D.pagos.filter(g => g.estado === "por verificar").length, "pagos por revisar", "pagos", "por verificar"], [n("nuevo"), "pedidos por cobrar", "pedidos", "nuevo"],
    [n("preparar"), "pedidos por entregar", "pedidos", "preparar"]].filter(t => t[0]);
  const drops = [...(CAT.prendas || []), ...(CAT.lineas || [])].filter(p => textoQuedan(p) && !p.oculto);
  return `<div class="acciones">${btn("+ Venta en tienda", "venta", "", "", "pri")}</div>
  <div class="kpis">
    ${kpi("Vendido hoy", M(sumaCobrado(cob.filter(p => p.dia === dHoy))), (c => `${c} ${c === 1 ? "venta" : "ventas"}`)(cob.filter(p => p.dia === dHoy).length))}
    ${kpi("Vendido este mes", M(mesV), cambio === null ? "sin mes anterior para comparar" : `${cambio >= 0 ? "▲" : "▼"} ${Math.abs(cambio)}% vs. mismos días del mes pasado`, cambio === null ? "" : cambio >= 0 ? "verde" : "rojo")}
    ${kpi("Ventas del mes", delMes.length, `${delMes.reduce((s, p) => s + (p.piezas || 0), 0)} piezas`)}
    ${kpi("Venta promedio", M(delMes.length ? mesV / delMes.length : 0), "este mes")}
  </div>
  <div class="tablero">
    ${panelT("Ventas · últimos 14 días", columnas(serie) + `<details><summary class="gris">Ver en tabla</summary>${tabla(["Día", "Vendido"], serie.map(d => [esc(d.larga), M(d.v)]))}</details>`, "ancho")}
    ${panelT("Por hacer", `<div class="lista">${tareas.map(([c, t, v, f]) => `<button class="tarea" data-a="ir" data-id="${v}" data-x="${f}"><b>${c}</b><span>${t}</span><span class="gris">→</span></button>`).join("") || '<p class="gris">Todo al día ✓</p>'}</div>`)}
    ${panelT("Pedidos por estado", barras(D.pedidos.length ? [["Por cobrar", n("nuevo"), null, "aviso"], ["Por entregar", n("preparar")], ["Entregados", n("entregado"), null, "bien"], ["Cancelados", n("cancelado"), null, "mal"]] : [], "Aún no hay pedidos."))}
    ${panelT("Más vendidos del mes", barras(Object.values(top).sort((a, b) => b[1] - a[1]).slice(0, 5), "Aún no hay ventas este mes."))}
    ${drops.length ? panelT("Drops limitados", drops.map(p => `<div class="fila entre ultimo"><span>${esc(p.nombre)}</span><b class="${Object.values(p.quedan).some(n => !n) ? "rojo" : ""}">${textoQuedan(p)}</b></div>`).join("")) : ""}
    ${panelT("Últimos pedidos", D.pedidos.slice(0, 5).map(p => `<div class="fila entre ultimo"><span>#${esc(p.nro)} · ${esc(p.nombre)}</span><span class="fila"><b>${M(p.total)}</b>${etiqueta(p.estado)}</span></div>`).join("") || '<p class="gris">Aún no hay pedidos.</p>', "ancho")}
  </div>`;
}

// Ingresos y gastos lado a lado, por semana del mes
function comparar(grupos) {
  const max = Math.max(...grupos.flatMap(g => [g.ing, g.gas]), 1), paso = 100 / grupos.length, ALTO = 140, BASE = 166;
  const barra = (v, x, clase) => { if (!(v > 0)) return ""; const h = Math.max(4, v / max * ALTO); return `<rect class="${clase}" x="${x}%" y="${BASE - h}" width="${paso * .3}%" height="${h}" rx="4"/><rect class="${clase}" x="${x}%" y="${BASE - Math.min(4, h)}" width="${paso * .3}%" height="${Math.min(4, h)}"/>${v === max ? `<text class="val" x="${x + paso * .15}%" y="${BASE - h - 6}">${M(v)}</text>` : ""}`; };
  return `<div class="leyenda"><span><i class="ing"></i>Ingresos</span><span><i class="gas"></i>Gastos</span></div>
  <svg class="graf" width="100%" height="188" role="img" aria-label="Ingresos y gastos por semana"><line class="eje" x1="0" x2="100%" y1="${BASE}" y2="${BASE}"/>
    ${grupos.map((g, k) => { const x = k * paso; return `<g data-a="semana" data-id="${esc(g.nombre)}" data-x="${g.ing}|${g.gas}"><title>${esc(g.nombre)}: ingresos ${M(g.ing)}, gastos ${M(g.gas)}</title><rect class="toque" x="${x}%" y="0" width="${paso}%" height="${BASE}"/>
      ${barra(g.ing, x + paso * .18, "barra")}${barra(g.gas, x + paso * .52, "barra gas")}<text x="${x + paso / 2}%" y="183">${esc(g.corta)}</text></g>`; }).join("")}</svg>`;
}
const agrupar = (l, clave) => { const g = {}; l.forEach(c => { const k = c[clave] || "Sin anotar"; g[k] = r2((g[k] || 0) + c.monto); }); return Object.entries(g).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]); };
function negocio() {
  const ingresos = D.caja.filter(c => c.tipo === "ingreso"), gastos = D.caja.filter(c => c.tipo === "gasto");
  const ing = suma(D.caja, "ingreso"), gas = suma(D.caja, "gasto"), neto = r2(ing - gas), bs = D.caja.reduce((s, c) => s + (c.tipo === "gasto" ? -c.bs : c.bs), 0);
  const [a, m] = mes.split("-").map(Number), dias = new Date(Date.UTC(a, m, 0)).getUTCDate(), actual = mes === hoy().slice(0, 7);
  const nombreMes = new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("es-VE", {month: "long", year: "numeric", timeZone: "UTC"}), corto = new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("es-VE", {month: "short", timeZone: "UTC"});
  const semanas = [1, 8, 15, 22, 29].filter(d => d <= dias).map(d => { const h = Math.min(d + 6, dias), l = D.caja.filter(c => +c.fecha.slice(8) >= d && +c.fecha.slice(8) <= h), r = d === h ? `${d}` : `${d}–${h}`; return {corta: r, nombre: `${r} ${corto}`, ing: suma(l, "ingreso"), gas: suma(l, "gasto")}; });
  const vendidos = {}, grupos = {}, deProd = Object.fromEntries(productos().map(p => [p.id, p.grupo]));
  cobradosEn().filter(p => p.dia.startsWith(mes)).forEach(p => (p.descontados || []).forEach(x => { (vendidos[x.prod] ||= [x.nombre, 0])[1] += x.cant; const g = deProd[x.prod] || "Otros"; grupos[g] = (grupos[g] || 0) + x.cant; }));
  const top = o => o.sort((x, y) => y[1] - x[1]).slice(0, 6), pz = l => l.map(([n, v]) => [n, v, `${v} pz`]), dinero = (l, c) => l.map(([n, v]) => [n, v, M(v), c]);
  const kpi = (t, v, nota, clase = "") => `<div class="tarjeta kpi"><span class="gris">${t}</span><b class="${clase}">${v}</b><small class="gris">${nota}</small></div>`;
  return `<div class="fila entre mes"><div class="fila"><button type="button" data-a="mes" data-id="-1" aria-label="Mes anterior">‹</button><b>${esc(nombreMes)}</b><button type="button" data-a="mes" data-id="1" aria-label="Mes siguiente"${actual ? " disabled" : ""}>›</button></div>${btn("+ Gasto", "gasto", "", "", "pri")}</div>
  ${cajaLista ? "" : '<p class="gris">Cargando el mes…</p>'}
  <section class="tarjeta heroe"><span class="gris">Ganancia del mes</span><b class="${neto < 0 ? "rojo" : ""}">${M(neto)}</b><small class="gris">${Bs(bs)}${ing > 0 ? ` · te queda ${Math.round(neto / ing * 100)}% de lo que entra` : ""}</small></section>
  <div class="kpis">
    ${kpi("Ingresos", M(ing), `${ingresos.filter(c => c.monto > 0).length} cobros`)}
    ${kpi("Gastos", M(gas), `${gastos.length} ${gastos.length === 1 ? "gasto" : "gastos"}`)}
  </div>
  <div class="tablero">
    ${panelT("Ingresos y gastos por semana", D.caja.length ? comparar(semanas) + `<details><summary class="gris">Ver en tabla</summary>${tabla(["Días", "Ingresos", "Gastos", "Queda"], semanas.map(s => [esc(s.nombre), M(s.ing), M(s.gas), M(s.ing - s.gas)]))}</details>` : '<p class="gris">Aún no hay dinero anotado este mes. Los ingresos entran solos al aprobar un pago.</p>', "ancho")}
    ${panelT("En qué se gasta", barras(dinero(agrupar(gastos, "categoria"), "gas"), "Sin gastos este mes."))}
    ${panelT("Cómo te pagan", barras(dinero(agrupar(ingresos, "metodo")), "Sin cobros este mes."))}
    ${panelT("Lo más vendido", barras(pz(top(Object.values(vendidos))), "Sin ventas este mes."))}
    ${panelT("Ventas por colección", barras(pz(top(Object.entries(grupos))), "Sin ventas este mes."))}
    ${panelT("Últimos movimientos", D.caja.length ? D.caja.slice(0, 8).map(filaCaja).join("") + (D.caja.length > 8 ? `<details><summary class="gris">Ver los ${D.caja.length}</summary>${D.caja.slice(8).map(filaCaja).join("")}</details>` : "") : '<p class="gris">Nada por aquí.</p>', "todo")}
  </div>`;
}
const filaCaja = c => { const v = c.tipo === "gasto" ? -c.monto : c.monto; return `<div class="fila entre ultimo mov"><span>${esc(c.categoria)}<small class="gris">${esc([c.fecha.slice(8) + "/" + c.fecha.slice(5, 7), c.metodo, c.nota, c.ref && "#" + c.ref].filter(Boolean).join(" · "))}</small></span><b class="${v < 0 ? "rojo" : "verde"}">${v > 0 ? "+" : ""}${M(v)}</b></div>`; };

const VISTAS = {
  inicio: ["Inicio", tablero],
  catalogo: ["Catálogo", () => "", true],
  pedidos: ["Pedidos", () => `${buscador}${chips("pedidos", PEDIDOS_F, D.pedidos)}${porDia(listado(D.pedidos, filtro.pedidos, p => [p.nro, p.nombre, p.cedula, p.estado])) || '<p class="gris">No hay pedidos aquí.</p>'}
    <div class="acciones abajo">${btn("+ Venta en tienda", "venta", "", "", "pri")}</div>`],
  pagos: ["Pagos", () => `${buscador}${chips("pagos", PAGOS_F, D.pagos)}<div class="lista">${listado(D.pagos, filtro.pagos, g => [g.nombre, g.referencia, g.pedido, g.estado]).map(g => `<div class="tarjeta"><div class="fila entre"><b>${esc(g.nombre)} · ${esc(g.monto)}</b>${etiqueta(g.estado)}</div>
    <p class="gris">${fecha(g.creado)} · ${esc(g.metodo)}<br>Ref. <b>${esc(g.referencia)}</b>${g.pedido ? " · pedido #" + esc(g.pedido) : ""}${g.motivo ? "<br>Motivo: " + esc(g.motivo) : ""}</p>
    ${g.estado === "por verificar" ? `<div class="fila">${btn("Aprobar", "aprobar", g.id, "", "pri")}${btn("Rechazar", "rechazar", g.id, "", "no")}</div>` : ""}</div>`).join("") || '<p class="gris">No hay reportes aquí.</p>'}</div>`],
  caja: ["Resumen", negocio, true],
  clientes: ["Clientes", () => {
    const cl = {};
    D.pedidos.filter(p => p.estado !== "cancelado").forEach(p => { const k = (p.cedula || "").replace(/\D/g, "") || String(p.nombre).toLowerCase().trim(); const c = cl[k] ||= {nombre: p.nombre, cedula: p.cedula, envio: p.direccion || p.envio, pedidos: 0, piezas: 0, total: 0}; c.pedidos++; c.piezas += p.piezas || 0; c.total += p.cobrado || 0; });
    return `<h2>Clientes</h2>${buscador}<div id="filtrable">${tabla(["Nombre", "Cédula", "Pedidos", "Piezas", "Comprado", "Envío"], Object.values(cl).filter(c => coincide(c.nombre, c.cedula)).sort((a, b) => b.total - a.total).map(c => [esc(c.nombre) + (c.piezas >= 6 ? ' <span class="est">mayor</span>' : ""), esc(c.cedula), c.pedidos, c.piezas, M(c.total), esc(c.envio)]))}</div>`;
  }],
  usuarios: ["Usuarios", () => `<div class="fila">${btn("+ Dar acceso", "usuario", "", "", "pri")}</div><h2>Equipo</h2>${tabla(["Correo", "Nombre", "Permiso", ""], [...DUENOS.map(d => [esc(d), "Dueño", "admin", ""]), ...D.usuarios.map(u => [esc(u.id), esc(u.nombre), esc(u.rol), btn("Quitar", "quitarUsuario", u.id, "", "no")])])}`, true]
};

const GRUPOS = {inicio: ["⌂", "Inicio", ["inicio"]], ventas: ["$", "Ventas", ["pedidos", "pagos", "clientes"]],
  catalogo: ["✎", "Catálogo", ["catalogo"]], negocio: ["≡", "Negocio", ["caja", "usuarios"]]};
const visibles = g => GRUPOS[g][2].filter(v => !VISTAS[v][2] || admin());

// Abre el editor del catálogo al día (y en un producto concreto, si se pide)
function enEditor(k) {
  const m = $("#cat"), ver = () => m.contentWindow?.mostrar?.(k);
  if (m.dataset.listo) ver(); else m.addEventListener("load", () => { if (m.getAttribute("src")) { m.dataset.listo = "1"; ver(); } }, {once: true});
}

function pintar() {
  if (!rol) return;
  if (VISTAS[vista][2] && !admin()) vista = "inicio";
  const actual = Object.keys(GRUPOS).find(g => GRUPOS[g][2].includes(vista));
  const pendientes = {ventas: D.pagos.filter(g => g.estado === "por verificar").length + D.pedidos.filter(p => p.estado === "nuevo").length};
  $("#nav").innerHTML = Object.entries(GRUPOS).filter(([g]) => visibles(g).length).map(([g, [icono, nombre]]) => `<button class="${g === actual ? "on" : ""}" data-a="grupo" data-id="${g}"><i>${icono}</i>${nombre}${pendientes[g] ? `<em>${pendientes[g]}</em>` : ""}</button>`).join("");
  const hermanas = visibles(actual);
  $("#sub").innerHTML = hermanas.length > 1 ? hermanas.map(v => btn(VISTAS[v][0], "ir", v, "", v === vista ? "on" : "")).join("") : "";
  // el editor va en un marco aparte que no se redibuja, para no perder cambios sin guardar
  const enCat = vista === "catalogo", marco = $("#cat");
  if (enCat && !marco.getAttribute("src")) marco.src = "catalogo.html";
  marco.hidden = !enCat; $("#main").hidden = enCat; document.body.classList.toggle("encat", enCat);
  const foco = document.activeElement?.id === "buscar";
  $("#main").classList.toggle("amplio", ["inicio", "pedidos", "caja"].includes(vista));
  // si nada cambió no se redibuja: evita parpadeos y recargar las fotos
  const html = VISTAS[vista][1](), main = $("#main");
  if (main.pintado !== html || !main.firstChild) { main.innerHTML = html; main.pintado = html; }
  const b = $("#buscar");
  if (b) { b.value = busca; b.oninput = () => { busca = b.value.toLowerCase(); pintar(); }; if (foco) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }
}

// ---------- Datos en vivo ----------
const escuchar = (nombre, q) => onSnapshot(q, s => { D[nombre] = s.docs.map(d => ({id: d.id, ...d.data()})); if (nombre === "caja") cajaLista = true; pintar(); }, e => toast(`No se pudo leer ${nombre}: ${mensaje(e)}`));
function escucharCaja() {
  subCaja?.();
  subCaja = escuchar("caja", query(collection(db, "caja"), where("fecha", ">=", mes + "-01"), where("fecha", "<=", mes + "-31"), orderBy("fecha", "desc")));
}
const reciente = (col, campoOrden, n) => query(collection(db, col), orderBy(campoOrden, "desc"), limit(n));

$("#fLogin").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target; $("#loginErr").textContent = "";
  try { await signInWithEmailAndPassword(auth, f.correo.value.trim(), f.clave.value); f.clave.value = ""; }
  catch (er) {
    $("#loginErr").textContent = /configuration-not-found|operation-not-allowed/.test(er.code) ? "Falta activar el inicio de sesión en Firebase (Authentication → Correo/contraseña)."
      : /too-many/.test(er.code) ? "Demasiados intentos. Espera unos minutos." : /network/.test(er.code) ? "Sin conexión." : "Correo o clave incorrectos.";
  }
});

onAuthStateChanged(auth, async u => {
  subs.forEach(f => f()); subs = []; subCaja?.(); subCaja = null; rol = null; $("#dlg").close(); $("#main").innerHTML = ""; $("#nav").innerHTML = ""; $("#sub").innerHTML = ""; filtro = {pedidos: "nuevo", pagos: "por verificar"};
  cajaLista = false; delete $("#cat").dataset.listo;
  vista = "inicio"; $("#cat").removeAttribute("src"); $("#cat").hidden = true; $("#main").hidden = false; document.body.classList.remove("encat");
  for (const k in D) D[k] = [];
  $("#vLogin").hidden = !!u; $("#vApp").hidden = !u;
  if (!u) return;
  yo = u.email.toLowerCase();
  if (DUENOS.includes(yo)) rol = "admin";
  else try { const s = await getDoc(doc(db, "usuarios", yo)); rol = s.exists() ? s.data().rol : null; } catch (e) {}
  if (!rol) { $("#main").innerHTML = `<p class="ambar">La cuenta ${esc(yo)} no tiene acceso. Pide al administrador que te agregue en «Usuarios».</p>`; return; }
  await escucharCatalogo();
  subs.push(escuchar("pedidos", reciente("pedidos", "creado", 500)), escuchar("pagos", reciente("pagos", "creado", 300)));
  if (admin()) { escucharCaja(); subs.push(escuchar("usuarios", collection(db, "usuarios"))); }
  pintar();
});

fetch("https://ve.dolarapi.com/v1/dolares/oficial").then(r => r.json()).then(j => { tasa = +j.promedio || null; if (tasa) $("#tasa").textContent = "BCV " + tasa.toLocaleString("es-VE"); }).catch(() => {});
