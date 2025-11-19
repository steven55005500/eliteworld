// // routes/referrals.js
// const express = require("express");
// const router = express.Router();
// const IncomeHistory = require("../models/IncomeHistory");
// const User = require("../models/User");

// // GET referral stats for UI
// router.get("/:userId", async (req, res) => {
//   try {
//     const { userId } = req.params;

//     const user = await User.findOne({ userId }).lean();
//     if (!user) return res.status(404).json({ message: "User not found" });

//     const hist = await IncomeHistory.find({ userId }).lean();

//     const levels = Array.from({ length: 10 }).map((_, i) => ({
//       level: i + 1,
//       userCount: 0,
//       purchaseAmount: 0,
//       reward: 0,
//       _fromSet: new Set()
//     }));

//     for (const h of hist) {
//       if (!h || !h.type) continue;

//       if (h.type === "Direct") {
//         levels[0].reward += Number(h.amount || 0);
//         if (h.fromUserId) levels[0]._fromSet.add(h.fromUserId);
//         if (h.purchaseAmount) levels[0].purchaseAmount += Number(h.purchaseAmount || 0);
//         continue;
//       }

//       const m = h.type.match(/^Level\s+(\d+)/i);
//       if (m) {
//         const lvl = Number(m[1]);
//         if (lvl >= 1 && lvl <= 10) {
//           const idx = lvl - 1;
//           levels[idx].reward += Number(h.amount || 0);

//           if (h.purchaseAmount) {
//             levels[idx].purchaseAmount += Number(h.purchaseAmount || 0);
//           }

//           if (h.fromUserId) {
//             levels[idx]._fromSet.add(h.fromUserId);
//           }
//         }
//       }
//     }

//     const resultLevels = levels.map(l => ({
//       level: l.level,
//       userCount: l._fromSet.size,
//       purchaseAmount: l.purchaseAmount,
//       reward: l.reward
//     }));

//     return res.json({
//       totalEarned: user.totalEarned || 0,
//       pending: 0,
//       claimableAmount: 0,
//       levels: resultLevels
//     });

//   } catch (err) {
//     console.error("Referral error:", err);
//     return res.status(500).json({ message: "Server error" });
//   }
// });

// module.exports = router;
