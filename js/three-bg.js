/* ==========================================================
   three-bg.js – Animated 3D background on the login page
   Uses Three.js: floating glowing spheres + rotating rings.
   If Three.js is not loaded (no internet), this file quietly
   does nothing and the gradient background is shown instead.
   ========================================================== */
(function () {
  const container = document.getElementById('bg-canvas');
  if (!container || typeof THREE === 'undefined') return;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b1020, 8, 22);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.z = 10;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  // Lights
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const dir = new THREE.DirectionalLight(0x8ea2ff, 1);
  dir.position.set(3, 5, 6);
  scene.add(dir);

  // Floating spheres
  const colors = [0x6366f1, 0x22d3ee, 0xf472b6, 0xfbbf24, 0x34d399];
  const spheres = [];
  for (let i = 0; i < 18; i++) {
    const geo = new THREE.SphereGeometry(0.25 + Math.random() * 0.5, 24, 24);
    const mat = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      roughness: 0.3,
      metalness: 0.4,
      transparent: true,
      opacity: 0.85,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6);
    mesh.userData = { speed: 0.2 + Math.random() * 0.6, offset: Math.random() * Math.PI * 2 };
    scene.add(mesh);
    spheres.push(mesh);
  }

  // Rotating torus rings (decor)
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3 + i * 1.5, 0.04, 16, 120),
      new THREE.MeshBasicMaterial({ color: colors[i + 1], transparent: true, opacity: 0.35 })
    );
    ring.rotation.x = Math.PI / 2.5 + i * 0.3;
    scene.add(ring);
    rings.push(ring);
  }

  let mouseX = 0, mouseY = 0;
  window.addEventListener('mousemove', (e) => {
    mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
  });

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    spheres.forEach((s) => {
      s.position.y += Math.sin(t * s.userData.speed + s.userData.offset) * 0.003;
      s.rotation.x += 0.005;
      s.rotation.y += 0.007;
    });
    rings.forEach((r, i) => {
      r.rotation.z = t * (0.1 + i * 0.05);
    });

    // Camera follows the mouse gently
    camera.position.x += (mouseX * 1.2 - camera.position.x) * 0.03;
    camera.position.y += (-mouseY * 0.8 - camera.position.y) * 0.03;
    camera.lookAt(0, 0, 0);

    renderer.render(scene, camera);
  }
  animate();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
})();