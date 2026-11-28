type Point = { x: number; y: number };
type Motion = Point & { id: number; angle: number; vx: number; vy: number; angularVelocity: number };
type ToolType = "ball" | "domino" | "crate" | "ramp" | "spring" | "bumper";
type BodyType = ToolType | "ground" | "wall" | "bell";
type BodySpec = { shape: "circle" | "box"; radius?: number; width?: number; height?: number; mass: number; restitution: number; friction: number; dynamic: boolean };
type PhysicsBody = Motion & Required<BodySpec> & { type: BodyType; inverseMass: number; inertia: number; inverseInertia: number; userPlaced: boolean; color: string; sensor: boolean };
type BodyOptions = { userPlaced?: boolean; color?: string };
type Hit = { normal: Point; penetration: number; point: Point };
type Tool = { type: ToolType; name: string; icon: string; description: string };

function required<T>(value: T | null, label: string): T {
  if (value === null) throw new Error("Missing " + label);
  return value;
}

const WORLD_WIDTH = 1000;
const WORLD_HEIGHT = 600;
const canvas = required(document.querySelector<HTMLCanvasElement>("#scene"), "#scene");
const ctx = required(canvas.getContext("2d"), "2D canvas context");
const gravitySlider = required(document.querySelector<HTMLInputElement>("#gravity-slider"), "#gravity-slider");
const gravityValue = required(document.querySelector<HTMLOutputElement>("#gravity-value"), "#gravity-value");
const runButton = required(document.querySelector<HTMLButtonElement>("#run-button"), "#run-button");
const statusText = required(document.querySelector<HTMLElement>("#status-text"), "#status-text");
const statusIcon = required(document.querySelector<HTMLElement>("#status-icon"), "#status-icon");
const announcer = required(document.querySelector<HTMLElement>("#announcer"), "#announcer");
const liveDot = required(document.querySelector<HTMLElement>("#live-dot"), "#live-dot");

const tools: Tool[] = [
  { type: "ball", name: "Marble", icon: "🔵", description: "A rolling ball. Gravity-ready." },
  { type: "domino", name: "Domino", icon: "🁣", description: "Topples and knocks into things." },
  { type: "crate", name: "Wooden block", icon: "📦", description: "A sturdy, movable box." },
  { type: "ramp", name: "Ramp", icon: "🛝", description: "A fixed sloping surface." },
  { type: "spring", name: "Springboard", icon: "🌀", description: "A bouncy platform." },
  { type: "bumper", name: "Bumper", icon: "🟠", description: "A round, fixed obstacle." }
];

const dimensions: Record<BodyType, BodySpec> = {
  ball: { shape: "circle", radius: 14, mass: 1.1, restitution: .38, friction: .23, dynamic: true },
  domino: { shape: "box", width: 15, height: 58, mass: .55, restitution: .08, friction: .82, dynamic: true },
  crate: { shape: "box", width: 46, height: 42, mass: 2.1, restitution: .08, friction: .68, dynamic: true },
  ramp: { shape: "box", width: 190, height: 13, mass: 0, restitution: .12, friction: .78, dynamic: false },
  spring: { shape: "box", width: 128, height: 15, mass: 0, restitution: 1.04, friction: .27, dynamic: false },
  bumper: { shape: "circle", radius: 23, mass: 0, restitution: .88, friction: .25, dynamic: false },
  ground: { shape: "box", width: 1200, height: 70, mass: 0, restitution: .12, friction: .82, dynamic: false },
  wall: { shape: "box", width: 34, height: 700, mass: 0, restitution: .15, friction: .75, dynamic: false },
  bell: { shape: "box", width: 30, height: 34, mass: 0, restitution: .12, friction: .6, dynamic: false }
};

let world: PhysicsBody[] = [];
let selectedId: number | null = null;
let selectedTool: ToolType | null = null;
let running = false;
let won = false;
let runSnapshot: Motion[] | null = null;
let dragBody: PhysicsBody | null = null;
let dragOffset = { x: 0, y: 0 };
let gravity = 980;
let nextId = 1;
let lastFrame = performance.now();
let accumulator = 0;
const FIXED_STEP = 1 / 120;
const TARGET = { x: 765, y: 510, radius: 27 };

