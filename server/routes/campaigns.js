const path = require('path');
const fs = require('fs');
const os = require('os');
const router = require('express').Router();
const multer = require('multer');
const Campaign = require('../models/Campaign');
const Contact = require('../models/Contact');
const { runCampaign, runCampaignForPhones, resumeCampaign } = require('../services/sender');

const uploadsDir = process.env.VERCEL
  ? path.join(os.tmpdir(), 'goldsgym-uploads')
  : path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    const safeBase = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    cb(null, `${Date.now()}-${safeBase}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max for images and videos
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only image and video files are supported.'));
    }
  },
});

const handleUpload = (req, res, next) => {
  const ct = req.headers['content-type'] || '';
  if (ct.includes('multipart/form-data')) {
    upload.single('media')(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'File is too large. Maximum allowed size is 50MB.' });
        }
        return res.status(400).json({ error: err.message });
      } else if (err) {
        return res.status(400).json({ error: err.message });
      }
      next();
    });
  } else {
    next();
  }
};

router.get('/', async (req, res) => {
  try {
    const items = await Campaign.find().select('-logs').sort({ createdAt: -1 }).limit(50);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load campaigns' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const c = await Campaign.findById(req.params.id);
    if (!c) return res.status(404).json({ error: 'Campaign not found' });
    res.json(c);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load campaign' });
  }
});

// Broadcast single message or media (image/video) to all active contacts
router.post('/', handleUpload, async (req, res) => {
  try {
    const { title, message, channel } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Campaign title is required' });
    }
    if (!message?.trim() && !req.file) {
      return res.status(400).json({ error: 'Please enter a message or attach an image/video' });
    }

    const selectedChannel = channel || process.env.DEFAULT_CHANNEL || 'mock';
    if (selectedChannel === 'sms' && req.file) {
      return res.status(400).json({ error: 'SMS channel does not support media attachments. Please select WhatsApp channel to send images or videos.' });
    }

    const max = Number(process.env.MAX_RECIPIENTS) || 1000;
    const count = await Contact.countDocuments({ active: true });
    if (count === 0) return res.status(400).json({ error: 'Please add contacts first' });
    if (count > max) {
      return res.status(400).json({ error: `Maximum ${max} recipients allowed per broadcast. Currently ${count} are active.` });
    }

    let mediaType = null;
    let mediaUrl = null;
    let mediaPath = null;
    let mediaFilename = null;
    let mediaMimeType = null;

    if (req.file) {
      if (req.file.mimetype.startsWith('image/')) mediaType = 'image';
      else if (req.file.mimetype.startsWith('video/')) mediaType = 'video';
      mediaUrl = `/uploads/${req.file.filename}`;
      mediaPath = req.file.path;
      mediaFilename = req.file.originalname;
      mediaMimeType = req.file.mimetype;
    }

    const camp = await Campaign.create({
      title: title.trim(),
      message: (message || '').trim(),
      channel: selectedChannel,
      mediaUrl,
      mediaType,
      mediaPath,
      mediaFilename,
      mediaMimeType,
      total: count,
    });

    runCampaign(camp._id).catch((e) => console.error('Campaign error', e));
    res.json({ id: camp._id });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to start campaign' });
  }
});

// Retry sending only to contacts that failed in a previous campaign
router.post('/:id/retry', async (req, res) => {
  try {
    const camp = await Campaign.findById(req.params.id);
    if (!camp) return res.status(404).json({ error: 'Campaign not found' });

    // Collect all unique failed phone numbers from logs
    const failedPhones = Array.from(
      new Set(
        (camp.logs || [])
          .filter((l) => l.status === 'failed')
          .map((l) => l.phone)
      )
    );

    if (failedPhones.length === 0) {
      return res.status(400).json({ error: 'No failed contacts found in this campaign' });
    }

    const retryTitle = `${camp.title} (Retry Failed - ${failedPhones.length})`;
    const newCamp = await Campaign.create({
      title: retryTitle,
      message: camp.message,
      channel: camp.channel,
      mediaUrl: camp.mediaUrl,
      mediaType: camp.mediaType,
      mediaPath: camp.mediaPath,
      mediaFilename: camp.mediaFilename,
      mediaMimeType: camp.mediaMimeType,
      total: failedPhones.length,
      status: 'running',
    });

    runCampaignForPhones(newCamp._id, failedPhones).catch((e) =>
      console.error('Retry campaign error:', e)
    );

    res.json({ id: newCamp._id, totalRetrying: failedPhones.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to retry campaign' });
  }
});

// Resume a paused campaign
router.post('/:id/resume', async (req, res) => {
  try {
    const camp = await Campaign.findById(req.params.id);
    if (!camp) return res.status(404).json({ error: 'Campaign not found' });
    if (camp.status !== 'paused') {
      return res.status(400).json({ error: 'Only paused campaigns can be resumed' });
    }

    resumeCampaign(camp._id).catch((e) => console.error('Resume error:', e));
    res.json({ id: camp._id, status: 'running' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to resume campaign' });
  }
});

module.exports = router;
