import * as THREE from "three"
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js"
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js"
import { UltraHDRLoader } from "three/addons/loaders/UltraHDRLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js"

export interface ModelAsset {
  scene: THREE.Group
  animations: THREE.AnimationClip[]
  size: THREE.Vector3
}

export interface PbrMaterialMaps {
  map: THREE.Texture
  normalMap: THREE.Texture
  ormMap: THREE.Texture
}

export interface SkyPack {
  background: THREE.Texture
  environment: THREE.Texture
}

export type SkyKind = "day" | "golden" | "dusk" | "night"

export interface AssetBank {
  models: Record<string, ModelAsset>
  materials: Record<string, PbrMaterialMaps>
  skies: Record<SkyKind, SkyPack>
  litMats: THREE.MeshStandardMaterial[]
  dispose(): void
}

const MODEL_SLUGS = [
  "casual-walker",
  "dog-walker",
  "hiker",
  "cyclist",
  "road-worker",
  "motor-scooter",
  "motor-scooter-lod2",
  "delivery-scooter",
  "yellow-taxi",
  "hatchback",
  "family-sedan",
  "suv",
  "police-car",
  "plane-tree",
  "ginkgo-tree",
  "city-street-lamp",
  "horizontal-traffic-signal",
  "station-entrance-canopy",
  "glass-bus-shelter",
  "concrete-planter",
  "black-steel-street-bollard",
  "blade-sign-large",
  "blade-sign-small",
  "giant-led-screen-corner",
  "a-frame-chalkboard-sign",
  "city-litter-bin",
  "ac-unit-two-tier-frame",
  "roof-water-tower",
  "mixed-tenant-block",
  "korean-villa-block",
  "apartment-block",
  "corner-shop-block",
  "noodle-shop",
  "housing-facade-shop",
] as const

const MATERIAL_SLUGS = ["asphalt", "paving-slabs", "cobblestone", "red-brick", "worn-concrete", "ceramic-tiles"] as const

const SKY_MAP: Record<SkyKind, string> = {
  day: "scattered-cumulus",
  golden: "golden-hour",
  dusk: "dusk",
  night: "moonlit-night",
}

function prepModel(gltf: GLTF, litMats: THREE.MeshStandardMaterial[]): ModelAsset {
  const root = gltf.scene
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  box.getSize(size)
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    obj.castShadow = true
    obj.receiveShadow = true
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue
      const n = (m.name || "").toLowerCase()
      if (n.includes("_lit") || n.includes("sign_glow") || n.includes("lamp") || n.includes("light_")) {
        litMats.push(m)
      }
      if (n.includes("leaves") || n.includes("leaf")) {
        m.side = THREE.DoubleSide
        if (m.alphaTest === 0 && m.transparent) m.alphaTest = 0.35
        obj.castShadow = false
      }
    }
  })
  return { scene: root, animations: gltf.animations ?? [], size }
}

function prepRepeat(tex: THREE.Texture, srgb: boolean): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.needsUpdate = true
  return tex
}

