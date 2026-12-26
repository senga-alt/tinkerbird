/** Tinkerbird's mark: a bird whose eye is the counter's speaker. It takes the colour of the words beside it. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="6 12 93 76" aria-hidden="true" fill="currentColor">
      <path fillRule="evenodd" d="M10 88a4 4 0 0 1-4-4V50a38 38 0 0 1 72-17L98.2 42.9a1.3 1.3 0 0 1 .1 2.3L82 54A38 38 0 0 1 44 88ZM48 28a18 18 0 1 0 0 36 18 18 0 1 0 0-36Z" />
      <circle cx="48" cy="46" r="7.5" />
    </svg>
  );
}
