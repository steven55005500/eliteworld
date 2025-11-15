// scripts/markPendingAsReceived.js
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGO_URI, {});
  const db = mongoose.connection.db;

  // Update all pendings that are pending & not swept -> mark as received
  const filter = { status: "pending", swept: false };
  const update = { $set: { status: "received" } };

  const res = await db.collection('pendings').updateMany(filter, update);
  console.log('Matched:', res.matchedCount, 'Modified:', res.modifiedCount);

  // For safety, list the first 10 receipts now marked received
  const docs = await db.collection('pendings').find({ status: "received", swept: false }).limit(10).toArray();
  console.log('Sample updated docs:', docs.map(d => ({ _id: d._id, ref: d.ref, address: d.address, amount: d.amount, derivationIndex: d.derivationIndex })));

  await mongoose.disconnect();
  process.exit(0);
})();
