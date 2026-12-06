// world/park/plan.js — Lumen Park layout constants (park-local metres: origin = park centre, +X east, +Z south, y = 0 ground).
export const P = {
  RF: 15.4, NSEG: 48,                       // perimeter fence radius / segments (segments 23+24 are the west gate)
  arch: { x: -15.3, half: 2.4 },
  fountain: { x: -3.5, z: 0 },
  wheel: { x: 5, z: 0, R: 7, hubY: 9.75, drop: 2.45, n: 8, period: 70, rimX: 0.95, pad: { x: 2.85, z: 0, r: 0.75 } },
  carousel: {
    x: -7.5, z: -6.5, R: 4, n: 8, seatR: 3.0, period: 30, deckY: 0.35, seatY: 1.06, seatBack: 0.45, bobAmp: 0.1, bobW: 1.5,
    pad: { x: -7.5 - 0.6 * 4.95, z: -6.5 + 0.8 * 4.95, r: 0.75 },
  },
  coaster: { pad: { x: 0.75, z: -8.5, r: 0.75 }, seat: -0.35 },   // boarding pad on the ground by the low north stretch of track
  booth: { x: -7, z: 9.5 },                 // balloon-pop booth, front faces north (-Z)
};
export const PAL = {
  red: 0xe23d3d, cream: 0xfff1d6, gold: 0xffc83a, teal: 0x2fb5a8, blue: 0x3f7fd9, pink: 0xff7fb5, purple: 0x8a5fd0,
  green: 0x57b85a, orange: 0xff9a3c, white: 0xffffff, wood: 0x9a744c, wood2: 0x6b4a32, stone: 0xb9b2a4, navy: 0x27306b,
};
export const BULBS = [0xfff2c0, 0xff8fc8, 0x7fe6ff, 0xffd24a, 0x9dff9a];
export const BRIGHT = [0xe23d3d, 0xff9a3c, 0xffd23a, 0x57b85a, 0x2fb5a8, 0x3f7fd9, 0x8a5fd0, 0xff7fb5];
