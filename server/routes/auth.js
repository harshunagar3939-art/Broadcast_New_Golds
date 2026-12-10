const router = require('express').Router();
const jwt = require('jsonwebtoken');

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const validUsers = [process.env.ADMIN_USER, 'admin', 'harsh', 'harsh@123'].filter(Boolean);
  if (validUsers.includes(username) && password === process.env.ADMIN_PASS) {
    const token = jwt.sign({ role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token });
  }
  res.status(401).json({ error: 'Invalid username or password' });
});

function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    jwt.verify(h.replace('Bearer ', ''), process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

module.exports = { router, requireAuth };
