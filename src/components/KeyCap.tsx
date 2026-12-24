import { ArrowRight } from 'lucide-react';
import { keyName, type BoardLayout } from '../domain/keyboard';
import type { KeyCode } from '../domain/types';

export function KeyCap({ code, layout }: { code: KeyCode; layout: BoardLayout }) {
  return <kbd className="keycap">{keyName(code, layout)}</kbd>;
}

export function KeyPair(p: { from: KeyCode; to: KeyCode; layout: BoardLayout }) {
  return (
    <span className="key-pair">
      <KeyCap code={p.from} layout={p.layout} />
      <ArrowRight className="pair-arrow" size={14} aria-hidden />
      <span className="sr-only">acts as</span>
      <KeyCap code={p.to} layout={p.layout} />
    </span>
  );
}
