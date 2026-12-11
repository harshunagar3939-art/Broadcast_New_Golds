const router = require('express').Router();
const jwt = require('jsonwebtoken');

const getAdminPass = () => process.env.ADMIN_PASS || 'harsh@123';
const getJwtSecret = () => process.env.JWT_SECRET || 'goldsgym_jwt_secret_harsh_2026_super_secure';

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const validUsers = [process.env.ADMIN_USER, 'admin', 'harsh', 'harsh@123'].filter(Boolean);
  if (validUsers.includes(username) && password === getAdminPass()) {
    const token = jwt.sign({ role: 'admin' }, getJwtSecret(), { expiresIn: '7d' });
    return res.json({ token });
  }
  res.status(401).json({ error: 'Invalid username or password' });
});

function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    jwt.verify(h.replace('Bearer ', ''), getJwtSecret());
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

module.exports = { router, requireAuth };
