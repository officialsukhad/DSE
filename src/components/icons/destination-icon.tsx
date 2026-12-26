import { destinationPaths, type Destination } from "./destination-paths";

type DestinationIconProps = {
  name: Destination;
  size?: number;
  className?: string;
};

/** Decorative. The link or button around it must carry the visible or accessible label. */
export function DestinationIcon({ name, size = 19, className }: DestinationIconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={destinationPaths[name]} />
    </svg>
  );
}
