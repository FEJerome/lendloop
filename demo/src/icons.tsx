import type { ToolId } from "./machine";

type IconProps = {
  className?: string;
};

/** Loop mark copied from the production app shell for brand continuity. */
export function LoopMark({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path
        d="M10 12h14a7 7 0 0 1 0 14H12a7 7 0 0 1-7-7"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="m10 5-6 7 6 7M26 20l6 7-6 7"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Stroke-icon subset (drill / ladder / mower) of the production ToolIcon. */
export function ToolIcon({ toolId, className }: { toolId: ToolId } & IconProps) {
  const paths: Record<ToolId, React.ReactNode> = {
    drill: (
      <>
        <path d="M8 10h23v13H8z" />
        <path d="M31 13h7v7h-7M13 23v13h9l4-13M8 14H4v5h4M17 14v5M23 14v5" />
        <path d="M15 36v5h12v-5" />
      </>
    ),
    ladder: <path d="m12 4-5 38M29 4l5 38M10 12h21M9 20h24M8 28h26M7 36h28" />,
    mower: (
      <>
        <path d="M8 25h27l-3 10H12zM14 25l3-11h10l3 11M28 14l5-8M7 39h31" />
        <circle cx="14" cy="36" r="4" />
        <circle cx="31" cy="36" r="4" />
      </>
    ),
  };

  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 46 46"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[toolId]}
    </svg>
  );
}
