// models/KeySeq.js
const mongoose = require("mongoose");

const KeySeqSchema = new mongoose.Schema({
  _id: { type: String, required: true }, // e.g. 'hd'
  seq: { type: Number, default: 0 },
}, { versionKey: false });

module.exports = mongoose.model("KeySeq", KeySeqSchema);
