import type { ReactNode } from "react";
import { upper } from "../format";
import { isMetrobus } from "../types";

export const Badge = ({ code, dim }: { code: string; dim?: boolean }) => (
  <span className="badge" data-metro={isMetrobus(code) || undefined} data-dim={dim || undefined}>
    {code}
  </span>
);

/** Otobüsün ön camındaki LED tabela. */
export const LedSign = ({ code, to }: { code: string; to: string }) => (
  <div className="led" aria-label={`${code}, ${to} yönü`}>
    <span className="led-code">{upper(code)}</span>
    <span className="led-to" key={to} data-long={to.length > 13 || undefined}>
      {upper(to)}
    </span>
  </div>
);

export function Segmented<T extends string | number>(props: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === props.value}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const PATHS = {
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  play: "M8 5.5v13l11-6.5z",
  pause: "M8 5v14M16 5v14",
  swap: "M8 4v15M8 19l-4-4M8 19l4-4M16 20V5M16 5l-4 4M16 5l4 4",
  pin: "M12 21s7-6.2 7-11.5A7 7 0 005 9.500C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z",
  close: "M6 6l12 12M18 6L6 18",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM16.200 16.200L21 21",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  home: "M12 3v4M12 17v4M3 12h4M17 12h4M12 16a4 4 0 100-8 4 4 0 000 8z",
  walk: "M13 5.500a1.500 1.500 0 100-3 1.500 1.500 0 000 3zM12.500 8l-3 5 3.500 3v5M9.500 13L8 21M12.500 8l3.500 3h3M12.500 8L9 9.500 8 13",
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" data-solid={name === "play" || undefined}>
    <path d={PATHS[name]} />
  </svg>
);

export const Notice = ({ children }: { children: ReactNode }) => <p className="notice">{children}</p>;
