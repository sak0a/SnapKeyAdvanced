/**
 * The SnapKey mark: a rounded key frame with a stepped signal, the shape of an "S" and of a
 * rising key edge. The frame takes the ink colour and the step the output-channel accent, so it
 * follows the theme. A one-time draw-in rides the app's intro and is off under reduced motion
 * (the global `[data-motion='reduced']` rule stops the animation).
 */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg
      className="logo-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
    >
      <rect
        className="logo-frame"
        x="2.5"
        y="2.5"
        width="27"
        height="27"
        rx="8"
        stroke="currentColor"
        strokeWidth="2.2"
        pathLength={100}
      />
      <path
        className="logo-step"
        d="M7 22H13V16H19V10H25"
        stroke="var(--ch2)"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
      />
    </svg>
  );
}
