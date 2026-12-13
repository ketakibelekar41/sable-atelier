import gsap from 'gsap';
import { CHAPTERS } from '../story/story.js';

/** Chapter copy, right-hand rail, loader and the final CTA. All reactive to progress. */
export class Overlay {
  constructor(onJump) {
    this.el = {
      chapter: document.getElementById('chapter'),
      num: document.getElementById('c-num'),
      kick: document.getElementById('c-kick'),
      title: document.getElementById('c-title'),
      body: document.getElementById('c-body'),
      cta: document.getElementById('cta'),
      rail: document.getElementById('rail'),
      hint: document.getElementById('hint'),
      tier: document.getElementById('tier'),
    };
    this.index = -1;
    this.buttons = CHAPTERS.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span class="t">${c.kicker}</span><span class="d"></span>`;
      b.setAttribute('aria-label', `${c.num} ${c.kicker}`);
      b.addEventListener('click', () => onJump(c.at + 0.002));
      this.el.rail.appendChild(b);
      return b;
    });
    this.show(0, true);
  }

  progress(p) {
    let i = 0;
    for (let k = 0; k < CHAPTERS.length; k++) if (p >= CHAPTERS[k].at) i = k;
    if (i !== this.index) this.show(i);
    const dark = p > 0.56;
    document.body.classList.toggle('on-dark', dark);
    this.el.hint.style.opacity = p < 0.02 ? 1 : 0;
  }

  show(i, instant = false) {
    const prev = this.index;
    this.index = i;
    const c = CHAPTERS[i];
    this.buttons.forEach((b, k) => b.classList.toggle('on', k === i));
    const apply = () => {
      this.el.num.textContent = c.num;
      this.el.kick.textContent = c.kicker;
      this.el.title.innerHTML = c.title.replace(/\n/g, '<br />');
      this.el.body.textContent = c.body;
      this.el.cta.classList.toggle('show', c.id === 'end');
      this.el.cta.tabIndex = c.id === 'end' ? 0 : -1;
    };
    if (instant) { apply(); return; }
    const dir = i > prev ? 1 : -1;
    gsap.killTweensOf(this.el.chapter);
    gsap.timeline()
      .to(this.el.chapter, { opacity: 0, y: -14 * dir, duration: 0.28, ease: 'power2.in' })
      .add(apply)
      .fromTo(this.el.chapter, { y: 18 * dir }, { opacity: 1, y: 0, duration: 0.7, ease: 'power3.out' });
  }

  setTier(name, debug) {
    this.el.tier.textContent = name;
    this.el.tier.hidden = !debug;
  }
}

export class Loader {
  constructor() {
    this.root = document.getElementById('loader');
    this.bar = document.getElementById('loader-bar');
    this.pct = document.getElementById('loader-pct');
    this.v = { p: 0 };
  }
  set(p) {
    gsap.to(this.v, {
      p, duration: 0.5, ease: 'power2.out', overwrite: true,
      onUpdate: () => { this.bar.style.transform = `scaleX(${this.v.p})`; this.pct.textContent = Math.round(this.v.p * 100); },
    });
  }
  async done() {
    await new Promise((r) => gsap.to(this.v, { p: 1, duration: 0.35, onUpdate: () => { this.bar.style.transform = `scaleX(${this.v.p})`; this.pct.textContent = Math.round(this.v.p * 100); }, onComplete: r }));
    await new Promise((r) => gsap.to(this.root, { opacity: 0, duration: 0.9, delay: 0.15, ease: 'power2.inOut', onComplete: r }));
    this.root.remove();
  }
}
