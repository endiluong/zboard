// Which part of the screen goes where, in order. To move a part, move its name; to leave it out, take it away.
// The parts themselves: parts/TopBar.jsx for the first two places, Board.jsx for the others.
export const topLayout = {
  top: ['back', 'logo', 'crumbs'],
  topRight: ['search', 'saved', 'history', 'theme', 'menu'],
};

export const layout = {
  sidebar: ['toolbar'],
  board: ['hint', 'selectBox', 'formatBar', 'coverPicker', 'drawing', 'contextMenu'], // on the canvas
  bottom: ['zoom'], // also on it, in the corner
  overlays: ['moveTo', 'imageEditor', 'ghost', 'saved', 'reader', 'player', 'picture', 'toast'],
};
