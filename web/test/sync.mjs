// Checks the saving rules (src/sync.js) without a browser: what shows while saves are on their way, and their order.
//   node web/test/sync.mjs
import { createSync, patched } from '../src/sync.js';

let fails = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` (${JSON.stringify(got)}, not ${JSON.stringify(want)})`}`);
};
const tick = () => new Promise((r) => setTimeout(r));
// A server that answers when told to. sent: the requests in the order they came.
function server() {
  const sent = [];
  const ask = (name) => () => new Promise((resolve, reject) => sent.push({ name, resolve, reject }));
  return { sent, ask, names: () => sent.map((s) => s.name).join(' ') };
}
const card = (id, more) => ({ id, board_id: 'b', x: 0, data: {}, ...more });

{
  const { sent, ask, names } = server();
  const sync = createSync();
  const one = sync.save({ ids: ['a'], patches: [{ id: 'a', x: 1, data: { t: 'one' } }] }, ask('one'));
  sync.save({ ids: ['a', 'c'], patches: [{ id: 'a', data: { u: 'two' } }] }, ask('two')).catch(() => {});
  sync.save({ ids: ['b'], patches: [{ id: 'b', x: 9 }] }, ask('other'));
  await tick();
  check('saves of one card wait for each other, others do not', names(), 'one other');
  check("another tab's change keeps what is being saved here", sync.shown(card('a', { color: 'red' })), card('a', { x: 1, data: { t: 'one', u: 'two' }, color: 'red' }));
  sent[0].resolve({ cards: [card('a', { x: 1, data: { t: 'one' } })] });
  const { cards } = await one;
  check('an older answer keeps the newer change', sync.shown(cards[0]), card('a', { x: 1, data: { t: 'one', u: 'two' } }));
  await tick();
  check('and lets the next one go', names(), 'one other two');
  sent[2].reject(new Error('no'));
  await tick();
  check('a save that failed is no longer shown', sync.shown(card('a')), card('a'));
}
{
  const { sent, ask, names } = server();
  const sync = createSync();
  const made = sync.save({ ids: ['n'], made: new Map([['n', card('n')]]) }, ask('make'));
  sync.save({ ids: ['n'], patches: [{ id: 'n', child: { title: 'Name' } }] }, ask('name'));
  const loading = sync.load(ask('load'));
  sent[1].resolve({ cards: [card('old')], arrows: [] });
  const board = await loading;
  check('a load keeps a card that is still being made, as it shows', board.cards, [card('old'), card('n', { child: { title: 'Name' } })]);
  check('its answer can be waited for', sync.making('n') !== undefined && sync.making('old') === undefined, true);
  sent[0].reject(new Error('no'));
  await made.catch(() => {});
  await tick();
  check('a save goes on when the one before it failed', names(), 'make load name');
}
{
  const { sent, ask } = server();
  const sync = createSync();
  const loading = sync.load(ask('load'));
  const saves = [
    sync.save({ ids: ['a'], patches: [{ id: 'a', x: 5 }] }, ask('move')),
    sync.save({ ids: ['n'], made: new Map([['n', card('n')]]) }, ask('make')),
    sync.save({ ids: ['z'], gone: ['z'] }, ask('delete')),
    sync.save({ ids: ['r'], made: new Map([['r', { id: 'r', from_card: 'a', to_card: 'n' }]]) }, ask('arrow')),
  ];
  sent[1].resolve({ cards: [] });
  sent[2].resolve({ cards: [card('n', { child: { id: 'inner' } })] });
  sent[3].resolve({});
  sent[4].resolve({ arrow: { id: 'r', from_card: 'a', to_card: 'n', color: 'red' } });
  await Promise.all(saves);
  sent[0].resolve({ cards: [card('a'), card('z')], arrows: [] }); // read before all of them
  const board = await loading;
  check('a load that was asked before a save ended still has it', board.cards, [card('a', { x: 5 }), card('n', { child: { id: 'inner' } })]);
  check('arrows too', board.arrows, [{ id: 'r', from_card: 'a', to_card: 'n', color: 'red' }]);
  check('after it the server has the word again', sync.shown(card('a')), card('a'));
}
{
  const { sent, ask, names } = server();
  const sync = createSync();
  const gone = sync.save({ ids: ['a'], gone: ['a'] }, ask('delete'));
  sync.save({ ids: ['a'], made: new Map() }, ask('restore'));
  check('a deleted card does not come back', sync.shown(card('a')) === undefined, true);
  sync.flush();
  await tick();
  check('a page that closes sends what still waits', names(), 'delete restore');
  sent[0].resolve({});
  await gone;
  check('undo of a delete shows it', sync.shown(card('a')), card('a'));
}
check('a change merges the data and the board inside', patched({ id: 'a', data: { t: 1 }, child: { id: 'i', title: 'x' } }, { x: 2, child: { title: 'y' } }), { id: 'a', data: { t: 1 }, child: { id: 'i', title: 'y' }, x: 2 });
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
