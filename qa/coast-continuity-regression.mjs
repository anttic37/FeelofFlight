import assert from 'node:assert/strict';
import { heightAt, setTerrainSeed } from '../src/heightcore.js';

// Locate the outer -6 m shelf crossing through the PUBLIC height function.
// The previous generator jumped ~4.7 m here; a visual water mask hid nothing.
// Tightening the probe must converge, including across worker-used seed states.
let samples = 0, maxJump = 0, maxFineJump = 0;
for (const seed of [0, 1, 2, 1234, 4294967295]) {
  setTerrainSeed(seed);
  for (let i = 0; i < 144; i++) {
    const a = i * Math.PI * 2 / 144, dx = Math.cos(a), dz = Math.sin(a);
    let bracket = null, last = heightAt(0, 0);
    for (let r = 50; r <= 7800; r += 50) {
      const h = heightAt(dx * r, dz * r);
      if (last > -6 && h <= -6) bracket = [r - 50, r];
      last = h;
    }
    assert.ok(bracket, `Missing shelf crossing: ${seed}/${i}`);
    let [lo, hi] = bracket;
    for (let j = 0; j < 42; j++) {
      const r = (lo + hi) / 2;
      if (heightAt(dx * r, dz * r) > -6) lo = r; else hi = r;
    }
    const r = (lo + hi) / 2;
    const jump = e => Math.abs(heightAt(dx * (r-e), dz * (r-e)) - heightAt(dx * (r+e), dz * (r+e)));
    const wide = jump(.01), fine = jump(.001);
    assert.ok(fine < .005, `Shelf discontinuity ${fine}m: ${seed}/${i}`);
    assert.ok(fine < wide * .12 + 1e-7, 'Height difference must shrink with sample spacing');
    maxJump = Math.max(maxJump, wide); maxFineJump = Math.max(maxFineJump, fine); samples++;
  }
}
console.log(JSON.stringify({pass:true, samples, maxJumpAt2cm:maxJump, maxJumpAt2mm:maxFineJump},null,2));
