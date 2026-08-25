// Defines what "today" means for daily token-number resets: a full
// midnight-to-midnight calendar day in the shop's local timezone.
//
// Kept in one place on purpose — if this ever needs to change (e.g. a
// shop wants its "day" to roll over at a different hour), this is the
// only file that needs to change; every caller just asks for the
// current business date key.
const DEFAULT_TIME_ZONE = process.env.BUSINESS_TIME_ZONE || 'Asia/Kolkata';

// Returns a YYYY-MM-DD string for the given instant, in the given
// timezone. Used as the per-day key inside the token counter name
// (`token:${qrId}:${dateKey}`), so the counter naturally resets to 1
// the moment the calendar date changes in that timezone.
function getBusinessDateKey(date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  // en-CA locale formats as YYYY-MM-DD, which is exactly the key format we want.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

module.exports = { getBusinessDateKey, DEFAULT_TIME_ZONE };
