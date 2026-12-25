/** Testler kurulmuş son veri sürümüyle çalışır; veri yoksa atlanır. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { City, type RawIndex } from "../src/engine/city.ts";
import { unpack } from "../src/engine/files.ts";
import { parseNetwork } from "../src/engine/network.ts";
import { Planner } from "../src/engine/planner.ts";
import { Venues } from "../src/engine/venues.ts";
import type { Group } from "../src/types.ts";

const BUILD = join(import.meta.dirname, "../../data/build");
export const ready = existsSync(join(BUILD, "current"));
export const skip = ready ? false : "önce pipeline/build.py çalıştırılmalı";

async function open() {
  const folder = join(BUILD, readFileSync(join(BUILD, "current"), "utf8").trim(), "veri");
  const read = (name: string) => {
    const file = readFileSync(join(folder, `${name}.dat`));
    return unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  };
  const index = JSON.parse(new TextDecoder().decode(await read("index"))) as RawIndex;
  const city = new City(index, parseNetwork(await read("network")), await read("routes"));
  const yer = join(import.meta.dirname, "../public/yer");
  const extra = readFileSync(join(yer, JSON.parse(readFileSync(join(import.meta.dirname, "../src/engine/businesses.json"), "utf8")).file));
  const businesses = new Venues(await unpack(extra.buffer.slice(extra.byteOffset, extra.byteOffset + extra.byteLength) as ArrayBuffer), index.places);
  return { index, city, planner: new Planner(city), venues: new Venues(await read("pois"), index.places), businesses };
}
export const data = ready ? await open() : (null as unknown as Awaited<ReturnType<typeof open>>);

export const ALL: ReadonlySet<Group> = new Set(["bus", "metrobus", "rail", "ferry", "minibus"]);
export const KADIKOY = { lat: 40.9925, lon: 29.0236 };
export const TAKSIM = { lat: 41.037, lon: 28.985 };
