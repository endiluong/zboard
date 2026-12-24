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
  const loading = sync.load('b', ask('load'));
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
  const loading = sync.load('b', ask('load'));
  const saves = [
    sync.save({ ids: ['a'], patches: [{ id: 'a', x: 5 }] }, ask('move')),
    sync.save({ ids: ['n'], made: new Map([['n', card('n')]]) }, ask('make')),
    sync.save({ ids: ['z'], gone: ['z'] }, ask('delete')),
    sync.save({ ids: ['r'], made: new Map([['r', { id: 'r', board_id: 'b', from_card: 'a', to_card: 'n' }]]) }, ask('arrow')),
  ];
  sent[1].resolve({ cards: [] });
  sent[2].resolve({ cards: [card('n', { child: { id: 'inner' } })] });
  sent[3].resolve({});
  sent[4].resolve({ arrow: { id: 'r', board_id: 'b', from_card: 'a', to_card: 'n', color: 'red' } });
  await Promise.all(saves);
  sent[0].resolve({ cards: [card('a'), card('z')], arrows: [] }); // read before all of them
  const board = await loading;
  check('a load that was asked before a save ended still has it', board.cards, [card('a', { x: 5 }), card('n', { child: { id: 'inner' } })]);
  check('arrows too', board.arrows, [{ id: 'r', board_id: 'b', from_card: 'a', to_card: 'n', color: 'red' }]);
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
{
  const { sent, ask, names } = server();
  const sync = createSync();
  sync.save({ ids: ['n'], made: new Map([['n', card('n')]]) }, ask('make'));
  let known = false;
  sync.save({ ids: ['n'], patches: [{ id: 'n', child: { title: 'Name' } }] }, () => (known ? ask('name')() : null));
  sync.flush();
  await tick();
  check("a save that can't be made yet is not lost when the page closes and stays after all", names(), 'make');
  known = true;
  sent[0].resolve({ cards: [card('n')] });
  await tick();
  check('it goes in its turn', names(), 'make name');
}
{
  const { sent, ask } = server();
  const sync = createSync();
  check('nothing on its way: nothing to wait for', sync.ended(), null);
  sync.save({ ids: ['a', 'm'], patches: [{ id: 'a', x: 7 }, { id: 'm', board_id: 'other' }] }, ask('move')).catch(() => {});
  sync.save({ ids: ['n'], made: new Map([['n', card('n')]]) }, ask('make'));
  const cards = (id, ...had) => sync.over({ cards: had, arrows: [] }, id).cards.map((c) => `${c.id}${c.x}`).join();
  check('a board that is opened again shows what is being saved, without the card that moves away', cards('b', card('a'), card('m')), 'a7,n0');
  check('and another board has none of its new cards', cards('other', card('z', { board_id: 'other' })), 'z0');
  let over = false;
  sync.ended().then(() => (over = true));
  sent[0].reject(new Error('no'));
  await tick();
  check('waiting for the saves takes them all', over, false);
  sent[1].resolve({ cards: [] });
  await tick();
  check('whether they worked or not', over, true);
}
{
  const { sent, ask, names } = server();
  const sync = createSync();
  const older = sync.save({ ids: ['a'], patches: [{ id: 'a', x: 1, data: { t: 'old' } }] }, ask('older'));
  const newer = sync.save({ ids: ['a'], patches: [{ id: 'a', data: { t: 'new' } }] }, ask('newer'));
  sync.flush(); // before a download: the page stays
  await tick();
  check('sent side by side when the page may close', names(), 'older newer');
  sent[1].resolve({ cards: [card('a', { x: 1, data: { t: 'new' } })] });
  await newer;
  check('the newer one, answered first, still shows over the older one', sync.shown(card('a')).data.t, 'new');
  sent[0].resolve({ cards: [card('a', { x: 1, data: { t: 'old' } })] });
  const [late] = (await older).cards;
  check('and the late answer does not take it back', sync.shown(late).data.t, 'new');
  check('after that the server has the word', sync.shown(card('a', { data: { t: 'server' } })).data.t, 'server');
}
{
  const { sent, ask } = server();
  const sync = createSync();
  let answer;
  const loading = sync.load('b', () => new Promise((resolve) => (answer = resolve))); // its answer takes very long
  const move = sync.save({ ids: ['a'], patches: [{ id: 'a', x: 1 }] }, ask('move'));
  sent[0].resolve({ cards: [] });
  await move;
  const x = async (load) => (await load).cards[0].x;
  check('a load that began after a save has the word', await x(sync.load('b', async () => ({ cards: [card('a', { x: 99 })], arrows: [] }))), 99);
  answer({ cards: [card('a')], arrows: [] });
  check('one that began before it does not take it back', await x(loading), 1);
}
{
  const { sent, ask } = server();
  const sync = createSync();
  const name = sync.save({ ids: ['b'], patches: [{ id: 'b', title: 'New' }] }, ask('name'));
  const old = { cards: [], arrows: [], board: { id: 'b', title: 'Old' }, breadcrumbs: [{ id: 'root', title: 'Home' }, { id: 'b', title: 'Old' }] };
  const names = async () => {
    const d = await sync.load('b', async () => old);
    return [d.board, ...d.breadcrumbs].map((b) => b.title).join();
  };
  check('a load keeps the name that the board is getting', await names(), 'New,Home,New');
  check('so does the card that opens it', sync.shown(card('k', { child: { id: 'b', title: 'Old', count: 2 } })).child.title, 'New');
  sent[0].resolve({});
  await name;
  check('and then the server has the word', await names(), 'Old,Home,Old');
}
{
  const { sent, ask, names } = server();
  const sync = createSync();
  const onCard = card('k', { child: { id: 'b', title: 'Old' } });
  const bar = sync.save({ ids: ['b'], patches: [{ id: 'b', title: 'From the bar' }] }, ask('bar'));
  sync.save({ ids: ['k', 'b'], patches: [{ id: 'k', child: { title: 'From the card' } }, { id: 'b', title: 'From the card' }] }, ask('card'));
  await tick();
  check('a board named in the top bar and then on its card: the last name shows', sync.shown(onCard).child.title, 'From the card');
  check('and is sent last', names(), 'bar');
  sent[0].resolve({});
  await bar;
  await tick();
  check('once the first is answered', names(), 'bar card');
}
check('a change merges the data and the board inside', patched({ id: 'a', data: { t: 1 }, child: { id: 'i', title: 'x' } }, { x: 2, child: { title: 'y' } }), { id: 'a', data: { t: 1 }, child: { id: 'i', title: 'y' }, x: 2 });
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
