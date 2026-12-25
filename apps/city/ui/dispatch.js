// What the police radio and the car radio say. Pure text from the game's own state: no DOM, no audio, no place names of our own.
const PAINT = [[0xf2efe8, 'white'], [0x1c1e22, 'black'], [0x9aa0a6, 'silver'], [0x5b6168, 'grey'], [0xc23b2e, 'red'], [0x2458a6, 'blue'], [0x1f7a78, 'teal'], [0xe7b23c, 'yellow'], [0xf08a5d, 'orange'], [0x7fc8c2, 'pale green'], [0xd96c8f, 'pink'], [0x3f5d3a, 'dark green']];
/** The nearest plain colour word for a paint number. */
export function paint(c) { let b = 'white', d = 1e9; for (const [k, n] of PAINT) { const e = ((k >> 16) - (c >> 16)) ** 2 + ((k >> 8 & 255) - (c >> 8 & 255)) ** 2 + ((k & 255) - (c & 255)) ** 2; if (e < d) { d = e; b = n; } } return b; }
const CRIME = { carjack: 'a car taken by force', theft: 'a stolen car', kill: 'a killing', assault: 'an assault', gunfire: 'shots fired', robbery: 'a robbery', hitrun: 'a hit and run', runover: 'a person run over', brandish: 'someone with a weapon out', alarm: 'a shop alarm', explosion: 'an explosion', copshot: 'shots at a patrol car', copkill: 'an officer killed', ram: 'a patrol car rammed' };
/** o: {street, hood, known, car: {type, color} | null, on: 'foot'|'car', stars, crime, n (a counter, picks the wording)} . Only what the police know is said. */
export function dispatchLine(kind, o) {
  const at = o.street ? ` on ${o.street}` : o.hood ? ` in ${o.hood}` : '', K = o.known || {}, pick = L => L[(o.n || 0) % L.length];
  const who = K.vehicle && o.car ? `a ${paint(o.car.color)} ${o.car.type}` : K.face || K.outfit ? 'a suspect we can describe' : 'an unknown suspect';
  switch (kind) {
    case 'report': return `Caller reports ${CRIME[o.crime] || 'a crime'}${at}. ${pick(['Nearest unit, respond.', 'Any unit close by?', 'Units, take a look.'])}`;
    case 'stars': return o.stars >= 5 ? `All units${at}. Close every road.` : o.stars >= 3 ? `More units${at}. Looking for ${who}. ${o.heli ? 'Air support is overhead.' : 'Be careful.'}` : `Looking for ${who}${at}.`;
    case 'spotted': return o.on === 'car' ? pick([`We have ${who}${at}. In pursuit.`, `Suspect vehicle${at}. Following.`]) : pick([`Suspect on foot${at}.`, `I see them${at}. Moving in.`]);
    case 'lost': return pick([`Lost sight${at}. Search the area.`, `No visual. Last seen${at || ' near here'}.`]);
    case 'roadblock': return pick([`Road block is up${at}.`, `Blocking the road${at}.`]);
    case 'clear': return pick(['Nothing here. All units, stand down.', 'Search is over. Back on patrol.']);
  }
  return '';
}
/** A short line between songs. o: {hood, street, crimes: [{type, street}], weather, n}. Tells of the player's own crimes when there are any. */
export function newsLine(o) {
  const c = o.crimes?.[0], at = c?.street ? ` on ${c.street}` : o.hood ? ` in ${o.hood}` : '', pick = L => L[(o.n || 0) % L.length];
  if (c && CRIME[c.type]) { const t = CRIME[c.type]; return pick([`News: police are asking about ${t}${at}. If you saw it, call them. If you did it, turn us up.`, `${t[0].toUpperCase() + t.slice(1)}${at} today. Drive carefully out there.`, `Our traffic desk says to avoid the area${at}. The reason: ${t}.`]); }
  if (o.weather === 'rain' || o.weather === 'storm') return 'The roads are wet. Leave room, and leave your ego at home.';
  return pick([`Quiet${o.hood ? ` in ${o.hood}` : ' out there'} for now. More music.`, `A clear run${o.street ? ` along ${o.street}` : ''}, says our traffic desk. Enjoy it while it lasts.`, 'No news is good news. Here is another one.']);
}
