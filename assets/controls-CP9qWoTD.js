import{a as e,n as t,r as n}from"./score-BFJhJCWG.js";var r=[[`1 ${t[n[0]].part}만`,n.slice(0,1)],[`2 + ${t[n[1]].part}`,n.slice(0,2)],[`3 모두`,n],[`0 모두 끄기`,[]]];function i(i,a,o){let s=0,c=t.map(()=>!0);i.classList.add(`controls`),i.innerHTML=`
    ${o?`<div class="ctl-groups">
        ${n.map(e=>{let n=t[e];return`<button type="button" class="ctl-group" data-g="${e}" style="--c:${n.color}">
            <b>${n.character}</b><small>${n.part}</small><i></i></button>`}).join(``)}
      </div>
      <div class="ctl-presets">
        ${r.map(([e],t)=>`<button type="button" data-p="${t}">${e}</button>`).join(``)}
      </div>`:``}
    <div class="ctl-row">
      <button class="ctl-prev" type="button" aria-label="이전">◀</button>
      <button class="ctl-next" type="button">
        <span class="ctl-next-label">다음</span>
        <span class="ctl-next-chord"></span>
      </button>
    </div>
    <div class="ctl-steps">
      ${e.map((e,t)=>`<button type="button" class="ctl-step" data-i="${t}">
          <span class="bar">${e.bar}</span><span class="chord">${e.label}</span>${e.richHint?`<span class="rich">✦</span>`:``}
        </button>`).join(``)}
    </div>
    <div class="ctl-crowd"></div>
  `;let l=()=>a((s+1)%e.length),u=()=>a((s-1+e.length)%e.length);i.querySelector(`.ctl-next`).addEventListener(`click`,l),i.querySelector(`.ctl-prev`).addEventListener(`click`,u),i.querySelectorAll(`.ctl-step`).forEach(e=>e.addEventListener(`click`,()=>a(Number(e.dataset.i))));let d=e=>o?.(t.map(t=>r[e][1].includes(t.id)));return i.querySelectorAll(`.ctl-group`).forEach(e=>e.addEventListener(`click`,()=>{let t=Number(e.dataset.g);o?.(c.map((e,n)=>n===t?!e:e))})),i.querySelectorAll(`[data-p]`).forEach(e=>e.addEventListener(`click`,()=>d(Number(e.dataset.p)))),window.addEventListener(`keydown`,e=>{e.target instanceof HTMLInputElement||([`ArrowRight`,`ArrowDown`,`PageDown`,` `,`Enter`].includes(e.key)?(e.preventDefault(),l()):[`ArrowLeft`,`ArrowUp`,`PageUp`].includes(e.key)?(e.preventDefault(),u()):o&&[`1`,`2`,`3`,`0`].includes(e.key)&&d(e.key===`0`?3:Number(e.key)-1))}),{setStep(t){s=t,i.querySelectorAll(`.ctl-step`).forEach((n,r)=>{n.classList.toggle(`current`,r===t),n.classList.toggle(`upcoming`,r===(t+1)%e.length)});let n=e[(t+1)%e.length];i.querySelector(`.ctl-next-chord`).textContent=`→ ${n.bar}마디 · ${n.label}`},setCrowd(e,r){i.querySelector(`.ctl-crowd`).innerHTML=`<span class="total">접속 ${r}명</span>`+n.map(n=>`<span class="grp" style="--c:${t[n].color}"><i></i>${t[n].character} ${e[n]?.singing??0}/${e[n]?.members??0}</span>`).join(``)},setActive(e){c=t.map((t,n)=>e[n]===!0),i.querySelectorAll(`.ctl-group`).forEach(e=>e.setAttribute(`aria-pressed`,String(c[Number(e.dataset.g)]))),i.querySelectorAll(`[data-p]`).forEach(e=>{let n=r[Number(e.dataset.p)][1];e.classList.toggle(`current`,t.every(e=>c[e.id]===n.includes(e.id)))})}}}export{i as t};