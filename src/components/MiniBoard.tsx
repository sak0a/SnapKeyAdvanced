import { memo } from 'react';
import { boardFor, BOARD_HEIGHT, BOARD_WIDTH, type BoardLayout } from '../domain/keyboard';
import type { Profile } from '../domain/types';
import { Outline } from './KeyShape';

interface Props {
  profile: Profile;
  layout: BoardLayout;
}

/** Dot-matrix picture of a profile: bound keys are lit, grouped keys are rings. */
export const MiniBoard = memo(function MiniBoard({ profile, layout }: Props) {
  return (
    <svg className="mini-board" viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`} aria-hidden>
      {boardFor(layout).map((k) => {
        const bound = profile.bindings.some((b) => b.enabled && b.from === k.code);
        const grouped = profile.groups.some((g) => g.keys.includes(k.code));
        return (
          <g
            key={k.code}
            transform={`translate(${k.x} ${k.y})`}
            data-bound={bound || undefined}
            data-grouped={grouped || undefined}
          >
            <Outline shape={k} inset={0.06} />
          </g>
        );
      })}
    </svg>
  );
});