function makeBody(type: BodyType, x: number, y: number, angle = 0, options: BodyOptions = {}): PhysicsBody {
  const spec = dimensions[type];
  const body = {
    id: nextId++, type, x, y, angle, vx: 0, vy: 0, angularVelocity: 0,
    shape: spec.shape, radius: spec.radius || 0, width: spec.width || 0, height: spec.height || 0,
    mass: spec.mass, inverseMass: spec.dynamic ? 1 / spec.mass : 0,
    inertia: spec.shape === "circle" ? spec.mass * (spec.radius || 1) ** 2 / 2 : spec.mass * ((spec.width || 1) ** 2 + (spec.height || 1) ** 2) / 12,
    inverseInertia: spec.dynamic ? 1 / Math.max(.01, (spec.shape === "circle" ? spec.mass * (spec.radius || 1) ** 2 / 2 : spec.mass * ((spec.width || 1) ** 2 + (spec.height || 1) ** 2) / 12)) : 0,
    dynamic: spec.dynamic, restitution: spec.restitution, friction: spec.friction,
    userPlaced: options.userPlaced ?? true, color: options.color || "",
    sensor: type === "bell"
  };
  return body;
}

function buildStarter() {
  nextId = 1;
  world = [
    makeBody("ground", 500, 570, 0, { userPlaced: false }),
    makeBody("wall", -20, 300, 0, { userPlaced: false }),
    makeBody("wall", 1020, 300, 0, { userPlaced: false }),
    makeBody("ramp", 200, 438, .34),
    makeBody("bell", TARGET.x, TARGET.y),
    ...Array.from({ length: 10 }, (_, index) => makeBody("domino", 380 + index * 35, 506)),
    makeBody("ball", 130, 380)
  ];
  selectedId = null;
  selectedTool = null;
  running = false;
  won = false;
  runSnapshot = null;
  setStatus("🧰", "<strong>Ready to tinker.</strong> Drag the marble or dominoes, or add something from the parts tray.");
  renderTools();
  updateControls();
  draw();
}

function renderTools() {
  const list = required(document.querySelector<HTMLElement>("#tool-list"), "#tool-list");
  list.innerHTML = tools.map((tool) => `<button class="tool ${selectedTool === tool.type ? "chosen" : ""}" type="button" draggable="${!running}" data-tool="${tool.type}" aria-pressed="${selectedTool === tool.type}" aria-label="Add ${tool.name}: ${tool.description}"><span class="tool-icon" aria-hidden="true">${tool.icon}</span><span><span class="tool-name">${tool.name}</span><span class="tool-description">${tool.description}</span></span><span class="drag-mark" aria-hidden="true">⠿</span></button>`).join("");
  list.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((button) => {
    const type = button.dataset.tool;
    if (!isToolType(type)) return;
    button.addEventListener("click", () => {
      if (running) return;
      selectedTool = selectedTool === type ? null : type;
      if (selectedTool) setStatus("👆", `<strong>${toolFor(selectedTool).name} selected.</strong> Tap or click an open spot in the workshop to place it.`);
      else setStatus("🧰", "<strong>Ready to tinker.</strong> Drag a part into the scene whenever you like.");
      updateCanvasCursor();
      renderTools();
    });
    button.addEventListener("dragstart", (event) => {
      if (running || !event.dataTransfer) { event.preventDefault(); return; }
      event.dataTransfer.setData("text/plain", type);
      event.dataTransfer.effectAllowed = "copy";
      selectedTool = type;
    });
  });
}

function isToolType(type: string | undefined): type is ToolType {
  return tools.some((tool) => tool.type === type);
}

function toolFor(type: ToolType): Tool {
  return required(tools.find((item) => item.type === type) ?? null, "tool " + type);
}

function setStatus(icon: string, html: string) {
  statusIcon.textContent = icon;
  statusText.innerHTML = html;
  announcer.textContent = statusText.textContent;
}

function updateControls() {
  runButton.innerHTML = running ? "Ⅱ Pause physics" : "▶ Run physics";
  liveDot.classList.toggle("running", running);
  renderTools();
}

