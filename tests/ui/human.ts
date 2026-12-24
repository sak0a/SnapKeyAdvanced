import type { Locator, Page } from '@playwright/test';

export interface Miss {
  what: string;
  cause: string;
}

interface Hit {
  type: string;
  onTarget: boolean;
  at: string;
}

/** Repeatable random numbers, so a failing run can be replayed with its seed. */
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const settled = () => new Promise((done) => setTimeout(done, 15));

/**
 * Clicks like a hand on a mouse: anywhere in the target and often close to its edge, with the
 * pointer slipping 1–4 px while the button is down, and without waiting for animations.
 */
export class Human {
  clicks = 0;
  skipped = 0;
  readonly misses: Miss[] = [];
  readonly page: Page;
  private readonly random: () => number;

  constructor(page: Page, seed: number) {
    this.page = page;
    this.random = mulberry32(seed);
  }

  between = (a: number, b: number) => a + this.random() * (b - a);
  pick = <T>(items: readonly T[]): T => items[Math.floor(this.random() * items.length)] as T;

  /** A coordinate inside `size`, or within 3 px of one of its edges. */
  private spot(size: number, nearEdge: boolean): number {
    if (!nearEdge) return this.between(0.2, 0.8) * size;
    const inset = this.between(1, 3);
    return this.random() < 0.5 ? inset : size - inset;
  }

  /** Clicks once and records a miss unless `worked` becomes true shortly after. */
  async click(what: string, target: Locator, worked: () => Promise<boolean>): Promise<void> {
    const { page } = this;
    const el = await target.elementHandle({ timeout: 1500 }).catch(() => null);
    if (!el) {
      // Only after an earlier miss; the tour would not ask for it otherwise.
      this.skipped += 1;
      return;
    }
    this.clicks += 1;
    const box = await el.evaluate((node: Element) => {
      node.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      const seen: { type: string; onTarget: boolean; at: string }[] = [];
      const name = (e: EventTarget | null) =>
        e instanceof Element
          ? `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''}`
          : String(e);
      // A label counts as its field: that is what the user aims at.
      const own = node instanceof HTMLInputElement ? (node.closest('label') ?? node) : node;
      const log = (e: Event) =>
        seen.push({
          type: e.type,
          onTarget: e.composedPath().includes(own),
          at: name(e.target),
        });
      const types = ['pointerdown', 'pointerup', 'click'];
      Object.assign(window, { __hits: seen, __hitStop: () => stop() });
      for (const t of types) window.addEventListener(t, log, true);
      const stop = () => types.forEach((t) => window.removeEventListener(t, log, true));
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    // Half of the clicks land near an edge, but never in a rounded corner.
    const aim = this.random();
    const x = box.x + this.spot(box.width, aim < 0.25);
    const y = box.y + this.spot(box.height, aim > 0.75);
    const turn = this.between(0, 2 * Math.PI);
    const slip = this.between(1, 4);

    await page.mouse.move(x, y);
    await page.waitForTimeout(this.between(0, 40));
    await page.mouse.down();
    await page.waitForTimeout(this.between(10, 40));
    await page.mouse.move(x + Math.cos(turn) * slip, y + Math.sin(turn) * slip);
    await page.waitForTimeout(this.between(10, 60));
    await page.mouse.up();

    let ok = false;
    for (let i = 0; i < 25 && !ok; i++) {
      ok = await worked().catch(() => false);
      if (!ok) await settled();
    }
    if (ok) {
      await page.evaluate(() => (window as unknown as { __hitStop(): void }).__hitStop());
      return;
    }
    const hits = await page.evaluate(() => {
      const w = window as unknown as { __hitStop(): void; __hits: Hit[] };
      w.__hitStop();
      return w.__hits;
    });
    const after = (await el.isVisible()) ? await el.boundingBox() : null;
    this.misses.push({
      what: `${what} at ${Math.round(x - box.x)},${Math.round(y - box.y)} of ${Math.round(box.width)}x${Math.round(box.height)}`,
      cause: explain(hits, after ? Math.hypot(after.x - box.x, after.y - box.y) : null),
    });
  }

  report(): string {
    const lines = this.misses.map((m) => `  ${m.what}: ${m.cause}`);
    return [
      `${this.misses.length} of ${this.clicks} clicks missed, ${this.skipped} skipped after a miss`,
      ...lines,
    ].join('\n');
  }
}

function explain(hits: Hit[], moved: number | null): string {
  const [down, up, click] = ['pointerdown', 'pointerup', 'click'].map((t) =>
    hits.find((h) => h.type === t),
  );
  const shift =
    moved === null ? ', target gone' : moved > 0.5 ? `, moved ${moved.toFixed(1)} px` : '';
  if (!down?.onTarget)
    return `covered or moved before the press: ${down?.at ?? 'no event'}${shift}`;
  if (click?.onTarget) return `clicked, but nothing happened${shift}`;
  if (!up?.onTarget) return `released outside, on ${up?.at ?? 'nothing'}${shift}`;
  return `no click event, went to ${click?.at ?? 'nothing'}${shift}`;
}
