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
  bag: "M5 8h14l-1 12H6zM9 8V7a3 3 0 016 0v1",
  health: "M9.500 4h5v5.500H20v5h-5.500V20h-5v-5.500H4v-5h5.500z",
  school: "M12 5l10 4.500L12 14 2 9.500zM6 11.500V17c3.500 2.500 8.500 2.500 12 0v-5.500",
  cup: "M5 8h12v6a5 5 0 01-5 5h-2a5 5 0 01-5-5zM17 9.500h1.500a2.500 2.500 0 010 5H17M9 3v2M13 3v2",
  bed: "M3 19V6M3 15h18v4M21 15v-2a3 3 0 00-3-3H9v5M6 12.500h.01",
  tree: "M12 21v-7M12 14a5 5 0 005-5c0-3-2.500-6-5-6S7 6 7 9a5 5 0 005 5zM12 12l2.500-2.500",
  tower: "M6 21V4h12v17M4 21h16M10 8h.01M14 8h.01M10 12h.01M14 12h.01M10.500 21v-4h3v4",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3.500 2",
  map: "M9 4L3 6.500v13L9 17l6 3 6-2.500v-13L15 7zM9 4v13M15 7v13",
  layers: "M12 3.500l9 4.700-9 4.700-9-4.700zM3.500 12.500L12 17l8.500-4.500M3.500 16.500L12 21l8.500-4.500",
  fit: "M4 9V5a1 1 0 011-1h4M15 4h4a1 1 0 011 1v4M20 15v4a1 1 0 01-1 1h-4M9 20H5a1 1 0 01-1-1v-4M12 13.500a1.500 1.500 0 100-3 1.500 1.500 0 000 3z",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  play: "M8 5.500v13l11-6.500z",
  pause: "M8 5v14M16 5v14",
  swap: "M8 4v15M8 19l-4-4M8 19l4-4M16 20V5M16 5l-4 4M16 5l4 4",
  pin: "M12 21s7-6.200 7-11.500A7 7 0 005 9.500C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z",
  close: "M6 6l12 12M18 6L6 18",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM16.200 16.200L21 21",
  plus: "M12 5v14M5 12h14",
  share: "M12 15V3.500M7.500 7.500L12 3l4.500 4.500M5 12.500V19a1.500 1.500 0 001.500 1.500h11A1.500 1.500 0 0019 19v-6.500",
  calendar: "M4.500 6.500h15v13h-15zM4.500 10.500h15M8.500 3.500v5M15.500 3.500v5",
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
  wheel: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 14.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM3.200 10.500c5.500-1.600 12.100-1.600 17.600 0M12 14.500V21",
  car: "M4 16v-3.500l2-5A2.500 2.500 0 018.300 7h7.400a2.500 2.500 0 012.300 1.500l2 5V16M4 12.500h16M4 16h16v2.500h-3V16M7 16v2.500H4V16M7.500 14.200h.01M16.500 14.200h.01",
  bare: "M3 12c2.500-4.500 5.500-6.500 9-6.500s6.500 2 9 6.500c-2.500 4.500-5.500 6.500-9 6.500S5.500 16.500 3 12zM12 14.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM4.500 20L19.500 4",
  behind: "M9 14L4 9l5-5M4 9h10a6 6 0 016 6v5",
  horn: "M4 10v4h3l8 4.500v-13L7 10zM18.500 9.500a4 4 0 010 5M7 14v4h2.500v-3",
  road: "M8.500 4L4 20M15.500 4L20 20M12 4v3M12 10.500v3M12 17v3",
  paw: "M7 11.500a1.800 2.300 0 100-4.600 1.800 2.300 0 000 4.600zM17 11.500a1.800 2.300 0 100-4.600 1.800 2.300 0 000 4.600zM10.300 7.800a1.700 2.300 0 100-4.600 1.700 2.300 0 000 4.600zM13.700 7.800a1.700 2.300 0 100-4.600 1.700 2.300 0 000 4.600zM12 11.500c-2.600 0-5 2.800-5 5.300 0 1.900 1.300 2.900 2.800 2.900 1 0 1.400-.5 2.200-.5s1.200.5 2.200.5c1.500 0 2.800-1 2.800-2.900 0-2.500-2.400-5.300-5-5.300z",
  quiz: "M5 19c0-4 3-4 6-6s1-6 5-7M16 6h.01M5 19h.01M17 13.500c0-1 .8-1.700 1.800-1.700s1.700.7 1.700 1.600c0 1.300-1.700 1.400-1.700 2.700M18.800 19h.01",
  tour: "M3 13l18-8-6 15-3.500-5.500zM11.500 14.500L21 5",
  sound: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 010 6M18 6.500a7.800 7.800 0 010 11",
  mute: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5",
  ride: "M5 4h14a1 1 0 011 1v11H4V5a1 1 0 011-1zM4 11h16M7 16v2.500M17 16v2.500M7.500 13.500h.01M16.500 13.500h.01M9 7.500h6",
  passport: "M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM12 14a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM8.500 10.500h7M12 7c-1.300 2-1.300 5 0 7M12 7c1.300 2 1.300 5 0 7M9 17.500h6",
  explore: "M12 3l1.500 3.500H10.500zM8 21V11.500a4 4 0 018 0V21M4 21h16M12 7.500V6.500M10.500 21v-4.500a1.500 1.500 0 013 0V21",
  radius: "M12 13a1 1 0 100-2 1 1 0 000 2zM12 16.500a4.500 4.500 0 100-9 4.500 4.500 0 000 9zM12 21a9 9 0 100-18 9 9 0 000 18z",
  journey: "M6 20a2 2 0 100-4 2 2 0 000 4zM18 8a2 2 0 100-4 2 2 0 000 4zM8 18h7a3.500 3.500 0 000-7H9a3.500 3.500 0 010-7h7",
  lines: "M5 4h14a1 1 0 011 1v11H4V5a1 1 0 011-1zM4 11h16M7 16v3M17 16v3M7.500 13.500h.01M16.500 13.500h.01",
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