function updateCanvasCursor() {
  canvas.classList.toggle("placing", Boolean(selectedTool));
  canvas.classList.toggle("dragging", Boolean(dragBody));
}

function canvasPoint(event: MouseEvent): Point {
  const rect = canvas.getBoundingClientRect();
  return { x: (event.clientX - rect.left) * WORLD_WIDTH / rect.width, y: (event.clientY - rect.top) * WORLD_HEIGHT / rect.height };
}

function placeTool(type: ToolType, point: Point) {
  if (running) return;
  const y = type === "ramp" || type === "spring" ? point.y : point.y;
  const body = makeBody(type, point.x, y, type === "ramp" ? .24 : 0);
  world.push(body);
  selectedId = body.id;
  selectedTool = null;
  runSnapshot = null;
  won = false;
  setStatus("🧩", `<strong>${toolFor(type).name} added.</strong> Drag it to position; press R to rotate it.`);
  renderTools();
  updateCanvasCursor();
  draw();
}

function containsPoint(body: PhysicsBody, point: Point) {
  if (body.sensor || body.type === "ground" || body.type === "wall") return false;
  const dx = point.x - body.x;
  const dy = point.y - body.y;
  if (body.shape === "circle") return Math.hypot(dx, dy) <= body.radius + 5;
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  const localX = dx * cos + dy * sin;
  const localY = -dx * sin + dy * cos;
  return Math.abs(localX) <= body.width / 2 + 5 && Math.abs(localY) <= body.height / 2 + 5;
}

function startPointer(event: PointerEvent) {
  const point = canvasPoint(event);
  canvas.setPointerCapture(event.pointerId);
  if (selectedTool && !running) {
    placeTool(selectedTool, point);
    return;
  }
  if (running) return;
  const body = [...world].reverse().find((item) => item.userPlaced && containsPoint(item, point));
  if (!body) {
    selectedId = null;
    draw();
    return;
  }
  selectedId = body.id;
  dragBody = body;
  dragOffset = { x: body.x - point.x, y: body.y - point.y };
  canvas.classList.add("dragging");
  setStatus("✋", `<strong>${bodyName(body.type)} selected.</strong> Move it anywhere while the simulation is paused.`);
  draw();
}

function movePointer(event: PointerEvent) {
  if (!dragBody || running) return;
  const point = canvasPoint(event);
  dragBody.x = clamp(point.x + dragOffset.x, 10, WORLD_WIDTH - 10);
  dragBody.y = clamp(point.y + dragOffset.y, 12, WORLD_HEIGHT - 15);
  dragBody.vx = 0;
  dragBody.vy = 0;
  dragBody.angularVelocity = 0;
  runSnapshot = null;
  draw();
}

function endPointer() {
  if (!dragBody) return;
  dragBody = null;
  canvas.classList.remove("dragging");
  draw();
}

function bodyName(type: BodyType) {
  const names: Partial<Record<BodyType, string>> = { ball: "Marble", domino: "Domino", crate: "Wooden block", ramp: "Ramp", spring: "Springboard", bumper: "Bumper", bell: "Bell" };
  return names[type] || type;
}

function rotateSelected() {
  if (running) return;
  const body = world.find((item) => item.id === selectedId && item.userPlaced);
  if (!body) return;
  body.angle += Math.PI / 12;
  runSnapshot = null;
  setStatus("🔄", `<strong>${bodyName(body.type)} rotated.</strong> Keep nudging it into place, or press Space to run.`);
  draw();
}

function removeSelected() {
  if (running) return;
  const index = world.findIndex((item) => item.id === selectedId && item.userPlaced);
  if (index < 0) return;
  const [removed] = world.splice(index, 1);
  selectedId = null;
  runSnapshot = null;
  setStatus("🧹", `<strong>${bodyName(removed.type)} removed.</strong> The workshop is ready for another idea.`);
  draw();
}

