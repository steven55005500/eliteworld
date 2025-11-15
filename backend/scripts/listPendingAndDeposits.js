// scripts/listPendingAndDeposits.js
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGO_URI, {});
  const db = mongoose.connection.db;

  // try common names
  const collNames = await db.listCollections().toArray();
  console.log('Collections in DB:', collNames.map(c=>c.name));

  // show some pending docs (if exists)
  try {
    const pendings = await db.collection('pendings').find({}).sort({createdAt:-1}).limit(10).toArray();
    console.log('Pendings (up to 10):', pendings);
  } catch(e){ console.log('Pendings collection read error or not present:', e.message); }

  // show recent deposits
  try {
    const deposits = await db.collection('deposits').find({}).sort({createdAt:-1}).limit(20).toArray();
    console.log('Recent deposits (up to 20):', deposits.map(d => ({ _id: d._id, ref: d.ref, userId: d.userId, amount: d.amount, status: d.status, txHash: d.txHash, createdAt: d.createdAt })));
  } catch(e){ console.log('Deposits collection read error or not present:', e.message); }

  await mongoose.disconnect();
  process.exit(0);
})();
