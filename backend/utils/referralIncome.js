// utils/referralIncome.js
const User = require("../models/User");
const IncomeHistory = require("../models/IncomeHistory");

const r4 = n => Math.round((Number(n) || 0) * 1e4) / 1e4;

// --- Config ---
const DIRECT_BONUS = 10;                     // one-time $10 if first deposit >= $50
const LEVEL_PERCENTS = Array(10).fill(0.01); // Level1..Level10 = 1% each

/**
 * One-time direct bonus:
 * - Pay $10 to immediate sponsor if (first-ever deposit) && (amount >= $50)
 * - Returns true if paid, else false
 */
async function payDirectBonusIfEligible(depositorUser, depositAmount, { priorDeposits }) {
  if (priorDeposits > 0) return false;     // only first-ever deposit qualifies
  if (depositAmount < 50) return false;    // must be >= $50
  const sponsorId = depositorUser.sponsorId;
  if (!sponsorId) return false;

  const sponsor = await User.findOne({ userId: sponsorId });
  if (!sponsor) return false;

  sponsor.totalEarned = r4((sponsor.totalEarned || 0) + DIRECT_BONUS);
  await sponsor.save();

  await IncomeHistory.create({
    userId: sponsor.userId,
    fromUserId: depositorUser.userId,
    type: "Direct",
    amount: DIRECT_BONUS,
    status: "Credited",
  });

  return true;
}

/**
 * Level income:
 * - By default: 1% of FULL deposit amount to each level.
 * - If skipLevel1OnThisDeposit = true, Level-1 ko is deposit par skip karo (double-pay avoid).
 */
async function payLevelIncome(depositorUser, depositAmount, { skipLevel1OnThisDeposit = false } = {}) {
  const eligibleAmount = Number(depositAmount || 0);
  if (eligibleAmount <= 49) return;

  let currentSponsorId = depositorUser.sponsorId;

  for (let idx = 0; idx < LEVEL_PERCENTS.length && currentSponsorId; idx++) {
    const levelNumber = idx + 1;

    // 🔒 skip Level-1 on this deposit if directed
    if (skipLevel1OnThisDeposit && levelNumber === 1) {
      const s = await User.findOne({ userId: currentSponsorId });
      currentSponsorId = s?.sponsorId; // move up chain even if skipped
      continue;
    }

    const sponsor = await User.findOne({ userId: currentSponsorId });
    if (!sponsor) break;

    const percent = LEVEL_PERCENTS[idx];
    const bonus = r4(eligibleAmount * percent);

    if (bonus > 0) {
      sponsor.totalEarned = r4((sponsor.totalEarned || 0) + bonus);
      await sponsor.save();

      await IncomeHistory.create({
        userId: sponsor.userId,
        fromUserId: depositorUser.userId,
        type: `Level ${levelNumber}`,
        amount: bonus,
        status: "Credited",
      });
    }

    currentSponsorId = sponsor.sponsorId; // go to next upline
  }
}

/**
 * Orchestrator for a deposit:
 * - First try Direct (returns if paid)
 * - Then Level income, skipping Level-1 if Direct was paid on this deposit
 */
async function payReferralOnDeposit(depositorUser, depositAmount, { priorDeposits }) {
  const didPayDirect = await payDirectBonusIfEligible(depositorUser, depositAmount, { priorDeposits });

  // If first deposit >= $50 triggered Direct, skip Level-1 for THIS deposit only
  await payLevelIncome(depositorUser, depositAmount, {
    skipLevel1OnThisDeposit: didPayDirect,
  });
}

module.exports = {
  payDirectBonusIfEligible,
  payLevelIncome,
  payReferralOnDeposit,
};