function toggleRun() {
  if (running) {
    running = false;
    setStatus("⏸️", "<strong>Physics paused.</strong> Drag pieces to change the setup, then run it again.");
  } else {
    if (!won) runSnapshot = world.map((body) => ({ id: body.id, x: body.x, y: body.y, angle: body.angle, vx: body.vx, vy: body.vy, angularVelocity: body.angularVelocity }));
    running = true;
    selectedTool = null;
    won = false;
    setStatus("▶️", "<strong>Gravity is on.</strong> Watch the marble, ramps, and dominoes collide.");
  }
  accumulator = 0;
  updateControls();
  updateCanvasCursor();
}

function resetRun() {
  if (running) running = false;
  if (runSnapshot) {
    for (const saved of runSnapshot) {
      const body = world.find((item) => item.id === saved.id);
      if (!body) continue;
      Object.assign(body, { x: saved.x, y: saved.y, angle: saved.angle, vx: saved.vx, vy: saved.vy, angularVelocity: saved.angularVelocity });
    }
  } else {
    for (const body of world) Object.assign(body, { vx: 0, vy: 0, angularVelocity: 0 });
  }
  won = false;
  selectedTool = null;
  accumulator = 0;
  setStatus("↺", "<strong>Back to your build.</strong> Adjust the pieces and try a different arrangement.");
  updateControls();
  updateCanvasCursor();
  draw();
}

function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }

function rotateVector(vector: Point, angle: number) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: vector.x * c - vector.y * s, y: vector.x * s + vector.y * c };
}

function vertices(body: PhysicsBody) {
  const hw = body.width / 2, hh = body.height / 2;
  return [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }].map((point) => {
    const rotated = rotateVector(point, body.angle);
    return { x: body.x + rotated.x, y: body.y + rotated.y };
  });
}

function axesFor(points: Point[]) {
  const axes = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i], q = points[(i + 1) % points.length];
    const dx = q.x - p.x, dy = q.y - p.y;
    const length = Math.hypot(dx, dy) || 1;
    axes.push({ x: -dy / length, y: dx / length });
  }
  return axes;
}