export async function loadAssets(renderer: THREE.WebGLRenderer, onProgress?: (ratio: number) => void): Promise<AssetBank> {
  const ktx2 = new KTX2Loader().setTranscoderPath("/basis/").detectSupport(renderer)
  const gltfLoader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder)
  const hdrLoader = new UltraHDRLoader()
  hdrLoader.setDataType(THREE.HalfFloatType)
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()

  const models: Record<string, ModelAsset> = {}
  const materials: Record<string, PbrMaterialMaps> = {}
  const skies = {} as Record<SkyKind, SkyPack>
  const litMats: THREE.MeshStandardMaterial[] = []

  const total = MODEL_SLUGS.length + MATERIAL_SLUGS.length * 3 + Object.keys(SKY_MAP).length
  let done = 0
  const tick = () => {
    done++
    onProgress?.(Math.min(1, done / total))
  }

  await Promise.all([
    ...MODEL_SLUGS.map(async (slug) => {
      const gltf = await gltfLoader.loadAsync(`/assets/models/${slug}.glb`)
      models[slug] = prepModel(gltf, litMats)
      tick()
    }),
    ...MATERIAL_SLUGS.map(async (slug) => {
      const [map, normalMap, ormMap] = await Promise.all([
        ktx2.loadAsync(`/assets/materials/${slug}-color.ktx2`).then((t) => {
          tick()
          return prepRepeat(t, true)
        }),
        ktx2.loadAsync(`/assets/materials/${slug}-normal.ktx2`).then((t) => {
          tick()
          return prepRepeat(t, false)
        }),
        ktx2.loadAsync(`/assets/materials/${slug}-orm.ktx2`).then((t) => {
          tick()
          return prepRepeat(t, false)
        }),
      ])
      materials[slug] = { map, normalMap, ormMap }
    }),
    ...(Object.entries(SKY_MAP) as [SkyKind, string][]).map(async ([kind, slug]) => {
      const tex = await hdrLoader.loadAsync(`/assets/skies/${slug}.jpg`)
      tex.mapping = THREE.EquirectangularReflectionMapping
      const env = pmrem.fromEquirectangular(tex).texture
      skies[kind] = { background: tex, environment: env }
      tick()
    }),
  ])

  pmrem.dispose()
  return {
    models,
    materials,
    skies,
    litMats,
    dispose() {
      ktx2.dispose()
    },
  }
}

export function cloneStatic(asset: ModelAsset, tintPaintHex?: number): THREE.Group {
  const clone = asset.scene.clone(true)
  if (tintPaintHex !== undefined) {
    const tint = new THREE.Color(tintPaintHex)
    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      const next = mats.map((m) => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m
        const name = (m.name || "").toLowerCase()
        if (name === "paint" || name === "paint_body" || name.includes("motor-scooter_body") || name.includes("delivery-scooter_body")) {
          const copy = m.clone()
          copy.color.multiply(tint).lerp(tint, 0.55)
          return copy
        }
        return m
      })
      obj.material = Array.isArray(obj.material) ? next : next[0]
    })
  }
  return clone
}

export function cloneSkinned(asset: ModelAsset, tintHex?: string): THREE.Group {
  const clone = SkeletonUtils.clone(asset.scene) as THREE.Group
  if (tintHex) {
    const tint = new THREE.Color(tintHex)
    const soft = new THREE.Color("#ffffff").lerp(tint, 0.24)
    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      obj.castShadow = true
      obj.receiveShadow = true
      if (obj.material instanceof THREE.MeshStandardMaterial) {
        const copy = obj.material.clone()
        copy.color.multiply(soft)
        obj.material = copy
      }
    })
  }
  return clone
}

export function pbrSurface(
  maps: PbrMaterialMaps,
  opts: {
    color?: string
    repeatX?: number
    repeatY?: number
    roughness?: number
    metalness?: number
    normalScale?: number
    envMapIntensity?: number
    doubleSide?: boolean
  } = {},
): THREE.MeshStandardMaterial {
  const map = maps.map.clone()
  const normalMap = maps.normalMap.clone()
  const ormMap = maps.ormMap.clone()
  const rx = opts.repeatX ?? 1
  const ry = opts.repeatY ?? 1
  for (const t of [map, normalMap, ormMap]) {
    t.repeat.set(rx, ry)
    t.needsUpdate = true
  }
  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(opts.normalScale ?? 1, opts.normalScale ?? 1),
    aoMap: ormMap,
    aoMapIntensity: 0.75,
    roughnessMap: ormMap,
    metalnessMap: ormMap,
    roughness: opts.roughness ?? 1,
    metalness: opts.metalness ?? 1,
    color: opts.color ? new THREE.Color(opts.color) : new THREE.Color("#ffffff"),
    envMapIntensity: opts.envMapIntensity ?? 1,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  })
}
