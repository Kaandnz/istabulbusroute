/** Araç türünden gruba. Arka plan işçisi de kullanır; arayüze bağlı değildir. */
import type { Group, Mode } from "./types";

export const GROUP_OF: Record<Mode, Group> = {
  bus: "bus",
  metrobus: "metrobus",
  metro: "rail",
  tram: "rail",
  funicular: "rail",
  cable: "rail",
  train: "rail",
  ferry: "ferry",
  minibus: "minibus",
  dolmus: "minibus",
};

export const GROUPS: Group[] = ["bus", "metrobus", "rail", "ferry", "minibus"];
