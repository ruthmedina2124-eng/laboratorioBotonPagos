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

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
  
});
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
app.get('/payment_result', async (req, res) => {
  const resourcePath = req.query.resourcePath;
  if (!resourcePath) return res.status(400).send('❌ Falta resourcePath');
  if (!credenciales.entityId || !credenciales.accessToken) return res.status(400).send('❌ Credenciales no configuradas');

  try {
    const url = `${BASE_URL}${resourcePath}?entityId=${credenciales.entityId}`;
    const token = credenciales.accessToken.startsWith('Bearer ')
      ? credenciales.accessToken
      : `Bearer ${credenciales.accessToken}`;

    const response = await axios.get(url, {
      headers: { Authorization: token }
    });

    const result = response.data;

    const successCodes = [
      "000.000.000",
      "000.100.110",
      "000.100.111",
      "000.100.112"
    ];

    const approved = successCodes.includes(result.result?.code);

    // Guardar orden en BD
    try {
      await db.query(
        `INSERT INTO ordenes 
        (transaction_id, estado, total, moneda, codigo_respuesta, mensaje_respuesta)
        VALUES (?, ?, ?, ?, ?, ?)`,
        [
          result.id || null,
          approved ? 'aprobado' : 'rechazado',
          result.amount || 0,
          result.currency || 'USD',
          result.result?.code || '',
          result.result?.description || ''
        ]
      );
    } catch (dbErr) {
      console.error('Error guardando orden:', dbErr);
    }

    res.send(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>Resultado del Pago</title>
        <script src="https://cdn.tailwindcss.com"></script>
      </head>
      <body class="bg-slate-100 min-h-screen flex items-center justify-center p-6">
        <div class="bg-white rounded-3xl shadow-xl p-8 max-w-lg w-full text-center">
          ${
            approved
              ? `
              <div class="text-6xl mb-4">✅</div>
              <h1 class="text-3xl font-bold text-green-600 mb-2">Pago exitoso</h1>
              <p class="text-slate-600 mb-6">Tu compra fue procesada correctamente.</p>
              `
              : `
              <div class="text-6xl mb-4">❌</div>
              <h1 class="text-3xl font-bold text-red-600 mb-2">Pago rechazado</h1>
              <p class="text-slate-600 mb-6">No se pudo procesar tu pago.</p>
              `
          }

          <div class="bg-slate-50 rounded-2xl p-4 text-left border border-slate-200 space-y-2">
            <p><strong>Código:</strong> ${result.result?.code || '-'}</p>
            <p><strong>Mensaje:</strong> ${result.result?.description || '-'}</p>
            <p><strong>Monto:</strong> ${result.amount || '-'}</p>
            <p><strong>Moneda:</strong> ${result.currency || '-'}</p>
            <p><strong>ID Transacción:</strong> ${result.id || '-'}</p>
          </div>

          ${
            approved
              ? `
              <script>
                localStorage.removeItem('carritoCheckout');
              </script>
              <a href="/" class="mt-6 inline-block bg-green-600 text-white px-6 py-3 rounded-2xl hover:bg-green-700 transition">
                Volver a la tienda
              </a>
              `
              : `
              <a href="/checkout.html" class="mt-6 inline-block bg-red-600 text-white px-6 py-3 rounded-2xl hover:bg-red-700 transition">
                Reintentar pago
              </a>
              `
          }
        </div>
      </body>
      </html>
    `);
  } catch (err) {
    console.error(err.response?.data || err.message);
    res.status(500).send('❌ Error al verificar pago');
  }
});
// ====================================================
// 🔹 SERVER TO SERVER
// ====================================================

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

app.post('/s2s/payment', async (req, res) => {
  if (!credenciales.entityId || !credenciales.accessToken) {
    return res.status(400).json({ error: 'Configura credenciales primero' });
  }

  try {
    const {
      amount,
      currency,
      paymentBrand,
      card,
      customer,
      merchantTransactionId,
      billing,
      shipping,
      taxes,
      credito
    } = req.body;

    const params = new URLSearchParams();

    params.append('entityId', credenciales.entityId);
    params.append('amount', amount);
    params.append('currency', currency || 'USD');
    params.append('paymentType', 'DB');

    params.append('customParameters[SHOPPER_MID]', credenciales.mid);
    params.append('customParameters[SHOPPER_TID]', credenciales.tid);
    params.append('customParameters[SHOPPER_PSERV]', '17913199');
    params.append('customParameters[SHOPPER_VERSIONDF]', '2');
    params.append('risk.parameters[USER_DATA2]', 'MERCHANTS2S');

    params.append('shopperResultUrl', 'http://localhost:3000/s2s/result-callback');
    params.append('merchantTransactionId', merchantTransactionId);

    params.append('customer.identificationDocType', 'IDCARD');
    params.append('customer.identificationDocId', customer.identificationDocId);
    params.append('customer.givenName', customer.givenName);
    params.append('customer.middleName', customer.middleName || '');
    params.append('customer.surname', customer.surname);
    params.append('customer.email', customer.email);
    params.append('customer.phone', customer.phone);
    params.append('customer.ip', getClientIp(req));
    params.append('customer.merchantCustomerId', customer.merchantCustomerId);

    params.append('shipping.country', shipping.country || 'EC');
    params.append('shipping.city', shipping.city);
    params.append('shipping.street1', shipping.street1);

    params.append('billing.country', billing.country || 'EC');
    params.append('billing.city', billing.city);
    params.append('billing.street1', billing.street1);

    params.append('customParameters[SHOPPER_VAL_BASE0]', taxes.base0 || '0.00');
    params.append('customParameters[SHOPPER_VAL_BASEIMP]', taxes.baseImp || '0.00');
    params.append('customParameters[SHOPPER_VAL_IVA]', taxes.iva || '0.00');

    params.append('customParameters[SHOPPER_TIPOCREDITO]', credito.tipo || '00');
    params.append('customParameters[SHOPPER_installments]', credito.installments || '0');

    params.append('paymentBrand', paymentBrand);
    params.append('card.holder', card.holder);
    params.append('card.number', card.number);
    params.append('card.expiryYear', card.expiryYear);
    params.append('card.expiryMonth', card.expiryMonth);
    params.append('card.cvv', card.cvv);

    params.append('testMode', 'EXTERNAL');

    const token = credenciales.accessToken.startsWith('Bearer ')
      ? credenciales.accessToken
      : `Bearer ${credenciales.accessToken}`;

    const response = await axios.post(
      'https://test.oppwa.com/v1/payments',
      params.toString(),
      {
        headers: {
          Authorization: token,
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      }
    );

    const data = response.data;
console.log('===== S2S PAYMENT RESPONSE =====');
console.log(JSON.stringify(data, null, 2));
console.log('===== S2S REDIRECT =====');
console.log(JSON.stringify(data.redirect, null, 2));
    if (data.result?.code === '000.200.000' && data.redirect) {
      return res.json({
        flow: 'redirect',
        paymentId: data.id,
        redirect: data.redirect,
        raw: data
      });
    }

    return res.json({
      flow: 'sync',
      paymentId: data.id,
      raw: data
    });

  } catch (err) {
    console.error('S2S payment error:', err.response?.data || err.message);
    return res.status(500).json({
      error: err.response?.data?.result?.description || 'Error en S2S payment',
      detail: err.response?.data || err.message
    });
  }
});

app.post('/s2s/otp', async (req, res) => {
  try {
    const { redirect, otp } = req.body;

    if (!redirect?.url || !redirect?.method || !Array.isArray(redirect?.parameters)) {
      return res.status(400).json({ error: 'Redirect inválido' });
    }

    const payload = new URLSearchParams();

    redirect.parameters.forEach(p => {
      payload.append(p.name, p.value);
    });

    // OTP custom según guía
    payload.append('DFOTP_OTP', otp);

    const response = await axios.post(
      redirect.url,
      payload.toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        validateStatus: () => true
      }
    );

    // La guía indica que 200 significa proceso finalizado y luego se consulta estado.
    if (response.status === 200 || response.status === 401 || response.status === 403 || response.status === 426) {
      return res.json({ ok: true, status: response.status, body: response.data });
    }

    return res.status(400).json({ error: 'OTP no validado', status: response.status, body: response.data });

  } catch (err) {
    console.error('S2S OTP error:', err.response?.data || err.message);
    return res.status(500).json({ error: 'Error validando OTP' });
  }
});

app.get('/s2s/status', async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(400).json({ error: 'Falta id' });

    const token = credenciales.accessToken.startsWith('Bearer ')
      ? credenciales.accessToken
      : `Bearer ${credenciales.accessToken}`;

    const response = await axios.get(
      `https://test.oppwa.com/v1/query/${id}?entityId=${credenciales.entityId}`,
      {
        headers: { Authorization: token }
      }
    );

    return res.json(response.data);
  } catch (err) {
    console.error('S2S status error:', err.response?.data || err.message);
    return res.status(500).json({
      error: 'Error consultando status',
      detail: err.response?.data || err.message
    });
  }
});

// shopperResultUrl: recibe callback del flujo asíncrono
app.get('/s2s/result-callback', (req, res) => {
  const id = req.query.id || req.query.paymentId || '';
  if (id) {
    return res.redirect(`/s2s/result.html?id=${encodeURIComponent(id)}`);
  }
  return res.send('Proceso S2S finalizado. Puede cerrar esta ventana.');
});

// ====================================================
// 🔹 Iniciar servidor
// ====================================================
app.listen(3000,()=>console.log('🚀 Servidor corriendo en http://localhost:3000'));
