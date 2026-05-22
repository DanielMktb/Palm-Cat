import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";

const video = document.getElementById("camera");
const canvas = document.getElementById("arCanvas");
const ctx = canvas.getContext("2d", { alpha: true });

const startPanel = document.getElementById("startPanel");
const errorPanel = document.getElementById("errorPanel");
const errorText = document.getElementById("errorText");
const hud = document.getElementById("hud");
const startButton = document.getElementById("startButton");
const retryButton = document.getElementById("retryButton");
const switchButton = document.getElementById("switchButton");
const statusText = document.getElementById("statusText");
const signalDot = document.getElementById("signalDot");

let handLandmarker;
let stream;
let facingMode = "user";
let lastVideoTime = -1;
let running = false;
let palmState = null;
let smoothedPalm = null;
let particles = [];
let catImage;
let catMeta;
let startTime = performance.now();

const PALM_LANDMARKS = [0, 5, 9, 13, 17];
const FINGER_TIPS = [8, 12, 16, 20];
const FINGER_MCPS = [5, 9, 13, 17];

startButton.addEventListener("click", startApp);
retryButton.addEventListener("click", startApp);
switchButton.addEventListener("click", switchCamera);
window.addEventListener("resize", resizeCanvas);
window.addEventListener("orientationchange", () => setTimeout(resizeCanvas, 250));

async function startApp() {
  hide(errorPanel);
  hide(startPanel);
  show(hud);
  setStatus("Loading hand tracker...", false);

  try {
    await Promise.all([loadCat(), setupHandLandmarker()]);
    await startCamera();
    running = true;
    resizeCanvas();
    requestAnimationFrame(renderLoop);
  } catch (error) {
    console.error(error);
    showError(error.message || "Could not start Palm Cat.");
  }
}

async function loadCat() {
  if (catImage && catMeta) return;
  const [metaResponse] = await Promise.all([fetch("./assets/cat-sprite.json")]);
  catMeta = await metaResponse.json();
  catImage = await loadImage("./assets/cat-sprite.png");
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

async function setupHandLandmarker() {
  if (handLandmarker) return;
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm"
  );

  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.45,
  });
}

async function startCamera() {
  stopCamera();
  setStatus(`Starting ${facingMode === "user" ? "front" : "back"} camera...`, false);

  const constraints = {
    audio: false,
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: 960 },
      height: { ideal: 1280 },
    },
  };

  stream = await navigator.mediaDevices.getUserMedia(constraints);
  video.srcObject = stream;
  video.classList.toggle("mirrored", facingMode === "user");

  await new Promise((resolve) => {
    video.onloadedmetadata = () => resolve();
  });
  await video.play();
  setStatus("Searching for open palm...", false);
}

function stopCamera() {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
  stream = null;
}

async function switchCamera() {
  facingMode = facingMode === "user" ? "environment" : "user";
  smoothedPalm = null;
  palmState = null;
  particles = [];
  try {
    await startCamera();
  } catch (error) {
    console.warn("Exact camera switch failed, retrying with default camera.", error);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      video.srcObject = stream;
      await video.play();
    } catch (secondError) {
      showError("Could not switch camera. Please check Safari camera permissions.");
    }
  }
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function renderLoop(now) {
  if (!running) return;

  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

  if (video.readyState >= 2 && handLandmarker && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = handLandmarker.detectForVideo(video, now);
    palmState = extractPalm(results);
  }

  drawMagicNoise(now);

  if (palmState?.isOpenPalm) {
    smoothedPalm = smoothPalm(smoothedPalm, palmState, 0.25);
    setStatus("PALM SIGNAL LOCKED / CAT SUMMONED", true);
    spawnParticles(smoothedPalm);
    drawPalmAura(smoothedPalm, now);
    updateParticles(now);
    drawParticles();
    drawCat(smoothedPalm, now);
  } else {
    setStatus(palmState ? "Open your palm to summon the cat..." : "Searching for open palm...", false);
    smoothedPalm = smoothedPalm ? fadePalm(smoothedPalm) : null;
    updateParticles(now);
    drawParticles();
  }

  requestAnimationFrame(renderLoop);
}

function extractPalm(results) {
  const hand = results.landmarks?.[0];
  if (!hand) return null;

  const points = hand.map((p) => ({
    x: facingMode === "user" ? (1 - p.x) * window.innerWidth : p.x * window.innerWidth,
    y: p.y * window.innerHeight,
    z: p.z || 0,
  }));

  const centre = average(PALM_LANDMARKS.map((i) => points[i]));
  const palmWidth = distance(points[5], points[17]);
  const wrist = points[0];
  let openFingers = 0;

  for (let i = 0; i < FINGER_TIPS.length; i++) {
    const tip = points[FINGER_TIPS[i]];
    const mcp = points[FINGER_MCPS[i]];
    if (distance(tip, wrist) > distance(mcp, wrist) * 1.18) openFingers++;
  }

  const palmAngle = Math.atan2(points[17].y - points[5].y, points[17].x - points[5].x);
  return {
    x: centre.x,
    y: centre.y,
    size: clamp(palmWidth, 45, 260),
    angle: palmAngle,
    confidence: openFingers / 4,
    isOpenPalm: openFingers >= 3 && palmWidth > 40,
  };
}

