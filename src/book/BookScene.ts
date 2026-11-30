// The 3D part of the reader: the shelves, the books, the camera, and the
// animations for opening, closing and turning pages.
import * as THREE from 'three';
import { SHELF_SIZE } from './library';
import type { BookInfo } from './library';
import type { Page } from './text';
import {
  backTexture, blankPageTexture, coverTexture, edgeTexture,
  endpaperTexture, pageTexture, setAnisotropy, spineTexture,
} from './textures';

// Sizes, in scene units. One unit is the width of a page.
const W = 1;
const H = 1.42;
const BOARD = 0.024;                // thickness of a cover
const OVERHANG = 0.03;              // how far a cover sticks out past the pages
const COVER_W = W + OVERHANG;
const COVER_H = H + 0.06;
const SPACING = 1.38;               // space between books on a shelf
const SHELF_GAP = 12;               // space between shelves
const BOOK_Y = COVER_H / 2;         // books stand on the shelf top at y = 0
const READ_Z = 2.3;                 // how far in front of the shelf an open book floats
const READ_TILT = -0.1;             // open book leans back slightly, like on a stand
const SEGMENTS = 32;                // how many strips a turning page bends in
const WALL = 0xf7f6f3;
const PAGE_TINT = 0xe2ded6;          // dims the white paper so it is not glaring
const MAX_ZOOM = 1.8;               // closest the camera can get while reading

type Look = {
  cloth: THREE.Material;
  cover: THREE.Material;
  back: THREE.Material;
  endpaper: THREE.Material;
  spine: THREE.Material;
};

type ShelfBook = { info: BookInfo; group: THREE.Group; home: THREE.Vector3 };

type OpenBook = {
  index: number;
  info: BookInfo;
  pages: Page[];
  spread: number;      // spread 0 shows the title page on the right
  last: number;
  group: THREE.Group;
  hinge: THREE.Group;  // the front cover turns around this
  spine: THREE.Mesh;
  rightBlock: THREE.Mesh;
  leftBlock: THREE.Mesh;
  rightPage: THREE.Mesh;
  leftPage: THREE.Mesh;
  textures: Map<string, THREE.Texture>;
};

type Turn = {
  direction: 1 | -1;
  from: number;
  to: number;
  amount: number;      // 0 = not turned yet, 1 = fully turned
  fromZ: number;
  toZ: number;
};

type Tween = { start: number; duration: number; update: (t: number) => void; done: () => void };

type Callbacks = {
  onPick: (index: number) => void;
  onTurn: (direction: 1 | -1) => void;
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function material(params: THREE.MeshStandardMaterialParameters) {
  return new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...params });
}

