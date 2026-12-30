// Suggests looking for a new version once this one is about two months old. It goes by the date in
// package.json and the computer's own clock, so MorphKit never has to go online for it.
const DAY = 86400000, OLD = 61, AGAIN = 30;

// -> how many months old this version is, or 0 when there is nothing to say.
// last: when it was last suggested. store: the Microsoft Store updates its apps by itself.
function monthsOld({ released, last = 0, now = Date.now(), store = false }) {
  const age = (now - Date.parse(released)) / DAY;
  if (store || !(age >= OLD)) return 0;
  const since = (now - last) / DAY;
  // A date in the future comes from a clock that was wrong at the time, and says nothing.
  if (since >= 0 && since < AGAIN) return 0;
  return Math.floor(age / 30.44);
}

module.exports = { monthsOld };