function smoothPalm(previous, next, factor) {
  if (!previous) return { ...next, alpha: 1 };
  return {
    x: lerp(previous.x, next.x, factor),
    y: lerp(previous.y, next.y, factor),
    size: lerp(previous.size, next.size, factor),
    angle: lerpAngle(previous.angle, next.angle, factor),
    confidence: next.confidence,
    isOpenPalm: next.isOpenPalm,
    alpha: Math.min(1, previous.alpha + 0.08),
  };
}

function fadePalm(palm) {
  return { ...palm, alpha: Math.max(0, palm.alpha - 0.06) };
}

function drawCat(palm, now) {
  if (!catImage || !catMeta || palm.alpha <= 0.02) return;

  const fps = catMeta.fps || 10;
  const frameIndex = Math.floor(((now - startTime) / 1000) * fps) % catMeta.frameCount;
  const sx = (frameIndex % catMeta.columns) * catMeta.frameWidth;
  const sy = Math.floor(frameIndex / catMeta.columns) * catMeta.frameHeight;

  const visualPulse = 1 + Math.sin(now * 0.008) * 0.025;
  const catHeight = palm.size * 1.45 * visualPulse;
  const catWidth = catHeight * (catMeta.frameWidth / catMeta.frameHeight);
  const baseYOffset = palm.size * 0.38;

  ctx.save();
  ctx.globalAlpha = palm.alpha;
  ctx.translate(palm.x, palm.y - baseYOffset);
  ctx.rotate(palm.angle * 0.18);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.shadowColor = "rgba(70, 255, 186, 0.95)";
  ctx.shadowBlur = 24;
  ctx.globalAlpha = palm.alpha * 0.75;
  ctx.drawImage(catImage, sx, sy, catMeta.frameWidth, catMeta.frameHeight, -catWidth / 2, -catHeight / 2, catWidth, catHeight);
  ctx.restore();

  ctx.drawImage(catImage, sx, sy, catMeta.frameWidth, catMeta.frameHeight, -catWidth / 2, -catHeight / 2, catWidth, catHeight);

  ctx.restore();

  drawContactShadow(palm);
}

function drawContactShadow(palm) {
  ctx.save();
  ctx.globalAlpha = palm.alpha * 0.35;
  ctx.translate(palm.x, palm.y + palm.size * 0.18);
  ctx.rotate(palm.angle * 0.15);
  const gradient = ctx.createRadialGradient(0, 0, 1, 0, 0, palm.size * 0.5);
  gradient.addColorStop(0, "rgba(36, 255, 179, 0.55)");
  gradient.addColorStop(0.5, "rgba(36, 255, 179, 0.15)");
  gradient.addColorStop(1, "rgba(36, 255, 179, 0)");
  ctx.fillStyle = gradient;
  ctx.scale(1.3, 0.42);
  ctx.beginPath();
  ctx.arc(0, 0, palm.size * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPalmAura(palm, now) {
  ctx.save();
  ctx.globalAlpha = 0.5 * palm.alpha;
  ctx.translate(palm.x, palm.y);
  ctx.rotate(palm.angle);
  ctx.strokeStyle = "rgba(95, 255, 210, 0.85)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 8]);
  ctx.lineDashOffset = -now * 0.02;
  ctx.shadowColor = "rgba(116, 255, 214, 0.95)";
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.ellipse(0, 0, palm.size * 0.72, palm.size * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawMagicNoise(now) {
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.strokeStyle = "rgba(99,255,199,0.75)";
  ctx.lineWidth = 1;
  for (let y = 20; y < window.innerHeight; y += 32) {
    ctx.beginPath();
    for (let x = 0; x < window.innerWidth; x += 20) {
      const wave = Math.sin((x * 0.02) + (now * 0.002) + y) * 3;
      x === 0 ? ctx.moveTo(x, y + wave) : ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function spawnParticles(palm) {
  if (Math.random() > 0.55) return;
  particles.push({
    x: palm.x + (Math.random() - 0.5) * palm.size * 0.8,
    y: palm.y + (Math.random() - 0.1) * palm.size * 0.4,
    vx: (Math.random() - 0.5) * 0.7,
    vy: -0.5 - Math.random() * 1.3,
    life: 1,
    size: 2 + Math.random() * 4,
  });
  if (particles.length > 80) particles.shift();
}

function updateParticles() {
  particles = particles.filter((p) => p.life > 0.02);
  for (const p of particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.life *= 0.96;
  }
}

function drawParticles() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of particles) {
    ctx.globalAlpha = p.life;
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(93,255,203,0.9)" : "rgba(204,110,255,0.85)";
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  ctx.restore();
}

function average(points) {
  return points.reduce((acc, p) => ({ x: acc.x + p.x / points.length, y: acc.y + p.y / points.length }), { x: 0, y: 0 });
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  const delta = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + delta * t;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function setStatus(text, active) {
  statusText.textContent = text;
  signalDot.classList.toggle("active", active);
}

function show(element) {
  element.classList.remove("hidden");
}

function hide(element) {
  element.classList.add("hidden");
}

function showError(message) {
  running = false;
  stopCamera();
  errorText.textContent = message;
  hide(hud);
  show(errorPanel);
}
