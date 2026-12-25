import assert from "node:assert/strict";
import { test } from "node:test";
import { Beat } from "../src/drive/beat.ts";
import { CARS, carOf } from "../src/drive/garage.ts";
import { Motion, type Pedals, type Surroundings } from "../src/drive/physics.ts";

const D = 1 / 120;
const open: Surroundings = { floor: () => ({ z: 0, paved: true }), hits: () => {} };
/** x = 100'de duvar; araba solunda. */
const wall: Surroundings = {
  ...open,
  hits: (x, _y, _z, r, hit) => {
    const out = 100 - x;
    if (out < r && out > -1.6) hit(-1, 0, r - out);
  },
};
const press = (p: Partial<Pedals>): Pedals => ({ gas: 0, brake: 0, steer: 0, hand: false, ...p });
const run = (car: Motion, seconds: number, pedals: Pedals, world = open, each = () => {}) => {
  for (let i = 0; i < seconds * 120; i++) {
    car.step(D, pedals, world);
    each();
  }
};
/** Duvara `turn` radyan açıyla, `v` hızla giden araba. */
const toward = (id: Parameters<typeof carOf>[0], v: number, turn = 0) => {
  const car = new Motion(carOf(id));
  car.place(100 - Math.cos(turn) * (car.spec.length / 2 + 2) - car.spec.width / 2, 0, turn);
  [car.vx, car.vy] = [Math.cos(turn) * v, Math.sin(turn) * v];
  return car;
};

test("duvara kafadan giren araba geri sekmez, burnu dalar, sonra durulur", () => {
  for (const { id } of CARS) {
    const car = toward(id, 50 / 3.6);
    let [back, dive] = [0, 0];
    run(car, 1, press({}), wall, () => {
      back = Math.min(back, car.ahead);
      dive = Math.max(dive, car.nod);
    });
    assert.ok(back > -0.4, `${id} ${back.toFixed(2)} m/s geri sekti`);
    assert.ok(dive > 0.08, `${id} burnu ${dive.toFixed(3)} daldı`);
    assert.ok(Math.abs(car.crashAt) < 0.05, `${id} çarpma önden`);
    run(car, 4, press({}), wall);
    assert.ok(car.speed < 0.05 && Math.abs(car.nod) < 0.01, `${id} durulmadı`);
  }
});

test("duvara sıyıran araba sürtünür: yavaşlar ama yoluna gider, duvardan fırlamaz", () => {
  for (const { id } of CARS) {
    const turn = (78 * Math.PI) / 180;
    const car = toward(id, 16.7, turn);
    let away = 0;
    run(car, 1.2, press({}), wall, () => (away = Math.max(away, -car.vx)));
    assert.ok(car.speed < 15.4 && car.speed > 8, `${id} ${car.speed.toFixed(1)} m/s`);
    assert.ok(away < 1.6, `${id} duvardan ${away.toFixed(1)} m/s ile ayrıldı`);
    assert.ok(car.crashAt < -0.8, `${id} çarpma sağdan: ${car.crashAt.toFixed(2)}`);
  }
});

test("duvara dayanan araba titremez ve geri çıkabilir", () => {
  for (const { id } of CARS)
    for (const turn of [0, 0.6, 1.2]) {
      const car = toward(id, 4, turn);
      run(car, 3, press({ gas: 1 }), wall);
      let [lo, hi] = [Infinity, -Infinity];
      run(car, 0.5, press({ gas: 1 }), wall, () => {
        [lo, hi] = [Math.min(lo, car.x), Math.max(hi, car.x)];
      });
      if (!turn) assert.ok(hi - lo < 0.02, `${id} titriyor: ${hi - lo}`);
      assert.ok(hi < 100, `${id} duvarın içinde`);
      run(car, 4, press({ brake: 1 }), wall);
      assert.ok(car.ahead < -3, `${id} ${turn} geri çıkamadı`);
    }
});

test("trafikteki arabaya çarpınca sekilmez: ağır olan iter, hafif olan durur", () => {
  const shunt = (id: Parameters<typeof carOf>[0]) => {
    const car = new Motion(carOf(id));
    car.vx = 12;
    const other = { x: car.spec.length / 2 + 4, width: 0.9 };
    const world: Surroundings = {
      ...open,
      hits: (x, _y, _z, r, hit) => {
        const deep = r + other.width - (other.x - x);
        if (deep <= 0) return;
        other.x += deep * 0.55;
        hit(-1, 0, deep * 0.45, 0, 0, 1400);
      },
    };
    let [back, after] = [0, 12];
    run(car, 0.5, press({}), world, () => {
      back = Math.min(back, car.ahead);
      if (car.crash) after = Math.min(after, car.ahead);
    });
    assert.ok(back > -0.1, `${id} geri sekti`);
    return after;
  };
  const [bus, taxi] = [shunt("otobus"), shunt("taksi")];
  assert.ok(bus > 8 && taxi < 7, `otobüs ${bus.toFixed(1)}, taksi ${taxi.toFixed(1)}`);
});

