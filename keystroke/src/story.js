// The words. Every line is about the letter that was pressed.
const NAMES = {
  ' ': 'space',
  '.': 'full stop',
  ',': 'comma',
  "'": 'apostrophe',
  '"': 'quote mark',
  '-': 'hyphen',
  _: 'underscore',
  '`': 'backtick',
  ':': 'colon',
  ';': 'semicolon',
  '|': 'vertical bar',
};
const q = (L) => NAMES[L.char] ?? L.char; // after "your"
const the = (L) => (NAMES[L.char] ? `the ${NAMES[L.char]}` : L.char);

export const STOPS = [
  { name: 'Keyboard', size: '18 mm', hold: 0 },
  { name: 'Pixels', size: '0.1 mm', hold: 1.07 },
  { name: 'Browser', size: 'Software has no size', hold: 2.12 },
  { name: 'Operating system', size: 'Software has no size', hold: 3.03 },
  { name: 'Processor', size: '10 mm', hold: 4.0 },
  { name: 'Wiring', size: '0.004 mm', hold: 5.08 },
  { name: 'Byte', size: '0.002 mm', hold: 6.0 },
  { name: 'Transistor', size: '0.000015 mm', hold: 6.92 },
];

export const SCRIPT = [
  () => ['', ''],
  (L) => [
    `Your ${q(L)} is ${L.dark} dark pixels`,
    'Each pixel is three tiny lights: red, green and blue. All three on looks white. The letter is where they go out.',
  ],
  (L) => [
    `The browser draws ${the(L)} from ${L.points} points`,
    'It finds the outline in a font, then works out which pixels fall inside. The steps around it are this page’s own boxes, one inside the next.',
  ],
  (L) => [
    L.hid === null ? 'Keyboards only send numbers' : `Keyboards send ${L.hid}, not ${the(L)}`,
    `Keys only have numbers. The operating system looks yours up in a table${
      L.shifted ? ', sees that Shift is down' : ''
    }, finds ${the(L)}, and passes it to the browser. Every other program is waiting for its turn.`,
  ],
  (L) => [
    'All of that runs on this chip',
    `A processor takes one small step at a time, billions of times a second. Some of those steps are busy with your ${q(L)}.`,
  ],
  () => [
    'Down through the wiring',
    'More than a dozen layers of copper, thick at the top and finer the deeper you go. Each bright pulse is a bit on its way.',
  ],
  (L) => {
    const n = L.bits.length;
    const parts = L.bits.map((b, i) => (b ? 2 ** (n - 1 - i) : 0)).filter(Boolean);
    return [
      `Here, ${the(L)} is the number ${L.unit}`,
      `Each window is one bit, and lit means on. ${
        parts.length > 1 ? `Add up the lit ones: ${parts.join(' + ')}.` : 'Only one is lit.'
      } Next stop: the 32.`,
    ];
  },
  (L) => {
    const on = !!L.bit5;
    const twin = L.twin
      ? ` That 32 is the only difference between ${L.twin.toLowerCase()} and ${L.twin.toUpperCase()}.`
      : '';
    return [
      on ? 'One switch, on' : 'One switch, off',
      on
        ? `This transistor stands for the 32 in your ${q(L)}. Voltage on the gold gate lets electrons cross the silicon.${twin}`
        : `Your ${q(L)} has no 32 in it, so the gate stays dark and the electrons can’t cross.${twin}`,
    ];
  },
];
