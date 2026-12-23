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
  land: "#EEF1F0",
  water: "#A8CDD6",
  park: "#D8E6D6",
  building: "#DFE4E4",
  road: "#FFFFFF",
  roadMajor: "#FFFFFF",
  roadCasing: "#CFD8D9",
  track: "#B4C0C4",
  seaLane: "#7FAEBB",
  label: "#24353D",
  labelSoft: "#62747C",
  labelWater: "#3F7787",
  halo: "#F6F8F7",
  bus: "#CF1F2E",
  metrobus: "#0077B0",
  rail: "#24353D",
  ferry: "#5344AE",
  minibus: "#2E7D4F",
};

export const NIGHT: Palette = {
  land: "#131B21",
  water: "#0A2733",
  park: "#14251F",
  building: "#1C272E",
  road: "#222E36",
  roadMajor: "#2D3B45",
  roadCasing: "#0F161B",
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
