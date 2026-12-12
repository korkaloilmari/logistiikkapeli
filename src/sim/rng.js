// Siemennetty satunnaislukugeneraattori (mulberry32).
// Tila on pelkkä uint32-luku, joten se sarjallistuu ja on deterministinen.

/** Palauttaa seuraavan luvun [0,1) ja uuden tilan. */
export function mulberry32Next(s) {
  s = (s + 0x6D2B79F5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

/** Luo erillisen generaattorin (esim. karttageneraattorille). */
export function makeRng(seed) {
  let s = (seed >>> 0) ^ 0x9E3779B9;
  const next = () => {
    const [v, ns] = mulberry32Next(s);
    s = ns;
    return v;
  };
  next.range = (a, b) => a + (b - a) * next();
  next.int = (a, b) => a + Math.floor(next() * (b - a + 1)); // a..b mukaan lukien
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  };
  return next;
}

/** Pelitilan RNG: tila tallessa state.rng (uint32). */
export function rand(state) {
  const [v, ns] = mulberry32Next(state.rng);
  state.rng = ns;
  return v;
}

export function randRange(state, a, b) {
  return a + (b - a) * rand(state);
}
