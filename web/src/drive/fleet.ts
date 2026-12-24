/** Görevde kullanılan toplu taşıma araçları: ölçüleri, huyları ve haritadaki modellerden gövdeleri. */
import { type BufferGeometry, Matrix4 } from "three";
import { buildModels } from "../alive/vehicles3d";
import type { Mode } from "../types";
import type { BoatSpec } from "./boat";
import { vehicle } from "./cars";
import type { VoiceId } from "./records";
import type { CarId } from "./garage";
import type { RailSpec } from "./rail";
import type { Ground } from "./shift";

export interface Duty {
  ground: Ground;
  /** Karada hangi araba. */
  car?: CarId;
  rail?: RailSpec;
  boat?: BoatSpec;
  voice: VoiceId;
  /** Bir vardiyada kaç durak. */
  stops: number;
  /** Sürerken ne denir. */
  title: string;
  /** Rayın yer altında olduğu varsayılır mı; karo söylemezse. */
  under?: boolean;
}

export const DUTIES: Record<Mode, Duty> = {
  bus: { ground: "road", car: "otobus", voice: "otobus", stops: 7, title: "Otobüs şoförü" },
  metrobus: { ground: "road", car: "metrobus", voice: "metrobus", stops: 6, title: "Metrobüs şoförü" },
  minibus: { ground: "road", car: "minibus", voice: "minibus", stops: 7, title: "Minibüs şoförü" },
  dolmus: { ground: "road", car: "dolmus", voice: "dolmus", stops: 6, title: "Dolmuş şoförü" },
  metro: { ground: "rail", rail: { cars: [15, 14, 14, 15], width: 3, height: 3.7, pull: 1.15, brake: 1.25, top: 22.5 }, voice: "tren", stops: 6, title: "Metro makinisti", under: true },
  train: { ground: "rail", rail: { cars: [16, 15, 15, 16], width: 3.1, height: 3.9, pull: 1, brake: 1.15, top: 27 }, voice: "tren", stops: 5, title: "Marmaray makinisti" },
  tram: { ground: "rail", rail: { cars: [9.5, 8.5, 9.5], width: 2.65, height: 3.5, pull: 1.15, brake: 1.4, top: 14.5 }, voice: "tramvay", stops: 7, title: "Vatman" },
  funicular: { ground: "rail", rail: { cars: [13, 13], width: 2.9, height: 3.6, pull: 0.85, brake: 1.1, top: 10 }, voice: "tren", stops: 2, title: "Füniküler makinisti", under: true },
  cable: { ground: "air", rail: { cars: [4.4], width: 3.2, height: 3.3, pull: 0.55, brake: 0.8, top: 6.5, air: true }, voice: "teleferik", stops: 2, title: "Teleferik operatörü" },
  ferry: { ground: "sea", boat: { length: 40, width: 10.5, height: 14, top: 13, pull: 0.62 }, voice: "vapur", stops: 3, title: "Kaptan" },
};

const turned = new Matrix4().makeRotationZ(Math.PI);
/** Trenin vagonları önden arkaya; sonuncu ters bakar. */
export function railCars(mode: Mode): BufferGeometry[] {
  const models = buildModels();
  const { rail } = DUTIES[mode];
  if (mode === "cable") return [vehicle(models.gondola, new Matrix4())];
  const tram = mode === "tram";
  return rail!.cars.map((long, i, all) => {
    const end = i === 0 || i === all.length - 1;
    const model = models[tram ? (end ? "tramHead" : "tramCar") : end ? "trainHead" : "trainCar"];
    const place = new Matrix4().makeScale((long - 0.35) / model.length, rail!.width / (tram ? 3.2 : 3.6), rail!.height / (tram ? 3.9 : 4.2));
    return vehicle(model, i === all.length - 1 && i ? new Matrix4().multiplyMatrices(turned, place) : place);
  });
}
/** Şehir Hatları vapuru, gerçek boyuna yakın. */
export function ferryBody(): BufferGeometry {
  const { boat } = DUTIES.ferry;
  const model = buildModels().boat;
  return vehicle(model, new Matrix4().makeScale(boat!.length / model.length, boat!.width / 10, 1.08));
}
