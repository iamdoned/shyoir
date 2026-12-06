// Helper's control panel (used on /admin and as an overlay on /stage).
// "다음" advances all characters together to the next step of the score.
// Group switches decide who may sing — teach root (KeKe) → fifth (Bob) → third (Tori), then everyone.
// Keyboard / presentation clicker: → ↓ Space PageDown = next, ← ↑ PageUp = previous,
// 1 = root only, 2 = + fifth, 3 = everyone, 0 = nobody.

import { GROUPS, PRACTICE_ORDER, STEPS } from '../shared/score.ts';
import type { GroupCrowd } from '../shared/protocol.ts';
import './controls.css';

export interface Controls {
  setStep(i: number): void;
  setCrowd(groups: GroupCrowd[], total: number): void;
  setActive(active: boolean[]): void;
}

/** Presets in teaching order: [label, groups on]. */
const PRESETS: [string, number[]][] = [
  [`1 ${GROUPS[PRACTICE_ORDER[0]].part}만`, PRACTICE_ORDER.slice(0, 1)],
  [`2 + ${GROUPS[PRACTICE_ORDER[1]].part}`, PRACTICE_ORDER.slice(0, 2)],
  ['3 모두', PRACTICE_ORDER],
  ['0 모두 끄기', []],
];

export function mountControls(
  root: HTMLElement,
  goTo: (i: number) => void,
  setGroups?: (active: boolean[]) => void,
): Controls {
  let current = 0;
  let active = GROUPS.map(() => true);
  root.classList.add('controls');
  root.innerHTML = `
    ${
      setGroups
        ? `<div class="ctl-groups">
        ${PRACTICE_ORDER.map((gi) => {
          const g = GROUPS[gi];
          return `<button type="button" class="ctl-group" data-g="${gi}" style="--c:${g.color}">
            <b>${g.character}</b><small>${g.part}</small><i></i></button>`;
        }).join('')}
      </div>
      <div class="ctl-presets">
        ${PRESETS.map(([label], i) => `<button type="button" data-p="${i}">${label}</button>`).join('')}
      </div>`
        : ''
    }
    <div class="ctl-row">
      <button class="ctl-prev" type="button" aria-label="이전">◀</button>
      <button class="ctl-next" type="button">
        <span class="ctl-next-label">다음</span>
        <span class="ctl-next-chord"></span>
      </button>
    </div>
    <div class="ctl-steps">
      ${STEPS.map(
        (s, i) => `<button type="button" class="ctl-step" data-i="${i}">
          <span class="bar">${s.bar}</span><span class="chord">${s.label}</span>${s.richHint ? '<span class="rich">✦</span>' : ''}
        </button>`,
      ).join('')}
    </div>
    <div class="ctl-crowd"></div>
  `;
  const next = () => goTo((current + 1) % STEPS.length);
  const prev = () => goTo((current - 1 + STEPS.length) % STEPS.length);
  root.querySelector('.ctl-next')!.addEventListener('click', next);
  root.querySelector('.ctl-prev')!.addEventListener('click', prev);
  root.querySelectorAll<HTMLButtonElement>('.ctl-step').forEach((b) =>
    b.addEventListener('click', () => goTo(Number(b.dataset.i))),
  );

  const preset = (i: number) => setGroups?.(GROUPS.map((g) => PRESETS[i][1].includes(g.id)));
  root.querySelectorAll<HTMLButtonElement>('.ctl-group').forEach((b) =>
    b.addEventListener('click', () => {
      const gi = Number(b.dataset.g);
      setGroups?.(active.map((on, i) => (i === gi ? !on : on)));
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) =>
    b.addEventListener('click', () => preset(Number(b.dataset.p))),
  );

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) {
      e.preventDefault();
      next();
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
      e.preventDefault();
      prev();
    } else if (setGroups && ['1', '2', '3', '0'].includes(e.key)) {
      preset(e.key === '0' ? 3 : Number(e.key) - 1);
    }
  });

  return {
    setStep(i) {
      current = i;
      root.querySelectorAll('.ctl-step').forEach((b, j) => {
        b.classList.toggle('current', j === i);
        b.classList.toggle('upcoming', j === (i + 1) % STEPS.length);
      });
      const n = STEPS[(i + 1) % STEPS.length];
      root.querySelector('.ctl-next-chord')!.textContent = `→ ${n.bar}마디 · ${n.label}`;
    },
    setCrowd(groups, total) {
      root.querySelector('.ctl-crowd')!.innerHTML =
        `<span class="total">접속 ${total}명</span>` +
        PRACTICE_ORDER.map(
          (i) =>
            `<span class="grp" style="--c:${GROUPS[i].color}"><i></i>${GROUPS[i].character} ${groups[i]?.singing ?? 0}/${groups[i]?.members ?? 0}</span>`,
        ).join('');
    },
    setActive(a) {
      active = GROUPS.map((_, i) => a[i] === true);
      root.querySelectorAll<HTMLButtonElement>('.ctl-group').forEach((b) =>
        b.setAttribute('aria-pressed', String(active[Number(b.dataset.g)])),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => {
        const on = PRESETS[Number(b.dataset.p)][1];
        b.classList.toggle('current', GROUPS.every((g) => active[g.id] === on.includes(g.id)));
      });
    },
  };
}
