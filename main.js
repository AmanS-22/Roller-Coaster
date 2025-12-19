// Roller Coaster - improved simulation with carts, simple physics, and UI
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.152.2/build/three.module.js';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.152.2/examples/jsm/controls/OrbitControls.js';

// Small debug helper to show messages in the overlay
function debugShow(message, level = 'warning') {
  try {
    const el = document.getElementById('debug');
    if (!el) return;
    el.hidden = false;
    el.className = level;
    el.innerHTML = message;
  } catch (e) {
    // ignore
  }
}

// If page served via file://, many browsers restrict module/network behavior.
if (window.location.protocol === 'file:') {
  debugShow('Page loaded with file:// protocol — ES modules and CDN imports may be blocked.\nRun a local server and open http://localhost:8000 from the project folder.\nExample: <code>python -m http.server 8000</code>', 'warning');
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);
camera.position.set(0, 60, 220);
camera.lookAt(0, 8, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

// extra hemispheric fill to ensure visibility
const hemi = new THREE.HemisphereLight(0xffffee, 0x444444, 0.5);
scene.add(hemi);

const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
directionalLight.position.set(200, 400, 200);
directionalLight.castShadow = true;
directionalLight.shadow.mapSize.set(2048, 2048);
scene.add(directionalLight);

// Ground
const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: 0x6bb26b }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Build a more interesting spline for the coaster
const points = [];
points.push(new THREE.Vector3(-200, 10, -50));
points.push(new THREE.Vector3(-120, 40, 0));
points.push(new THREE.Vector3(-40, 12, 60));
points.push(new THREE.Vector3(40, 4, -40));
points.push(new THREE.Vector3(120, 30, 40));
points.push(new THREE.Vector3(200, 8, 0));
points.push(new THREE.Vector3(120, 2, -120));
points.push(new THREE.Vector3(0, 20, -160));
points.push(new THREE.Vector3(-120, 6, -120));
points.push(new THREE.Vector3(-200, 10, -50));

const curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.5);
const curveLength = curve.getLength();

// Visual centerline (transparent)
const tube = new THREE.TubeGeometry(curve, 400, 0.6, 8, true);
const centerMaterial = new THREE.MeshStandardMaterial({ color: 0x663300, metalness: 0.2, roughness: 0.6 });
const centerLine = new THREE.Mesh(tube, centerMaterial);
centerLine.castShadow = true;
centerLine.receiveShadow = true;
scene.add(centerLine);

// Compute Frenet frames for orientation and rails
const segments = 400;
const frames = curve.computeFrenetFrames(segments, true);

// Create rails as small cylinders along the curve offset by binormal
const railGroup = new THREE.Group();
const railMaterial = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.3 });
const railRadius = 0.12;
const railOffset = 0.6;
for (let i = 0; i < segments; i++) {
  const t1 = i / segments;
  const t2 = (i + 1) / segments;
  const p1 = curve.getPointAt(t1);
  const p2 = curve.getPointAt(t2);
  const b1 = frames.binormals[i];
  const b2 = frames.binormals[(i + 1) % frames.binormals.length];

  const left1 = p1.clone().add(b1.clone().multiplyScalar(railOffset));
  const left2 = p2.clone().add(b2.clone().multiplyScalar(railOffset));
  const right1 = p1.clone().add(b1.clone().multiplyScalar(-railOffset));
  const right2 = p2.clone().add(b2.clone().multiplyScalar(-railOffset));

  const segGeomLeft = new THREE.CylinderGeometry(railRadius, railRadius, left1.distanceTo(left2), 8);
  segGeomLeft.applyMatrix4(new THREE.Matrix4().makeTranslation(0, left1.distanceTo(left2) / 2, 0));
  const segLeft = new THREE.Mesh(segGeomLeft, railMaterial);
  segLeft.position.copy(left1.clone().add(left2).multiplyScalar(0.5));
  segLeft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), left2.clone().sub(left1).normalize());
  railGroup.add(segLeft);

  const segGeomRight = new THREE.CylinderGeometry(railRadius, railRadius, right1.distanceTo(right2), 8);
  const segRight = new THREE.Mesh(segGeomRight, railMaterial);
  segRight.position.copy(right1.clone().add(right2).multiplyScalar(0.5));
  segRight.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), right2.clone().sub(right1).normalize());
  railGroup.add(segRight);
}
railGroup.castShadow = true;
scene.add(railGroup);

// Simple scenery: posts under track
const posts = new THREE.Group();
for (let i = 0; i < points.length; i += 1) {
  const p = points[i];
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, Math.max(1, p.y), 6), new THREE.MeshStandardMaterial({ color: 0x8b5a2b }));
  post.position.set(p.x, p.y / 2, p.z);
  post.receiveShadow = true;
  posts.add(post);
}
scene.add(posts);

