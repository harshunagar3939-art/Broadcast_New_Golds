const router = require('express').Router();
const {
  getWhatsAppStatus,
  connectWhatsApp,
  disconnectWhatsApp,
} = require('../services/whatsapp');

router.get('/status', (req, res) => {
  res.json(getWhatsAppStatus());
});

router.post('/connect', async (req, res) => {
  try {
    const status = await connectWhatsApp();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to initiate WhatsApp connection' });
  }
});

router.post('/disconnect', async (req, res) => {
  try {
    const status = await disconnectWhatsApp();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to disconnect WhatsApp' });
  }
});

module.exports = router;
