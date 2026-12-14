import gsap from 'gsap';
import { CHAPTERS } from '../story/story.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => t * t * (3 - 2 * t);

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
    this.mark = document.querySelector('.mark');
    this.markI = this.mark.querySelector('i');
    this.glowEl = document.querySelector('.glow');
    this.gp = { x: innerWidth / 2, y: innerHeight / 2, tx: innerWidth / 2, ty: innerHeight / 2, hot: 0, thot: 0 };
    addEventListener('pointermove', (e) => { this.gp.tx = e.clientX; this.gp.ty = e.clientY; this.gp.thot = 1; }, { passive: true });
    document.documentElement.addEventListener('mouseleave', () => { this.gp.thot = 0; });
    this.parts = [this.el.chapter.querySelector('.kicker'), this.el.title, this.el.body];
    this.index = -1;
    this._measure();
    addEventListener('resize', () => this._measure());
    this.buttons = CHAPTERS.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span class="t">${c.kicker}</span><span class="d"></span>`;
      b.setAttribute('aria-label', `${c.num} ${c.kicker}`);
      b.addEventListener('click', () => {
        const next = CHAPTERS[i + 1];
        // land inside the chapter, past its blur-in window, so the copy is fully readable
        onJump(i === 0 ? 0 : Math.min(c.at + 0.014, next ? (c.at + next.at) / 2 : 1));
      });
      this.el.rail.appendChild(b);
      return b;
    });
    this.show(0);
  }

  /** Hero logo size / position at p = 0, measured from the real (un-transformed) logo. */
  _measure() {
    const w = this.mark.offsetWidth || 150;
    const gutter = Math.min(56, Math.max(20, innerWidth * 0.04));
    this.heroS = Math.min(7.5, Math.max(2.2, ((innerWidth - 2 * gutter) * 0.66) / w));
    this.heroY = innerHeight * 0.07;
  }

  progress(p) {
    let i = 0;
    for (let k = 0; k < CHAPTERS.length; k++) if (p >= CHAPTERS[k].at) i = k;
    if (i !== this.index) this.show(i);
    const dark = p > 0.56;
    document.body.classList.toggle('on-dark', dark);
    this.el.hint.style.opacity = p < 0.02 ? 1 : 0;

    // --- edge glow: start page only. Fades away as soon as you scroll; follows the pointer (hover = brighter edges, hue turns with it)
    const sm = (a, b, v) => ease(clamp01((v - a) / (b - a)));
    const glow = 1 - sm(0.015, 0.075, p);
    if (Math.abs(glow - (this._glow ?? -1)) > 0.004) { this._glow = glow; this.glowEl.style.setProperty('--glow', glow.toFixed(3)); }
    if (glow > 0.005) {
      const g = this.gp;
      g.x += (g.tx - g.x) * 0.09; g.y += (g.ty - g.y) * 0.09; g.hot += (g.thot - g.hot) * 0.08;
      const ang = Math.atan2(g.y - innerHeight / 2, g.x - innerWidth / 2) * 57.2958;
      const st = this.glowEl.style;
      st.setProperty('--hx', g.x.toFixed(0) + 'px'); st.setProperty('--hy', g.y.toFixed(0) + 'px');
      st.setProperty('--hot', g.hot.toFixed(3));
      st.setProperty('--rot', (performance.now() * 0.010 + ang * 0.9).toFixed(1) + 'deg');   // slow drift + turns with the pointer
    }

    // --- hero logo: huge at the top of the page, scales down into the header as you start to scroll
    const e = ease(clamp01(p / 0.075));
    const s = this.heroS + (1 - this.heroS) * e;
    const y = this.heroY * (1 - e);
    this.mark.style.transform = e >= 1 ? '' : `translate3d(0, ${y.toFixed(1)}px, 0) scale(${s.toFixed(4)})`;
    // the big first word stays crisp while "Atelier" starts out blurred, and resolves as the logo shrinks into the header.
    // (the blur is divided by the current scale so it is a true on-screen blur, not a blur that is magnified with the text)
    const bl = (1 - e) * 20 / s;
    this.markI.style.filter = e >= 1 ? '' : `blur(${bl.toFixed(2)}px)`;
    this.markI.style.opacity = (0.45 + 0.55 * e).toFixed(3);

    // --- chapter copy: scroll-linked blur. Each chapter blurs/fades out into its boundary and the next
    // one resolves out of the blur right after it, so the swap itself is never visible.
    const cur = CHAPTERS[i], next = CHAPTERS[i + 1];
    const win = (a, b) => Math.min(0.013, 0.35 * (b - a));
    let fIn = 1, fOut = 1;
    if (i > 0) fIn = clamp01((p - cur.at) / win(cur.at, next ? next.at : cur.at + 1));
    if (next) fOut = clamp01((next.at - p) / win(cur.at, next.at));
    const f = ease(Math.min(fIn, fOut));
    const rising = fIn < fOut;                  // resolving in (from below) vs. leaving (upwards)
    this.parts.forEach((el, k) => {
      const fk = clamp01(f * 1.5 - k * 0.25);   // gentle cascade: kicker, title, body
      el.style.opacity = fk.toFixed(3);
      el.style.filter = fk < 0.995 ? `blur(${((1 - fk) * 16).toFixed(1)}px)` : '';
      const dy = (1 - fk) * 16 * (rising ? 1 : -1);
      el.style.transform = fk < 0.995 ? `translate3d(0, ${dy.toFixed(1)}px, 0)` : '';
    });
  }

  show(i) {
    this.index = i;
    const c = CHAPTERS[i];
    this.buttons.forEach((b, k) => b.classList.toggle('on', k === i));
    this.el.num.textContent = c.num;
    this.el.kick.textContent = c.kicker;
    this.el.title.innerHTML = c.title.replace(/\n/g, '<br />');
    this.el.body.textContent = c.body;
    this.el.cta.classList.toggle('show', c.id === 'end');
    this.el.cta.tabIndex = c.id === 'end' ? 0 : -1;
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