// Add helpers so something is visible if camera is far/out of position
const grid = new THREE.GridHelper(400, 40, 0x444444, 0x222222);
grid.position.y = 0.01;
scene.add(grid);
const axes = new THREE.AxesHelper(20);
scene.add(axes);

// Fixed speed and looping behavior (no UI controls)
let running = true;
const FIXED_SPEED_MULTIPLIER = 1.0;

// Carts
const cartGroup = new THREE.Group();
scene.add(cartGroup);

function makeCart() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 1.6), new THREE.MeshStandardMaterial({ color: 0xff3333 }));
  body.castShadow = true;
  body.position.y = 0.8;
  g.add(body);

  const wheelGeom = new THREE.CylinderGeometry(0.35, 0.35, 0.4, 12);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
  for (let i = 0; i < 4; i++) {
    const wheel = new THREE.Mesh(wheelGeom, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    const sx = (i % 2 === 0) ? 0.9 : -0.9;
    const sz = (i < 2) ? 0.6 : -0.6;
    wheel.position.set(sx, 0.35, sz);
    wheel.castShadow = true;
    g.add(wheel);
  }
  return g;
}

let carts = [];
let leaderProgress = 0;

function setupCarts(count) {
  cartGroup.clear();
  carts = [];
  leaderProgress = 0;
  const spacing = 1 / Math.max(6, count * 3);
  for (let i = 0; i < count; i++) {
    const cart = {
      mesh: makeCart(),
      progress: (leaderProgress - i * spacing + 1) % 1,
      speed: 0.02
    };
    cart.mesh.scale.set(1, 1, 1);
    cartGroup.add(cart.mesh);
    carts.push(cart);
  }
}

setupCarts(3);

// Camera follow settings
const cameraOffset = new THREE.Vector3(0, 5, -8);

// Basic orbit controls for debugging when not following
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 8, 0);
controls.update();

// Global error handlers to show useful information to the user
window.addEventListener('error', (ev) => {
  const msg = ev?.message || String(ev);
  debugShow(`<strong>Error:</strong> ${msg}. Open the browser console for stack trace.`, 'error');
});
window.addEventListener('unhandledrejection', (ev) => {
  const reason = (ev && ev.reason) ? (ev.reason.message || String(ev.reason)) : 'unknown';
  debugShow(`<strong>Unhandled promise rejection:</strong> ${reason}`, 'error');
});

let lastTime = performance.now();

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min(50, now - lastTime) / 1000;
  lastTime = now;

  if (running) {
    // update leader progress using fixed speed multiplier (looped)
    const speedMultiplier = FIXED_SPEED_MULTIPLIER;

    // leader is carts[0]
    if (carts.length > 0) {
      const leader = carts[0];
      // simple slope-based acceleration: look a bit ahead
      const p = leader.progress;
      const ahead = (p + 0.005) % 1;
      const pos = curve.getPointAt(p);
      const posAhead = curve.getPointAt(ahead);
      const slope = pos.y - posAhead.y; // positive if downhill

      leader.speed += slope * 0.5; // gravity influence
      leader.speed = THREE.MathUtils.clamp(leader.speed, 0.005, 0.12);

      leader.progress = (leader.progress + leader.speed * speedMultiplier * dt) % 1;

      // propagate leader to others maintaining spacing
      const desiredGap = 0.06; // fraction of track
      for (let i = 1; i < carts.length; i++) {
        const prev = carts[i - 1];
        const cur = carts[i];
        const gap = (prev.progress - cur.progress + 1) % 1;
        // move cur towards prev to maintain gap
        const gapError = gap - desiredGap;
        cur.progress = (cur.progress + Math.sign(gapError) * Math.min(Math.abs(gapError), 0.002)) % 1;
        // small speed smoothing
        cur.speed = THREE.MathUtils.lerp(cur.speed || 0.02, prev.speed, 0.1);
      }
    }
  }

  // position carts along curve and orient them
  carts.forEach((c) => {
    const pos = curve.getPointAt(c.progress);
    const tangent = curve.getTangentAt(c.progress).normalize();
    const binormal = frames.binormals[Math.floor(c.progress * segments) % segments];
    c.mesh.position.copy(pos);
    // orient so that forward axis aligns with tangent
    const up = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4();
    m.lookAt(pos, pos.clone().add(tangent), up);
    c.mesh.quaternion.setFromRotationMatrix(m);
  });

  // camera follows leader cart
  if (carts.length > 0) {
    const leader = carts[0];
    const pos = curve.getPointAt(leader.progress);
    const tangent = curve.getTangentAt(leader.progress).normalize();
    const camPos = pos.clone().add(tangent.clone().multiplyScalar(-8)).add(new THREE.Vector3(0, 4, 0));
    camera.position.lerp(camPos, 0.12);
    camera.lookAt(pos.clone().add(tangent.clone().multiplyScalar(4)));
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
}

animate();

// resize handling
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
