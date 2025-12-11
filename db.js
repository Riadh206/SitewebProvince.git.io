// db.js (avec bcryptjs + reset token)
const fs = require('fs').promises;
const path = require('path');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const DATA_FILE = path.join(__dirname, 'data.json');
const TMP_FILE = path.join(__dirname, 'data.json.tmp');

async function fileExists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

async function readData() {
  try {
    if (!await fileExists(DATA_FILE)) return { actualites: [], users: [] };
    const txt = await fs.readFile(DATA_FILE, 'utf8');
    return txt ? JSON.parse(txt) : { actualites: [], users: [] };
  } catch (e) {
    console.error('readData error', e);
    throw e;
  }
}

async function writeData(data) {
  try {
    const txt = JSON.stringify(data, null, 2);
    await fs.writeFile(TMP_FILE, txt, 'utf8');
    await fs.rename(TMP_FILE, DATA_FILE);
    return true;
  } catch (e) {
    console.error('writeData error', e);
    throw e;
  }
}

function generateId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;
}

async function hashPassword(password) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

async function init() {
  try {
    const exists = await fileExists(DATA_FILE);
    if (!exists) {
      const base = { actualites: [], users: [] };
      const pwd = 'admin';
      const hashed = await hashPassword(pwd);
      base.users.push({ id: generateId(), username: 'admin', password: hashed });
      await writeData(base);
      console.log('DB init: data.json created with default user admin (password: admin)');
      return;
    }
    // If file exists, ensure shape & at least one user
    const data = await readData();
    if (!data || typeof data !== 'object') {
      const base = { actualites: [], users: [{ id: generateId(), username: 'admin', password: await hashPassword('admin') }] };
      await writeData(base);
      console.log('DB init: corrupted data recreated with admin/admin');
      return;
    }
    if (!Array.isArray(data.users)) data.users = [];
    if (data.users.length === 0) {
      data.users.push({ id: generateId(), username: 'admin', password: await hashPassword('admin') });
      await writeData(data);
      console.log('DB init: added default admin/admin because users array was empty');
      return;
    }
    // If some users have plaintext passwords (older format), hash them in-place
    let updated = false;
    for (let u of data.users) {
      if (u.password && !u.password.startsWith('$2')) {
        // hash plaintext legacy password
        u.password = await hashPassword(u.password);
        updated = true;
      }
    }
    if (updated) {
      await writeData(data);
      console.log('DB init: hashed legacy plaintext passwords');
    }
    console.log('DB init: OK');
  } catch (e) {
    console.error('DB init error', e);
    throw e;
  }
}

/* Actualites helpers */
async function getActualites(limit = 6) {
  const data = await readData();
  const list = Array.isArray(data.actualites) ? data.actualites.slice().reverse() : [];
  if (limit && Number(limit) > 0) return list.slice(0, Number(limit));
  return list;
}

async function saveActualiteAndLimit(actu, limit = 6) {
  const data = await readData();
  if (!Array.isArray(data.actualites)) data.actualites = [];
  data.actualites.push(actu);
  if (limit && Number(limit) > 0) {
    const start = Math.max(0, data.actualites.length - Number(limit));
    data.actualites = data.actualites.slice(start);
  }
  await writeData(data);
  return true;
}

async function updateActualite(id, payload) {
  const data = await readData();
  if (!Array.isArray(data.actualites)) data.actualites = [];
  const idx = data.actualites.findIndex(a => String(a.id) === String(id));
  if (idx === -1) return null;
  const updated = Object.assign({}, data.actualites[idx], payload, { updatedAt: new Date().toISOString() });
  data.actualites[idx] = updated;
  await writeData(data);
  return updated;
}

async function deleteActualite(id) {
  const data = await readData();
  if (!Array.isArray(data.actualites)) data.actualites = [];
  const idx = data.actualites.findIndex(a => String(a.id) === String(id));
  if (idx === -1) return false;
  data.actualites.splice(idx, 1);
  await writeData(data);
  return true;
}

/* Users and auth helpers */
async function findUserByUsername(username) {
  const data = await readData();
  if (!Array.isArray(data.users)) data.users = [];
  return data.users.find(u => String(u.username).toLowerCase() === String(username).toLowerCase());
}

async function findUserByResetToken(token) {
  const data = await readData();
  if (!Array.isArray(data.users)) data.users = [];
  return data.users.find(u => u.resetToken === token && u.resetExpires && Date.now() < u.resetExpires);
}

async function verifyPassword(user, password) {
  if (!user) return false;
  if (!user.password) return false;
  // supports bcrypt hashed passwords
  if (user.password.startsWith('$2')) {
    return bcrypt.compare(password, user.password);
  }
  // fallback to plain compare (shouldn't happen after init)
  return user.password === password;
}

async function setResetTokenForUser(username) {
  const data = await readData();
  if (!Array.isArray(data.users)) data.users = [];
  const user = data.users.find(u => String(u.username).toLowerCase() === String(username).toLowerCase());
  if (!user) return null;
  const token = crypto.randomBytes(20).toString('hex');
  const expires = Date.now() + (60 * 60 * 1000); // 1 hour
  user.resetToken = token;
  user.resetExpires = expires;
  await writeData(data);
  return { token, expires, userId: user.id };
}

async function resetPasswordWithToken(token, newPassword) {
  const data = await readData();
  if (!Array.isArray(data.users)) data.users = [];
  const idx = data.users.findIndex(u => u.resetToken === token && u.resetExpires && Date.now() < u.resetExpires);
  if (idx === -1) return null;
  const hashed = await hashPassword(newPassword);
  data.users[idx].password = hashed;
  delete data.users[idx].resetToken;
  delete data.users[idx].resetExpires;
  await writeData(data);
  return { id: data.users[idx].id, username: data.users[idx].username };
}

/* utility to get first user (used for dev auto-login) */
async function getFirstUser() {
  const data = await readData();
  if (!Array.isArray(data.users)) return null;
  return data.users.length ? data.users[0] : null;
}

module.exports = {
  init,
  getActualites,
  saveActualiteAndLimit,
  updateActualite,
  deleteActualite,
  findUserByUsername,
  verifyPassword,
  generateId,
  setResetTokenForUser,
  resetPasswordWithToken,
  getFirstUser
};
