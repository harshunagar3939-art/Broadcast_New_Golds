const router = require('express').Router();
const multer = require('multer');
const xlsx = require('xlsx');
const Contact = require('../models/Contact');
const { normalize } = require('../services/phone');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
});

// List + search
router.get('/', async (req, res) => {
  try {
    const { search = '', page = 1 } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limit = 50;
    const digits = search.replace(/\D/g, '');
    const q = search
      ? { $or: [{ phone: new RegExp(digits || '^$') }, { name: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }] }
      : {};
    const [items, total] = await Promise.all([
      Contact.find(q).sort({ createdAt: -1 }).skip((pageNum - 1) * limit).limit(limit),
      Contact.countDocuments(q),
    ]);
    res.json({ items, total, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load contacts' });
  }
});

// Single or bulk contacts via plain text
router.post('/', async (req, res) => {
  try {
    const { text = '' } = req.body;
    const lines = String(text).split(/\n|;/).map((l) => l.trim()).filter(Boolean);
    let added = 0, duplicate = 0;
    const invalid = [];
    for (const line of lines) {
      const m = line.match(/^(.*?)[,\t ]*([+\d][\d\s\-]{8,})$/);
      const name = m ? m[1].trim() : '';
      const phone = normalize(m ? m[2] : line);
      if (!phone) { invalid.push(line); continue; }
      try {
        await Contact.create({ name, phone });
        added++;
      } catch (e) {
        if (e.code === 11000) duplicate++;
        else throw e;
      }
    }
    res.json({ added, duplicate, invalid });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to save contacts' });
  }
});

// Upload Excel / CSV file (.xlsx, .xls, .csv) and import contacts
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an Excel or CSV file to upload' });
  }

  try {
    const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return res.status(400).json({ error: 'The uploaded Excel file has no sheets' });
    }

    const worksheet = workbook.Sheets[firstSheetName];
    const rawRows = xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
    if (!rawRows || rawRows.length === 0) {
      return res.status(400).json({ error: 'The uploaded file is empty' });
    }

    // Detect column indexes for Name and Phone
    let nameCol = -1;
    let phoneCol = -1;
    let startRow = 0;

    // Check first 3 rows for potential header labels
    for (let r = 0; r < Math.min(rawRows.length, 3); r++) {
      const row = rawRows[r];
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] || '').trim().toLowerCase();
        if (nameCol === -1 && /^(name|full\s*name|first\s*name|member|customer|naam|client)/i.test(val)) {
          nameCol = c;
        }
        if (phoneCol === -1 && /^(phone|mobile|contact|cell|number|whatsapp|wa|ph|mob)/i.test(val)) {
          phoneCol = c;
        }
      }
      if (phoneCol !== -1) {
        startRow = r + 1;
        break;
      }
    }

    let added = 0;
    let duplicate = 0;
    const invalid = [];
    let totalScanned = 0;

    for (let r = startRow; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!row || row.length === 0) continue;

      let rawName = '';
      let rawPhone = '';

      if (phoneCol !== -1) {
        rawPhone = String(row[phoneCol] || '').trim();
        rawName = nameCol !== -1 ? String(row[nameCol] || '').trim() : '';
      } else {
        // If no headers were detected, auto-detect per row
        for (let c = 0; c < row.length; c++) {
          const cellStr = String(row[c] || '').trim();
          if (!rawPhone && normalize(cellStr)) {
            rawPhone = cellStr;
          } else if (!rawName && cellStr && isNaN(Number(cellStr))) {
            rawName = cellStr;
          }
        }
      }

      if (!rawPhone && !rawName) continue;
      totalScanned++;

      const phone = normalize(rawPhone);
      if (!phone) {
        invalid.push(rawPhone || rawName || `Row ${r + 1}`);
        continue;
      }

      try {
        await Contact.create({ name: rawName, phone });
        added++;
      } catch (e) {
        if (e.code === 11000) {
          duplicate++;
        } else {
          throw e;
        }
      }
    }

    res.json({
      total: totalScanned,
      added,
      duplicate,
      invalid,
    });
  } catch (err) {
    console.error('Excel import error:', err);
    res.status(500).json({ error: 'Failed to process Excel file: ' + err.message });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const c = await Contact.findByIdAndUpdate(req.params.id, { active: !!req.body.active }, { new: true });
    if (!c) return res.status(404).json({ error: 'Contact not found' });
    res.json(c);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to update contact' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await Contact.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to delete contact' });
  }
});

module.exports = router;
