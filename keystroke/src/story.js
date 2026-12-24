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
  { name: 'Desk', size: '18 mm', hold: 0 },
  { name: 'Pixels', size: '0.1 mm', hold: 1.07 },
  { name: 'Browser', size: 'Software has no size', hold: 2.12 },
  { name: 'Operating system', size: 'Software has no size', hold: 3.03 },
  { name: 'Processor', size: '10 mm', hold: 4.0 },
  { name: 'Wiring', size: '0.004 mm', hold: 5.08 },
  { name: 'Byte', size: '0.002 mm', hold: 6.0 },
  { name: 'Transistor', size: '0.000015 mm', hold: 6.92 },
  { name: 'Atoms', size: '0.0000002 mm', hold: 7.36 },
];

export const SCRIPT = [
  () => ['', ''],
  (L) => [
    `Your ${q(L)} is ${L.dark} dark pixels`,
    'Each pixel is three tiny lights: red, green and blue. All three on looks white. The letter is where they go out.',
    'Press a pixel to switch it, or drag to draw.',
  ],
  (L) => [
    `The browser draws ${the(L)} from ${L.points} points`,
    'It finds the outline in a font, then works out which pixels fall inside. The steps around it are this page’s own boxes, one inside the next.',
    'Pull the edge of the letter. It’s soft.',
  ],
  (L) => [
    L.hid === null ? 'Keyboards only send numbers' : `Keyboards send ${L.hid}, not ${the(L)}`,
    `Keys only have numbers. The operating system looks yours up in a table${
      L.shifted ? ', sees that Shift is down' : ''
    }, finds ${the(L)}, and passes it to the browser. Every other program is waiting for its turn.`,
    'Grab the dial and spin it. It always finds your key again.',
  ],
  (L) => [
    'All of that runs on this chip',
    `A processor takes one small step at a time, billions of times a second. Some of those steps are busy with your ${q(L)}.`,
    'Your pointer is a lamp. Tap to send work across the chip.',
  ],
  () => [
    'Down through the wiring',
    'More than a dozen layers of copper, thick at the top and finer the deeper you go. Each bright pulse is a bit on its way.',
    'Tap to send a wave of current down through the layers.',
  ],
  (L) => {
    const n = L.bits.length;
    const parts = L.bits.map((b, i) => (b ? 2 ** (n - 1 - i) : 0)).filter(Boolean);
    return [
      `Here, ${the(L)} is the number ${L.unit}`,
      `Each window is one bit, and lit means on. ${
        parts.length > 1 ? `Add up the lit ones: ${parts.join(' + ')}.` : 'Only one is lit.'
      } Next stop: the 32.`,
      'Tap a window to flip it. A different number is a different letter.',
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
      L.twin
        ? 'Tap the gold gate to switch it. Drag to walk around it.'
        : 'Drag to walk around it.',
    ];
  },
  (L) => [
    'And this is what it’s made of',
    `Silicon atoms, held in a grid that repeats every 0.54 millionths of a millimetre. The rare gold ones are another element, mixed in on purpose to tune how it conducts. Everything your ${q(L)} did rests on this.`,
    'Move through the atoms and they give way.',
  ],
];
