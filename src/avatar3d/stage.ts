import {
  DirectionalLight,
  FrontSide,
  type MeshStandardMaterial,
  NeutralToneMapping,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  type SkinnedMesh,
  SRGBColorSpace,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Pose } from '../demo/motion.ts'
import type { Avatar } from '../ui/avatar.ts'
import { Expression, Face } from './face.ts'
import { Rig } from './solve.ts'

/*
 * 3D-Айгерим: одна модель и один WebGL на всю страницу. Каждый показ (плитка встречи, карточка
 * жеста, миниатюры словаря) просит кадр со своей позой, выражением и обрезкой, а готовая картинка
 * копируется в его обычный canvas. Так на странице с двадцатью миниатюрами всего один контекст WebGL.
 *
 * Модель: Microsoft Rocketbox Sports_Female_02 (MIT). Одежду и глаза перерисовывает
 * scripts/avatar-clothes.py, для браузера модель готовит scripts/avatar-prepare.py.
 */

const MODEL_URL = `${import.meta.env.BASE_URL}avatar/aigerim.glb`

/** Как у рисованной Айгерим (src/demo/signDemo.ts): нос в (200, 117), ширина плеч 120. */
const SVG_NOSE = { x: 200, y: 117 }
const SVG_SW = 120
/** Камера в полутора метрах: как собеседник за столом, без искажений лица. */
const CAMERA_DIST = 1.5

export interface Shot {
  /** Видимая область в координатах рисунка Айгерим: [x, y, ширина, высота], заполняет кадр. */
  crop: readonly [number, number, number, number]
  pose: Pose | null
  figure: Avatar
  expr: Expression
  now: number
}

export class Stage {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(20, 1, 0.3, 5)
  private readonly rig: Rig
  private readonly face: Face
  private bufW = 0
  private bufH = 0
  alive = true

  private constructor(renderer: WebGLRenderer, model: Object3D) {
    this.renderer = renderer
    const scene = this.scene
    scene.add(model)
    const meshes: SkinnedMesh[] = []
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    model.traverse((o) => {
      const m = o as SkinnedMesh
      if (!m.isMesh) return
      meshes.push(m)
      // Поза меняет форму, а рамка видимости считается по исходной: не отсекаем.
      m.frustumCulled = false
      m.castShadow = true
      m.receiveShadow = true
      const mat = m.material as MeshStandardMaterial
      for (const tex of [mat.map, mat.normalMap, mat.roughnessMap] as (Texture | null)[]) if (tex) tex.anisotropy = aniso
      if (mat.name.includes('opacity')) {
        // Волосы: полупрозрачные пряди без сортировки, через сглаживание краёв (alpha to coverage).
        // Едва заметные пряди отбрасываем: иначе вокруг головы рябь из точек.
        mat.transparent = false
        mat.depthWrite = true
        mat.alphaToCoverage = true
        mat.alphaTest = 0.3
        // Ресницам нужна плавная прозрачность, иначе они как чёрная гребёнка.
        const lashes = mat.clone()
        lashes.alphaToCoverage = false
        lashes.alphaTest = 0.02
        lashes.transparent = true
        lashes.depthWrite = false
        splitLashes(m, model)
        m.material = [mat, lashes]
        m.castShadow = false
      } else {
        mat.side = FrontSide
        mat.envMapIntensity = 0.8
        // Текстура кожи слишком оранжевая под тёплым светом: чуть приглушаем красный и жёлтый.
        if (mat.name.includes('head') || mat.name.includes('body')) mat.color.setRGB(0.98, 0.95, 0.93)
      }
      mat.needsUpdate = true
    })
    this.rig = new Rig(model)
    this.face = new Face(this.rig, meshes, scene)

    const pmrem = new PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.45
    pmrem.dispose()

    const chest = this.rig.bodyToWorld(0, 0.7, 0)
    // Тёплый основной свет спереди сверху, со стороны её левой руки: пальцы отбрасывают
    // мягкие тени друг на друга и на лицо, поэтому видно, какой палец ближе.
    const key = new DirectionalLight(0xfff0e2, 2.4)
    key.position.set(chest.x + 0.9, chest.y + 1.3, 1.9)
    key.target.position.copy(chest)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    const sc = key.shadow.camera
    sc.left = -0.55
    sc.right = 0.55
    sc.top = 0.6
    sc.bottom = -0.6
    sc.near = 0.5
    sc.far = 4.5
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.006
    key.shadow.radius = 3
    // Мягкий заполняющий с другой стороны и холодный контровой из окна за спиной (как у рисунка).
    const fill = new DirectionalLight(0xdfe6ff, 0.5)
    fill.position.set(chest.x - 1.4, chest.y + 0.4, 1.2)
    fill.target.position.copy(chest)
    const rim = new DirectionalLight(0x9fb4ff, 2.2)
    rim.position.set(chest.x - 1.0, chest.y + 1.2, -1.4)
    rim.target.position.copy(chest)
    scene.add(key, key.target, fill, fill.target, rim, rim.target)
  }

