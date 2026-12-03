export type ToolKind = "drill" | "ladder" | "mower" | "washer" | "sewing" | "stove" | "tool";

type ToolIconProps = {
  kind: ToolKind;
  className?: string;
};

export function ToolIcon({ kind, className }: ToolIconProps) {
  const paths: Record<ToolKind, React.ReactNode> = {
    drill: (
      <>
        <path d="M8 10h23v13H8z" />
        <path d="M31 13h7v7h-7M13 23v13h9l4-13M8 14H4v5h4M17 14v5M23 14v5" />
        <path d="M15 36v5h12v-5" />
      </>
    ),
    ladder: (
      <>
        <path d="m12 4-5 38M29 4l5 38M10 12h21M9 20h24M8 28h26M7 36h28" />
      </>
    ),
    mower: (
      <>
        <path d="M8 25h27l-3 10H12zM14 25l3-11h10l3 11M28 14l5-8M7 39h31" />
        <circle cx="14" cy="36" r="4" />
        <circle cx="31" cy="36" r="4" />
      </>
    ),
    washer: (
      <>
        <path d="M10 20h20v19H10zM15 20v-6h12M30 26h5M14 39v4M27 39v4" />
        <path d="m34 7 7 3-5 15-5-2zM38 17l4 7" />
        <circle cx="20" cy="29" r="4" />
      </>
    ),
    sewing: (
      <>
        <path d="M6 35h35v7H6zM10 35V12h24v23M16 30V18h12v12M28 16h7v19" />
        <path d="M17 23h11M23 23v9M19 39v3" />
      </>
    ),
    stove: (
      <>
        <path d="M7 19h33v19H7zM11 38l-3 5M36 38l3 5M12 19V9h23v10" />
        <circle cx="16" cy="28" r="5" />
        <circle cx="31" cy="28" r="5" />
        <path d="M17 14h14" />
      </>
    ),
    tool: (
      <>
        <path d="M28 5a10 10 0 0 0-9 14L6 32a4 4 0 0 0 6 6l13-13a10 10 0 0 0 14-9l-7 7-7-7 7-7z" />
        <path d="m9 29 6 6" />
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
      {paths[kind]}
    </svg>
  );
}
