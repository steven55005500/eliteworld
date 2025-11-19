// models/TgLink.js
const mongoose = require('mongoose');
const TgLinkSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  chatId: { type: String, index: true, unique: true, sparse: true },
  createdAt: Date,
  updatedAt: Date
});
module.exports = mongoose.models.TgLink || mongoose.model('TgLink', TgLinkSchema);
