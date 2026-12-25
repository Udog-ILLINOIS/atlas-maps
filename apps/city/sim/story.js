// The story strand, as data. Two friends, one houseboat, one developer. Step kinds are run by loops.js.
// say: [who, line]. at: a place id. veh: spawned by the step or an earlier one under that key.
export const STORY = [
  { id: 'm1', name: 'Late Fees', giver: 'Dex', who: 'marisol', at: 'start', desc: 'Tidewater Towing has the logbook to your boat. Office hours are over.', reward: 800, steps: [
    { kind: 'enter', text: 'Get in the car', veh: { key: 'ride', type: 'sports', color: 0xe8583d, at: 'start', free: true }, say: [['Dex', 'Mari, I left you the red one by the kerb. Do not ask me whose it is.'], ['Marisol', 'Whose is it?'], ['Dex', 'What did I just say.']] },
    { kind: 'goto', at: 'lot', r: 9, text: 'Drive to Tidewater Towing', say: [['Dex', 'They towed the boat’s trailer with our logbook in it. Three hundred a day in late fees.'], ['Marisol', 'For a book.'], ['Dex', 'For a book that says we own the boat.']] },
    { kind: 'grab', at: 'lot', item: 'Logbook', text: 'Step out and take the logbook from the desk', say: [['Marisol', 'Door’s open. Nobody home.'], ['Dex', 'That’s how it starts in every story you tell.']], after: { stars: 2, say: [['Marisol', 'There is an alarm on the logbook. Who alarms a logbook?'], ['Dex', 'Somebody who wants the boat. Drive, Mari.']] } },
    { kind: 'lose', text: 'Lose the police', say: [['Dex', 'Get off the main road and out of sight. Once they lose you they only know where you were.']] },
    { kind: 'goto', at: 'boatyard', r: 10, text: 'Meet Dex at the boatyard', meet: true },
    { kind: 'talk', say: [['Dex', 'Look at that. Page one. Your grandmother’s handwriting.'], ['Marisol', '“Property of nobody who wears a tie.”'], ['Dex', 'So who is paying a tow yard to keep it?']] } ] },
  { id: 'm2', name: 'Cold Chain', giver: 'Dex', who: 'dex', at: 'icehouse', desc: 'Forty kilos of crab, a truck without cooling, and a restaurant with no patience.', reward: 1100, needs: ['m1'], steps: [
    { kind: 'enter', text: 'Get in the ice truck', veh: { key: 'truck', type: 'truck', color: 0xdfe9ec, at: 'icehouse', free: true }, say: [['Dex', 'Fulgencio, this truck is warm.'], ['Fulgencio', 'So drive like it is.']] },
    { kind: 'goto', at: 'oyster', r: 11, need: 'truck', timer: 270, text: 'Deliver the crab before it melts', care: true, say: [['Dex', 'Mari, if a truck full of crab rolls over, is it a crime or a buffet?'], ['Marisol', 'Slow for the corners, Dex.']] },
    { kind: 'talk', say: [['Maître d’', 'Mr. Vane’s party asked for these. He is buying the marina, you know. All of it.'], ['Dex', 'All of it. Huh.'], ['Dex', 'Mari? I found our tie.']] } ] },
  { id: 'm3', name: 'The Second Ledger', giver: 'Marisol', who: 'marisol', at: 'st3', desc: 'Palma Spirits washes Vane’s money. The proof is in the safe.', reward: 1500, needs: ['m2'], steps: [
    { kind: 'goto', at: 'st3', r: 13, text: 'Go to Palma Spirits', say: [['Marisol', 'One little liquor counter, nine million a year. That is a lot of rum.'], ['Dex', 'Wear the mask. You have a memorable face. That’s a compliment.']] },
    { kind: 'rob', store: 'st3', safe: true, text: 'Hold up the counter and open the safe' , say: [['Marisol', 'Nobody has to have a bad day. Except accounting.']] },
    { kind: 'lose', text: 'Lose the police' },
    { kind: 'goto', at: 'overlook', r: 10, meet: true, text: 'Bring the ledger to the Bayfront steps' },
    { kind: 'talk', say: [['Dex', 'He’s paid every slip on our dock to fall behind. Theirs, ours, the ferry guy’s.'], ['Marisol', 'He isn’t buying the marina. He’s sinking it, and buying the hole.']] } ] },
  { id: 'm4', name: 'Tailwind', giver: 'Dex', who: 'dex', at: 'gallery', desc: 'Vane’s courier leaves the sales gallery at the same time every day. Be behind him.', reward: 1600, needs: ['m3'], steps: [
    { kind: 'goto', at: 'gallery', r: 14, text: 'Drive to the Vane sales gallery', car: true, say: [['Marisol', 'Grey sedan. Not too near, not too far.'], ['Dex', 'Like a good neighbour.']] },
    { kind: 'follow', from: 'gallery', to: 'depot', veh: { key: 'courier', type: 'sedan', color: 0x7b8086 }, min: 9, max: 130, text: 'Follow the courier. Do not crowd him' },
    { kind: 'grab', at: 'depot', item: 'Courier case', text: 'Take the case from the drop' , say: [['Dex', 'He left it on the ground. Who leaves it on the ground?'], ['Marisol', 'Somebody being watched. Take it and go.']] },
    { kind: 'talk', say: [['Dex', 'Permits. Signed before the hearing. Dated for next month.'], ['Marisol', 'The man forges the future. I almost respect it.']] } ] },
  { id: 'm5', name: 'Closing Shift', giver: 'Marisol', who: 'marisol', at: 'depot', desc: 'Vane’s people want the case back. They brought friends.', reward: 2200, needs: ['m4'], steps: [
    { kind: 'goto', at: 'depot', r: 26, text: 'Go to the rail yard sheds', say: [['Marisol', 'They say they want to talk.'], ['Dex', 'How many of them want to talk?'], ['Marisol', 'Five.']] },
    { kind: 'fight', at: 'depot', n: 5, text: 'Deal with Vane’s crew', arm: true, after: { stars: 2 }, say: [['Foreman', 'Leave the case and walk.'], ['Marisol', 'I have never once walked when told.']] },
    { kind: 'lose', text: 'Clear out before anyone asks questions' },
    { kind: 'goto', at: 'sh1', r: 9, meet: true, text: 'Get back to the walk-up' },
    { kind: 'talk', say: [['Marisol', 'One of them had a boarding pass. Vane leaves tonight.'], ['Dex', 'By plane?'], ['Marisol', 'By car, to a boat. In the fastest thing he owns.'], ['Dex', 'Then let’s own it.']] } ] },
  { id: 'm6', name: 'High Tide', giver: 'Dex', who: 'dex', at: 'penthouse', desc: 'Take the car, cross the causeway, keep the marina.', reward: 6000, needs: ['m5'], both: true, steps: [
    { kind: 'enter', text: 'Take Vane’s Velaza from the valet', veh: { key: 'velaza', type: 'super', color: 0x141a24, at: 'penthouse' }, say: [['Dex', 'Keys are in it. Of course they are. Rich people trust valets more than lawyers.']], after: { stars: 2, say: [['Marisol', 'That’s a lot of sirens for one car.'], ['Dex', 'It’s a lot of car.']] } },
    { kind: 'goto', at: 'marina', r: 16, need: 'velaza', text: 'Get the Velaza across the causeway to the marina', hot: true, say: [['Marisol', 'His escape bag is on the back seat. Passport, cash, and a very small dog’s vaccination card.'], ['Dex', 'Is there a dog?'], ['Marisol', 'There is no dog.'], ['Dex', 'Check again.']] },
    { kind: 'lose', text: 'Shake the police before you go home', say: [['Dex', 'We are not leading them to the boat. Round the block. Any block.']] },
    { kind: 'goto', at: 'boatyard', r: 12, meet: true, text: 'Go home to the Promesa' },
    { kind: 'talk', say: [['Marisol', 'Hearing’s cancelled. It turns out you need the developer there.'], ['Dex', 'So we own a boat again.'], ['Marisol', 'We own a boat that doesn’t float, on a dock that’s ninety years old.'], ['Dex', '“Property of nobody who wears a tie.”'], ['Marisol', 'Hand me the paint.']] } ] },
];
export const CLERK = { hello: ['Colada? Two dollars.', 'What can I get you?', 'We have pastelitos, still warm.', 'If it’s the lottery, the machine is down.'], scared: ['Okay, okay! Take it easy!', 'It’s your money. It was always your money.', 'I just work Tuesdays!'], alarm: ['You picked the wrong window!', 'I pressed it. I’m sorry. I’m not that sorry.'], done: ['That’s all there is, I swear on the espresso machine.'] };
export const FARES = [['Airport? No. Anywhere with a breeze.', 'Keep it smooth, I’m holding soup.'], ['My sister is getting married in ten minutes. Not to who we thought.', 'You drive like my father. Relax, it’s a compliment.'], ['Follow the smell of the bakery.', 'Is that siren for you?'], ['I have a plant. It gets carsick.', 'Left here. The other left.']];
export const PARCELS = ['a birthday cake', 'six live lobsters', 'a trombone', 'someone’s wedding rings', 'a box marked “do not hum”', 'two hundred pastelitos', 'a framed photo of a pelican'];
