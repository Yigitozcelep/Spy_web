// Skor tablosu. Yalnızca oyun bitince (store.finishGame) ya da "Son oyunun sonucu" ile açılır.

import { h, button, icon } from './dom.js';

function confetti() {
  const box = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 14; i++) box.appendChild(h('i', { class: `confetti__bit confetti__bit--${i % 7}` }));
  return box;
}

export function scoresScreen(ctx) {
  return function render(root, params) {
    const result = params && params.result;
    const celebrate = !!(params && params.celebrate);
    const rows = Array.isArray(result && result.rows) ? result.rows : [];
    const winners = rows.filter((row) => row.winner);

    let headline;
    if (winners.length === 0) headline = 'Kimse puan alamadı';
    else if (winners.length === 1) headline = `Kazanan: ${winners[0].name}`;
    else if (winners.length <= 3) headline = `Kazananlar: ${winners.map((row) => row.name).join(', ')}`;
    else headline = `${winners.length} kişi birinciliği paylaştı`;

    const tbody = h('tbody');
    for (const row of rows) {
      tbody.appendChild(
        h(
          'tr',
          {
            class: row.winner ? 'is-winner' : '',
            testid: 'scores-row',
            dataset: {
              index: row.index,
              points: row.points,
              spyRounds: row.spyRounds,
              wins: row.wins,
              winner: !!row.winner,
            },
          },
          h('td', { class: 'scores__rank', text: String(row.rank) }),
          h('th', { class: 'scores__name', scope: 'row' }, h('span', { text: row.name }), row.winner ? icon('star', 16) : null),
          h('td', { class: 'scores__num scores__num--points', text: String(row.points) }),
          h('td', { class: 'scores__num', text: String(row.spyRounds) }),
          h('td', { class: 'scores__num', text: String(row.wins) }),
        ),
      );
    }

    const table = h(
      'table',
      { class: 'scores', testid: 'scores-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col', class: 'scores__rank', 'aria-label': 'Sıra', text: '#' }),
          h('th', { scope: 'col', class: 'scores__name', text: 'İsim' }),
          h('th', { scope: 'col', class: 'scores__num', text: 'Puan' }),
          h('th', { scope: 'col', class: 'scores__num', text: 'Casus olduğu tur' }),
          h('th', { scope: 'col', class: 'scores__num', text: 'Kazandığı tur' }),
        ),
      ),
      tbody,
    );

    const roundsPlayed = Number.isInteger(result && result.rounds) ? result.rounds : 0;
    root.append(
      h(
        'div',
        { class: `winner ${winners.length ? 'winner--has' : ''} ${celebrate ? 'winner--celebrate' : ''}`.trim() },
        winners.length ? confetti() : null,
        h('span', { class: 'winner__badge' }, icon('star', 30)),
        h('p', { class: 'winner__eyebrow', text: celebrate ? 'Oyun bitti' : 'Son oyunun sonucu' }),
        h('h1', { class: 'winner__title', text: headline }),
        h('p', { class: 'hint hint--center', text: `Sonucu kaydedilen tur: ${roundsPlayed}` }),
      ),
      table,
      h('p', { class: 'hint', text: 'Puan: casusun kazandığı her tur, o turun casuslarına +1.' }),
      h('div', { class: 'grow' }),
      h(
        'div',
        { class: 'actions actions--sticky' },
        button('Ana ekrana dön', { kind: 'primary', testid: 'scores-home', onClick: () => ctx.navigate('home') }),
      ),
    );
  };
}
