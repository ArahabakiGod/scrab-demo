import * as T from "three";
import { homeLabData as DATA, type HomeLabData } from "@scrab/shared/data";
import {
  createHomeSpace,
  type LabItem,
  type LabPose,
  type SpaceError,
  type Vec3,
} from "@scrab/shared/home-space";
import { disposeObject, makeItem, makeRoom } from "./models";
import { HomeSkin } from "./skin";
import { paintedRoom } from "./room";
import { RoomCrab } from "./crab";
import { HOME_BACKDROP } from "../../game/homeBackdrop";

export const LOOKS = [
  { eyeX: 22, eyeY: 100, eyeZ: 155, fill: 2.6, ambient: 2.1, warmth: 0xffe5be },
  { eyeX: 38, eyeY: 125, eyeZ: 160, fill: 3.1, ambient: 1.7, warmth: 0xffe0b2 },
  { eyeX: 50, eyeY: 150, eyeZ: 160, fill: 2.5, ambient: 2.2, warmth: 0xffead3 },
  {
    eyeX: 28,
    eyeY: 115,
    eyeZ: 160,
    fill: 3.5,
    ambient: 1.45,
    warmth: 0xffd19d,
  },
] as const;
const CAMERA_MARGIN = 1.12;
const MAX_DPR = 2;
const SELECT_COLOR = 0x387f80;
const ERROR_COLOR = 0xd95f48;
const PAINTED_LOOKS = [
  { ambient: 1.35, fill: 1.5, exposure: 1.0 },
  { ambient: 1.8, fill: 1.8, exposure: 1.1 },
  { ambient: 2.0, fill: 0.8, exposure: 1.0 },
  { ambient: 1.1, fill: 2.3, exposure: 1.15 },
];
const WALK_VIEW = 76;

interface Callbacks {
  select(id: LabItem): void;
  commit(layout: LabPose[]): void;
  preview(error: SpaceError | null, dragging: boolean): void;
  failed(): void;
  blocked?(blocked: boolean): void;
}
interface Drag {
  id: LabItem;
  pointer: number;
  before: LabPose[];
  offset: { x: number; z: number };
  start: { x: number; y: number };
  moved: boolean;
  tapMove: boolean;
}