test("gövde virajda dışa, frende öne yatar; ters yana sallanmadan durulur", () => {
  for (const spec of CARS) {
    const car = new Motion(spec);
    [car.vx, car.gear] = [14, Math.min(3, spec.engine.gears.length)];
    let most = 0;
    run(car, 2, press({ gas: 0.3, steer: 1 }), open, () => (most = Math.max(most, car.lean)));
    assert.ok(most > 0.035 && most < 0.14, `${spec.id} yatma ${most.toFixed(3)}`);
    let under = 0;
    run(car, 3, press({ gas: 0.1 }), open, () => (under = Math.min(under, car.lean)));
    assert.ok(under > -most * 0.2, `${spec.id} öbür yana ${under.toFixed(3)} sallandı`);
    assert.ok(Math.abs(car.lean) < 0.012, `${spec.id} durulmadı ${car.lean}`);
    const nose = { most: 0, least: 0 };
    [car.vx, car.vy, car.spin] = [Math.cos(car.heading) * 16, Math.sin(car.heading) * 16, 0];
    run(car, 1, press({ brake: 1 }), open, () => (nose.most = Math.max(nose.most, car.nod)));
    assert.ok(nose.most > 0.025, `${spec.id} frende dalma ${nose.most.toFixed(3)}`);
  }
  // Yumuşak yaylı araba serttekinden çok yatar.
  const lean = (id: Parameters<typeof carOf>[0]) => {
    const car = new Motion(carOf(id));
    car.vx = 14;
    run(car, 2, press({ gas: 0.3, steer: 1 }));
    return car.lean;
  };
  assert.ok(lean("broadway") > lean("tesla") * 1.5);
});

test("kasis yayları vurur, sonra söner; parkede gövde titrer", () => {
  const hump: Surroundings = { ...open, floor: (x) => ({ z: x > 20 && x < 21 ? 0.12 : 0, paved: true }) };
  for (const spec of CARS) {
    const car = new Motion(spec);
    car.vx = 8;
    let [kick, moved, jump] = [0, 0, 0];
    let last = 0;
    run(car, 5, press({ gas: 0.1 }), hump, () => {
      kick = Math.max(kick, car.bump);
      moved = Math.max(moved, Math.abs(car.heave), Math.abs(car.nod));
      jump = Math.max(jump, Math.abs(car.z + car.heave - last));
      last = car.z + car.heave;
    });
    assert.ok(kick > 0.5 && moved > 0.012, `${spec.id} kasisi duymadı: ${kick} ${moved}`);
    assert.ok(jump < 0.03, `${spec.id} gövdesi zıpladı: ${jump}`);
    assert.ok(Math.abs(car.heave) < 0.01, `${spec.id} sönmedi`);
  }
  const shiver = (rough: number) => {
    const car = new Motion(carOf("taksi"));
    car.vx = 9;
    let sum = 0;
    run(car, 3, press({ gas: 0.15 }), { ...open, floor: () => ({ z: 0, paved: true, rough }) }, () => (sum += Math.abs(car.heave)));
    return sum;
  };
  assert.ok(shiver(1) > shiver(0) * 4);
});

test("yokuş: frensiz araba geri kayar, freni tutan durur, aşağı daha hızlı gidilir", () => {
  const hill = (g: number): Surroundings => ({ ...open, slope: () => [g, 0] });
  for (const { id } of CARS) {
    const loose = new Motion(carOf(id));
    run(loose, 3, press({}), hill(0.1));
    assert.ok(loose.ahead < -1, `${id} kaymadı`);
    const parked = new Motion(carOf(id));
    run(parked, 3, press({ hand: true }), hill(0.12));
    assert.ok(Math.abs(parked.x) < 0.1, `${id} el freniyle ${parked.x.toFixed(2)} m kaydı`);
    const reach = (g: number) => {
      const car = new Motion(carOf(id));
      run(car, 6, press({ gas: 1 }), hill(g));
      return car.ahead;
    };
    assert.ok(reach(0.1) < reach(0) - 1 && reach(-0.1) > reach(0) + 1, `${id} yokuşu duymadı`);
    assert.ok(reach(0.12) > 1.5, `${id} yokuşu çıkamadı`);
  }
});

