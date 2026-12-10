const { app, connectDB } = require('../server/server');

module.exports = async (req, res) => {
  try {
    await connectDB();
    return app(req, res);
  } catch (err) {
    console.error('Serverless API error:', err.message);
    return res.status(500).json({ error: err.message || 'Server initialization failed' });
  }
};
