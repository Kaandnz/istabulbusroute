import type { CSSProperties, ReactNode } from "react";
import { upper } from "../format";
import { t, useLang } from "../i18n";
import { colorOf, GROUP_OF, GROUPS, groupName, inkOn, labelOf, lineOf, modeName } from "../lines";
import { modes, useModes } from "../modes";
import type { Group } from "../types";

/** Hattın gündüz ve gece rengini CSS'e verir; hangisinin geçerli olduğunu tema seçer. */
export function tone(lineId: string): CSSProperties {
  const [day, night] = [colorOf(lineId, false), colorOf(lineId, true)];
  return {
    "--day": day,
    "--day-ink": inkOn(day),
    "--night": night,
    "--night-ink": inkOn(night),
  } as CSSProperties;
}

const GROUP_PATHS: Record<Group, string> = {
  bus: "M6 4h12a2 2 0 012 2v11H4V6a2 2 0 012-2zM4 11h16M7.500 17v2.500M16.500 17v2.500M7.500 14h.01M16.500 14h.01",
  metrobus: "M3 6h8v11H3zM13 6h6a2 2 0 012 2v9h-8zM3 11h8M13 11h8M11 9h2M11 14h2M6 17v2M18 17v2",
  rail: "M8 3h8a3 3 0 013 3v8a3 3 0 01-3 3H8a3 3 0 01-3-3V6a3 3 0 013-3zM5 11h14M9 14h.01M15 14h.01M8 17l-2.500 4M16 17l2.500 4",
  ferry: "M4 13l8-3 8 3-2 5.500M4 13l2 5.500M7 11.800V7h10v4.800M10 7V4h4v3M3 20c1.500 0 1.500-1 3-1s1.500 1 3 1 1.500-1 3-1 1.500 1 3 1 1.500-1 3-1 1.500 1 3 1",
  minibus: "M3 8a2 2 0 012-2h10l5 5v5H3zM3 11h16.500M9 6v5M7 16v2.500M16 16v2.500",
};
export const GroupIcon = ({ group }: { group: Group }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={GROUP_PATHS[group]} />
  </svg>
);

/** Hat rozeti: raylı hatlar metro haritasındaki gibi yuvarlak, vapur simgeyle. */
export function Badge({ id, dim }: { id: string; dim?: boolean }) {
  const line = lineOf(id);
  const group = GROUP_OF[line.mode];
  const label = labelOf(line);
  return (
    <span
      className="badge themed"
      style={tone(id)}
      data-group={group}
      data-long={label.length > 5 || undefined}
      data-dim={dim || undefined}
      title={`${modeName(line.mode)}${line.name ? `: ${line.name}` : ""}`}
    >
      {line.code ? line.code : <GroupIcon group={group} />}
      {!line.code && <span className="sr">{label}</span>}
    </span>
  );
}

/** Otobüsün ön camındaki LED tabela; öteki araçlarda hattın kendi renginde yön levhası. */
export function LineSign({ id, to }: { id: string; to: string }) {
  const line = lineOf(id);
  const group = GROUP_OF[line.mode];
  if (group === "bus" || group === "metrobus")
    return (
      <div className="led" aria-label={`${line.code}, ${t("{place} yönü", { place: to })}`}>
        <span className="led-code">{upper(line.code)}</span>
        <span className="led-to" key={to} data-long={to.length > 13 || undefined}>
          {upper(to)}
        </span>
      </div>
    );
  return (
    <div className="plate themed" style={tone(id)} aria-label={`${labelOf(line)}, ${t("{place} yönü", { place: to })}`}>
      <span className="plate-code" data-long={line.code.length > 3 || undefined}>
        {line.code && line.mode !== "train" ? line.code : <GroupIcon group={group} />}
      </span>
      <span className="plate-to" key={to}>
        <small>{modeName(line.mode)}</small>
        {to}
      </span>
    </div>
  );
}

/** Haritada ve aramada hangi araçların olacağı. */
export function ModeToggles({ compact }: { compact?: boolean }) {
  useLang();
  const active = useModes();
  return (
    <div className="mode-toggles" role="group" aria-label={t("Araçlar")} data-compact={compact || undefined}>
      {GROUPS.map((g) => (
        <button
          key={g}
          type="button"
          data-group={g}
          aria-pressed={active.has(g)}
          aria-label={groupName(g)}
          title={t(active.has(g) ? "{name}: gizle" : "{name}: göster", { name: groupName(g) })}
          onClick={() => modes.toggle(g)}
        >
          <GroupIcon group={g} />
          <span>{groupName(g)}</span>
        </button>
      ))}
    </div>
  );
}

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
  play: "M8 5.500v13l11-6.500z",
  pause: "M8 5v14M16 5v14",
  swap: "M8 4v15M8 19l-4-4M8 19l4-4M16 20V5M16 5l-4 4M16 5l4 4",
  pin: "M12 21s7-6.200 7-11.500A7 7 0 005 9.500C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z",
  close: "M6 6l12 12M18 6L6 18",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM16.200 16.200L21 21",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  home: "M12 3v4M12 17v4M3 12h4M17 12h4M12 16a4 4 0 100-8 4 4 0 000 8z",
  alert: "M12 4l9 16H3zM12 10v4.500M12 17.500h.01",
  star: "M12 4l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z",
  house: "M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-6h4v6",
  work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  locate: "M12 3v3M12 18v3M3 12h3M18 12h3M12 18a6 6 0 100-12 6 6 0 000 12zM12 13a1 1 0 100-2 1 1 0 000 2z",
  tune: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM9 19.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z",
  people: "M9 11a3 3 0 100-6 3 3 0 000 6zM3.500 19c0-3 2.500-5 5.500-5s5.500 2 5.500 5M16 11a2.500 2.500 0 100-5M17 14c2.200.3 3.800 2 3.800 4.500",
  camera: "M4 7h11v10H4zM15 11l5-3v8l-5-3",
  board: "M4 5h16v11H4zM8 20h8M12 16v4M7.500 9h5M7.500 12h9",
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" data-solid={name === "play" || undefined}>
    <path d={PATHS[name]} />
  </svg>
);

export const Notice = ({ children }: { children: ReactNode }) => <p className="notice">{children}</p>;

export const Alert = ({ children }: { children: ReactNode }) => (
  <p className="alert">
    <Icon name="alert" />
    <span>{children}</span>
  </p>
);

export const StopMark = ({ kind }: { kind: string }) => <span className="stop-mark" data-kind={kind} />;
