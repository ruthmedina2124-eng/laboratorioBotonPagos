// create_user.js
const bcrypt = require('bcryptjs');
const db = require('./database');

async function crearUsuario(username, password) {
  try {
    const hash = await bcrypt.hash(password, 10);
    await db.query('INSERT INTO usuarios (username, password) VALUES (?, ?)', [username, hash]);
    console.log('✅ Usuario creado:', username);
    process.exit(0);
  } catch (err) {
    console.error('❌ Error creando usuario:', err.message || err);
    process.exit(1);
  }
}

const username = process.argv[2];
const password = process.argv[3] || 'admin123';

if (!username) {
  console.log('Uso: node create_user.js <username> [password]');
  process.exit(1);
}

crearUsuario(username, password);