function box(width: number, height: number, depth: number, materials: THREE.Material | THREE.Material[]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), materials);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export default class BookScene {
  busy = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private light = new THREE.DirectionalLight(0xffffff, 1.8);
  private fog = new THREE.Fog(WALL, 40, 80);
  private raycaster = new THREE.Raycaster();
  private observer: ResizeObserver;
  private frame = 0;
  private lastTime = performance.now();

  private books: ShelfBook[] = [];
  private looks = new Map<number, Look>();
  private paper = material({ color: 0xf8f4ea, roughness: 0.95 });
  private pagesSide = material({ map: edgeTexture(false), roughness: 0.95 });
  private pagesTop = material({ map: edgeTexture(true), roughness: 0.95 });
  private blank = blankPageTexture();
  private unitBlock = new THREE.BoxGeometry(W, H, 1);
  private pageGeometry = new THREE.PlaneGeometry(W, H);

  private turnGeometry = new THREE.PlaneGeometry(W, H, SEGMENTS, 1);
  private turnFront: THREE.Mesh;
  private turnBack: THREE.Mesh;

  private selected = 0;
  private shelfX = 0;
  private targetShelfX = 0;
  private view = 0;             // 0 = looking at the shelf, 1 = reading
  private zoom = 1;
  private targetZoom = 1;
  private pointer = new THREE.Vector2();
  private pan = new THREE.Vector2();
  private open: OpenBook | null = null;
  private turn: Turn | null = null;
  private tweens: Tween[] = [];

  private container: HTMLElement;
  private callbacks: Callbacks;
  private library: BookInfo[];

  constructor(container: HTMLElement, callbacks: Callbacks, library: BookInfo[]) {
    this.container = container;
    this.callbacks = callbacks;
    this.library = library;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(WALL);
    setAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(WALL);
    this.scene.fog = this.fog;
    this.buildRoom();
    this.buildShelves();

    // The page that turns has two sides with different pages printed on them.
    this.turnFront = new THREE.Mesh(this.turnGeometry, material({ map: this.blank, color: PAGE_TINT, roughness: 0.9 }));
    this.turnBack = new THREE.Mesh(this.turnGeometry, material({ map: this.blank, color: PAGE_TINT, roughness: 0.9, side: THREE.BackSide }));
    for (const mesh of [this.turnFront, this.turnBack]) {
      mesh.castShadow = true;
      mesh.visible = false;
    }

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.addEventListener('wheel', this.onWheel, { passive: false });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.loop();
  }

  // ---------- Building the room ----------

  private buildRoom() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe6e0d6, 2.2));

    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.bias = -0.0005;
    this.light.shadow.intensity = 0.55;
    this.light.shadow.radius = 4;
    this.light.shadow.normalBias = 0.02;
    Object.assign(this.light.shadow.camera, { left: -7, right: 7, top: 6, bottom: -4, near: 0.5, far: 25 });
    this.light.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.light, this.light.target);

    const wall = new THREE.Mesh(new THREE.PlaneGeometry(200, 60), material({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.3 }));
    wall.position.set(0, 10, -0.5);
    wall.receiveShadow = true;
    this.scene.add(wall);
  }

  private look(info: BookInfo): Look {
    let look = this.looks.get(info.id);
    if (!look) {
      look = {
        cloth: material({ color: info.cover, roughness: 0.8 }),
        cover: material({ map: coverTexture(info), roughness: 0.7 }),
        back: material({ map: backTexture(info), roughness: 0.8 }),
        endpaper: material({ map: endpaperTexture(info), roughness: 0.95 }),
        spine: material({ map: spineTexture(info, info.thickness + BOARD * 2, COVER_H), roughness: 0.75 }),
      };
      this.looks.set(info.id, look);
    }
    return look;
  }

  private buildShelves() {
    const shelfCount = Math.ceil(this.library.length / SHELF_SIZE);
    const width = SHELF_SIZE * SPACING + 0.9;

    for (let s = 0; s < shelfCount; s++) {
      const plank = box(width, 0.09, 0.95, material({ color: 0x141414, roughness: 0.6 }));
      plank.position.set(s * SHELF_GAP, -0.045, -0.025);
      const trim = box(width, 0.006, 0.006, material({ color: 0xc9a961, roughness: 0.35, metalness: 0.6 }));
      trim.position.set(s * SHELF_GAP, -0.003, 0.452);
      this.scene.add(plank, trim);
    }

    this.library.forEach((info, i) => {
      const shelf = Math.floor(i / SHELF_SIZE);
      const slot = i % SHELF_SIZE;
      const home = new THREE.Vector3(shelf * SHELF_GAP + (slot - (SHELF_SIZE - 1) / 2) * SPACING, BOOK_Y, 0);
      const group = this.closedBook(info);
      group.position.copy(home);
      group.userData.index = i;
      this.scene.add(group);
      this.books.push({ info, group, home });
    });
  }

  // A closed book, centred on its middle, with the spine on the left.
  private closedBook(info: BookInfo) {
    const look = this.look(info);
    const t = info.thickness;
    const { cloth } = look;
    const group = new THREE.Group();

    const block = box(W, H, t, [this.pagesSide, this.paper, this.pagesTop, this.pagesTop, this.paper, this.paper]);
    const front = box(COVER_W, COVER_H, BOARD, [cloth, cloth, cloth, cloth, look.cover, look.endpaper]);
    front.position.set(OVERHANG / 2, 0, t / 2 + BOARD / 2);
    const back = box(COVER_W, COVER_H, BOARD, [cloth, cloth, cloth, cloth, look.endpaper, look.back]);
    back.position.set(OVERHANG / 2, 0, -t / 2 - BOARD / 2);
    const spine = box(BOARD, COVER_H, t + BOARD * 2, [cloth, look.spine, cloth, cloth, cloth, cloth]);
    spine.position.set(-W / 2 - BOARD / 2, 0, 0);

    group.add(block, front, back, spine);
    return group;
  }

  // ---------- Shelf ----------

  // instant jumps straight to the book's shelf instead of sliding there.
  select(index: number, instant = false) {
    this.selected = index;
    this.targetShelfX = Math.floor(index / SHELF_SIZE) * SHELF_GAP;
    if (instant) this.shelfX = this.targetShelfX;
  }

  private onPointerDown = (event: PointerEvent) => {
    if (this.busy || this.turn) return;
    const rect = this.renderer.domElement.getBoundingClientRect();

    if (this.open) {
      this.callbacks.onTurn(event.clientX > rect.left + rect.width / 2 ? 1 : -1);
      return;
    }

    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.books.map((b) => b.group), true)[0];
    let object: THREE.Object3D | null = hit?.object ?? null;
    while (object && object.userData.index === undefined) object = object.parent;
    if (object) this.callbacks.onPick(object.userData.index);
  };

  // ---------- Zoom ----------

  // Zoom only works while reading. 1 shows the whole book, MAX_ZOOM is the closest.
  zoomBy(step: number) {
    if (!this.open) return;
    this.targetZoom = Math.min(MAX_ZOOM, Math.max(1, this.targetZoom + step));
  }

  private onWheel = (event: WheelEvent) => {
    if (!this.open) return;
    event.preventDefault();
    this.zoomBy(event.deltaY < 0 ? 0.1 : -0.1);
  };

  // When zoomed in, the camera drifts towards wherever the mouse is, so you can look around the page.
  private onPointerMove = (event: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
  };

  // ---------- Opening and closing ----------

  async openBook(index: number, pages: Page[], spread: number) {
    if (this.busy || this.open) return;
    this.busy = true;

    const shelfBook = this.books[index];
    const info = shelfBook.info;
    const look = this.look(info);
    const t = info.thickness;
    const group = new THREE.Group();
    const hinge = new THREE.Group();

    const back = box(COVER_W, COVER_H, BOARD, [look.cloth, look.cloth, look.cloth, look.cloth, look.endpaper, look.back]);
    back.position.set(COVER_W / 2, 0, -BOARD / 2);

    const front = box(COVER_W, COVER_H, BOARD, [look.cloth, look.cloth, look.cloth, look.cloth, look.cover, look.endpaper]);
    front.position.set(COVER_W / 2, 0, BOARD / 2);
    hinge.add(front);

    const spine = box(BOARD, COVER_H, 1, [look.cloth, look.spine, look.cloth, look.cloth, look.cloth, look.cloth]);
    const blockMaterials = [this.pagesSide, this.paper, this.pagesTop, this.pagesTop, this.paper, this.paper];
    const rightBlock = new THREE.Mesh(this.unitBlock, blockMaterials);
    const leftBlock = new THREE.Mesh(this.unitBlock, blockMaterials);
    const rightPage = new THREE.Mesh(this.pageGeometry, material({ map: this.blank, color: PAGE_TINT, roughness: 0.9 }));
    const leftPage = new THREE.Mesh(this.pageGeometry, material({ map: this.blank, color: PAGE_TINT, roughness: 0.9 }));
    for (const mesh of [rightBlock, leftBlock, rightPage, leftPage]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    rightBlock.position.x = W / 2;
    leftBlock.position.x = -W / 2;
    rightPage.position.x = W / 2;
    leftPage.position.x = -W / 2;

    group.add(back, hinge, spine, rightBlock, leftBlock, rightPage, leftPage, this.turnFront, this.turnBack);
    this.scene.add(group);

    const last = Math.floor(pages.length / 2);
    this.open = {
      index, info, pages, last, group, hinge, spine, rightBlock, leftBlock, rightPage, leftPage,
      spread: Math.min(spread, last),
      textures: new Map(),
    };

    // Lay the book out open at the saved spread, then fold the left half
    // onto the right so it starts closed, exactly like the book on the shelf.
    this.setHinge(1);
    this.layout(this.open.spread);
    group.updateMatrixWorld(true);
    hinge.attach(leftBlock);
    hinge.attach(leftPage);
    this.setHinge(0);

    const closed = this.closedPose(shelfBook, t);
    group.position.copy(closed);
    shelfBook.group.visible = false;

    await this.animate(1600, (p) => {
      const move = ease(clamp01(p / 0.75));
      group.position.lerpVectors(closed, this.readPose(), move);
      group.rotation.x = lerp(0, READ_TILT, move);
      this.setHinge(ease(clamp01((p - 0.35) / 0.65)));
      this.view = move;
    });

    group.attach(leftBlock);
    group.attach(leftPage);
    this.busy = false;
  }

  async closeBook() {
    const open = this.open;
    if (!open || this.busy || this.turn) return;
    this.busy = true;
    this.targetZoom = 1;

    const shelfBook = this.books[open.index];
    const closed = this.closedPose(shelfBook, open.info.thickness);
    const start = open.group.position.clone();

    open.group.updateMatrixWorld(true);
    open.hinge.attach(open.leftBlock);
    open.hinge.attach(open.leftPage);

    await this.animate(1400, (p) => {
      this.setHinge(1 - ease(clamp01(p / 0.6)));
      const move = ease(clamp01((p - 0.25) / 0.75));
      open.group.position.lerpVectors(start, closed, move);
      open.group.rotation.x = lerp(READ_TILT, 0, move);
      this.view = 1 - move;
    });

    shelfBook.group.visible = true;
    this.scene.remove(open.group);
    open.group.remove(this.turnFront, this.turnBack);
    open.group.traverse((object) => {
      if (object instanceof THREE.Mesh && object.geometry !== this.unitBlock && object.geometry !== this.pageGeometry) {
        object.geometry.dispose();
      }
    });
    [open.rightPage, open.leftPage].forEach((page) => (page.material as THREE.Material).dispose());
    open.textures.forEach((texture) => texture.dispose());
    this.open = null;
    this.busy = false;
  }

  // Where the open book group must sit to look exactly like the book on the shelf.
  private closedPose(book: ShelfBook, thickness: number) {
    const p = book.group.position;
    return new THREE.Vector3(p.x - W / 2, p.y, p.z - thickness / 2);
  }

  private readPose() {
    return new THREE.Vector3(this.shelfX, BOOK_Y, READ_Z);
  }

  // 0 = front cover closed over the pages, 1 = front cover fully open on the left.
  private setHinge(amount: number) {
    const open = this.open!;
    const z = open.info.thickness * (1 - amount);
    open.hinge.rotation.y = Math.PI * amount;
    open.hinge.position.z = z;
    open.spine.scale.z = z + BOARD * 2;
    open.spine.position.set(-BOARD / 2, 0, z / 2);
    // Once the book lies open the spine is underneath, out of sight.
    open.spine.visible = amount < 0.95;
  }

  // ---------- Pages ----------

  // How thick the page blocks on each side are at a spread.
  private depths(spread: number) {
    const open = this.open!;
    const left = open.last > 0 ? (open.info.thickness * spread) / open.last : 0;
    return { left, right: open.info.thickness - left };
  }

  private setBlock(side: 'left' | 'right', depth: number) {
    const open = this.open!;
    const block = side === 'left' ? open.leftBlock : open.rightBlock;
    const page = side === 'left' ? open.leftPage : open.rightPage;
    block.visible = depth > 0.001;
    block.scale.z = Math.max(depth, 0.001);
    block.position.z = depth / 2;
    page.position.z = depth + 0.0015;
  }

  private showPage(side: 'left' | 'right', index: number | null) {
    const open = this.open!;
    const page = side === 'left' ? open.leftPage : open.rightPage;
    page.visible = index !== null;
    if (index !== null) (page.material as THREE.MeshStandardMaterial).map = this.texture(index);
  }

  private layout(spread: number) {
    const open = this.open!;
    open.spread = spread;
    const { left, right } = this.depths(spread);
    this.setBlock('left', left);
    this.setBlock('right', right);
    this.showPage('left', spread > 0 ? spread * 2 - 1 : null);
    this.showPage('right', spread * 2);
  }

  // Page textures are drawn when first needed. Only the most recent ones are kept.
  private texture(index: number, mirrored = false): THREE.Texture {
    const open = this.open!;
    if (index >= open.pages.length) return this.blank;

    const key = `${mirrored ? 'm' : ''}${index}`;
    let texture = open.textures.get(key);
    if (texture) {
      open.textures.delete(key);
    } else if (mirrored) {
      // The back of a page is seen from behind, so its picture is flipped.
      texture = this.texture(index).clone();
      texture.wrapS = THREE.RepeatWrapping;
      texture.repeat.x = -1;
      texture.offset.x = 1;
      texture.needsUpdate = true;
    } else {
      texture = pageTexture(open.info, open.pages, index);
    }
    open.textures.set(key, texture);

    if (open.textures.size > 40) {
      const [oldest] = open.textures.keys();
      open.textures.get(oldest)!.dispose();
      open.textures.delete(oldest);
    }
    return texture;
  }

  spreadInfo() {
    const open = this.open;
    return open ? { spread: open.spread, last: open.last, pages: open.pages.length } : null;
  }

  // Starts turning a page. Returns false if there is no page to turn that way.
  beginTurn(direction: 1 | -1) {
    const open = this.open;
    if (!open || this.busy || this.turn) return false;
    const from = open.spread;
    const to = from + direction;
    if (to < 0 || to > open.last) return false;

    const after = this.depths(to);
    const front = this.turnFront.material as THREE.MeshStandardMaterial;
    const back = this.turnBack.material as THREE.MeshStandardMaterial;

    if (direction === 1) {
      // The right page lifts, and the page under it shows.
      front.map = this.texture(from * 2);
      back.map = this.texture(from * 2 + 1, true);
      this.showPage('right', to * 2);
      this.setBlock('right', after.right);
      this.turn = { direction, from, to, amount: 0, fromZ: after.right, toZ: after.left };
    } else {
      // The left page lifts, and the page under it shows.
      front.map = this.texture(to * 2);
      back.map = this.texture(from * 2 - 1, true);
      this.showPage('left', to > 0 ? to * 2 - 1 : null);
      this.setBlock('left', after.left);
      this.turn = { direction, from, to, amount: 0, fromZ: after.left, toZ: after.right };
    }
    front.needsUpdate = true;
    back.needsUpdate = true;
    this.turnFront.visible = true;
    this.turnBack.visible = true;
    this.dragTurn(0);
    return true;
  }

  // Sets how far the page has turned, from 0 to 1.
  dragTurn(amount: number) {
    const turn = this.turn;
    if (!turn) return;
    turn.amount = clamp01(amount);

    // Angle 0 is lying on the right, angle PI is lying on the left.
    const angle = turn.direction === 1 ? turn.amount * Math.PI : (1 - turn.amount) * Math.PI;
    // The free edge trails behind while the page is in the air.
    const bend = Math.sin(turn.amount * Math.PI) * 0.9 * (turn.direction === 1 ? -1 : 1);
    this.bendPage(angle, bend);

    const z = lerp(turn.fromZ, turn.toZ, turn.amount) + 0.004;
    this.turnFront.position.z = z;
    this.turnBack.position.z = z;
  }

  // Bends the turning page strip by strip, starting at the spine.
  private bendPage(angle: number, bend: number) {
    const position = this.turnGeometry.attributes.position;
    const columns = SEGMENTS + 1;
    const xs = [0];
    const zs = [0];
    for (let i = 1; i < columns; i++) {
      const u = (i - 0.5) / SEGMENTS;
      const a = Math.min(Math.PI, Math.max(0, angle + bend * u * u));
      xs.push(xs[i - 1] + (W / SEGMENTS) * Math.cos(a));
      zs.push(zs[i - 1] + (W / SEGMENTS) * Math.sin(a));
    }
    for (let v = 0; v < position.count; v++) {
      position.setX(v, xs[v % columns]);
      position.setZ(v, zs[v % columns]);
    }
    position.needsUpdate = true;
    this.turnGeometry.computeVertexNormals();
  }

  // Lets go of the page. It either finishes turning or falls back.
  async endTurn(complete: boolean) {
    const turn = this.turn;
    const open = this.open;
    if (!turn || !open || this.busy) return;
    this.busy = true;

    const start = turn.amount;
    const target = complete ? 1 : 0;
    await this.animate(250 + Math.abs(target - start) * 500, (p) => this.dragTurn(lerp(start, target, ease(p))));

    this.turnFront.visible = false;
    this.turnBack.visible = false;
    this.layout(complete ? turn.to : turn.from);
    this.turn = null;
    this.busy = false;
  }

  async turnPage(direction: 1 | -1) {
    if (!this.beginTurn(direction)) return false;
    await this.endTurn(true);
    return true;
  }

  // ---------- Animation and drawing ----------

  private animate(duration: number, update: (t: number) => void) {
    return new Promise<void>((resolve) => {
      this.tweens.push({ start: performance.now(), duration, update, done: resolve });
    });
  }

  private resize() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  // Distance the camera must be from something to fit it on screen.
  private fit(width: number, height: number) {
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return Math.max(height / 2 / tan, width / 2 / (tan * this.camera.aspect));
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    for (const tween of [...this.tweens]) {
      const t = clamp01((now - tween.start) / tween.duration);
      tween.update(t);
      if (t >= 1) {
        this.tweens.splice(this.tweens.indexOf(tween), 1);
        tween.done();
      }
    }

    // Slide between shelves, and pull the selected book forward.
    const follow = 1 - Math.exp(-dt * 6);
    this.shelfX = lerp(this.shelfX, this.targetShelfX, follow);
    this.books.forEach((book, i) => {
      const target = book.home.clone();
      if (i === this.selected) target.add(new THREE.Vector3(0, 0.1, 0.45));
      book.group.position.lerp(target, follow);
    });

    // Camera moves between the shelf view and the reading view.
    const shelfDistance = this.fit(SHELF_SIZE * SPACING + 1.4, 2.8);
    this.zoom = lerp(this.zoom, this.targetZoom, follow);
    const reach = 1 - 1 / this.zoom;
    this.pan.lerp(new THREE.Vector2(this.pointer.x * COVER_W * reach, this.pointer.y * (COVER_H / 2) * reach), follow);
    const readDistance = this.fit(COVER_W * 2 + 0.6, COVER_H + 0.5) / this.zoom;
    const shelfTarget = new THREE.Vector3(this.shelfX, 0.8, 0);
    const readTarget = new THREE.Vector3(this.shelfX + this.pan.x, BOOK_Y + this.pan.y, READ_Z);
    const target = shelfTarget.lerp(readTarget, this.view);
    const distance = lerp(shelfDistance, readDistance, this.view);
    this.camera.position.set(target.x, target.y + distance * lerp(0.08, 0.12, this.view), target.z + distance);
    this.camera.lookAt(target);

    // Fade the shelf into the background while reading.
    this.fog.near = lerp(40, readDistance + 0.4, this.view);
    this.fog.far = lerp(80, readDistance + 2.4, this.view);

    this.light.position.set(this.shelfX - 2.5, 5.5, 9);
    this.light.target.position.set(this.shelfX, 0.5, 0);

    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('wheel', this.onWheel);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((m) => {
          (m as THREE.MeshStandardMaterial).map?.dispose();
          m.dispose();
        });
      }
    });
    this.open?.textures.forEach((texture) => texture.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
