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
  if (sheet && sheet.incident) return refIncidentResult(sheet);
  if (!sheet || REF_TARGETS.indexOf(sheet.target) < 0 || typeof sheet.win_by_two !== 'boolean' || !Array.isArray(sheet.games) ||
      !sheet.games.length || sheet.games.length > 3 ||
      !sheet.games.every(function(g) { return refGameValid(g, sheet.target, sheet.win_by_two); })) return { ok: false, reason: 'invalid_sheet' };
  var games = sheet.games.map(function(g) { return { a: g.a, b: g.b }; });
  if (games.length === 3 && !refNextStep(games.slice(0, 2), sheet.target, sheet.win_by_two).canContinue) return { ok: false, reason: 'invalid_sheet' };
  var next = refNextStep(games, sheet.target, sheet.win_by_two);
  if (!next.canSave) return { ok: false, reason: 'invalid_sheet' };
  return games.length === 1 ? { ok: true, a: games[0].a, b: games[0].b, games: games } : { ok: true, a: next.wins.a, b: next.wins.b, games: games };
}

// A match that a team could not finish (rule 23.A.4) or never came to (22.G): points already played stand, the opponent gets
// the points still needed, and games not played but needed count 11-0. `rated` is false when nothing was really played.
function refIncidentResult(sheet) {
  var bad = { ok: false, reason: 'invalid_sheet' }, incident = sheet.incident, lose = incident.team, win = lose === 'a' ? 'b' : 'a';
  if (['retired', 'no_show'].indexOf(incident.type) < 0 || ['a', 'b'].indexOf(lose) < 0 || [1, 3].indexOf(incident.best_of) < 0 ||
      REF_TARGETS.indexOf(sheet.target) < 0 || typeof sheet.win_by_two !== 'boolean' || !Array.isArray(sheet.games) || sheet.games.length > incident.best_of) return bad;
  var need = incident.best_of === 3 ? 2 : 1, wins = { a: 0, b: 0 }, games = [], open = false, played = false;
  for (var i = 0; i < sheet.games.length; i++) {
    var g = sheet.games[i];
    if (open || !g || ![g.a, g.b].every(function(n) { return Number.isInteger(n) && n >= 0 && n <= 99; })) return bad;
    if (incident.type === 'no_show' && g[lose]) return bad;
    var score = { a: g.a, b: g.b };
    if (!refGameWinner(g.a, g.b, sheet.target, sheet.win_by_two)) {
      open = true;
      score[win] = sheet.win_by_two ? Math.max(sheet.target, score[lose] + 2) : sheet.target;
    } else if (!refGameValid(g, sheet.target, sheet.win_by_two)) return bad;
    played = played || g.a + g.b > 0;
    wins[score.a > score.b ? 'a' : 'b']++;
    games.push(score);
    if (!open && (wins.a === need || wins.b === need)) return bad;
  }
  while (wins[win] < need) {
    var blank = { a: 0, b: 0 };
    blank[win] = sheet.target;
    wins[win]++;
    games.push(blank);
  }
  var one = games.length === 1 && need === 1;
  return { ok: true, a: one ? games[0].a : wins.a, b: one ? games[0].b : wins.b, games: games, rated: played && incident.type === 'retired', incident: { type: incident.type, team: lose } };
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

// Says whose personal code a link is. The name itself stays out of the address.
function refNameKey(name) {
  var hash = 2166136261, text = String(name).normalize('NFC');
  for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  return hash.toString(36).padStart(7, '0');
}

if (typeof module !== 'undefined') {
  module.exports = {
    refNameKey: refNameKey, REF_TARGETS: REF_TARGETS, refGameWinner: refGameWinner, refGameValid: refGameValid, refNextStep: refNextStep, refSheetResult: refSheetResult,
    refSwitchAt: refSwitchAt, refSwitchDue: refSwitchDue, refGamesText: refGamesText, refSafeSignature: refSafeSignature, refToFirestore: refToFirestore, refFromFirestore: refFromFirestore
  };
}