export class HomeLabScene {
  readonly renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 600);
  private objects = new Map<LabItem, { mode: string; group: T.Group }>();
  private ray = new T.Raycaster();
  private observer: ResizeObserver;
  private layout: LabPose[];
  private display: LabPose[];
  private selected: LabItem | null = null;
  private drag: Drag | null = null;
  private outline: T.LineLoop | null = null;
  private disposed = false;
  private frame = 0;
  private fill: T.DirectionalLight;
  private ambient: T.HemisphereLight;
  private look = 1;
  private space;
  private skin: HomeSkin | null = null;
  private crab: RoomCrab | null = null;
  private walking = false;
  private cameraCenter = 0;
  private walkPointer: { id: number; x: number; y: number } | null = null;

  constructor(
    private mount: HTMLElement,
    layout: LabPose[],
    private callbacks: Callbacks,
    private options: {
      data?: HomeLabData;
      homeId?: string;
      walking?: boolean;
    } = {},
  ) {
    this.space = createHomeSpace(options.data ?? DATA);
    this.walking = options.walking ?? false;
    this.layout = layout;
    this.display = layout;
    this.renderer = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_DPR));
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.mount.appendChild(this.renderer.domElement);
    if (!options.homeId) this.scene.add(makeRoom());
    this.ambient = new T.HemisphereLight(0xfff0d9, 0xa88461, 1.7);
    this.scene.add(this.ambient);
    this.fill = new T.DirectionalLight(0xffe0b2, 3.1);
    this.fill.position.set(-35, 90, 45);
    this.fill.castShadow = false;
    this.scene.add(this.fill);
    this.setLook(1);
    this.paint(layout, true);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(mount);
    const c = this.renderer.domElement;
    c.addEventListener("pointerdown", this.down);
    c.addEventListener("pointermove", this.move);
    c.addEventListener("pointerup", this.up);
    c.addEventListener("pointercancel", this.cancel);
    c.addEventListener("lostpointercapture", this.cancel);
    c.addEventListener("webglcontextlost", this.contextLost);
    this.resize();
    if (options.homeId)
      void HomeSkin.load(options.homeId)
        .then((skin) => {
          if (this.disposed) {
            skin.dispose();
            return;
          }
          this.skin = skin;
          this.scene.add(paintedRoom(options.homeId!, this.space, skin));
          this.crab = new RoomCrab(
            this.space,
            () => this.layout,
            skin.crab,
            () => this.schedule(),
          );
          this.scene.add(this.crab.group);
          this.crab.setEnabled(this.walking);
          for (const [id, entry] of this.objects) skin.apply(id, entry.group);
          this.setLook(this.look);
        })
        .catch((error) => {
          if (!this.disposed) {
            console.error(error);
            this.callbacks.failed();
          }
        });
  }

  setLook(index: number): void {
    this.look = Math.max(0, Math.min(LOOKS.length - 1, index));
    const v = LOOKS[this.look]!;
    this.camera.position.set(v.eyeX, v.eyeY, v.eyeZ);
    this.camera.lookAt(0, 15, 0);
    this.fill.intensity = v.fill;
    this.fill.color.set(v.warmth);
    this.ambient.intensity = v.ambient;
    if (this.options.homeId) {
      const paint = PAINTED_LOOKS[this.look]!;
      this.camera.position.set(0, 115, 190);
      this.camera.lookAt(0, 15, 0);
      this.fill.position.set(-40, 150, 80);
      this.fill.color.set(0xffeed4);
      this.fill.intensity = paint.fill;
      this.ambient.intensity = paint.ambient;
      this.renderer.toneMappingExposure = paint.exposure;
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.resize();
  }

  setWalking(on: boolean): void {
    this.cancel();
    this.walkPointer = null;
    this.walking = on;
    this.crab?.setEnabled(on);
    this.paint(this.layout, true);
    this.resize();
  }
  setStick(x: number, z: number): void {
    this.callbacks.blocked?.(false);
    this.crab?.setStick(x, z);
  }

  update(layout: LabPose[], selected: LabItem | null): void {
    this.layout = layout;
    this.selected = selected;
    if (!this.drag) this.paint(layout, true);
  }

  private resize(): void {
    if (this.disposed) return;
    const { width, height } = this.mount.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height);
    this.camera.updateMatrixWorld();
    const inv = this.camera.matrixWorldInverse;
    const points: T.Vector3[] = [];
    const room = this.space.data.room;
    for (const x of [-room.width / 2 - 3, room.width / 2 + 3])
      for (const y of [-3, room.height + 2])
        for (const z of [-room.depth / 2 - 2, room.depth / 2 + 2])
          points.push(new T.Vector3(x, y, z).applyMatrix4(inv));
    const bounds = new T.Box3().setFromPoints(points),
      size = bounds.getSize(new T.Vector3()),
      mid = bounds.getCenter(new T.Vector3());
    const span =
      this.options.homeId && this.walking
        ? Math.min(room.width + 6, WALK_VIEW) / (width / height)
        : Math.max(size.y, size.x / (width / height)) * CAMERA_MARGIN;
    this.cameraCenter = 0;
    this.camera.left = mid.x - (span * (width / height)) / 2;
    this.camera.right = mid.x + (span * (width / height)) / 2;
    this.camera.top = mid.y + span / 2;
    this.camera.bottom = mid.y - span / 2;
    const art = this.options.homeId && HOME_BACKDROP[this.options.homeId];
    if (art && this.skin) {
      const img = this.skin.backdrop.image as HTMLImageElement;
      const ceiling = new T.Vector3(
        0,
        ((art.widthCm * img.height) / img.width) * art.floorTop,
        -room.depth / 2,
      ).applyMatrix4(inv).y;
      const shift = Math.max(0, this.camera.top - ceiling);
      this.camera.top -= shift;
      this.camera.bottom -= shift;
    }
    this.camera.updateProjectionMatrix();
    this.followCrab();
    this.schedule();
  }

  private schedule(): void {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = 0;
      if (this.disposed) return;
      const moving = this.crab?.tick(time, this.camera) ?? false;
      this.followCrab();
      this.renderer.render(this.scene, this.camera);
      if (moving) this.schedule();
    });
  }

  private followCrab(): void {
    if (!this.walking || !this.crab) return;
    const half = (this.camera.right - this.camera.left) / 2;
    const limit = Math.max(0, this.space.data.room.width / 2 - half + 4);
    const x = Math.max(-limit, Math.min(limit, this.crab.position.x));
    const dx = x - this.cameraCenter;
    this.camera.left += dx;
    this.camera.right += dx;
    this.cameraCenter = x;
    this.camera.updateProjectionMatrix();
  }

  private paint(layout: LabPose[], valid: boolean): void {
    this.display = layout;
    for (const p of layout) {
      let entry = this.objects.get(p.id);
      if (!entry || entry.mode !== p.mode) {
        if (entry) {
          this.scene.remove(entry.group);
          disposeObject(entry.group);
        }
        const group = makeItem(p.id, p.mode);
        this.skin?.apply(p.id, group);
        group.userData.item = p.id;
        entry = { mode: p.mode, group };
        this.objects.set(p.id, entry);
        this.scene.add(group);
      }
      const w = this.space.worldPose(p, layout);
      entry.group.position.fromArray(w.position);
      entry.group.rotation.set(
        0,
        (w.yaw * Math.PI) / 180,
        (w.roll * Math.PI) / 180,
      );
      entry.group.traverse((node) => {
        if (!(node instanceof T.Mesh)) return;
        for (const mat of Array.isArray(node.material)
          ? node.material
          : [node.material]) {
          if (mat instanceof T.MeshStandardMaterial) {
            mat.emissive.set(
              !this.walking && p.id === this.selected
                ? valid
                  ? 0x233d35
                  : 0x7d1408
                : 0x000000,
            );
            mat.emissiveIntensity =
              !this.walking && p.id === this.selected ? 0.12 : 0;
          }
        }
      });
    }
    this.drawOutline(layout, valid);
    this.scene.updateMatrixWorld(true);
    this.renderer.shadowMap.needsUpdate = true;
    this.schedule();
  }

  private drawOutline(layout: LabPose[], valid: boolean): void {
    if (this.outline) {
      this.scene.remove(this.outline);
      this.outline.geometry.dispose();
      (this.outline.material as T.Material).dispose();
      this.outline = null;
    }
    const p = this.walking
      ? undefined
      : layout.find((q) => q.id === this.selected);
    if (!p) return;
    const [w, d] = this.space.data.items[p.id].support[p.mode]!,
      at = this.space.worldPose(p, layout);
    const points = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2],
    ].map(([x, z]) =>
      p.surface === "wall"
        ? new T.Vector3(x!, z!, 1.55)
        : new T.Vector3(x!, 0.4, z!),
    );
    const outline = new T.LineLoop(
      new T.BufferGeometry().setFromPoints(points),
      new T.LineBasicMaterial({
        color: valid ? SELECT_COLOR : ERROR_COLOR,
        depthTest: false,
        transparent: true,
        opacity: 0.8,
      }),
    );
    outline.position.fromArray(at.position);
    outline.rotation.set(
      0,
      (at.yaw * Math.PI) / 180,
      (at.roll * Math.PI) / 180,
    );
    outline.renderOrder = 10;
    this.outline = outline;
    this.scene.add(outline);
  }

  private pointer(e: PointerEvent): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        (-(e.clientY - r.top) / r.height) * 2 + 1,
      ),
      this.camera,
    );
  }
  private planePoint(
    e: PointerEvent,
    p: LabPose,
    layout: LabPose[],
  ): { x: number; z: number } | null {
    this.pointer(e);
    const plane =
      p.surface === "wall"
        ? new T.Plane(new T.Vector3(0, 0, 1), this.space.data.room.depth / 2)
        : new T.Plane(
            new T.Vector3(0, 1, 0),
            -this.space.surfaceHeight(p.surface),
          );
    const at = this.ray.ray.intersectPlane(plane, new T.Vector3());
    return at
      ? this.space.surfacePoint(p.surface, at.toArray() as Vec3, layout)
      : null;
  }

  private down = (e: PointerEvent): void => {
    if (this.drag || e.button !== 0 || !e.isPrimary) return;
    if (this.walking) {
      this.walkPointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
    this.pointer(e);
    const hit = this.ray.intersectObjects(
      [...this.objects.values()].map((o) => o.group),
      true,
    )[0];
    let obj = hit?.object;
    while (obj && !obj.userData.item) obj = obj.parent ?? undefined;
    const hitId = obj?.userData.item as LabItem | undefined;
    const id = hitId ?? this.selected;
    if (!id) return;
    const p = this.layout.find((q) => q.id === id)!;
    const point = this.planePoint(e, p, this.layout);
    if (!point) return;
    this.selected = id;
    this.callbacks.select(id);
    this.drag = {
      id,
      pointer: e.pointerId,
      before: this.layout,
      offset: hitId ? { x: point.x - p.x, z: point.z - p.z } : { x: 0, z: 0 },
      start: { x: e.clientX, y: e.clientY },
      moved: false,
      tapMove: !hitId,
    };
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.paint(this.layout, true);
    e.preventDefault();
  };
  private move = (e: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || drag.pointer !== e.pointerId) return;
    if (Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) > 3)
      drag.moved = true;
    if (!drag.moved) return;
    this.previewDrag(e);
    e.preventDefault();
  };
  private previewDrag(e: PointerEvent): void {
    const drag = this.drag!;
    const p = drag.before.find((q) => q.id === drag.id)!;
    const at = this.planePoint(e, p, drag.before);
    if (!at) return;
    const next = this.space.replacePose(drag.before, {
      ...p,
      x: at.x - drag.offset.x,
      z: at.z - drag.offset.z,
    });
    const valid = this.space.validateHomeLab(next);
    this.paint(next, valid.ok);
    this.callbacks.preview(valid.ok ? null : valid.error, true);
  }
  private up = (e: PointerEvent): void => {
    if (this.walking) {
      const tap = this.walkPointer;
      this.walkPointer = null;
      if (
        tap?.id === e.pointerId &&
        Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12
      ) {
        this.pointer(e);
        const at = this.ray.ray.intersectPlane(
          new T.Plane(new T.Vector3(0, 1, 0), 0),
          new T.Vector3(),
        );
        if (at) this.callbacks.blocked?.(!this.crab?.go({ x: at.x, z: at.z }));
      }
      if (this.renderer.domElement.hasPointerCapture(e.pointerId))
        this.renderer.domElement.releasePointerCapture(e.pointerId);
      return;
    }
    const drag = this.drag;
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.tapMove || drag.moved) this.previewDrag(e);
    const next = this.display,
      valid = this.space.validateHomeLab(next);
    this.drag = null;
    if (valid.ok && (drag.moved || drag.tapMove)) {
      this.layout = next;
      this.callbacks.commit(next);
    } else this.paint(drag.before, true);
    this.callbacks.preview(valid.ok ? null : valid.error, false);
    if (this.renderer.domElement.hasPointerCapture(e.pointerId))
      this.renderer.domElement.releasePointerCapture(e.pointerId);
  };
  private cancel = (): void => {
    this.walkPointer = null;
    if (!this.drag) return;
    const before = this.drag.before;
    this.drag = null;
    this.paint(before, true);
    this.callbacks.preview(null, false);
  };
  private contextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.failed();
  };

  screenPoint(at: Vec3): { x: number; y: number } {
    const p = new T.Vector3(...at).project(this.camera),
      r = this.renderer.domElement.getBoundingClientRect();
    return {
      x: r.left + ((p.x + 1) / 2) * r.width,
      y: r.top + ((1 - p.y) / 2) * r.height,
    };
  }
  snapshot(): {
    layout: LabPose[];
    selected: LabItem | null;
    calls: number;
    triangles: number;
    room: HomeLabData["room"];
    shelves: number;
    walking: boolean;
    crab: ReturnType<RoomCrab["snapshot"]> | null;
    painted: boolean;
  } {
    return {
      layout: this.layout.map((p) => ({ ...p })),
      selected: this.selected,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      room: this.space.data.room,
      shelves: this.space.shelves.length,
      walking: this.walking,
      crab: this.crab?.snapshot() ?? null,
      painted: !!this.skin,
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.crab?.dispose();
    const c = this.renderer.domElement;
    c.removeEventListener("pointerdown", this.down);
    c.removeEventListener("pointermove", this.move);
    c.removeEventListener("pointerup", this.up);
    c.removeEventListener("pointercancel", this.cancel);
    c.removeEventListener("lostpointercapture", this.cancel);
    c.removeEventListener("webglcontextlost", this.contextLost);
    if (this.outline) {
      this.outline.geometry.dispose();
      (this.outline.material as T.Material).dispose();
    }
    disposeObject(this.scene);
    this.skin?.dispose();
    this.fill.shadow.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    c.remove();
  }
}
