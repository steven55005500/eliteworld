// utils/roiLots.js
const ONE_DAY = 24 * 60 * 60 * 1000;
const r4 = n => Math.round((Number(n) || 0) * 1e4) / 1e4;

/* ---------------- ROI TABLE ----------------
   ≥ $0      -> 5.5%
   ≥ $20     -> 6.0%
   ≥ $300    -> 6.5%
   ≥ $3000   -> 7.0%
-------------------------------------------- */
function getROI(tp = 0) {
  if (tp >= 3000) return 7.0;
  if (tp >= 300)  return 6.5;
  if (tp >= 20)   return 6.0;
  return tp > 0 ? 5.5 : 0;
}

/* ---------- New user sane defaults ---------- */
function initNewUserROI(user) {
  user.tradePower     = Number(user.tradePower || 0);
  user.totalEarned    = Number(user.totalEarned || 0);
  user.dailyROI       = getROI(user.tradePower || 0); // display-only
  user.roiLots        = Array.isArray(user.roiLots) ? user.roiLots : [];
  user.roiDaysCount   = Number(user.roiDaysCount || 0);
  user.maxROIDays     = Number(user.maxROIDays || 0); // aggregate mirror; 0 when no lots
  user.lastSettlement = user.lastSettlement || null;
  return user;
}

/* ----- Optional: wipe old ROI state (fresh start) ----- */
function resetToFreshROI(user) {
  user.roiLots = [];
  user.roiDaysCount = 0;
  user.maxROIDays = 0;
  user.totalEarned = r4(0);
  user.lastSettlement = null;
  user.dailyROI = getROI(user.tradePower || 0);
  return user;
}

/* --------- Whole-day settlement across lots --------- */
function floorDays(from, to) {
  return Math.floor((to - from) / ONE_DAY);
}

/**
 * settleUserLots(user, { session, dryRun = false, skipSave = false } = {})
 *
 * - dryRun = true  => simulate credits, DO NOT mutate user or save to DB.
 * - dryRun = false => apply credits to user and save (unless skipSave = true).
 * - skipSave = true => do not call user.save(), even if not dryRun (useful when outer transaction manages save).
 *
 * Returns { totalCredited, lotsCredited }
 */
async function settleUserLots(user, { session, dryRun = false, skipSave = false } = {}) {
  initNewUserROI(user);
  const now = new Date();
  let totalCredited = 0;
  let lotsCredited = 0;

  // If dryRun, operate on a deep copy of lots so we don't mutate original user.roiLots
  const workingLots = dryRun ? JSON.parse(JSON.stringify(user.roiLots || [])) : (user.roiLots || []);

  for (const lotRaw of workingLots) {
    // When dryRun we have plain objects; when not dryRun it's mongoose docs
    const lot = lotRaw;

    if (lot.closed) continue;
    lot.maxDays      = Number(lot.maxDays || 20);
    lot.daysCredited = Number(lot.daysCredited || 0);
    lot.amount       = Number(lot.amount || 0);
    lot.snapshotROI  = Number(lot.snapshotROI || 0);

    if (lot.daysCredited >= lot.maxDays) {
      if (!dryRun) lot.closed = true;
      continue;
    }
    if (lot.snapshotROI <= 0 || lot.amount <= 0) continue;

    // Normalize lastSettled / startedAt to Date
    const last = lot.lastSettled ? new Date(lot.lastSettled) : new Date(lot.startedAt);
    const elapsed = floorDays(last, now);
    if (elapsed <= 0) continue;

    const remaining    = lot.maxDays - lot.daysCredited;
    const daysToCredit = Math.min(elapsed, remaining);
    if (daysToCredit <= 0) continue;

    // perDay = (amount * snapshotROI) / 100   <-- this is daily credit as money (already percent/day in original design)
    const perDay = r4((lot.amount * lot.snapshotROI) / 100);
    const credit = r4(perDay * daysToCredit);

    if (!dryRun) {
      // increment persistent lot fields
      lot.daysCredited += daysToCredit;
      lot.lastSettled   = new Date(last.getTime() + daysToCredit * ONE_DAY);
      if (lot.daysCredited >= lot.maxDays) lot.closed = true;
    }

    if (!dryRun) {
      user.totalEarned = r4((user.totalEarned || 0) + credit);
    }

    totalCredited    = r4(totalCredited + credit);
    lotsCredited++;
  }

  // If not dryRun, update mirrors from real user.roiLots
  if (!dryRun) {
    user.roiDaysCount   = (user.roiLots || []).reduce((s, l) => s + (l.daysCredited || 0), 0);
    user.maxROIDays     = (user.roiLots || []).reduce((s, l) => s + (l.maxDays || 20), 0);
    // update lastSettlement only if something was credited (to avoid touching lastSettlement on purely-read checks)
    if (totalCredited > 0 || lotsCredited > 0) {
      user.lastSettlement = now;
    }
    user.dailyROI       = getROI(user.tradePower || 0);
  }

  // Persist only when not dryRun and skipSave is false
  if (!dryRun && !skipSave) {
    await user.save({ session });
  }

  return { totalCredited, lotsCredited };
}

/* ---------- Create a new 20-day ROI lot (post-deposit slab) ----------
   Pass the *pre-deposit* TP as baseTP to avoid double counting,
   regardless of route order.
*/
function makeNewLotForDeposit(user, depositAmount, { baseTP } = {}) {
  initNewUserROI(user);

  // properly grouped nullish + OR operator
  const preTP = Number((baseTP ?? user.tradePower) || 0);
  const amt   = Number(depositAmount || 0);
  const snapshotROI = getROI(preTP + amt); // post-deposit slab

  user.roiLots ||= [];
  user.roiLots.push({
    amount: r4(amt),
    snapshotROI,
    daysCredited: 0,
    maxDays: 20,
    startedAt: new Date(),
    lastSettled: null,
    closed: false,
  });

  // optional mirrors
  user.maxROIDays = (user.roiLots || []).reduce((s, l) => s + (l.maxDays || 20), 0);
  user.dailyROI   = getROI(preTP + amt);
  return user;
}


/* -------------- UI-friendly lot view -------------- */
function lotView(lot) {
  return {
    id: lot._id,
    amount: r4(lot.amount),
    roi: Number(lot.snapshotROI || 0),
    daysUsed: Number(lot.daysCredited || 0),
    daysLeft: Math.max(0, (lot.maxDays || 20) - (lot.daysCredited || 0)),
    startedAt: lot.startedAt,
    lastSettled: lot.lastSettled,
    closed: !!lot.closed,
  };
}

module.exports = {
  getROI,
  settleUserLots,
  makeNewLotForDeposit,
  lotView,
  initNewUserROI,
  resetToFreshROI,
};
