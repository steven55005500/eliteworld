// models/TgAuthCode.js
const mongoose = require('mongoose');

const TgAuthCodeSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, index: true }, // e.g. "ABCD-1234"
  userId: { type: String, required: true, index: true }, // references User.userId (string)
  used: { type: Boolean, default: false },
  usedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true }, // must be set when creating code
  createdAt: { type: Date, default: Date.now }
});

// helper static: generate and create a code (optional convenience)
TgAuthCodeSchema.statics.createCodeForUser = async function(userId, ttlMinutes = 10) {
  const code = (Math.random().toString(36).slice(2, 6).toUpperCase() + '-' + Math.floor(1000 + Math.random()*9000)).slice(0, 12);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
  return this.create({ code, userId, expiresAt });
};

module.exports = mongoose.model('TgAuthCode', TgAuthCodeSchema);