test("tuşa basınca direksiyon savrulmaz, vites geçerken araba silkelenmez", () => {
  for (const spec of CARS) {
    const car = new Motion(spec);
    [car.vx, car.gear] = [16, Math.min(3, spec.engine.gears.length)];
    run(car, 0.08, press({ gas: 0.3, steer: 1 }));
    const early = Math.abs(car.steer);
    run(car, 1, press({ gas: 0.3, steer: 1 }));
    assert.ok(early < Math.abs(car.steer) * 0.6, `${spec.id} direksiyonu ${early.toFixed(3)} savurdu`);
    const pull = new Motion(spec);
    let [hard, last] = [0, 0];
    run(pull, 0.6, press({ gas: 1 }));
    last = pull.push;
    run(pull, 8, press({ gas: 1 }), open, () => {
      hard = Math.max(hard, Math.abs(pull.push - last) / D);
      last = pull.push;
    });
    assert.ok(hard < 45, `${spec.id} vites geçişinde ${hard.toFixed(0)} m/s³ silkelendi`);
  }
});

test("şehirde keskin dönülür: 50 km/s'te dönüş çemberi dar, araba yoldan kaymaz", () => {
  for (const spec of CARS.filter((c) => c.mass < 2500)) {
    const car = new Motion(spec);
    [car.vx, car.gear] = [14, Math.min(2, spec.engine.gears.length)];
    run(car, 0.6, press({ gas: 0.3, steer: 1 }));
    let round = 0;
    run(car, 0.5, press({ gas: 0.3, steer: 1 }), open, () => (round = car.speed / Math.abs(car.spin)));
    assert.ok(round < 17, `${spec.id} ${round.toFixed(1)} metrede döndü`);
    assert.ok(Math.abs(Math.atan2(car.aside, car.ahead)) < 0.2, `${spec.id} kayıyor`);
  }
});

test("viteste tek geçiş: gazı kısa bırakmak vitesi oynatmaz, kalkışta devir düşüp yeniden çıkmaz", () => {
  for (const spec of CARS.filter((c) => c.engine.gears.length > 1)) {
    const car = new Motion(spec);
    let top = 0;
    run(car, 2, press({ gas: 1 }), open, () => {
      if (car.gear === 1) assert.ok(car.rpm > top - 150, `${spec.id} kalkışta devir ${top.toFixed(0)}'den ${car.rpm.toFixed(0)}'e düştü`);
      top = Math.max(top, car.rpm);
    });
    run(car, 4, press({ gas: 1 }));
    // Viraj: bir saniye gazsız döner, sonra yeniden basar.
    let [changes, gear] = [0, car.gear];
    const count = () => {
      if (car.gear !== gear) changes++;
      gear = car.gear;
    };
    run(car, 1, press({ steer: 0.7 }), open, count);
    assert.equal(changes, 0, `${spec.id} virajda vites değiştirdi`);
    run(car, 0.8, press({ gas: 1 }), open, count);
    assert.ok(changes <= 1, `${spec.id} art arda ${changes} vites`);
  }
});

test("kare saati takılmada ve üst üste binen karede sıfır süre vermez, gerçek zamandan kopmaz", () => {
  for (const hz of [60, 120, 240, 500]) {
    const beat = new Beat();
    let [given, real, least] = [0, 0, 1];
    for (let i = 0; i < 20000; i++) {
      const gap = i < 30 ? 30 : i % 97 === 0 ? 6000 / hz : i % 101 < 6 ? 0 : 1000 / hz;
      const dt = beat.next(gap);
      [given, real, least] = [given + dt, real + Math.min(0.06, gap / 1000), Math.min(least, dt)];
    }
    assert.ok(least > 0, `${hz} Hz: sıfır süreli kare`);
    assert.ok(Math.abs(given / real - 1) < 0.08, `${hz} Hz: saat ${(given / real).toFixed(3)} kat`);
  }
});

test("süresi sıfır olan adım arabayı bozmaz", () => {
  for (const { id } of CARS) {
    const car = new Motion(carOf(id));
    run(car, 1, press({ gas: 1 }));
    car.step(0, press({ gas: 1 }), open);
    run(car, 1, press({ gas: 1 }));
    for (const v of [car.x, car.rpm, car.nod, car.lean, car.heave, car.push]) assert.ok(Number.isFinite(v), id);
    assert.ok(car.speed > 3, `${id} yürümüyor`);
  }
});
