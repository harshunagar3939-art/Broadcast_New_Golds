const path = require('path');
const fs = require('fs');
const os = require('os');

// Ensure .env is always loaded from server directory regardless of current working directory
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { router: authRouter, requireAuth } = require('./routes/auth');
const { autoInitWhatsApp } = require('./services/whatsapp');

const app = express();

const allowedOrigins = (process.env.CORS_ORIGIN || process.env.CLIENT_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
        /\.vercel\.app$/.test(origin) ||
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json({ limit: '1mb' }));

// Reuse MongoDB connection across serverless invocations
let dbConnectPromise = null;
async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  const isProd = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
  if (isProd && !process.env.MONGO_URI) {
    throw new Error('MONGO_URI environment variable is not set for production (MongoDB Atlas URI required)');
  }
  if (!dbConnectPromise) {
    const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/goldsgym';
    dbConnectPromise = mongoose
      .connect(mongoUri, { serverSelectionTimeoutMS: 5000 })
      .catch((err) => {
        dbConnectPromise = null;
        throw err;
      });
  }
  await dbConnectPromise;
  return mongoose.connection;
}

const ensureDb = async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    res.status(500).json({ error: err.message || 'Database connection failed' });
  }
};

app.get('/api/health', async (req, res) => {
  try {
    await connectDB();
    res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/whatsapp', requireAuth, require('./routes/whatsapp'));
app.use('/api/contacts', requireAuth, ensureDb, require('./routes/contacts'));
app.use('/api/campaigns', requireAuth, ensureDb, require('./routes/campaigns'));
app.use('/api/config', requireAuth, (req, res) =>
  res.json({ max: Number(process.env.MAX_RECIPIENTS) || 1000, channel: process.env.DEFAULT_CHANNEL || 'mock' })
);

// Serve uploaded media (use /tmp on read-only serverless environments like Vercel)
const uploadsDir = process.env.VERCEL
  ? path.join(os.tmpdir(), 'goldsgym-uploads')
  : path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use(['/uploads', '/api/uploads'], express.static(uploadsDir));

// Serve React production build
const dist = path.join(__dirname, '../client/dist');
app.use(express.static(dist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    return next();
  }
  const indexPath = path.join(dist, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath, (err) => err && next());
  }
  return res.status(200).send(`
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>Gold's Gym - Server Running</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f1115; color: #e5e7eb; padding: 3rem 1rem; text-align: center; }
          .card { max-width: 520px; margin: 0 auto; background: #1a1d24; border: 1px solid #2e3340; border-radius: 12px; padding: 2rem; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
          h1 { color: #f59e0b; margin-top: 0; font-size: 1.6rem; letter-spacing: 1px; }
          p { color: #9ca3af; line-height: 1.6; }
          code { background: #262b36; padding: 0.2rem 0.5rem; border-radius: 4px; color: #fbbf24; font-family: Consolas, monospace; }
          .tips { margin-top: 1.5rem; text-align: left; background: #13161c; border-radius: 8px; padding: 1rem 1.25rem; font-size: 0.9rem; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>GOLD'S GYM BACKEND IS RUNNING</h1>
          <p>The backend server is active and connected to MongoDB on port <code>${process.env.PORT || 5000}</code>.</p>
          <div class="tips">
            <p><b>Frontend not built yet?</b></p>
            <p>• <b>Development mode:</b> Run <code>npm run dev</code> (or <code>npm run dev:client</code>) and open the Vite URL.</p>
            <p>• <b>Production mode:</b> Run <code>npm run build</code>, then refresh this page.</p>
          </div>
        </div>
      </body>
    </html>
  `);
});

app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err.message);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

if (require.main === module) {
  connectDB()
    .then(() => {
      const port = Number(process.env.PORT) || 5000;
      const server = app.listen(port, () => {
        console.log(`Server running at: http://localhost:${port}`);
        autoInitWhatsApp();
      });

      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          console.error(`\n[ERROR] Port ${port} is already in use by another application or server instance.`);
          console.error(`Please close any existing process using port ${port} or update PORT in server/.env\n`);
        } else {
          console.error('Server error:', err.message);
        }
        process.exit(1);
      });

      const shutdown = () => {
        server.close(() => {
          mongoose.connection.close(false).then(() => process.exit(0)).catch(() => process.exit(0));
        });
      };
      process.on('SIGTERM', shutdown);
      process.on('SIGINT', shutdown);
    })
    .catch((e) => {
      console.error('Failed to connect to MongoDB:', e.message);
      console.error('Ensure MongoDB is installed and running locally, or configure a valid MONGO_URI in server/.env');
      process.exit(1);
    });
}

module.exports = { app, connectDB };
