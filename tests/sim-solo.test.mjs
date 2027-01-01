// The city while it is being built: the player and the car, nobody else (sim option solo).
import test from 'node:test'; import assert from 'node:assert/strict'; import { free, drive } from './sim-live.mjs';
test('alone: no traffic, people, police, jobs or money; the car drives, can be left and taken again', async () => {
  const L = await free('chicago', { seed: 3, solo: true }), { sim } = L, S = sim.state, p = S.player, v = sim.playerVehicle, x0 = v.x, z0 = v.z, cash = p.money;
  const ok = when => { assert.equal(sim.traffic.cars.length, 0, when); assert.equal(S.peds.length, 0, when); assert.equal(sim.police.units.length, 0, when); assert.equal(S.wanted.stars, 0, when); assert.ok(!S.mission && !S.encounter && !S.prompt, when); };
  await drive(L, 6, { aimYaw: v.heading, throttle: 1, attack: true }, () => ok('driving')); assert.ok(Math.hypot(v.x - x0, v.z - z0) > 20, 'the car did not move'); assert.equal(S.stats.shots, 0);
  await drive(L, 3, { aimYaw: v.heading, brake: 1 }); const tap = () => drive(L, 1 / 60, { aimYaw: 0, enter: true }); let t = 0; await tap(); assert.equal(p.vehicle, null, 'still in the car'); await drive(L, 2, { aimYaw: 0, attack: true }, () => ok('on foot'));
  for (; p.vehicle === null && t < 5; t++) await tap(), await drive(L, 2.5, { aimYaw: 0 }); assert.equal(p.vehicle, v.id, 'the own car cannot be entered again'); assert.equal(p.money, cash);
});
test('not alone (the default): the street fills', async () => { const L = await free('chicago', { seed: 3 }); await drive(L, 3, { aimYaw: 0 }); assert.ok(L.sim.traffic.cars.length > 3); assert.ok(L.sim.state.peds.length > 3); });
