// What a new visitor finds on Home: a made-up moodboard, the one in zboard-core's README
// (its example/moodboard.tsx, where these pictures are drawn), with ZBoard's own cards.
import cabin from './moodboard/cabin.png?inline';
import cloth from './moodboard/cloth.png?inline';
import lake from './moodboard/lake.png?inline';
import woods from './moodboard/woods.png?inline';

const PICTURES = { cabin, cloth, lake, woods };

function pictureBlob(dataUrl) {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: 'image/png' });
}

const picture = (name, x, y, w, caption = '') => ({ type: 'image', x, y, w, picture: name, data: { caption } });
const note = (html, x, y, w, color = null) => ({ type: 'note', x, y, w, color, data: { html } });
const colour = (hex, name, x) => ({ type: 'color', x, y: 340, w: 102, data: { hex, name } });

const WINDOW = note('<p>One big window, facing west.</p>', 330, 530, 250, '#f6c9a8');
const LAMPS = note('<p>Lamps low, never from the ceiling.</p>', 690, 515, 190, '#fff1d6');
const CARDS = [
  note('<h2>Cabin by the lake</h2><p>Small, warm, lots of evening light.</p>', 0, 0, 250),
  picture('lake', 0, 110, 250),
  {
    type: 'todo',
    x: 0,
    y: 325,
    w: 250,
    data: {
      title: 'This week',
      items: [
        { id: 'wood', text: 'Pick the wood', done: true },
        { id: 'windows', text: 'Window sizes', done: true },
        { id: 'lamps', text: 'Lamps for the porch', done: false },
        { id: 'stove', text: 'Ask about the stove', done: false },
      ],
    },
  },
  picture('cabin', 290, 0, 330),
  colour('#f6c9a8', 'Evening', 290),
  colour('#7a8fa6', 'Lake', 404),
  colour('#22343c', 'Stove', 518),
  WINDOW,
  picture('woods', 660, 0, 220),
  picture('cloth', 660, 310, 220, 'For the bench'),
  LAMPS,
  picture('lake', 920, 90, 190, 'From the porch'),
  note('<h2>Stove</h2><p>Black, with a glass door.</p>', 920, 290, 190),
];

// addPicture(blob, name) keeps a picture and gives back its file row.
export async function putMoodboard(store, addPicture) {
  const files = {};
  for (const [name, dataUrl] of Object.entries(PICTURES)) files[name] = await addPicture(pictureBlob(dataUrl), `${name}.png`);
  const made = store.createCards(
    'root',
    CARDS.map(({ picture: name, ...card }) => (name ? { ...card, data: { ...card.data, fileId: files[name].id } } : card))
  );
  store.createArrow('root', { from_card: made[CARDS.indexOf(LAMPS)].id, to_card: made[CARDS.indexOf(WINDOW)].id });
  store.db.exec('DELETE FROM history'); // the history starts with what the visitor does
}
