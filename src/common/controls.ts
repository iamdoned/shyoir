// Helper's control panel (used on /admin and as an overlay on /stage).
// "다음" advances all characters together to the next step of the score.
// Keyboard / presentation clicker: → ↓ Space PageDown = next, ← ↑ PageUp = previous.

import { STEPS } from '../shared/score.ts';
import type { GroupCrowd } from '../shared/protocol.ts';
import { GROUPS } from '../shared/score.ts';
import './controls.css';

export interface Controls {
  setStep(i: number): void;
  setCrowd(groups: GroupCrowd[], total: number): void;
}

export function mountControls(root: HTMLElement, goTo: (i: number) => void): Controls {
  let current = 0;
  root.classList.add('controls');
  root.innerHTML = `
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
  window.addEventListener('keydown', (e) => {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) {
      e.preventDefault();
      next();
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
      e.preventDefault();
      prev();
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
        groups
          .map(
            (g, i) =>
              `<span class="grp" style="--c:${GROUPS[i].color}"><i></i>${GROUPS[i].character} ${g.singing}/${g.members}</span>`,
          )
          .join('');
    },
  };
}
