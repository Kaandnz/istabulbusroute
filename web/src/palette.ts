/** Gece ve gündüz renkleri. Harita ve paneller aynı kaynaktan beslenir. */

export interface Palette {
  land: string;
  water: string;
  park: string;
  building: string;
  road: string;
  roadMajor: string;
  roadCasing: string;
  track: string;
  seaLane: string;
  label: string;
  labelSoft: string;
  labelWater: string;
  halo: string;
  /** Araç gruplarının renkleri. `rail` yalnızca grup simgesi içindir; her hattın kendi rengi var. */
  bus: string;
  metrobus: string;
  rail: string;
  ferry: string;
  minibus: string;
}

export const DAY: Palette = {
  land: "#DCD4C4",
  water: "#6FAFC2",
  park: "#B9CDA2",
  building: "#E9E1D3",
  road: "#F7F2E8",
  roadMajor: "#FFFDF7",
  roadCasing: "#C3B8A4",
  track: "#A89F90",
  seaLane: "#5C97AB",
  label: "#24353D",
  labelSoft: "#56656C",
  labelWater: "#2C6476",
  halo: "#F8F4EC",
  bus: "#CF1F2E",
  metrobus: "#0077B0",
  rail: "#24353D",
  ferry: "#5344AE",
  minibus: "#2E7D4F",
};

export const NIGHT: Palette = {
  land: "#141B26",
  water: "#082338",
  park: "#14251F",
  building: "#1C272E",
  road: "#3A3430",
  roadMajor: "#5E4B30",
  roadCasing: "#15171E",
  track: "#33434D",
  seaLane: "#1E4858",
  label: "#D5DFE3",
  labelSoft: "#83969F",
  labelWater: "#4D8596",
  halo: "#0E1519",
  bus: "#F0A000",
  metrobus: "#1FA3C7",
  rail: "#D5DFE3",
  ferry: "#8C7BFF",
  minibus: "#3FA65A",
};
