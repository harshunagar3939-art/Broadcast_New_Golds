const fs = require('fs');
const os = require('os');
const path = require('path');
const axios = require('axios');
const Campaign = require('../models/Campaign');
const Contact = require('../models/Contact');
const {
  sendWhatsAppMessage,
  getWhatsAppStatus,
  waitForWhatsAppConnection,
} = require('./whatsapp');

function parseEnvMs(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function getWhatsAppTimingConfig() {
  const minDelay = Math.max(200, parseEnvMs('WA_DELAY_MIN_MS', 1200));
  const maxDelay = Math.max(minDelay, parseEnvMs('WA_DELAY_MAX_MS', 2200));
  const batchPauseEvery = Math.max(0, parseEnvMs('WA_BATCH_PAUSE_EVERY', 50));
  const batchPauseMs = Math.max(0, parseEnvMs('WA_BATCH_PAUSE_MS', 5000));
  return { minDelay, maxDelay, batchPauseEvery, batchPauseMs };
}

async function sendOne(channel, phone, message, media = null) {
  if (channel === 'mock') return;

  if (channel === 'sms') {
    if (media && (media.path || media.buffer)) {
      throw new Error('SMS channel does not support image or video attachments');
    }
    const key = process.env.FAST2SMS_KEY;
    if (!key) throw new Error('FAST2SMS_KEY missing');
    const r = await axios.post(
      'https://www.fast2sms.com/dev/bulkV2',
      { route: 'q', message, numbers: phone.slice(-10), flash: 0 },
      { headers: { authorization: key }, timeout: 20000 }
    );
    if (r.data && r.data.return === false) throw new Error(r.data.message || 'SMS failed');
    return;
  }

  if (channel === 'whatsapp') {
    await sendWhatsAppMessage(phone, message, media);
    return;
  }

  throw new Error('Unknown channel: ' + channel);
}

// Pre-optimize media once before broadcasting; whatsapp.js mediaCache uploads the file only once
async function prepareMedia(camp) {
  if (!camp.mediaPath || !fs.existsSync(camp.mediaPath)) return null;

  let mediaPath = camp.mediaPath;
  let mimetype =
    camp.mediaMimeType || (camp.mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
  let tempPath = null;

  if (camp.mediaType === 'image') {
    try {
      const sharp = require('sharp');
      const originalSize = fs.statSync(camp.mediaPath).size;
      if (originalSize > 350 * 1024) {
        tempPath = path.join(os.tmpdir(), `gg-opt-${camp._id}-${Date.now()}.jpg`);
        await sharp(camp.mediaPath)
          .resize({ width: 1280, withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toFile(tempPath);
        const compressedSize = fs.statSync(tempPath).size;
        mediaPath = tempPath;
        mimetype = 'image/jpeg';
        console.log(
          `[Campaign] Compressed flyer image from ${(originalSize / (1024 * 1024)).toFixed(2)} MB to ${(compressedSize / 1024).toFixed(0)} KB for fast WhatsApp delivery`
        );
      }
    } catch (se) {
      console.warn('[Campaign] Sharp compression skipped:', se.message);
      if (tempPath && fs.existsSync(tempPath)) {
        try { fs.unlinkSync(tempPath); } catch {}
      }
      tempPath = null;
    }
  }

  return {
    path: mediaPath,
    type: camp.mediaType,
    mimetype,
    _tempPath: tempPath,
  };
}

// Generic engine to broadcast to a list of target phone numbers or contact objects
async function executeBroadcast(camp, targetContacts) {
  const isWhatsApp = camp.channel === 'whatsapp';
  const media = await prepareMedia(camp);
  const { minDelay, maxDelay, batchPauseEvery, batchPauseMs } = getWhatsAppTimingConfig();

  const loggedStatusByPhone = new Map();
  for (const log of camp.logs || []) {
    if (log.phone) loggedStatusByPhone.set(log.phone, log.status);
  }

  const pendingContacts = targetContacts.filter(
    (c) => loggedStatusByPhone.get(c.phone) !== 'sent'
  );

  await Campaign.updateOne({ _id: camp._id }, { $set: { status: 'running' } });

  try {
    for (let i = 0; i < pendingContacts.length; i++) {
      // Check if campaign was stopped or paused externally
      const refreshed = await Campaign.findById(camp._id).select('status').lean();
      if (refreshed && (refreshed.status === 'paused' || refreshed.status === 'done')) {
        console.log(`[Campaign ${camp._id}] Broadcast stopped with status: ${refreshed.status}`);
        return;
      }

      const contact = pendingContacts[i];
      const phone = contact.phone;

      // For WhatsApp, verify connection before attempting send
      if (isWhatsApp) {
        const { status } = getWhatsAppStatus();
        if (status !== 'connected') {
          console.log(
            `[Campaign] WhatsApp disconnected before contact ${i + 1}/${pendingContacts.length}. Waiting for reconnect…`
          );
          const connected = await waitForWhatsAppConnection(45000);
          if (!connected) {
            console.error(
              '[Campaign] WhatsApp reconnection timed out. Pausing broadcast to preserve remaining contacts.'
            );
            await Campaign.updateOne({ _id: camp._id }, { $set: { status: 'paused' } });
            return;
          }
        }
      }

      // Try sending with in-place retry for transient network drops
      let success = false;
      let lastError = null;

      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await sendOne(camp.channel, phone, camp.message, media);
          success = true;
          break;
        } catch (err) {
          lastError = err;
          const errMsg = err.message || '';
          const isConnDrop =
            /connection closed|connection lost|timed out|not connected|stream:error|econnreset|socket|ephemeral|515|428|408|503/i.test(
              errMsg
            ) || (isWhatsApp && getWhatsAppStatus().status !== 'connected');

          if (isConnDrop && isWhatsApp && attempt === 1) {
            console.log(
              `[Campaign] Connection drop on ${phone} (${errMsg}), waiting up to 30s for reconnect before retry…`
            );
            const reconnected = await waitForWhatsAppConnection(30000);
            if (!reconnected) {
              break;
            }
            await new Promise((r) => setTimeout(r, 800));
          } else {
            break;
          }
        }
      }

      const prevStatus = loggedStatusByPhone.get(phone);
      if (success) {
        if (prevStatus === 'failed') {
          await Campaign.updateOne(
            { _id: camp._id, 'logs.phone': phone },
            {
              $inc: { sent: 1, failed: -1 },
              $set: { 'logs.$.status': 'sent', 'logs.$.error': null },
            }
          );
        } else if (!prevStatus) {
          await Campaign.updateOne(
            { _id: camp._id },
            { $inc: { sent: 1 }, $push: { logs: { phone, status: 'sent' } } }
          );
        }
        loggedStatusByPhone.set(phone, 'sent');
      } else {
        const errMsg =
          (lastError?.response?.data && JSON.stringify(lastError.response.data).slice(0, 200)) ||
          lastError?.message ||
          'Send failed';

        if (prevStatus === 'failed') {
          await Campaign.updateOne(
            { _id: camp._id, 'logs.phone': phone },
            { $set: { 'logs.$.error': errMsg } }
          );
        } else {
          await Campaign.updateOne(
            { _id: camp._id },
            { $inc: { failed: 1 }, $push: { logs: { phone, status: 'failed', error: errMsg } } }
          );
        }
        loggedStatusByPhone.set(phone, 'failed');

        // If WhatsApp session is dead, wait for reconnect or pause instead of failing the rest
        if (isWhatsApp) {
          const { status } = getWhatsAppStatus();
          if (status !== 'connected') {
            console.log('[Campaign] WhatsApp disconnected after send failure. Checking reconnect…');
            const reconnected = await waitForWhatsAppConnection(30000);
            if (!reconnected) {
              console.error('[Campaign] WhatsApp disconnected. Halting remaining contacts as PAUSED.');
              await Campaign.updateOne({ _id: camp._id }, { $set: { status: 'paused' } });
              return;
            }
          }
        }
      }

      // Skip trailing delay after the very last contact
      if (i < pendingContacts.length - 1) {
        if (isWhatsApp) {
          const jitter = maxDelay > minDelay ? Math.floor(Math.random() * (maxDelay - minDelay)) : 0;
          await new Promise((res) => setTimeout(res, minDelay + jitter));

          if (batchPauseEvery > 0 && batchPauseMs > 0 && (i + 1) % batchPauseEvery === 0) {
            console.log(
              `[Campaign] Taking a ${(batchPauseMs / 1000).toFixed(1)}s breather after ${i + 1} messages…`
            );
            await new Promise((res) => setTimeout(res, batchPauseMs));
          }
        } else {
          const nonWaDelay = camp.channel === 'mock' ? 50 : 150;
          await new Promise((res) => setTimeout(res, nonWaDelay));
        }
      }
    }

    await Campaign.updateOne({ _id: camp._id }, { $set: { status: 'done' } });
    const summary = await Campaign.findById(camp._id).select('sent failed total').lean();
    console.log(
      `[Campaign ${camp._id}] Finished: ${summary?.sent ?? 0} sent, ${summary?.failed ?? 0} failed of ${summary?.total ?? camp.total} total`
    );
  } catch (fatalErr) {
    console.error(`[Campaign ${camp._id}] Fatal broadcast error:`, fatalErr.message);
    await Campaign.updateOne({ _id: camp._id }, { $set: { status: 'paused' } }).catch(() => {});
  } finally {
    if (media?._tempPath && fs.existsSync(media._tempPath)) {
      try {
        fs.unlinkSync(media._tempPath);
      } catch {}
    }
  }
}

// Runs standard campaign for all active contacts
async function runCampaign(campaignId) {
  const camp = await Campaign.findById(campaignId);
  if (!camp) return;

  const contacts = await Contact.find({ active: true })
    .limit(Number(process.env.MAX_RECIPIENTS) || 1000)
    .lean();

  camp.total = contacts.length;
  camp.sent = 0;
  camp.failed = 0;
  camp.logs = [];
  await camp.save();

  await executeBroadcast(camp, contacts);
}

// Runs campaign for a specific list of phone numbers (e.g. retrying failed contacts)
async function runCampaignForPhones(campaignId, phoneList) {
  const camp = await Campaign.findById(campaignId);
  if (!camp) return;

  const contacts = phoneList.map((p) => ({ phone: p }));
  camp.total = contacts.length;
  camp.sent = 0;
  camp.failed = 0;
  camp.logs = [];
  await camp.save();

  await executeBroadcast(camp, contacts);
}

// Resumes a paused campaign
async function resumeCampaign(campaignId) {
  const camp = await Campaign.findById(campaignId);
  if (!camp || camp.status !== 'paused') return;

  const allContacts = await Contact.find({ active: true })
    .limit(Number(process.env.MAX_RECIPIENTS) || 1000)
    .lean();
  await executeBroadcast(camp, allContacts);
}

module.exports = {
  runCampaign,
  runCampaignForPhones,
  resumeCampaign,
};