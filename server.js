// server.js
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const session = require('express-session');
const DB = require('./db');

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const app = express();

// static
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// body parsers
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// sessions
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24*60*60*1000 }
}));

// simple dev logger
app.use((req, res, next) => {
  if (process.env.NODE_ENV !== 'production') {
    console.log(`[REQ] ${req.method} ${req.path} sessionUser=${req.session && req.session.userId}`);
    if (['POST','PUT'].includes(req.method) && req.path.startsWith('/api/')) {
      try { console.log('  body preview:', JSON.stringify(req.body).slice(0,800)); } catch(e) {}
    }
  }
  next();
});

function requireLogin(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.status(401).json({ error: 'Authentication required' });
}

// ensure uploads dir
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

// multer setup
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadsDir),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext).replace(/\s+/g, '-').replace(/[^\w\-]/g, '');
    cb(null, `${Date.now()}-${base}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    // allow images + videos
    if (/^(image|video)\//.test(file.mimetype)) return cb(null, true);
    return cb(new Error('Only image/video types are allowed'));
  }
});

// AUTH (simple username/password via DB)
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'username & password required' });
    const user = await DB.findUserByUsername(username);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    const ok = await DB.verifyPassword(user, password);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
    req.session.userId = user.id;
    return res.json({ ok: true, user: { id: user.id, username: user.username } });
  } catch (e) {
    console.error('Login error', e);
    return res.status(500).json({ error: 'Login failed' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Upload endpoint (requires login)
app.post('/api/upload', requireLogin, upload.array('files'), (req, res) => {
  try {
    if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'No files uploaded' });
    const urls = req.files.map(f => `/uploads/${f.filename}`);
    console.log('[UPLOAD] user', req.session.userId, 'uploaded', urls);
    return res.json({ ok: true, urls });
  } catch (e) {
    console.error('Upload error', e && e.stack ? e.stack : e);
    return res.status(500).json({ error: 'Upload failed', detail: String(e && e.message ? e.message : e) });
  }
});

// Create actualite (require login)
app.post('/api/actualites', requireLogin, async (req, res) => {
  try {
    const {
      title,
      summary,
      date,
      type,
      content,
      mainImage,
      medias
    } = req.body || {};

    if (!title || !title.trim()) return res.status(400).json({ error: 'Title required' });

    let mediaArray = [];
    if (Array.isArray(medias)) mediaArray = medias;
    else if (typeof medias === 'string' && medias.trim()) {
      try { mediaArray = JSON.parse(medias); } catch { mediaArray = medias.split(/[\n,]+/).map(s => s.trim()).filter(Boolean); }
    }

    const actu = {
      id: DB.generateId(),
      title: title.trim(),
      summary: summary || "",
      date: date || new Date().toISOString().slice(0,10),
      type: type || "actualite",
      slug: (title || "")
        .toLowerCase()
        .replace(/[^\w]+/g, "-")
        .replace(/(^-|-$)/g, ""),
      content: content || "",
      mainImage: mainImage || "",
      medias: mediaArray,
      createdAt: new Date().toISOString()
    };

    console.log('[ACTU CREATE] user=', req.session.userId, 'saving', { title: actu.title, id: actu.id });

    await DB.saveActualiteAndLimit(actu, 1000); // store without artificial limit here; UI/listing will limit
    return res.status(201).json({ ok: true, actualite: actu });
  } catch (e) {
    console.error('Create actualite error', e && e.stack ? e.stack : e);
    return res.status(500).json({ error: 'Creation failed', detail: String(e && e.message ? e.message : e) });
  }
});

// Get actualites (public)
app.get('/api/actualites', async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 6;
    const rows = await DB.getActualites(limit);
    return res.json({ ok: true, actualites: rows });
  } catch (e) {
    console.error('Get actualites error', e);
    return res.status(500).json({ error: 'Failed to fetch actualites' });
  }
});

// Update actualite by id (PUT)
app.put('/api/actualites/:id', requireLogin, async (req, res) => {
  try {
    const id = req.params.id;
    const payload = req.body || {};
    if (!id) return res.status(400).json({ error: 'ID required' });
    const updated = await DB.updateActualite(id, payload);
    if (!updated) return res.status(404).json({ error: 'Actualite not found' });
    console.log('[ACTU UPDATE] user=', req.session.userId, 'updated', id);
    return res.json({ ok: true, actualite: updated });
  } catch (e) {
    console.error('Update actualite error', e);
    return res.status(500).json({ error: 'Update failed', detail: String(e && e.message ? e.message : e) });
  }
});

// Delete actualite by id (DELETE)
app.delete('/api/actualites/:id', requireLogin, async (req, res) => {
  try {
    const id = req.params.id;
    if (!id) return res.status(400).json({ error: 'ID required' });
    const ok = await DB.deleteActualite(id);
    if (!ok) return res.status(404).json({ error: 'Actualite not found' });
    console.log('[ACTU DELETE] user=', req.session.userId, 'deleted', id);
    return res.json({ ok: true });
  } catch (e) {
    console.error('Delete actualite error', e);
    return res.status(500).json({ error: 'Delete failed', detail: String(e && e.message ? e.message : e) });
  }
});

// helper route: check session
app.get('/api/me', (req, res) => {
  if (req.session && req.session.userId) return res.json({ ok: true, userId: req.session.userId });
  return res.status(401).json({ error: 'Not authenticated' });
});

// static pages (optional)
app.get('/login.html', (req,res)=>res.sendFile(path.join(__dirname,'public','login.html')));
app.get('/admin.html', (req,res)=>res.sendFile(path.join(__dirname,'public','admin.html')));
app.get('/', (req,res)=>res.sendFile(path.join(__dirname,'public','login.html')));

// Start server
(async () => {
  try {
    await DB.init();
    const server = app.listen(PORT, () => console.log(`Server running on ${PORT}`));
    server.on('error', err => {
      if (err && err.code === 'EADDRINUSE') {
        console.log(`Port ${PORT} in use, trying ${PORT+1}`);
        app.listen(PORT+1, () => console.log(`Server running on ${PORT+1}`));
      } else console.error('Server error', err);
    });
  } catch (e) {
    console.error('Fatal start error', e);
    process.exit(1);
  }
})();
// POST /api/forgot-password
app.post('/api/forgot-password', async (req, res) => {
  try {
    const { username } = req.body || {};
    if (!username) return res.status(400).json({ error: 'username required' });
    const rv = await DB.setResetTokenForUser(username);
    if (!rv) return res.status(404).json({ error: 'User not found' });

    // DEV: return token in response so you can test without email.
    // PRODUCTION: send token by email and DO NOT return token in response.
    console.log('[FORGOT PW] token generated for userId=', rv.userId, 'token=', rv.token);
    return res.json({ ok: true, token: rv.token, expires: rv.expires });
  } catch (e) {
    console.error('forgot-password error', e);
    return res.status(500).json({ error: 'Failed to generate reset token' });
  }
});

// POST /api/reset-password
app.post('/api/reset-password', async (req, res) => {
  try {
    const { token, password } = req.body || {};
    if (!token || !password) return res.status(400).json({ error: 'token and new password required' });
    const rv = await DB.resetPasswordWithToken(token, password);
    if (!rv) return res.status(400).json({ error: 'Invalid or expired token' });
    console.log('[RESET PW] password reset for user=', rv.username);
    return res.json({ ok: true, user: rv });
  } catch (e) {
    console.error('reset-password error', e);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
});