  static async create(): Promise<Stage> {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(1)
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = NeutralToneMapping
    renderer.toneMappingExposure = 1.0
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const gltf = await loader.loadAsync(MODEL_URL)
    const stage = new Stage(renderer, gltf.scene)
    renderer.domElement.addEventListener('webglcontextlost', () => (stage.alive = false))
    // Первый кадр компилирует шейдеры: делаем это сразу, а не на глазах у человека.
    renderer.compile(stage.scene, stage.camera)
    return stage
  }

  /** Нарисовать кадр показа в 2D-контекст размером W×H пикселей. false, если WebGL потерян. */
  draw(ctx: CanvasRenderingContext2D, W: number, H: number, shot: Shot): boolean {
    if (!this.alive) return false
    const r = this.renderer
    if (W > this.bufW || H > this.bufH) {
      this.bufW = Math.max(this.bufW, W)
      this.bufH = Math.max(this.bufH, H)
      r.setSize(this.bufW, this.bufH, false)
    }
    shot.expr.update(shot.figure, shot.now)
    this.rig.reset()
    this.rig.update()
    this.face.body(shot.figure, shot.expr, shot.now)
    this.rig.pose(shot.pose)
    this.frame(shot.crop, W, H)
    this.face.details(shot.figure, shot.expr, shot.now, this.camera.position)
    this.rig.update()

    r.setViewport(0, 0, W, H)
    r.setScissor(0, 0, W, H)
    r.setScissorTest(true)
    r.render(this.scene, this.camera)
    // Кадр лежит в левом нижнем углу буфера WebGL.
    ctx.drawImage(r.domElement, 0, this.bufH - H, W, H, 0, 0, W, H)
    return true
  }

  /** Камера смотрит прямо на центр обрезки; обрезка заполняет кадр, как SVG с xMidYMid slice. */
  private frame(crop: readonly [number, number, number, number], W: number, H: number) {
    const cw = crop[2] / SVG_SW
    const ch = crop[3] / SVG_SW
    const bx = (crop[0] + crop[2] / 2 - SVG_NOSE.x) / SVG_SW
    const by = (crop[1] + crop[3] / 2 - SVG_NOSE.y) / SVG_SW
    const visible = W / H > cw / ch ? (cw * H) / W : ch
    const c = this.rig.bodyToWorld(bx, by, this.rig.nose.z + CAMERA_DIST)
    const cam = this.camera
    cam.position.copy(c)
    cam.fov = (2 * Math.atan((visible * this.rig.sw) / 2 / CAMERA_DIST) * 180) / Math.PI
    cam.aspect = W / H
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }
}

/**
 * Ресницы и волосы в модели одной сеткой. Треугольники у глаз (ближе 3 см к центру глаза)
 * уходят во вторую группу со своим материалом.
 */
function splitLashes(m: SkinnedMesh, model: Object3D) {
  model.updateMatrixWorld(true)
  const eyes = ['Bip01_LEye', 'Bip01_REye'].map((n) => model.getObjectByName(n)!.getWorldPosition(new Vector3()))
  const geo = m.geometry
  const index = geo.index!
  const pos: Vector3[] = []
  const count = geo.attributes.position.count
  for (let i = 0; i < count; i++) pos.push(m.getVertexPosition(i, new Vector3()).applyMatrix4(m.matrixWorld))
  const hair: number[] = []
  const lash: number[] = []
  const c = new Vector3()
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t), b = index.getX(t + 1), d = index.getX(t + 2)
    c.copy(pos[a]).add(pos[b]).add(pos[d]).multiplyScalar(1 / 3)
    ;(Math.min(...eyes.map((e) => e.distanceTo(c))) < 0.03 ? lash : hair).push(a, b, d)
  }
  const arr = index.array as Uint16Array | Uint32Array
  arr.set([...hair, ...lash])
  index.needsUpdate = true
  geo.clearGroups()
  geo.addGroup(0, hair.length, 0)
  geo.addGroup(hair.length, lash.length, 1)
}

let loading: Promise<Stage | null> | null = null

/** 3D-Айгерим включена: ?avatar=2d оставляет рисованную. */
export function want3d(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(location.search).get('avatar') !== '2d'
}

/** Общая сцена на всю страницу; null, если WebGL нет или модель не загрузилась. */
export function loadStage(): Promise<Stage | null> {
  if (!loading) {
    loading = want3d()
      ? Stage.create().catch((e: unknown) => {
          console.warn('3D-Айгерим не загрузилась, показываем рисованную', e)
          return null
        })
      : Promise.resolve(null)
  }
  return loading
}

export { Expression }
