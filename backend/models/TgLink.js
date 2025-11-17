// models/TgLink.js
const mongoose = require('mongoose');

const TgLinkSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true }, // matches User.userId (string)
  chatId: { type: Number, required: true, unique: true, index: true }, // Telegram chat id
  createdAt: { type: Date, default: Date.now }
});

// optional: compound index to ensure one-to-one relation (userId <-> chatId)
TgLinkSchema.index({ userId: 1, chatId: 1 }, { unique: true });

module.exports = mongoose.model('TgLink', TgLinkSchema);
