const test = require('node:test');
const assert = require('node:assert/strict');
const { monthsOld } = require('../src/reminder');
const { released, version } = require('../package.json');

const at = (day) => Date.parse(day), from = { released: '2027-01-01' };

test('a version is only called old after two months, and never in the Store', () => {
  assert.equal(monthsOld({ ...from, now: at('2027-01-01') }), 0);
  assert.equal(monthsOld({ ...from, now: at('2027-03-02') }), 0);
  assert.equal(monthsOld({ ...from, now: at('2027-03-03') }), 2);
  assert.equal(monthsOld({ ...from, now: at('2027-07-04') }), 6);
  assert.equal(monthsOld({ ...from, now: at('2028-07-04'), store: true }), 0);
});
test('it is suggested once a month at most', () => {
  const last = at('2027-04-01T09:00');
  assert.equal(monthsOld({ ...from, last, now: at('2027-04-01T09:01') }), 0);
  assert.equal(monthsOld({ ...from, last, now: at('2027-04-30T09:00') }), 0);
  assert.equal(monthsOld({ ...from, last, now: at('2027-05-01T09:00') }), 3);
});
test('a wrong clock or a missing date never causes trouble', () => {
  assert.equal(monthsOld({ ...from, now: at('2020-01-01') }), 0);
  assert.equal(monthsOld({ ...from, last: at('2090-01-01'), now: at('2027-04-01') }), 2);
  for (const wrong of [undefined, '', 'soon']) assert.equal(monthsOld({ released: wrong, now: at('2027-04-01') }), 0);
});
test('package.json says when this version comes out', () => {
  assert.match(released, /^\d{4}-\d\d-\d\d$/);
  // A forgotten date would make a brand new version call itself old.
  if (process.env.GITHUB_REF === `refs/tags/v${version}`) assert.ok(Math.abs(Date.now() - at(released)) < 7 * 86400000, `released says ${released}`);
});
