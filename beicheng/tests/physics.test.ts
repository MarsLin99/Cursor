import assert from "node:assert/strict"
import { makeOpenNav } from "../src/nav"
import {
  buildPhysicsWorld,
  initVehiclePhysics,
  moveWalkerPhysics,
  obbVsObb,
  resolveVehiclePedestrians,
  stepVehicles,
} from "../src/physics"
import type { Agent } from "../src/types"

const nav = makeOpenNav(40, 40, 2.5, -50, -50)

// 1. OBB vs OBB rigid-body collision transfers momentum & separates vehicles (no pass-through)
{
  const world = buildPhysicsWorld({ bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, buildings: [] })
  const carA = initVehiclePhysics({ id: "car-a", kind: "car", x: 0, z: 0, yaw: 0, speed: 14, color: 0xffffff })
  const carB = initVehiclePhysics({ id: "car-b", kind: "car", x: 0.4, z: 4.5, yaw: 0, speed: 0, color: 0x333333 })
  const vehicles = [carA, carB]

  let hitCount = 0
  for (let i = 0; i < 40; i++) {
    const events = stepVehicles(vehicles, "car-a", { throttle: 0.6, steer: 0, brake: false }, world, nav, 0.025)
    hitCount += events.filter((e) => e.kind === "car-car").length
  }

  assert.ok(hitCount > 0, "撞到前方車輛時必須觸發 car-car 碰撞事件")
  assert.ok(carB.z > 5.2, `被撞車輛應被推向前方（實際 z=${carB.z.toFixed(2)}）`)
  assert.ok(Math.abs(carB.omega) > 0.05 || Math.abs(carB.yaw) > 0.02, "偏心碰撞應產生真實旋轉扭矩")
  assert.equal(obbVsObb(carA, carB), null, "碰撞後兩輛車不應互相穿模重疊")
}

// 2. Car hitting a parked scooter tips the scooter over and launches it
{
  const world = buildPhysicsWorld({ bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, buildings: [] })
  const car = initVehiclePhysics({ id: "car-1", kind: "car", x: 0, z: 0, yaw: 0, speed: 12, color: 0xffffff })
  const sco = initVehiclePhysics({ id: "sco-1", kind: "scooter", x: 0.2, z: 3.4, yaw: Math.PI / 2, speed: 0, color: 0xd9483b })
  const vehicles = [car, sco]

  for (let i = 0; i < 20; i++) {
    stepVehicles(vehicles, "car-1", { throttle: 0.5, steer: 0, brake: false }, world, nav, 0.025)
  }

  assert.ok(sco.z > 4.2, "被汽車撞到的機車必須被彈開滑行")
  assert.ok(sco.tipped > 0.5, "被汽車撞到的機車必須翻倒傾斜")
}

// 3. Building wall collision bounces vehicle and keeps it outside the building
{
  const world = buildPhysicsWorld({
    bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
    buildings: [
      {
        id: "b1",
        name: "測試大樓",
        kind: "commercial",
        levels: 6,
        palette: "shop",
        pts: [
          [-5, 6],
          [5, 6],
          [5, 16],
          [-5, 16],
        ],
      },
    ],
  })
  const car = initVehiclePhysics({ id: "car-w", kind: "car", x: 0, z: 2.5, yaw: 0, speed: 11, color: 0xffffff })
  let wallHits = 0
  for (let i = 0; i < 25; i++) {
    const ev = stepVehicles([car], "car-w", { throttle: 1, steer: 0, brake: false }, world, nav, 0.025)
    wallHits += ev.filter((e) => e.kind === "car-wall").length
  }
  assert.ok(wallHits > 0, "撞到建物牆面必須觸發 car-wall 碰撞")
  assert.ok(car.z < 5.6, `汽車必須被擋在建築外（實際 z=${car.z.toFixed(2)}）`)
}

// 4. Knockable street prop (bollard / sign) topples when struck by a moving car
{
  const world = buildPhysicsWorld(
    { bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, buildings: [] },
    [],
    [
      {
        id: "bol-1",
        x: 0,
        z: 3.2,
        yaw: 0,
        r: 0.22,
        vx: 0,
        vz: 0,
        tilt: 0,
        tiltVel: 0,
        tiltDirX: 0,
        tiltDirZ: 1,
        knocked: false,
        kind: "bollard",
      },
    ],
  )
  const car = initVehiclePhysics({ id: "car-p", kind: "car", x: 0, z: 0, yaw: 0, speed: 10, color: 0xffffff })
  for (let i = 0; i < 20; i++) {
    stepVehicles([car], "car-p", { throttle: 0.4, steer: 0, brake: false }, world, nav, 0.025)
  }
  assert.equal(world.props[0].knocked, true, "車阻被高速車輛撞到應被撞倒")
  assert.ok(world.props[0].tilt > 0.3, "被撞倒的車阻應有傾倒角度")
}

// 5. Walker cannot walk through a parked car
{
  const world = buildPhysicsWorld({ bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, buildings: [] })
  const car = initVehiclePhysics({ id: "parked", kind: "car", x: 0, z: 2.8, yaw: 0, speed: 0, color: 0xffffff })
  let px = 0
  let pz = 0
  for (let i = 0; i < 20; i++) {
    const next = moveWalkerPhysics(px, pz, 0, 0.25, 0.34, [car], world, nav)
    px = next.x
    pz = next.z
  }
  assert.ok(pz < car.z - car.halfL + 0.1, `步行玩家不可穿過停放汽車（實際 pz=${pz.toFixed(2)}）`)
}

// 6. Vehicle striking pedestrian knocks them back with fall state
{
  const world = buildPhysicsWorld({ bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, buildings: [] })
  const car = initVehiclePhysics({ id: "car-hit", kind: "car", x: 0, z: 0, yaw: 0, speed: 10, color: 0xffffff })
  const npc = { id: "a1", x: 0.1, z: 2.3, yaw: 0 } as Agent
  let hitCalled = false
  const ev = resolveVehiclePedestrians([car], [npc], world, nav, 0.03, () => {
    hitCalled = true
  })
  assert.equal(hitCalled, true, "車輛撞擊行人應觸發撞擊回呼")
  assert.ok(ev.length > 0, "車輛撞擊行人應回傳碰撞事件")
  assert.ok(world.agentImpacts.has("a1"), "被撞行人應進入擊退與倒地物理狀態")
  assert.ok(npc.z > 2.3, "被撞行人應被推向前方")
}

// 7. Right steering turns toward screen-right (-X when facing +Z in Three.js Y-up), Left turns toward +X
{
  const world = buildPhysicsWorld({ bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, buildings: [] })
  const carR = initVehiclePhysics({ id: "car-r", kind: "car", x: 0, z: 0, yaw: 0, speed: 10, color: 0xffffff })
  const carL = initVehiclePhysics({ id: "car-l", kind: "car", x: 10, z: 0, yaw: 0, speed: 10, color: 0xffffff })
  for (let i = 0; i < 25; i++) {
    stepVehicles([carR], "car-r", { throttle: 0.5, steer: 1, brake: false }, world, nav, 0.025)
    stepVehicles([carL], "car-l", { throttle: 0.5, steer: -1, brake: false }, world, nav, 0.025)
  }
  assert.ok(carR.x < -0.5, `按右轉時面對 +Z 應轉往畫面右方 -X（實際 x=${carR.x.toFixed(2)}）`)
  assert.ok(carL.x > 10.5, `按左轉時面對 +Z 應轉往畫面左方 +X（實際 x=${carL.x.toFixed(2)}）`)
}

console.log("北城物理測試通過")
