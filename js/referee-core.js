// Scoring rules of the referee's phone, shared by trong-tai.html and the admin page. Pure functions only.
// A sheet is {code, match_id, team_a_id, team_b_id, target, win_by_two, games: [{a, b, ...}], referee, signature, status}.

/* global module */

var REF_TARGETS = [11, 15, 21];

function refGameWinner(a, b, target, byTwo) {
  if (Math.max(a, b) < target || Math.abs(a - b) < (byTwo ? 2 : 1)) return null;
  return a > b ? 'a' : 'b';
}

// The score a finished game can really end with: play stops at the winning point.
function refGameValid(game, target, byTwo) {
  if (!game || !Number.isInteger(game.a) || !Number.isInteger(game.b) || game.a < 0 || game.b < 0 || game.a > 99 || game.b > 99) return false;
  if (!refGameWinner(game.a, game.b, target, byTwo)) return false;
  var high = Math.max(game.a, game.b), low = Math.min(game.a, game.b);
  return high === target || (byTwo && high - low === 2);
}

function refWins(games, target, byTwo) {
  var wins = { a: 0, b: 0 };
  games.forEach(function(g) { wins[refGameWinner(g.a, g.b, target, byTwo)]++; });
  return wins;
}

// One game is a whole match; from the second game on it is best of three.
function refNextStep(games, target, byTwo) {
  var wins = refWins(games, target, byTwo), n = games.length, split = wins.a === wins.b;
  return { canSave: n === 1 || (n > 1 && !split), canContinue: n === 1 || (n === 2 && split), wins: wins };
}

// Works the result out from the games: totals sent by a phone are never trusted.
function refSheetResult(sheet) {
  if (!sheet || REF_TARGETS.indexOf(sheet.target) < 0 || typeof sheet.win_by_two !== 'boolean' || !Array.isArray(sheet.games) ||
      !sheet.games.length || sheet.games.length > 3 ||
      !sheet.games.every(function(g) { return refGameValid(g, sheet.target, sheet.win_by_two); })) return { ok: false, reason: 'invalid_sheet' };
  var games = sheet.games.map(function(g) { return { a: g.a, b: g.b }; });
  if (games.length === 3 && !refNextStep(games.slice(0, 2), sheet.target, sheet.win_by_two).canContinue) return { ok: false, reason: 'invalid_sheet' };
  var next = refNextStep(games, sheet.target, sheet.win_by_two);
  if (!next.canSave) return { ok: false, reason: 'invalid_sheet' };
  return games.length === 1 ? { ok: true, a: games[0].a, b: games[0].b, games: games } : { ok: true, a: next.wins.a, b: next.wins.b, games: games };
}

// Teams change ends once in games 1 and 3 (gameIndex 0 and 2).
function refSwitchAt(target, gameIndex) {
  return gameIndex === 1 ? null : { 11: 6, 15: 8, 21: 11 }[target];
}

function refSwitchDue(g, target, byTwo, gameIndex) {
  return !refGameWinner(g.a, g.b, target, byTwo) && Math.max(g.a, g.b) === refSwitchAt(target, gameIndex);
}

function refGamesText(games) {
  return games.map(function(g) { return g.a + '–' + g.b; }).join(', ');
}

function refSafeSignature(value) {
  return typeof value === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null;
}

// ---- Firestore REST values ----
function refToFirestore(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(refToFirestore) } };
  var fields = {};
  Object.keys(value).forEach(function(k) { fields[k] = refToFirestore(value[k]); });
  return { mapValue: { fields: fields } };
}

function refFromFirestore(value) {
  if ('mapValue' in value) {
    var out = {}, fields = value.mapValue.fields || {};
    Object.keys(fields).forEach(function(k) { out[k] = refFromFirestore(fields[k]); });
    return out;
  }
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(refFromFirestore);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('nullValue' in value) return null;
  return value[Object.keys(value)[0]];
}

if (typeof module !== 'undefined') {
  module.exports = {
    REF_TARGETS: REF_TARGETS, refGameWinner: refGameWinner, refGameValid: refGameValid, refNextStep: refNextStep, refSheetResult: refSheetResult,
    refSwitchAt: refSwitchAt, refSwitchDue: refSwitchDue, refGamesText: refGamesText, refSafeSignature: refSafeSignature, refToFirestore: refToFirestore, refFromFirestore: refFromFirestore
  };
}
