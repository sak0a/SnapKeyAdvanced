/** Circuit breaker symbol: the lever closes the line while remapping is on. */
export function Breaker() {
  return (
    <svg className="breaker" viewBox="0 0 34 16" aria-hidden>
      <path d="M0 11H8M26 11H34" />
      <path className="breaker-lever" d="M9 11H25" />
      <circle cx="9" cy="11" r="2" />
      <circle cx="25" cy="11" r="2" />
    </svg>
  );
}
