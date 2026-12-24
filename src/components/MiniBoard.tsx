import { memo } from 'react';
import { boardFor, BOARD_HEIGHT, BOARD_WIDTH, type BoardLayout } from '../domain/keyboard';
import type { Profile } from '../domain/types';

interface Props {
  profile: Profile;
  layout: BoardLayout;
}

/** Thumbnail of a profile: bound keys are lit, grouped keys carry their group color. */
export const MiniBoard = memo(function MiniBoard({ profile, layout }: Props) {
  return (
    <svg className="mini-board" viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`} aria-hidden>
      {boardFor(layout).map((k) => {
        const bound = profile.bindings.some((b) => b.enabled && b.from === k.code);
        const group = profile.groups.find((g) => g.keys.includes(k.code));
        return (
          <rect
            key={k.code}
            x={k.x + 0.07 + (k.isoEnter ? 0.25 : 0)}
            y={k.y + 0.07}
            width={k.w - 0.14 - (k.isoEnter ? 0.25 : 0)}
            height={k.h - 0.14}
            rx={0.16}
            data-bound={bound || undefined}
            data-color={group?.color}
          />
        );
      })}
    </svg>
  );
});
