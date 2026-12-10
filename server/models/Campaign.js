const mongoose = require('mongoose');
const LogSchema = new mongoose.Schema(
  { phone: String, status: { type: String, enum: ['sent', 'failed'] }, error: String },
  { _id: false }
);
const CampaignSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    message: { type: String, default: '' },
    channel: { type: String, enum: ['mock', 'sms', 'whatsapp'], default: 'mock' },
    mediaUrl: { type: String, default: null },
    mediaType: { type: String, enum: ['image', 'video', null], default: null },
    mediaPath: { type: String, default: null },
    mediaFilename: { type: String, default: null },
    mediaMimeType: { type: String, default: null },
    total: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    status: { type: String, enum: ['running', 'done', 'paused', 'failed'], default: 'running' },
    logs: [LogSchema],
  },
  { timestamps: true }
);
module.exports = mongoose.model('Campaign', CampaignSchema);
