const express = require('express');
const axios = require('axios');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs').promises;
const db = require('./database');
const favicon = require('serve-favicon');

const app = express();

// Middlewares
app.use(bodyParser.json());
app.use(favicon(path.join(__dirname, 'public', 'favicon.ico')));
app.use(express.static(path.join(__dirname, 'public')));

// 🔹 CORS (hacer rutas públicas)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

// ====================================================
// 🔹 Productos
// ====================================================
app.get('/admin/productos', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM productos ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener productos' });
  }
});

app.post('/admin/productos', async (req, res) => {
  try {
    const { nombre, precio, imagen, descripcion } = req.body;
    const precioDecimal = parseFloat(precio);
    await db.query('INSERT INTO productos (nombre, precio, imagen, descripcion) VALUES (?, ?, ?, ?)', [nombre, precioDecimal, imagen, descripcion]);
    res.json({ status: 'ok' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al agregar producto' });
  }
});

app.put('/admin/productos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { nombre, precio, imagen, descripcion } = req.body;
    const precioDecimal = parseFloat(precio);
    await db.query('UPDATE productos SET nombre=?, precio=?, imagen=?, descripcion=? WHERE id=?', [nombre, precioDecimal, imagen, descripcion, id]);
    res.json({ status: 'ok' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar producto' });
  }
});

app.delete('/admin/productos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.query('DELETE FROM productos WHERE id=?', [id]);
    res.json({ status: 'ok' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar producto' });
  }
});

// ====================================================
// 🔹 Configuración DataFast
// ====================================================
const BASE_URL = 'https://eu-test.oppwa.com';
const CRED_FILE = path.join(__dirname, 'credenciales.json');
let credenciales = { mid:'', tid:'', entityId:'', accessToken:'' };

async function cargarCredencialesDesdeArchivo() {
  try {
    const data = await fs.readFile(CRED_FILE, 'utf8');
    credenciales = { ...credenciales, ...JSON.parse(data) };
    console.log('✅ Credenciales cargadas desde archivo.');
  } catch {
    console.log('⚠️ No hay archivo de credenciales, usarás memoria.');
  }
}
cargarCredencialesDesdeArchivo();

app.post('/admin/credenciales', async (req, res) => {
  const { mid, tid, entity_id, access_token } = req.body;
  if (!mid || !tid || !entity_id || !access_token) return res.status(400).json({ error: 'Faltan campos' });

  credenciales = { mid, tid, entityId: entity_id, accessToken: access_token };
  try { await fs.writeFile(CRED_FILE, JSON.stringify(credenciales, null, 2), 'utf8'); } 
  catch (err) { console.error('Error guardando credenciales:', err); }

  res.json({ status:'ok', message:'Credenciales actualizadas' });
});

app.get('/admin/credenciales', (req, res) => {
  res.json({
    mid: credenciales.mid || '',
    tid: credenciales.tid || '',
    entity_id: credenciales.entityId || '',
    access_token: credenciales.accessToken || ''
  });
});

// ====================================================
// 🔹 Crear checkout
// ====================================================
app.post('/create_checkout', async (req,res)=>{
  const {amount, currency, brand} = req.body;
  if(!credenciales.entityId || !credenciales.accessToken) return res.status(400).json({error:'Configura las credenciales'});

  try {
    const params = new URLSearchParams();
    params.append('entityId', credenciales.entityId);
    params.append('amount', amount);
    params.append('currency', currency);
    params.append('paymentType', 'DB');
    if(brand) params.append('paymentBrand', brand);

    params.append('customer.givenName','Juan');
    params.append('customer.surname','Pérez');
    params.append('customer.ip', req.ip || '190.100.10.1');
    params.append('merchantTransactionId','TXN'+Date.now());
    params.append('customer.email','juan.perez@example.com');

    params.append('customParameters[SHOPPER_VAL_BASE0]', amount);
    params.append('customParameters[SHOPPER_VAL_BASEIMP]','0.00');
    params.append('customParameters[SHOPPER_VAL_IVA]','0.00');
    params.append('customParameters[SHOPPER_ECI]','0103910');
    params.append('customParameters[SHOPPER_PSERV]','17913101');
    params.append('customParameters[SHOPPER_MID]', credenciales.mid);
    params.append('customParameters[SHOPPER_TID]', credenciales.tid);
    params.append('testMode','EXTERNAL');

    const token = credenciales.accessToken.startsWith('Bearer ') ? credenciales.accessToken : `Bearer ${credenciales.accessToken}`;
    const response = await axios.post(`${BASE_URL}/v1/checkouts`, params.toString(), { headers:{'Authorization':token,'Content-Type':'application/x-www-form-urlencoded'} });
    res.json({checkoutId: response.data.id});
  } catch(err) {
    console.error(err.response?.data||err.message);
    res.status(500).json({error:'Error al crear checkout'});
  }
});

// ====================================================
// 🔹 Verificar resultado del pago
// ====================================================
app.get('/payment_result', async (req,res)=>{
  const resourcePath = req.query.resourcePath;
  if(!resourcePath) return res.status(400).send('❌ Falta resourcePath');
  if(!credenciales.entityId || !credenciales.accessToken) return res.status(400).send('❌ Credenciales no configuradas');

  try {
    const url = `${BASE_URL}${resourcePath}?entityId=${credenciales.entityId}`;
    const token = credenciales.accessToken.startsWith('Bearer ') ? credenciales.accessToken : `Bearer ${credenciales.accessToken}`;
    const response = await axios.get(url,{ headers:{ Authorization: token } });
    const result = response.data;
    const successCodes = ["000.000.000","000.100.110","000.100.111","000.100.112"];
    const approved = successCodes.includes(result.result?.code);

    res.send(`
      <!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Resultado del Pago</title>
      <script src="https://cdn.tailwindcss.com"></script></head>
      <body class="bg-gray-100 flex items-center justify-center min-h-screen">
        <div class="bg-white rounded-2xl shadow-xl p-8 max-w-md text-center">
          ${approved ? `<div class="flex justify-center mb-4"><span class="text-6xl">✅</span></div>
          <h1 class="text-3xl font-bold text-green-600 mb-2">Pago Exitoso</h1>
          <p class="text-gray-700 mb-6">Tu transacción fue aprobada.</p>` :
          `<div class="flex justify-center mb-4"><span class="text-6xl">❌</span></div>
          <h1 class="text-3xl font-bold text-red-600 mb-2">Pago Rechazado</h1>
          <p class="text-gray-700 mb-6">Lo sentimos, tu pago no fue procesado.</p>`}
          <div class="text-left bg-gray-50 p-4 rounded-xl border">
            <p><span class="font-semibold">Código:</span> ${result.result?.code||'-'}</p>
            <p><span class="font-semibold">Mensaje:</span> ${result.result?.description||'-'}</p>
            <p><span class="font-semibold">Monto:</span> ${result.amount||'-'}</p>
            <p><span class="font-semibold">Moneda:</span> ${result.currency||'-'}</p>
            <p><span class="font-semibold">ID Transacción:</span> ${result.id||'-'}</p>
          </div>
          <a href="/" class="mt-6 inline-block bg-blue-500 text-white px-6 py-3 rounded-xl hover:bg-blue-600 transition">Volver al inicio</a>
        </div>
      </body></html>
    `);
  } catch(err){
    console.error(err.response?.data||err.message);
    res.status(500).send('❌ Error al verificar pago');
  }
});

// ====================================================
// 🔹 Iniciar servidor
// ====================================================
app.listen(3000,()=>console.log('🚀 Servidor corriendo en http://localhost:3000'));
