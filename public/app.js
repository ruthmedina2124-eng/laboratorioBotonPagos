function obtenerCarrito() {
  const data = JSON.parse(localStorage.getItem('carritoCheckout') || '{}');
  return Array.isArray(data.productos) ? data.productos : [];
}

function guardarCarritoGlobal(productos) {
  const total = productos.reduce((acc, item) => {
    return acc + (Number(item.precio) * Number(item.cantidad));
  }, 0);

  localStorage.setItem('carritoCheckout', JSON.stringify({
    productos,
    total: Number(total.toFixed(2))
  }));

  actualizarContadorCarrito();
}

function agregarAlCarrito(producto) {
  const carrito = obtenerCarrito();
  const existente = carrito.find(item => Number(item.id) === Number(producto.id));

  if (existente) {
    existente.cantidad += 1;
  } else {
    carrito.push({
      ...producto,
      cantidad: producto.cantidad || 1
    });
  }

  guardarCarritoGlobal(carrito);
}

function actualizarContadorCarrito() {
  const carrito = obtenerCarrito();
  const count = carrito.reduce((acc, item) => acc + Number(item.cantidad), 0);

  const badge = document.getElementById('cartCount');
  if (badge) {
    badge.textContent = count;
  }
}

function mostrarToast(mensaje) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = mensaje;

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 2200);
}

document.addEventListener('DOMContentLoaded', actualizarContadorCarrito);