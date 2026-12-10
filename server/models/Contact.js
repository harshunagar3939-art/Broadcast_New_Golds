const mongoose = require('mongoose');
const ContactSchema = new mongoose.Schema(
  {
    name: { type: String, default: '', trim: true },
    phone: { type: String, required: true, unique: true }, // format: 91XXXXXXXXXX
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
module.exports = mongoose.model('Contact', ContactSchema);