function project(points: Point[], axis: Point) {
  let min = Infinity, max = -Infinity;
  for (const point of points) {
    const value = point.x * axis.x + point.y * axis.y;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}

function boxBox(a: PhysicsBody, b: PhysicsBody): Hit | null {
  const va = vertices(a), vb = vertices(b);
  let smallest = Infinity, normal: Point | null = null;
  for (const axis of [...axesFor(va), ...axesFor(vb)]) {
    const pa = project(va, axis), pb = project(vb, axis);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (overlap <= 0) return null;
    if (overlap < smallest) { smallest = overlap; normal = axis; }
  }
  if (!normal) return null;
  const delta = { x: b.x - a.x, y: b.y - a.y };
  if (delta.x * normal.x + delta.y * normal.y < 0) normal = { x: -normal.x, y: -normal.y };
  // Clip the two support features along the collision normal. Using each box's full projected
  // width puts a rotated domino's floor contact at its center instead of its bottom corner,
  // suppressing the torque that should make it fall.
  const tangent = { x: -normal.y, y: normal.x };
  const normalA = project(va, normal).max;
  const normalB = project(vb, normal).min;
  const featureA = va.filter((point) => normalA - (point.x * normal.x + point.y * normal.y) < .01);
  const featureB = vb.filter((point) => (point.x * normal.x + point.y * normal.y) - normalB < .01);
  const tangentA = project(featureA, tangent), tangentB = project(featureB, tangent);
  const tangentStart = Math.max(tangentA.min, tangentB.min);
  const tangentEnd = Math.min(tangentA.max, tangentB.max);
  const tangentPosition = tangentStart <= tangentEnd
    ? (tangentStart + tangentEnd) / 2
    : (Math.min(tangentA.max, tangentB.max) + Math.max(tangentA.min, tangentB.min)) / 2;
  const normalPosition = (normalA + normalB) / 2;
  const point = {
    x: normal.x * normalPosition + tangent.x * tangentPosition,
    y: normal.y * normalPosition + tangent.y * tangentPosition
  };
  return { normal, penetration: smallest, point };
}

function circleCircle(a: PhysicsBody, b: PhysicsBody): Hit | null {
  let dx = b.x - a.x, dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const totalRadius = a.radius + b.radius;
  if (distance >= totalRadius) return null;
  if (distance < .0001) { dx = 1; dy = 0; }
  const normal = { x: dx / (distance || 1), y: dy / (distance || 1) };
  return { normal, penetration: totalRadius - distance, point: { x: a.x + normal.x * (a.radius - (totalRadius - distance) / 2), y: a.y + normal.y * (a.radius - (totalRadius - distance) / 2) } };
}

function circleBox(circle: PhysicsBody, box: PhysicsBody): Hit | null {
  const offsetX = circle.x - box.x, offsetY = circle.y - box.y;
  const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
  const local = { x: offsetX * cos + offsetY * sin, y: -offsetX * sin + offsetY * cos };
  const halfW = box.width / 2, halfH = box.height / 2;
  const closest = { x: clamp(local.x, -halfW, halfW), y: clamp(local.y, -halfH, halfH) };
  let delta = { x: closest.x - local.x, y: closest.y - local.y };
  let distance = Math.hypot(delta.x, delta.y);
  let penetration: number, localNormal: Point;
  if (distance > .0001) {
    if (distance >= circle.radius) return null;
    localNormal = { x: delta.x / distance, y: delta.y / distance };
    penetration = circle.radius - distance;
  } else {
    const toX = halfW - Math.abs(local.x), toY = halfH - Math.abs(local.y);
    if (toX < toY) {
      const side = Math.sign(local.x) || 1;
      closest.x = side * halfW;
      localNormal = { x: -side, y: 0 };
      penetration = circle.radius + toX;
    } else {
      const side = Math.sign(local.y) || 1;
      closest.y = side * halfH;
      localNormal = { x: 0, y: -side };
      penetration = circle.radius + toY;
    }
  }
  const normal = { x: localNormal.x * cos - localNormal.y * sin, y: localNormal.x * sin + localNormal.y * cos };
  const rotatedContact = rotateVector(closest, box.angle);
  return { normal, penetration, point: { x: box.x + rotatedContact.x, y: box.y + rotatedContact.y } };
}

function collision(a: PhysicsBody, b: PhysicsBody): Hit | null {
  if (a.sensor || b.sensor) return null;
  if (a.shape === "circle" && b.shape === "circle") return circleCircle(a, b);
  if (a.shape === "circle" && b.shape === "box") return circleBox(a, b);
  if (a.shape === "box" && b.shape === "circle") {
    const hit = circleBox(b, a);
    if (hit) hit.normal = { x: -hit.normal.x, y: -hit.normal.y };
    return hit;
  }
  return boxBox(a, b);
}

function cross(ax: number, ay: number, bx: number, by: number) { return ax * by - ay * bx; }

function resolve(a: PhysicsBody, b: PhysicsBody, hit: Hit) {
  const { normal, penetration, point } = hit;
  const inverseTotal = a.inverseMass + b.inverseMass;
  if (!inverseTotal) return;
  const correction = Math.max(penetration - .25, 0) / inverseTotal * .78;
  a.x -= normal.x * correction * a.inverseMass;
  a.y -= normal.y * correction * a.inverseMass;
  b.x += normal.x * correction * b.inverseMass;
  b.y += normal.y * correction * b.inverseMass;

  const ra = { x: point.x - a.x, y: point.y - a.y };
  const rb = { x: point.x - b.x, y: point.y - b.y };
  const velA = { x: a.vx - a.angularVelocity * ra.y, y: a.vy + a.angularVelocity * ra.x };
  const velB = { x: b.vx - b.angularVelocity * rb.y, y: b.vy + b.angularVelocity * rb.x };
  const relative = { x: velB.x - velA.x, y: velB.y - velA.y };
  const alongNormal = relative.x * normal.x + relative.y * normal.y;
  if (alongNormal > 0) return;
  const raCrossN = cross(ra.x, ra.y, normal.x, normal.y);
  const rbCrossN = cross(rb.x, rb.y, normal.x, normal.y);
  const denominator = inverseTotal + raCrossN ** 2 * a.inverseInertia + rbCrossN ** 2 * b.inverseInertia;
  const restitution = Math.min(a.restitution, b.restitution);
  const impulseMagnitude = -(1 + restitution) * alongNormal / Math.max(.0001, denominator);
  const impulse = { x: normal.x * impulseMagnitude, y: normal.y * impulseMagnitude };
  a.vx -= impulse.x * a.inverseMass;
  a.vy -= impulse.y * a.inverseMass;
  a.angularVelocity -= cross(ra.x, ra.y, impulse.x, impulse.y) * a.inverseInertia;
  b.vx += impulse.x * b.inverseMass;
  b.vy += impulse.y * b.inverseMass;
  b.angularVelocity += cross(rb.x, rb.y, impulse.x, impulse.y) * b.inverseInertia;

  const tangentVelocity = { x: relative.x - alongNormal * normal.x, y: relative.y - alongNormal * normal.y };
  const tangentLength = Math.hypot(tangentVelocity.x, tangentVelocity.y);
  if (tangentLength < .0001) return;
  const tangent = { x: tangentVelocity.x / tangentLength, y: tangentVelocity.y / tangentLength };
  const raCrossT = cross(ra.x, ra.y, tangent.x, tangent.y);
  const rbCrossT = cross(rb.x, rb.y, tangent.x, tangent.y);
  const tangentDenominator = inverseTotal + raCrossT ** 2 * a.inverseInertia + rbCrossT ** 2 * b.inverseInertia;
  let frictionImpulse = -(relative.x * tangent.x + relative.y * tangent.y) / Math.max(.0001, tangentDenominator);
  const friction = Math.sqrt(a.friction * b.friction);
  frictionImpulse = clamp(frictionImpulse, -impulseMagnitude * friction, impulseMagnitude * friction);
  a.vx -= tangent.x * frictionImpulse * a.inverseMass;
  a.vy -= tangent.y * frictionImpulse * a.inverseMass;
  a.angularVelocity -= cross(ra.x, ra.y, tangent.x * frictionImpulse, tangent.y * frictionImpulse) * a.inverseInertia;
  b.vx += tangent.x * frictionImpulse * b.inverseMass;
  b.vy += tangent.y * frictionImpulse * b.inverseMass;
  b.angularVelocity += cross(rb.x, rb.y, tangent.x * frictionImpulse, tangent.y * frictionImpulse) * b.inverseInertia;
}

function physicsStep(dt: number) {
  for (const body of world) {
    if (!body.dynamic) continue;
    body.vy += gravity * dt;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.angularVelocity * dt;
    body.vx *= .9995;
    body.vy *= .9995;
    body.angularVelocity *= .9985;
    body.vx = clamp(body.vx, -1300, 1300);
    body.vy = clamp(body.vy, -1300, 1300);
    body.angularVelocity = clamp(body.angularVelocity, -16, 16);
  }
  for (let iteration = 0; iteration < 3; iteration += 1) {
    for (let i = 0; i < world.length; i += 1) {
      for (let j = i + 1; j < world.length; j += 1) {
        const a = world[i], b = world[j];
        if (!a.inverseMass && !b.inverseMass) continue;
        const hit = collision(a, b);
        if (hit) resolve(a, b, hit);
      }
    }
  }
  checkGoal();
}

function checkGoal() {
  if (won) return;
  for (const body of world) {
    if (!body.dynamic) continue;
    const reach = body.shape === "circle" ? body.radius + TARGET.radius : Math.hypot(body.width, body.height) / 2 + TARGET.radius * .5;
    if (Math.hypot(body.x - TARGET.x, body.y - TARGET.y) < reach) {
      won = true;
      running = false;
      setStatus("🔔", "<strong>Ding! You hit the target.</strong> That was a wonderfully long way to make a sound.");
      updateControls();
      break;
    }
  }
}

function drawGrid() {
  ctx.fillStyle = "#faf7ec";
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  ctx.strokeStyle = "rgba(107, 125, 105, .095)";
  ctx.lineWidth = 1;
  for (let x = 20; x < WORLD_WIDTH; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_HEIGHT); ctx.stroke();
  }
  for (let y = 20; y < WORLD_HEIGHT; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_WIDTH, y); ctx.stroke();
  }
  ctx.fillStyle = "rgba(89, 120, 95, .14)";
  for (let x = 20; x < WORLD_WIDTH; x += 40) {
    for (let y = 20; y < WORLD_HEIGHT; y += 40) {
      ctx.beginPath(); ctx.arc(x, y, 1.2, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawGround() {
  ctx.fillStyle = "#e5d9bf";
  ctx.fillRect(0, 536, WORLD_WIDTH, 64);
  ctx.fillStyle = "#526c53";
  ctx.fillRect(0, 536, WORLD_WIDTH, 5);
  ctx.strokeStyle = "rgba(105, 91, 66, .2)";
  ctx.lineWidth = 1;
  for (let x = 10; x < WORLD_WIDTH; x += 31) {
    ctx.beginPath(); ctx.moveTo(x, 550); ctx.lineTo(x - 13, 562); ctx.stroke();
  }
}

function drawTarget() {
  ctx.save();
  ctx.translate(TARGET.x, TARGET.y);
  ctx.strokeStyle = won ? "#4c9b65" : "rgba(173, 132, 52, .5)";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  ctx.beginPath(); ctx.arc(0, 0, TARGET.radius, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = won ? "#dff0df" : "#fff0c9";
  ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
  ctx.font = "25px ui-rounded, sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("🔔", 0, 1);
  ctx.restore();
  ctx.fillStyle = "#8e7746";
  ctx.font = "800 10px ui-rounded, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("GOAL", TARGET.x, TARGET.y - 39);
}

function drawBody(body: PhysicsBody) {
  if (body.type === "ground" || body.type === "wall" || body.sensor) return;
  ctx.save();
  ctx.translate(body.x, body.y);
  ctx.rotate(body.angle);
  if (body.type === "ball") {
    const gradient = ctx.createRadialGradient(-5, -6, 2, 1, 2, body.radius + 4);
    gradient.addColorStop(0, "#7bd1ef");
    gradient.addColorStop(.52, "#3198c8");
    gradient.addColorStop(1, "#18628e");
    ctx.fillStyle = gradient;
    ctx.beginPath(); ctx.arc(0, 0, body.radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.8)";
    ctx.beginPath(); ctx.arc(-5, -6, 3.5, 0, Math.PI * 2); ctx.fill();
  } else if (body.type === "bumper") {
    ctx.fillStyle = "#e8894a";
    ctx.beginPath(); ctx.arc(0, 0, body.radius, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#b85736"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.45)";
    ctx.beginPath(); ctx.arc(-7, -7, 5, 0, Math.PI * 2); ctx.fill();
  } else {
    const x = -body.width / 2, y = -body.height / 2;
    let fill = "#bc8050", edge = "#815636";
    if (body.type === "domino") { fill = "#e9d5a7"; edge = "#9c7845"; }
    if (body.type === "spring") { fill = "#e87650"; edge = "#a84535"; }
    if (body.type === "crate") { fill = "#bf8c57"; edge = "#815936"; }
    ctx.fillStyle = fill;
    ctx.strokeStyle = edge;
    ctx.lineWidth = body.type === "domino" ? 2 : 3;
    ctx.beginPath(); ctx.roundRect(x, y, body.width, body.height, body.type === "domino" ? 4 : 6); ctx.fill(); ctx.stroke();
    if (body.type === "ramp" || body.type === "spring") {
      ctx.strokeStyle = body.type === "spring" ? "#ffe3a0" : "rgba(91,56,35,.44)";
      ctx.lineWidth = 2;
      if (body.type === "spring") {
        ctx.beginPath();
        const left = -body.width / 2 + 10, right = body.width / 2 - 10, midY = -body.height / 2 - 1;
        ctx.moveTo(left, midY);
        for (let x = left; x <= right; x += 12) ctx.lineTo(x, midY - ((Math.round((x - left) / 12) % 2) ? 0 : 8));
        ctx.lineTo(right, midY); ctx.stroke();
      } else {
        for (let x = -body.width / 2 + 18; x < body.width / 2 - 8; x += 27) {
          ctx.beginPath(); ctx.moveTo(x, -body.height / 2 + 3); ctx.lineTo(x + 8, body.height / 2 - 3); ctx.stroke();
        }
      }
    } else if (body.type === "domino") {
      ctx.fillStyle = "#b34f3f";
      ctx.beginPath(); ctx.arc(0, -body.height * .23, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, body.height * .23, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (body.type === "crate") {
      ctx.strokeStyle = "rgba(91,56,35,.42)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x + 6, y + 6); ctx.lineTo(-5, 0); ctx.lineTo(x + 6, y + body.height - 6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(body.width - 6 + x, y + 6); ctx.lineTo(5, 0); ctx.lineTo(body.width - 6 + x, y + body.height - 6); ctx.stroke();
    }
  }
  if (body.id === selectedId && !running) {
    ctx.strokeStyle = "#267651";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    if (body.shape === "circle") { ctx.beginPath(); ctx.arc(0, 0, body.radius + 6, 0, Math.PI * 2); ctx.stroke(); }
    else { ctx.strokeRect(-body.width / 2 - 5, -body.height / 2 - 5, body.width + 10, body.height + 10); }
  }
  ctx.restore();
}

function draw() {
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.max(1, Math.round(rect.width * ratio));
  const pixelHeight = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(canvas.width / WORLD_WIDTH, 0, 0, canvas.height / WORLD_HEIGHT, 0, 0);
  drawGrid();
  drawGround();
  drawTarget();
  for (const body of world) drawBody(body);
  if (selectedTool) {
    ctx.fillStyle = "rgba(39, 102, 77, .82)";
    ctx.font = "800 11px ui-rounded, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`PLACE ${toolFor(selectedTool).name.toUpperCase()} · TAP OR CLICK`, 18, 27);
  }
}

function animate(now: number) {
  const elapsed = Math.min(.06, (now - lastFrame) / 1000);
  lastFrame = now;
  if (running) {
    accumulator += elapsed;
    while (accumulator >= FIXED_STEP) {
      physicsStep(FIXED_STEP);
      accumulator -= FIXED_STEP;
      if (!running) { accumulator = 0; break; }
    }
  }
  draw();
  requestAnimationFrame(animate);
}

canvas.addEventListener("pointerdown", startPointer);
canvas.addEventListener("pointermove", movePointer);
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
canvas.addEventListener("dragover", (event) => { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"; });
canvas.addEventListener("drop", (event) => {
  event.preventDefault();
  if (running) return;
  const type = event.dataTransfer?.getData("text/plain");
  if (isToolType(type)) placeTool(type, canvasPoint(event));
});
required(document.querySelector<HTMLElement>("#canvas-wrap"), "#canvas-wrap").addEventListener("dragover", (event) => event.preventDefault());
required(document.querySelector<HTMLElement>("#canvas-wrap"), "#canvas-wrap").addEventListener("drop", (event) => {
  if (event.target === canvas) return;
  event.preventDefault();
  if (running) return;
  const type = event.dataTransfer?.getData("text/plain");
  if (isToolType(type)) placeTool(type, canvasPoint(event));
});
runButton.addEventListener("click", toggleRun);
required(document.querySelector<HTMLElement>("#reset-run"), "#reset-run").addEventListener("click", resetRun);
required(document.querySelector<HTMLElement>("#reset-layout"), "#reset-layout").addEventListener("click", buildStarter);
gravitySlider.addEventListener("input", () => {
  gravity = Number(gravitySlider.value) * 100;
  gravityValue.value = `${Number(gravitySlider.value).toFixed(1)} m/s²`;
  gravityValue.textContent = gravityValue.value;
});
window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.code === "Space") { event.preventDefault(); toggleRun(); }
  else if (event.key.toLowerCase() === "r") rotateSelected();
  else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); removeSelected(); }
  else if (event.key === "Escape") { selectedTool = null; selectedId = null; updateCanvasCursor(); renderTools(); draw(); }
});
window.addEventListener("resize", draw);

buildStarter();
requestAnimationFrame(animate);
