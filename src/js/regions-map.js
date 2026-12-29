// 3D-карта регіонів на головній (three.js): уся карта острівцем, а під час гортання — кожен масив на весь екран із вершинами, озерами й фото.
// Вантажиться з home.js, коли до секції вже близько; без відеокарти чи з «менше руху» на її місці звичайні картки.
// Дані: scripts/make-regions-map.mjs (висоти, знімки, вода), make-regions-outlines.mjs (межі), make-peak-photos.mjs (фото).
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';
import { loadData } from './data.js';
import { t } from './i18n.js';
import { keepPlace } from './keep-place.js';

const DIR = 'assets/regions-map/',
  SIZE = 512,
  R = 90,
  LAT = 48.605,
  LNG = 23.9,
  WORLD = 102,
  BOTTOM = -17;
const kmLng = 111.32 * Math.cos((LAT * Math.PI) / 180);
const km = (lat, lng) => [(lng - LNG) * kmLng, (LAT - lat) * 111.32]; // схід, південь від середини карти
const lerp = (a, b, k) => a + (b - a) * k,
  clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** Рух із м'яким початком і кінцем: s.x пливе до to, s.v — поточна швидкість. */
const glide = (s, to, rate, dt) => {
  const gap = s.x - to,
    push = (s.v + rate * gap) * dt,
    fade = Math.exp(-rate * dt);
  s.v = (s.v - rate * push) * fade;
  s.x = to + (gap + push) * fade;
  if (Math.abs(s.x - to) < 0.002 && Math.abs(s.v) < 0.01) Object.assign(s, { x: to, v: 0 });
  return s.x;
};
/** Масиви в тому порядку, у якому їх гортають. */
const ORDER = ['chornohora', 'svydovets', 'borzhava', 'beskydy', 'gorgany'];
const TURNS = { chornohora: 118, svydovets: 72, borzhava: 104, beskydy: 80, gorgany: 92 };
const json = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
};

let busySince = 0;
/** Довгі розрахунки віддають хід сторінці щокілька мілісекунд, щоб гортання не затиналося. */
async function breathe() {
  if (performance.now() - busySince < 8) return;
  await new Promise((done) => { setTimeout(done, 0); });
  busySince = performance.now();
}

/** Запускає карту в секції #regions-map. Повертає, коли вона намальована; далі сама довантажує масиви. */
export async function startRegionsMap(section) {
  const $ = (s) => section.querySelector(s);
  const [{ regions }, PLACES, META, BORDERS] = await Promise.all([loadData(), json('data/places.json'), json(`${DIR}map.json`), json(`${DIR}outlines.json`)]);

  const canvas = $('canvas'),
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * 0.92);
  const camera = new THREE.PerspectiveCamera(32, 1, 20, 900),
    scene = new THREE.Scene();
  // Край землі нерівний, у кожного масиву свій; ті самі хвилі рахують і шейдер, і зріз (найбільше — рівно R)
  const WAVES = [
    [2, 0.7, 0.02],
    [3, 2.6, 0.022],
    [5, 4.4, 0.014],
    [9, 1.2, 0.01],
    [17, 0.4, 0.007],
    [41, 1.3, 0.0045],
    [83, 2.2, 0.0025],
  ];
  const edge = (a, seam) =>
    R *
    (1 -
      WAVES.reduce((sum, [, , size]) => sum + size, 0) +
      WAVES.reduce((sum, [k, shift, size]) => sum + size * Math.sin(k * a + shift * (1 + seam)), 0));
  const sag = (a) => 0.9 + 0.7 * Math.sin(a * 13 + view.seam) + 0.5 * Math.sin(a * 37 + 1.7); // земля при краю трохи осипалася
  const EDGE = `uniform float seam; float edge(float a,float seam){return ${R.toFixed(1)}*(${(1 - WAVES.reduce((sum, w) => sum + w[2], 0)).toFixed(4)}${WAVES.map(([k, shift, size]) => `+${size.toFixed(4)}*sin(${k.toFixed(1)}*a+${shift.toFixed(2)}*(1.+seam))`).join('')});}`;
  const NOISE = `
  float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+7.1;a*=.5;}return s;}`;
  /** Готова плитка шуму (16×16 клітин без шва): відеокарті легше взяти колір із неї, ніж рахувати щоразу. */
  const grain = await (async () => {
    const side = 512,
      data = new Uint8Array(side * side * 4),
      grids = [0, 1, 2].map(() => [16, 32, 64, 128].map((n) => Float32Array.from({ length: n * n }, () => Math.random())));
    for (let y = 0, i = 0; y < side; y++) {
      await breathe();
      for (let x = 0; x < side; x++, i += 4)
        for (let k = 0; k < 3; k++) {
          let sum = 0,
            part = 0.5;
          grids[k].forEach((grid, o) => {
            const n = 16 << o,
              fx = (x / side) * n,
              fy = (y / side) * n,
              cx = fx | 0,
              cy = fy | 0;
            let a = fx - cx,
              b = fy - cy;
            a = a * a * (3 - 2 * a);
            b = b * b * (3 - 2 * b);
            const u = (cx + 1) % n,
              v = (cy + 1) % n;
            sum += part * lerp(lerp(grid[cy * n + cx], grid[cy * n + u], a), lerp(grid[v * n + cx], grid[v * n + u], a), b);
            part /= 2;
          });
          data[i + k] = sum * 255;
          data[i + 3] = 255;
        }
    }
    const map = new THREE.DataTexture(data, side, side);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
  })();
  // Спільний погляд: середина (км), скільки км до краю круга, висота в одиницях сцени, нижня межа
  const view = { x: 0, z: 0, half: WORLD, turn: 90, low: 0, tilt: 47, seam: 0 };
  const shared = {
    mid: { value: new THREE.Vector2() },
    scale: { value: 1 },
    tall: { value: 0 },
    low: { value: 0 },
    sun: { value: new THREE.Vector3() },
    haze: { value: new THREE.Color() },
    rings: { value: 1 },
    dusk: { value: 0 },
    away: { value: 322 },
    seam: { value: 0 },
    down: { value: 0 },
    focus: { value: 0 },
    holes: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 1, 0)) },
    glow: { value: null },
    glowBox: { value: new THREE.Vector3(0, 0, 1) },
  };

  const worker = new Worker(new URL('regions-map-worker.js', import.meta.url));
  const waiting = {};
  worker.onmessage = ({ data }) => (data.error ? waiting[data.id].fail(new Error(data.error)) : waiting[data.id].done(data));
  worker.onerror = () => Object.values(waiting).forEach(({ fail }) => fail(new Error('regions-map-worker.js не запустився')));
  const texture = (image) => {
    const map = new THREE.Texture(image);
    map.flipY = false;
    map.anisotropy = 8;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.needsUpdate = true;
    return map;
  };
  /** Шматки межі, що не торкаються інших частин того самого масиву. */
  function outer(ring, parts) {
    const near = (p, line) => {
      const [px, pz] = km(...p);
      return line.some((b, i) => {
        if (!i) return false;
        const [ax, az] = km(...line[i - 1]),
          [bx, bz] = km(...b),
          dx = bx - ax,
          dz = bz - az,
          t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1));
        return Math.hypot(px - ax - t * dx, pz - az - t * dz) < 0.6;
      });
    };
    const lines = [[]];
    ring.forEach((p) => {
      lines.at(-1).push(p);
      if (parts.some((other) => other !== ring && near(p, other)) && lines.at(-1).length) lines.push([p]);
    });
    return lines.filter((line) => line.length > 2);
  }
  const patches = {};
  /** Клаптик землі: висоти й знімок. mix — наскільки він проявився поверх загальної карти. */
  async function load(id) {
    if (patches[id]) return patches[id];
    const promise = (async () => {
      const meta = META[id],
        [cx, cz] = km(meta.lat, meta.lng);
      const rings =
        id === 'all'
          ? Object.values(BORDERS).flatMap((parts) =>
              parts.map((ring) => {
                const at = (points) =>
                  points.flatMap(([lat, lng]) => {
                    const [x, z] = km(lat, lng);
                    return [(x / meta.reach + 1) / 2, (z / meta.reach + 1) / 2];
                  });
                return { fill: at(ring), lines: outer(ring, parts).map(at) };
              }),
            )
          : null;
      const {
        land: { raw, pos, slope, index, step, keep },
        sheet,
        rings: outline,
        cut,
      } = await new Promise((done, fail) => {
        waiting[id] = { done, fail };
        worker.postMessage({ id, meta, cx, cz, side: innerWidth < 768 ? 1024 : 2048, rings, SIZE, DIR: new URL(DIR, location.href).href });
      });
      const map = texture(sheet),
        marks = outline ? texture(outline) : null;
      if (id === 'all') map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping; // далекі гори — віддзеркалені
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('slope', new THREE.BufferAttribute(slope, 2));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      const uniforms = {
        ...shared,
        grain: { value: grain },
        cut: { value: cut },
        marks: { value: marks || map },
        map: { value: map },
        box: { value: new THREE.Vector3(cx, cz, meta.reach) },
        keep: { value: keep },
        show: { value: id === 'all' ? 1 : 0 },
        rank: { value: id === 'all' ? 5 : ORDER.indexOf(id) },
        fine: { value: id === 'all' ? 0 : 1 },
      };
      const mesh = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          uniforms,
          vertexShader: `
      invariant gl_Position; ${EDGE} varying float vLeft; attribute vec2 slope; attribute float rough; uniform vec2 mid; uniform float scale,tall,low,down,show,keep; uniform vec3 box; uniform vec4 holes[5]; uniform int rank; varying vec3 vN; varying vec2 vUv2,vKm,vAt; varying float vR,vH,vEdge;
      void main(){ vec2 p=(position.xz-mid)*scale; vR=length(p); vAt=p; vH=position.y; vKm=position.xz; vUv2=((position.xz-box.xy)/box.z+1.)*.5; vEdge=length(position.xz-box.xy);
        // vLeft — скільки лишилося до краю всієї карти; коли спускаємося до масиву (open), край відступає за межі вікна
        vec2 all=position.xz*90./${WORLD}.; vLeft=(edge(atan(all.y,all.x),0.)-length(all))*scale*${WORLD}./90.;
        vN=vec3(slope.x*tall/scale,1.,slope.y*tall/scale); float high=position.y; if(rank<5) high=mix(rough,high,show*(1.-smoothstep(keep*.8,keep*.98,vEdge))); float y=(high-low)*tall; float a=atan(p.y,p.x); y-=(.9+.7*sin(a*13.)+.5*sin(a*37.+1.7))*(1.-smoothstep(0.,3.5,vLeft))*(1.-down);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p.x,y,p.y,1.); }`,
          fragmentShader: `
      uniform sampler2D map,marks,grain; uniform float cut; uniform vec3 sun,haze; uniform float rings,dusk,away; uniform float keep,show,fine,down,focus; uniform sampler2D glow; uniform vec3 glowBox,box; varying vec3 vN; varying vec2 vUv2,vKm; varying float vR,vH,vEdge; varying vec2 vAt; varying float vLeft; uniform vec4 holes[5]; uniform int rank;
      void main(){ if(fine>.5&&vEdge>keep) discard; for(int j=0;j<5;j++) if(j<rank&&holes[j].w>.999&&length(vKm-holes[j].xy)<holes[j].z*.84) discard;
        // За краєм острівця земля проступає поступово: спершу біля краю, далекі гори — останніми
        float beyond=clamp(-vLeft/170.,0.,1.)*.45, seen=(vLeft<0.?smoothstep(beyond,beyond+.55,down):1.)*(1.-down*smoothstep(3.2,6.,vR/90.));
        seen*=fine>.5?show*(1.-smoothstep(keep*.86,keep,vEdge)):1.;
        if(seen<.004) discard;
        vec3 c=texture2D(map,vUv2).rgb; float water=smoothstep(.12,.24,c.b-c.r)*smoothstep(-.03,.06,c.b-c.g);
        // Знімок сам майже весь зелений, тож за ним лише розрізняємо ліс і відкрите, а колір даємо за висотою, як у горах на початку осені
        float g=dot(c,vec3(.33,.57,.1)), open=smoothstep(cut-.03,cut+.055,g), forest=1.-open;
        vec3 fineGrain=texture2D(grain,vKm*1.15).rgb; float tex=fineGrain.r, patchy=texture2D(grain,vKm*.071+.3).g, spots=texture2D(grain,vKm*.23).b, h=vH+(patchy-.47)*460.;
        vec3 beech=mix(vec3(.23,.29,.11),vec3(.50,.35,.14),smoothstep(.45,.66,spots)), spruce=mix(vec3(.065,.15,.125),vec3(.11,.215,.14),spots);
        vec3 wood=mix(beech,spruce,smoothstep(760.,1060.,h)); // нижче бук, вище смерека
        vec3 field=mix(vec3(.62,.55,.34),vec3(.33,.43,.20),smoothstep(.34,.58,spots)); // сінокоси й луки в долинах
        field=mix(field,mix(vec3(.66,.56,.33),vec3(.50,.42,.24),patchy),smoothstep(430.,240.,vH)*.7); // рівнина: стерня й поля
        vec3 alp=mix(vec3(.63,.50,.29),vec3(.47,.27,.18),smoothstep(.44,.66,spots)); // полонина: суха трава й почервонілі чорничники
        vec3 grass=mix(field,alp,smoothstep(980.,1300.,h));
        wood=mix(wood,mix(vec3(.15,.23,.13),alp,.35),smoothstep(1500.,1680.,h)); // над лісом жереп
        vec3 land=mix(wood,grass,open)*clamp(mix(g/(cut*.72),g/(cut*1.3),open),.66,1.35);
        float steep=1.-normalize(vN).y, stone=max(smoothstep(1640.,1900.,h)*.75,smoothstep(.26,.46,steep)*smoothstep(1250.,1600.,vH));
        land=mix(land,mix(vec3(.45,.44,.43),vec3(.68,.66,.62),tex),stone*(.45+.55*smoothstep(.35,.6,tex+spots*.3)));
        land*=1.+fine*((tex-.47)*mix(.4,1.05,forest));
        vec3 n=normalize(vN+vec3(fineGrain.g-.47,0.,fineGrain.b-.47)*fine*.8*forest); float d=max(0.,dot(n,sun));
        // Тепле сонце й холодні тіні
        vec3 lit=land*(vec3(.36,.43,.56)+vec3(1.46,1.29,1.02)*d);
        vec3 lake=mix(vec3(.09,.31,.42),vec3(.42,.66,.78),pow(max(0.,sun.y),2.)*.55);
        c=mix(lit,lake,water); c=mix(c,vec3(.17,.12,.075),(1.-smoothstep(0.,1.1-texture2D(grain,vAt*.12).r*.6,vLeft))*step(0.,vLeft)*.8*(1.-smoothstep(0.,.7,down)));
        if(fine<.5){ vec3 k=texture2D(marks,vUv2).rgb; c=mix(c,c*1.3+vec3(.10,.085,.03),k.b*rings*.55); c=mix(c,vec3(1.,.83,.55),clamp(k.r*.85+k.g*.35,0.,1.)*rings); }
        c*=mix(vec3(1.),vec3(.84,.88,.98),dusk); c=mix(c,haze,smoothstep(away-40.,away+120.,1./gl_FragCoord.w)*.34);
        // Вибраний масив яскравий, сусіди приглушені
        vec2 spot=(vKm-glowBox.xy)/glowBox.z*.5+.5; float shine=focus*texture2D(glow,spot).r, grey=dot(c,vec3(.3,.59,.11)); vec3 pale=mix(vec3(grey),c,.42);
        pale=mix(mix(pale,haze,.52),pale*vec3(.40,.47,.47),dusk); vec3 bright=max(c*.9+vec3(.012,.02,.014),(c-.28)*1.16+.32)*1.1; float halo=1.-abs(shine*2.-1.); halo*=halo*halo;
        c=mix(c,mix(pale,bright,shine)+vec3(1.,.80,.48)*halo*mix(.16,.26,dusk),down);
        gl_FragColor=vec4(c,seen); }`,
        }),
      );
      mesh.material.transparent = true;
      mesh.renderOrder = 5 - uniforms.rank.value;
      mesh.frustumCulled = false;
      scene.add(mesh);
      mesh.material.polygonOffset = true;
      mesh.material.polygonOffsetFactor = -(5 - uniforms.rank.value);
      mesh.material.polygonOffsetUnits = -8 * (5 - uniforms.rank.value); // спільна поверхня: детальніша завжди зверху
      if (id !== 'all') {
        const rough = new Float32Array(pos.length / 3);
        for (let i = 0; i < rough.length; i++) rough[i] = whole.sample(pos[i * 3], pos[i * 3 + 2]);
        g.setAttribute('rough', new THREE.BufferAttribute(rough, 1));
      }
      const sample = (x, z) => {
        // висота між точками сітки
        const fx = Math.min(SIZE - 1.001, Math.max(0, (x - cx + meta.reach) / step)),
          fz = Math.min(SIZE - 1.001, Math.max(0, (z - cz + meta.reach) / step)),
          c = fx | 0,
          r = fz | 0,
          a = fx - c,
          b = fz - r,
          i = r * SIZE + c;
        return (raw[i] * (1 - a) + raw[i + 1] * a) * (1 - b) + (raw[i + SIZE] * (1 - a) + raw[i + SIZE + 1] * a) * b;
      };
      renderer.initTexture(map);
      if (marks) renderer.initTexture(marks);
      return { warm: 2, id, meta, cx, cz, uniforms, mesh, sample, keep, close: { x: 0, v: 0 }, show: id === 'all' ? 1 : 0 };
    })();
    patches[id] = promise;
    try {
      patches[id] = await promise;
    } catch (error) {
      delete patches[id]; // мережа зникла: наступного разу спробуємо знову
      throw error;
    }
    return patches[id];
  }
  let open = 0,
    beyond = null; // 0 — уся карта острівцем, 1 — земля на весь екран
  const whole = await load('all');
  /** Гори без краю: навколо справжньої карти — її віддзеркалення з домішкою вигаданих хребтів, що ростуть із відстанню. */
  beyond = await (async () => {
    const reach = META.all.reach,
      start = reach * 0.99,
      axis = [],
      IN = 104,
      OUT = 130;
    let gap = 0.8,
      at = start;
    const side = [];
    for (let i = 0; i < OUT; i++) {
      at += gap;
      gap *= 1.035;
      side.push(at);
    }
    side.toReversed().forEach((v) => axis.push(-v));
    for (let i = 0; i <= IN; i++) axis.push(-start + (2 * start * i) / IN);
    axis.push(...side);
    const flip = (v) => {
      const t = ((((v / reach + 1) / 2) % 2) + 2) % 2;
      return ((t > 1 ? 2 - t : t) * 2 - 1) * reach;
    };
    const hash = (x, y) => {
      const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return n - Math.floor(n);
    };
    const noise = (x, y) => {
      const i = Math.floor(x),
        j = Math.floor(y),
        a = smooth(0, 1, x - i),
        b = smooth(0, 1, y - j);
      return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b);
    };
    const height = (x, z) => {
      const away = smooth(0, 45, Math.max(Math.abs(x), Math.abs(z)) - start),
        h = whole.sample(flip(x), flip(z));
      if (!away) return h;
      const u = (x + z) * 0.707,
        w = (z - x) * 0.707,
        ridge = 1 - Math.abs(noise(u / 34, w / 13) * 2 - 1),
        spur = 1 - Math.abs(noise(u / 9 + 7, w / 6) * 2 - 1); // хребти тягнуться з північного заходу на південний схід
      return h * (1 - away * 0.4) + away * (180 + 780 * ridge * ridge + 330 * spur * ridge);
    };
    const n = axis.length,
      pos = new Float32Array(n * n * 3),
      slope = new Float32Array(n * n * 2),
      index = [];
    for (let r = 0, i = 0; r < n; r++) {
      await breathe();
      for (let c = 0; c < n; c++, i++) pos.set([axis[c], height(axis[c], axis[r]), axis[r]], i * 3);
    }
    const h = (r, c) => pos[(Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, c))) * 3 + 1],
      x = (i) => axis[Math.min(n - 1, Math.max(0, i))];
    for (let r = 0, i = 0; r < n; r++) {
      await breathe();
      for (let c = 0; c < n; c++, i++) {
        slope[i * 2] = (h(r, c - 1) - h(r, c + 1)) / (x(c + 1) - x(c - 1));
        slope[i * 2 + 1] = (h(r - 1, c) - h(r + 1, c)) / (x(r + 1) - x(r - 1));
        if (r < n - 1 && c < n - 1 && !(r >= OUT && r < OUT + IN && c >= OUT && c < OUT + IN)) index.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('slope', new THREE.BufferAttribute(slope, 2));
    g.setIndex(index);
    const { vertexShader, fragmentShader } = whole.mesh.material,
      mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: whole.uniforms, vertexShader, fragmentShader, transparent: true }));
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    scene.add(mesh);
    // Поки гори напівпрозорі, спершу міряємо глибину: інакше крізь них видно задні схили й лінію стику з картою
    const depth = new THREE.ShaderMaterial({ uniforms: whole.uniforms, vertexShader, transparent: true, colorWrite: false,
      // Де вже лежить детальна земля масиву, загальної карти немає — і глибини її не пишемо, інакше в масиві будуть дірки
      fragmentShader: 'uniform vec4 holes[5]; varying vec2 vKm; void main(){ for(int j=0;j<5;j++) if(holes[j].w>.999&&length(vKm-holes[j].xy)<holes[j].z*.84) discard; gl_FragColor=vec4(0.); }' });
    mesh.veils = [whole.mesh.geometry, g].map((geometry) => {
      const veil = new THREE.Mesh(geometry, depth);
      veil.renderOrder = -1.5;
      veil.frustumCulled = false;
      scene.add(veil);
      return veil;
    });
    return mesh;
  })();

  // Зріз землі: дерен, темний ґрунт, глина з камінням і сіра скеля з тріщинами; низ нерівний, як відламана брила
  const SEG = 540,
    ROWS = 16,
    rim = new Float32Array((SEG + 1) * (ROWS + 1) * 3),
    down = new Float32Array((SEG + 1) * (ROWS + 1) * 2),
    solid = new Float32Array((SEG + 1) * (ROWS + 1)),
    rimIndex = [];
  const wave = (a, k, s) => Math.sin(a * k + s) + Math.sin(a * (k * 2 + 1) + s * 2.3) * 0.5 + Math.sin(a * (k * 5 + 2) + s * 4.1) * 0.25;
  for (let i = 0; i < SEG; i++)
    for (let j = 0; j < ROWS; j++) {
      const a = i * (ROWS + 1) + j,
        b = a + ROWS + 1;
      rimIndex.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const rimGeometry = new THREE.BufferGeometry();
  rimGeometry.setAttribute('position', new THREE.BufferAttribute(rim, 3).setUsage(THREE.DynamicDrawUsage));
  rimGeometry.setAttribute('down', new THREE.BufferAttribute(down, 2));
  rimGeometry.setAttribute('solid', new THREE.BufferAttribute(solid, 1).setUsage(THREE.DynamicDrawUsage));
  rimGeometry.setIndex(rimIndex);
  const rimMesh = new THREE.Mesh(
    rimGeometry,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      extensions: { derivatives: true },
      uniforms: shared,
      vertexShader:
        'attribute vec2 down;attribute float solid;varying float seen;varying vec3 p;varying vec2 q;void main(){seen=solid;p=position;q=down;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `
  varying vec3 p; varying vec2 q; varying float seen; uniform vec3 sun; ${NOISE}
  vec2 cells(vec2 x){vec2 i=floor(x),f=fract(x);float a=9.,b=9.;for(int y=-1;y<=1;y++)for(int k=-1;k<=1;k++){vec2 g=vec2(k,y);vec2 o=vec2(hash(i+g),hash(i+g+17.));float d=length(g+o-f);if(d<a){b=a;a=d;}else if(d<b)b=d;}return vec2(a,b-a);}
  void main(){ if(seen<.004) discard; float arc=q.x*565.; float deep=q.y; float rough=fbm(vec2(arc*.16,p.y*.3));
    vec3 soil=vec3(.105,.075,.05)*(.75+.6*fbm(vec2(arc*1.4,p.y*1.6))), clay=vec3(.27,.20,.135)*(.7+.6*fbm(vec2(arc*.6,p.y*.8)));
    vec2 st=cells(vec2(arc*.2+rough*1.5,p.y*.42)); vec3 rock=mix(vec3(.21,.205,.195),vec3(.36,.345,.315),fbm(vec2(arc*.35,p.y*.55)))*(.55+.45*smoothstep(.02,.16,st.y));
    float pebble=cells(vec2(arc*.75,p.y*.9)).x; clay=mix(vec3(.40,.37,.32),clay,smoothstep(.16,.24,pebble));
    vec3 c=mix(soil,clay,smoothstep(1.3,2.6,deep+rough*1.6-.8)); c=mix(c,rock,smoothstep(3.4,6.2,deep+rough*5.-2.5));
    vec3 n=normalize(cross(dFdx(p),dFdy(p))); if(dot(n,p)<0.) n=-n; c*=.55+1.0*max(0.,dot(n,normalize(sun+vec3(0.,-.35,0.))));
    c=mix(vec3(.17,.25,.10)*(.7+.6*noise(vec2(arc*3.,1.))),c,smoothstep(.15,.5,deep+noise(vec2(arc*2.,3.))*.35-.1));
    c*=1.-.55*smoothstep(7.,22.,deep); gl_FragColor=vec4(c*1.25,seen); }`,
    }),
  );
  rimMesh.material.transparent = true;
  rimMesh.renderOrder = -2; // перед землею: нові гори проступають поверх зрізу, а не вирізають його
  rimMesh.frustumCulled = false;
  scene.add(rimMesh);
  const ground = (x, z) => {
    let h = whole.sample(x, z);
    for (const p of Object.values(patches))
      if (p.show > 0 && p.id !== 'all')
        h = lerp(h, p.sample(x, z), p.show * (1 - smooth(p.keep * 0.8, p.keep * 0.98, Math.hypot(x - p.cx, z - p.cz))));
    return h;
  };
  const heightNow = (x, z) => (ground(x, z) - view.low) * shared.tall.value;
  /** Де край усієї карти в напрямку a від середини погляду. */
  function border(x, z) {
    const along = view.x * x + view.z * z;
    let far = WORLD,
      way = 0;
    for (let n = 0; n < 3; n++) {
      way = -along + Math.sqrt(Math.max(0, along * along - view.x ** 2 - view.z ** 2 + far * far));
      far = (edge(Math.atan2(view.z + z * way, view.x + x * way), 0) * WORLD) / R;
    }
    return (way * R) / view.half;
  }
  function drawRim() {
    rimMesh.visible = open < 0.7;
    if (!rimMesh.visible) return;
    const bare = 1 - smooth(0.1, 0.7, open);
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2,
        x = Math.cos(a),
        z = Math.sin(a),
        reach = border(x, z),
        top = heightNow(view.x + (x * reach * view.half) / R, view.z + (z * reach * view.half) / R) - sag(a) * (1 - open),
        end = BOTTOM + wave(a, 4, 1.3 + view.seam) * 3.2;
      for (let j = 0; j <= ROWS; j++) {
        const k = j / ROWS,
          n = i * (ROWS + 1) + j,
          y = lerp(top + 0.05, end, k),
          out = reach - k * k * 15 + (j ? wave(a, 11, j * 1.1) * 0.6 + wave(a, 31, j * 2.9) * 0.3 : 0);
        rim[n * 3] = x * out;
        rim[n * 3 + 1] = y;
        rim[n * 3 + 2] = z * out;
        solid[n] = bare;
        down[n * 2] = i / SEG;
        down[n * 2 + 1] = top - y;
      }
    }
    rimGeometry.attributes.position.needsUpdate = true;
    rimGeometry.attributes.down.needsUpdate = true;
    rimGeometry.attributes.solid.needsUpdate = true;
  }

  const night = () => {
    const dark = document.documentElement.classList.contains('dark');
    shared.dusk.value = dark ? 1 : 0;
    shared.haze.value.set(dark ? '#5d7d80' : '#dbe8de').convertLinearToSRGB();
  };
  night();
  new MutationObserver(night).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  const node = (tag, cls, html, parent) => {
    const n = document.createElement(tag);
    n.className = cls;
    n.innerHTML = html;
    parent.append(n);
    return n;
  };
  const list = ORDER.map((id, i) => {
    const r = regions.find((g) => g.id === id),
      [x, z] = km(META[id].lat, META[id].lng);
    const tag = node('button', 'name big off', `<span>${r.name}</span>`, $('.names'));
    tag.type = 'button';
    tag.addEventListener('click', () => go(i + 1));
    return {
      id,
      name: r.name,
      tag,
      at: { x, z },
      turn: TURNS[id],
      half: META[id].half * ({ gorgany: 0.6, svydovets: 0.36 }[id] || 0.52),
      area: META[id].half,
      low: META[id].low,
      info: node(
        'div',
        'info',
        `<h3>${r.name}</h3><p>${r.short}</p><a class="btn-primary" href="regions.html#${id}">Маршрути регіону</a>`,
        $('.infos'),
      ),
      // Перша вершина масиву — головна; озера й водоспади без висоти
      spots: PLACES.filter((place) => place.region === id).map(({ id: photo, name, at, altitude, route }, k) => {
        const tag = node('a', `name spot off ${altitude ? '' : 'lake'} ${k ? '' : 'main'}`, `<i></i><span>${name}${altitude ? `<small>${altitude} м</small>` : ''}</span>`, $('.names'));
        tag.href = route ? `route-${route}.html` : `place-${photo}.html`;
        return { main: !k, name, photo, altitude, at: km(...at), tag };
      }),
    };
  });
  list.forEach((r) => {
    const mean = (k) => r.spots.reduce((sum, s) => sum + s.at[k], 0) / r.spots.length;
    r.eye = { x: lerp(r.at.x, mean(0), 0.75), z: lerp(r.at.z, mean(1), 0.75) };
  });
  list.forEach((r) => {
    // маска масиву за його межами з OpenStreetMap
    const sheet = document.createElement('canvas'),
      c = sheet.getContext('2d'),
      size = (sheet.width = sheet.height = 1024),
      reach = r.area * 1.15;
    c.fillStyle = '#000';
    c.fillRect(0, 0, size, size);
    c.fillStyle = c.shadowColor = '#fff';
    c.shadowBlur = 700 / r.area;
    c.shadowOffsetX = size * 4;
    c.beginPath(); // видно лише м'яку тінь, сам контур за межами аркуша
    BORDERS[r.id].forEach((ring) => {
      ring.forEach(([lat, lng], i) => {
        const [x, z] = km(lat, lng),
          at = [(((x - r.at.x) / reach + 1) / 2) * size - size * 4, (((z - r.at.z) / reach + 1) / 2) * size];
        if (i) c.lineTo(...at);
        else c.moveTo(...at);
      });
      c.closePath();
    });
    c.fill();
    r.glow = new THREE.CanvasTexture(sheet);
    r.glow.flipY = false;
  });
  shared.glow.value = list[0].glow;
  const intro = node('div', 'info', "<h3>П'ять масивів</h3><p>Гортай далі або вибери на карті, куди спуститися.</p>", $('.infos'));
  const rail = ['Уся карта', ...list.map((r) => r.name)].map((name, i) => {
    const b = node('button', '', name, $('.map-rail'));
    b.type = 'button';
    b.addEventListener('click', () => go(i));
    return b;
  });
  const N = list.length;
  // Фото гори чи озера під мишкою, дотиком або з клавіатури
  const card = $('.card-spot');
  let hot = null;
  function light(spot) {
    if (spot === hot) return;
    hot?.tag.classList.remove('hot');
    hot = spot;
    card.classList.toggle('on', Boolean(spot));
    if (!spot) return;
    spot.tag.classList.add('hot');
    $('.card-spot img').src = `${DIR}peak-${spot.photo}.webp`;
    const name = t(spot.name);
    $('.card-spot a').href = spot.tag.href;
    $('.card-spot figcaption span').textContent = name[0].toUpperCase() + name.slice(1) + (spot.altitude ? ` · ${spot.altitude} м` : '');
  }
  /** Місце під вказівником: сама вершина або її підпис. */
  function under(e, reach) {
    const box = canvas.getBoundingClientRect(),
      x = e.clientX - box.left,
      y = e.clientY - box.top;
    let best = null,
      near = reach;
    (list[goal - 1]?.spots || []).forEach((s) => {
      if (!s.at2 || s.tag.classList.contains('off')) return;
      const [sx, sy] = s.at2,
        away =
          !s.tag.classList.contains('bare') && Math.abs(x - sx) < s.wide / 2 + 6 && y > sy - 48 && y < sy + 8
            ? Math.min(11, Math.hypot(x - sx, y - sy - 10))
            : Math.hypot(x - sx, y - sy - 10);
      if (away < near) {
        near = away;
        best = s;
      }
    });
    return best;
  }
  list.forEach((r) =>
    r.spots.forEach((s) => {
      s.tag.addEventListener('focus', () => light(s));
      s.tag.addEventListener('blur', () => light(null));
    }),
  );
  const count = { now: 0, to: 0 },
    mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'mouse') {
        mouse.x = e.clientX / innerWidth - 0.5;
        mouse.y = e.clientY / innerHeight - 0.5;
      }
    },
    { passive: true },
  );
  // Мандрівка: точка землі, за яку взялися, лишається під мишкою
  const roam = { hold: null, zoom: 1 };
  /** Наблизити чи віддалити так, щоб місце під пальцями лишилося на місці. */
  function zoomBy(by, e) {
    if (goal < 1 || tween) return;
    const base = list[goal - 1].half,
      next = Math.min(base * 1.5, Math.max(base * 0.4, sight.half * by)),
      [x, z] = pointed(e),
      shift = (sight.half - next) / R;
    sight.half = next;
    roam.zoom = next / base;
    moveTo(sight.x + x * shift, sight.z + z * shift);
  }
  // Тачпад: щипок (для браузера це Ctrl + коліщатко) наближає
  $('.pin').addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        if (goal > 0) {
          zoomBy(Math.exp(Math.max(-25, Math.min(25, e.deltaY)) * 0.012), e);
          return;
        }
        if (e.deltaY < 0 && !tween) {
          const [x, z] = pointed(e),
            s = shared.scale.value,
            off = (r) => Math.hypot(r.at.x - view.x - x / s, r.at.z - view.z - z / s) / r.area;
          go(list.indexOf(list.reduce((a, b) => (off(b) < off(a) ? b : a))) + 1);
        }
      }
    },
    { passive: false },
  );
  // Телефон: двома пальцями наближаємо
  const fingers = new Map();
  let grip = null;
  const gripNow = () => {
    const [a, b] = [...fingers.values()];
    return { far: Math.hypot(a.x - b.x, a.y - b.y), clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 };
  };
  ['touchstart', 'touchmove'].forEach((type) =>
    canvas.addEventListener(
      type,
      (e) => {
        if (e.touches.length > 1) e.preventDefault();
      },
      { passive: false },
    ),
  );
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) grip = gripNow();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size !== 2 || !grip) return;
    const now = gripNow();
    zoomBy(grip.far / Math.max(20, now.far), now);
    grip = now;
  });
  ['pointerup', 'pointercancel'].forEach((type) =>
    canvas.addEventListener(type, (e) => {
      fingers.delete(e.pointerId);
      grip = null;
    }),
  );
  /** Куди на землі вказує мишка, від середини погляду в одиницях сцени. */
  function pointed(e) {
    const box = canvas.getBoundingClientRect(),
      eye = camera.position;
    v.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, 0.5)
      .unproject(camera)
      .sub(eye)
      .normalize();
    const way = v.y < -0.02 ? -eye.y / v.y : 1e4,
      x = eye.x + v.x * way,
      z = eye.z + v.z * way,
      far = Math.min(1, 260 / Math.hypot(x, z));
    return [x * far, z * far];
  }
  function moveTo(x, z) {
    // не далі околиць найближчого масиву, щоб не вийти в порожнечу
    const gap = (r) => Math.hypot(x - r.at.x, z - r.at.z) / r.area,
      near = list.reduce((a, b) => (gap(b) < gap(a) ? b : a)),
      far = Math.min(1, 0.95 / gap(near));
    x = near.at.x + (x - near.at.x) * far;
    z = near.at.z + (z - near.at.z) * far;
    const rim = Math.min(1, 82 / Math.hypot(x, z));
    sight.x = x * rim;
    sight.z = z * rim;
    section.classList.add('turned');
  }
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (goal < 1 || e.button || roam.hold) return;
    if (tween) return;
    const [x, z] = pointed(e),
      s = shared.scale.value;
    roam.hold = { x: view.x + x / s, z: view.z + z / s, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('held');
  });
  canvas.addEventListener('pointermove', (e) => {
    const h = roam.hold;
    if (!h || h.id !== e.pointerId || tween || fingers.size > 1) return;
    const [x, z] = pointed(e),
      s = shared.scale.value;
    moveTo(h.x - x / s, h.z - z / s);
  });
  const drop = () => {
    roam.hold = null;
    canvas.classList.remove('held');
  };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => canvas.addEventListener(type, drop));
  canvas.addEventListener('keydown', (e) => {
    if ('+=-'.includes(e.key) && goal > 0) {
      const b = canvas.getBoundingClientRect();
      zoomBy(e.key === '-' ? 1.18 : 0.85, { clientX: b.left + b.width * 0.6, clientY: b.top + b.height * 0.5 });
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (step && goal > 0 && !tween) {
      e.preventDefault();
      const len = Math.hypot(camera.position.x, camera.position.z),
        fx = -camera.position.x / len,
        fz = -camera.position.z / len,
        by = view.half * 0.25;
      moveTo(sight.x + (fx * step[1] - fz * step[0]) * by, sight.z + (fz * step[1] + fx * step[0]) * by);
      return;
    }
  });
  let press = null;
  canvas.addEventListener('pointerdown', (e) => {
    press = { x: e.clientX, y: e.clientY };
    if (e.pointerType !== 'touch') light(null);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch' && !roam.hold) {
      light(under(e, 46));
      canvas.style.cursor = hot ? 'pointer' : '';
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 8 || e.button) return;
    // Мишкою клік одразу веде на сторінку місця, пальцем спершу відкриває картку з фото
    const spot = under(e, e.pointerType === 'touch' ? 60 : 46);
    if (spot && (e.pointerType !== 'touch' || spot === hot)) spot.tag.click();
    else light(spot);
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') light(null);
  });
  let sunTurn = view.turn;
  const POINTS = Math.min(devicePixelRatio, 1.5);
  let sharp = 0.92,
    loaded = Infinity;
  let far = 1.35,
    goal = -1,
    tween = null,
    loading = false,
    small = false,
    last = 0,
    ready = false,
    lit = null,
    shot = null,
    shotAt = 0,
    slow = 16.7,
    tuned = 0;
  const travel = () => section.offsetHeight - innerHeight;
  const stopAt = () => Math.min(N, Math.max(0, Math.floor((-section.getBoundingClientRect().top / travel()) * (N + 1))));
  const target = (i) =>
    i
      ? {
          x: list[i - 1].eye.x,
          z: list[i - 1].eye.z,
          half: list[i - 1].half,
          low: list[i - 1].low,
          turn: list[i - 1].turn,
          tilt: list[i - 1].id === 'svydovets' ? 52 : 35,
          seam: i,
        }
      : { x: 0, z: 0, half: WORLD, low: 60, turn: 90, tilt: 47, seam: 0 };
  /** how: 'back' — вернутися до того самого масиву, 'stay' — людина сама сюди дійшла, летіти не треба. */
  async function aim(i, how) {
    if (i === goal && how !== 'back') return;
    goal = i;
    light(null);
    if (how !== 'stay') roam.zoom = 1;
    [intro, ...list.map((r) => r.info)].forEach((n, k) => {
      n.classList.toggle('on', k === i);
      n.classList.toggle('next', k !== i);
    });
    rail.forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    $('.meter').classList.toggle('off', !i);
    section.classList.toggle('inside', i > 0);
    if (i) {
      count.to = list[i - 1].spots[0].altitude;
      $('.meter-note b').textContent = list[i - 1].spots[0].name;
      if (!count.now) count.now = count.to * 0.6;
    }
    if (i)
      list[i - 1].spots.forEach((s) => {
        new Image().src = `${DIR}peak-${s.photo}.webp`;
      });
    loading = i > 0; // поки масив вантажиться, стоїмо: інакше найближчий сусід перехопив би політ
    if (i) {
      // Без детальної землі летимо над загальною картою; на повільній мережі вона проступить уже на місці
      await Promise.race([
        load(list[i - 1].id).catch(() => {}),
        new Promise((done) => {
          setTimeout(done, 1500);
        }),
      ]);
      if (goal !== i) return;
      loading = false;
    }
    if (how === 'stay') return;
    const to = target(i),
      from = { ...sight };
    to.turn = from.turn + ((((to.turn - from.turn) % 360) + 540) % 360) - 180;
    const gap = Math.hypot(to.x - from.x, to.z - from.z),
      peak = Math.max(0, Math.log(Math.min(WORLD, gap * 0.95 + 8)) - (Math.log(from.half) + Math.log(to.half)) / 2);
    tween = { carry: tween ? 1.3 : 0, from, to, peak: i && from.half < 80 ? peak : 0, past: 0, long: ready ? 3800 : 1 };
  }
  function go(i, how = i === goal && i ? 'back' : '') {
    scrollTo({ top: section.getBoundingClientRect().top + scrollY + ((i + 0.5) / (N + 1)) * travel(), behavior: 'instant' });
    aim(i, how);
  }
  addEventListener('scroll', () => aim(stopAt()), { passive: true });
  // Один рух коліщатка чи тачпада — один масив: далі не летимо, доки камера не долетіла й рука не зупинилася.
  // На краях карти сторінка гортається далі як звичайно.
  const wheel = { turned: 0, until: 0, inside: false };
  section.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const box = section.getBoundingClientRect(),
        inside = box.top <= 1 && box.bottom >= innerHeight - 1,
        time = performance.now(),
        paused = time - wheel.turned > 180;
      if (inside && !wheel.inside) wheel.until = time + 500; // щойно догортали сюди: розгін лишаємо позаду
      wheel.inside = inside;
      wheel.turned = time;
      if (!inside) return;
      const next = goal + Math.sign(e.deltaY);
      if (time < wheel.until || !paused) {
        e.preventDefault();
        return;
      }
      if (next < 0 || next > N) return;
      e.preventDefault();
      wheel.until = time + 1700;
      // Першу й останню зупинку ставимо біля самого краю, щоб звідти не гортати порожнечу
      const spot = next === 0 ? 0.02 : next === N ? N + 0.98 : next + 0.5;
      scrollTo({ top: box.top + scrollY + (spot / (N + 1)) * travel(), behavior: 'instant' });
    },
    { passive: false },
  );
  // Пальцем так само: сторінка прилипає до кожного масиву (.map-stop у CSS)
  for (let i = 0; i <= N; i += 1) node('i', 'map-stop', '', section).style.setProperty('--at', (i + 0.5) / (N + 1));
  let W = 1,
    H = 1; // розмір пам'ятаємо, щоб не читати розкладку в кожному кадрі
  function size() {
    // Адресний рядок телефона ховається й з'являється, а полотно те саме: зміна розміру даремно стерла б кадр
    if (W === canvas.clientWidth && H === canvas.clientHeight) return;
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    shot = null;
    small = W < 768;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = small ? 46 : 32;
    camera.setViewOffset(W, H, small ? 0 : -W * 0.14, small ? H * 0.15 : -H * 0.03, W, H);
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', size);
  keepPlace(section);
  size();
  const v = new THREE.Vector3();
  function put(n, x, z, up = 0) {
    const px = (x - view.x) * shared.scale.value,
      pz = (z - view.z) * shared.scale.value;
    v.set(px, heightNow(x, z) + up, pz).project(camera);
    const spot = [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
    n.style.transform = `translate(${spot[0].toFixed(1)}px,${spot[1].toFixed(1)}px)`;
    return spot;
  }
  /** Чи затуляє точку гора перед нею: ідемо від точки до камери. */
  function behind(x, z) {
    const s = shared.scale.value,
      px = (x - view.x) * s,
      pz = (z - view.z) * s,
      y = heightNow(x, z) + 1.2,
      c = camera.position;
    for (let k = 0.01; k < 0.3; k += 0.012) {
      const qx = lerp(px, c.x, k),
        qz = lerp(pz, c.z, k);
      if (Math.hypot(qx, qz) > R) return false;
      if (heightNow(view.x + qx / s, view.z + qz / s) > lerp(y, c.y, k) + 0.6) return true;
    }
    return false;
  }
  // Відеокарта забрала сцену (сон комп'ютера, брак пам'яті): ховаємо порожнє полотно, а після повернення малюємо знову
  let lost = renderer.getContext().isContextLost();
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    canvas.classList.remove('on');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    shot = null;
  });
  let warm = 2;
  const sight = { ...view },
    opening = { x: 0, v: 0 },
    shining = { x: 0, v: 0 };
  function frame(time) {
    if (lost) return;
    const box = section.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) return;
    // Один годинник на весь рух: якщо комп'ютер замислився, карта не стрибає вперед, а земля довкола не відстає
    const took = time - last,
      dt = Math.min(0.1, took / 1000 || 0.016);
    last = time;
    if (tween) {
      tween.past += dt * 1000;
      const t = clamp(tween.past / tween.long),
        ease = t * t * t * (t * (t * 6 - 15) + 10),
        k = ease + tween.carry * t * (1 - t) ** 3,
        { from, to } = tween;
      sight.half = Math.exp(lerp(Math.log(from.half), Math.log(to.half), k) + Math.sin(k * Math.PI) * tween.peak);
      // Масив рівно пливе до середини, поки карта росте (або назад, коли віддаляємося); між сусідами летимо навпростець
      const zoomIn = to.half < from.half,
        [far1, near] = zoomIn ? [from, to] : [to, from],
        left = tween.peak || from.half === to.half ? null : ((zoomIn ? 1 - k : k) * sight.half) / far1.half;
      ['x', 'z'].forEach((axis) => {
        sight[axis] = left === null ? lerp(from[axis], to[axis], k) : near[axis] - (near[axis] - far1[axis]) * left;
      });
      sight.low = lerp(from.low, to.low, k);
      sight.turn = lerp(from.turn, to.turn, k);
      sight.seam = lerp(from.seam, to.seam, k);
      sight.tilt = lerp(from.tilt, to.tilt, k);
      if (t === 1) tween = null;
    }
    // Погляд м'яко наздоганяє розрахований шлях: навіть коли людина перебила рух, ривка немає
    const soft = !ready ? 1 : 1 - Math.exp(-dt * 5.5);
    if (goal > 0 && !tween && !loading) {
      // Дійшли до сусіднього масиву — його назва, вершини й світло стають головними
      const away = (r) => Math.hypot(r.at.x - view.x, r.at.z - view.z) / r.area,
        here = list[goal - 1],
        next = list.reduce((a, b) => (away(b) < away(a) ? b : a));
      if (next !== here && away(next) < 0.82 && away(next) < away(here) * 0.7) go(list.indexOf(next) + 1, 'stay');
      const calmly = 1 - Math.exp(-dt * 0.9),
        to = list[goal - 1];
      sight.low = lerp(sight.low, to.low, calmly);
      sight.half = Math.exp(lerp(Math.log(sight.half), Math.log(to.half * roam.zoom), calmly));
      sight.seam = lerp(sight.seam, goal, calmly);
    }
    const quick = roam.hold ? 1 - Math.exp(-dt * 16) : soft;
    Object.keys(view).forEach((key) => {
      view[key] =
        key === 'half'
          ? Math.exp(lerp(Math.log(view.half), Math.log(sight.half), soft))
          : lerp(view[key], sight[key], key === 'x' || key === 'z' ? quick : soft);
    });
    if (box.top < innerHeight * 0.55) far = lerp(far, 1, 1 - Math.exp(-dt * 1.7));
    sunTurn = lerp(sunTurn, view.turn, soft * 0.3);
    if (!roam.hold) mouse.sx = lerp(mouse.sx, mouse.x, 1 - Math.exp(-dt * 2.5));
    if (!roam.hold) mouse.sy = lerp(mouse.sy, mouse.y, 1 - Math.exp(-dt * 2.5));
    if (Math.abs(count.to - count.now) > 0.5) {
      count.now = lerp(count.now, count.to, 1 - Math.exp(-dt * 2.2));
      $('.num').textContent = Math.round(count.now);
    }
    $('.map-rail').style.setProperty('--done', clamp(((-box.top / travel()) * (N + 1)) / N - 0.5 / N).toFixed(4));
    const down = goal > 0 && (tween?.past || view.half < 70) ? 1 : 0;
    open = glide(opening, down, 1.3, dt);
    shared.down.value = open;
    beyond.visible = open > 0.002 || warm-- > 0; // перші кадри з довкіллям: перший спуск не чекає, поки його завантажить відеокарта
    beyond.veils.forEach((veil) => {
      veil.visible = open > 0.002 && open < 1;
    });
    // Світло згасає на попередньому масиві й загоряється на новому, коли ми вже близько
    const chosen = list[goal - 1] || null,
      near = chosen && lit === chosen ? 1 - smooth(1.6, 2.9, view.half / chosen.half) : 0;
    shared.focus.value = glide(shining, near, near ? 2.2 : 3.6, dt);
    if (lit !== chosen && shared.focus.value < 0.03) {
      lit = chosen;
      if (lit) {
        shared.glow.value = lit.glow;
        shared.glowBox.value.set(lit.at.x, lit.at.z, lit.area * 1.15);
      }
    }
    // Чіткість у русі не чіпаємо, бо перемикання видно; якщо кадри запізнюються, трохи знижуємо її, коли карта стоїть
    slow = lerp(slow, Math.min(50, took), 0.05);
    const quiet = !tween && !roam.hold && Math.abs(view.half - sight.half) < 0.05;
    if (quiet && time > loaded && slow > 19 && sharp > 0.55 && time - tuned > 700) {
      sharp = Math.max(0.55, sharp - 0.1);
      tuned = time;
      slow = 16.7;
      renderer.setPixelRatio(POINTS * sharp);
    }
    const scale = R / view.half;
    shared.scale.value = scale;
    shared.mid.value.set(view.x, view.z);
    shared.low.value = view.low;
    shared.seam.value = view.seam;
    shared.tall.value = (scale * 1.6 * (view.half / 10) ** 0.66) / 1000;
    // Детально малюємо лише вибраний масив і той, до якого підходимо
    const nearest = list.reduce((a, b) =>
      Math.hypot(b.at.x - view.x, b.at.z - view.z) / b.area < Math.hypot(a.at.x - view.x, a.at.z - view.z) / a.area ? b : a,
    );
    for (const p of Object.values(patches))
      if (p.meta && p.id !== 'all') {
        const close = goal > 0 && (p.id === list[goal - 1].id || (!tween && p.id === nearest.id)) ? 1 : 0;
        p.show = (1 - smooth(1.2, 3.4, view.half / p.meta.half)) * glide(p.close, close, 2.2, dt);
        p.uniforms.show.value = p.show;
        p.mesh.visible = p.show > 0.002 || p.warm-- > 0;
        shared.holes.value[p.uniforms.rank.value].set(p.cx, p.cz, p.keep, p.show);
      }

    shared.rings.value = smooth(56, 92, view.half);
    const angle = ((view.turn + (far - 1) * 90 + mouse.sx * 9) * Math.PI) / 180,
      tilt = ((view.tilt + mouse.sy * 5) * Math.PI) / 180,
      away = (small ? 405 : 345) * far;
    shared.away.value = away;
    camera.position.set(Math.cos(angle) * Math.cos(tilt) * away, Math.sin(tilt) * away, Math.sin(angle) * Math.cos(tilt) * away);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld();
    const light = (sunTurn * Math.PI) / 180 + 1.9;
    shared.sun.value.set(Math.cos(light), 0.62, Math.sin(light)).normalize();
    const now = [
      view.x,
      view.z,
      Math.log(view.half) * 40,
      view.low / 20,
      angle * 50,
      tilt * 50,
      open * 20,
      shared.focus.value * 20,
      far * 50,
      shared.dusk.value,
      sharp,
      W,
      H,
      goal,
      hot ? list.flatMap((r) => r.spots).indexOf(hot) : -1,
      ...list.map((r) => (patches[r.id]?.show || 0) * 20),
      sunTurn / 4,
    ];
    const same =
      !tween &&
      shot &&
      time - shotAt < 4000 &&
      now.every((n, i) => Math.abs(n - shot[i]) < 0.004) &&
      !Object.values(patches).some((p) => p.warm > 0 && p !== whole);
    if (same) return;
    shot = now;
    shotAt = time;
    drawRim();
    // Підписи: на великій карті — масиви, зблизька — вершини й вода; хто заліз на іншого, ховається
    const calm = !tween || tween.past > tween.long * 0.86,
      shown = [];
    const active = list[goal - 1],
      chips = [];
    list.forEach((r) => {
      if (goal === 0) {
        // На вузькому екрані сусідні назви налізли б одна на одну — розсуваємо їх по висоті
        const [x, y] = put(r.tag, r.at.x, r.at.z, 5),
          wide = r.tag.firstChild.offsetWidth,
          near = chips.find((c) => Math.abs(c.x - x) < (c.wide + wide) / 2 + 4 && Math.abs(c.y - y) < 34),
          low = near ? near.y + (y < near.y ? -34 : 34) : y;
        if (near) r.tag.style.transform = `translate(${x.toFixed(1)}px,${low.toFixed(1)}px)`;
        chips.push({ x, y: low, wide });
      }
      r.tag.classList.toggle('off', goal !== 0 || !calm);
    });
    list.forEach((r) =>
      r.spots.forEach((s) => {
        if (r !== active || !calm) {
          s.tag.classList.add('off');
          return;
        }
        const point = put(s.tag, ...s.at),
          [x, y] = point,
          w = (s.wide ||= s.tag.lastChild.offsetWidth);
        s.at2 = point;
        const gone = y < 118 || y > H - (small ? 8 : 80) || behind(...s.at) || x < 12 || x > W - (small ? 6 : 140) || (!small && x < W * 0.36),
          tight =
            shown.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + 6 && Math.abs(b.y - y) < 34) || x < w / 2 + 6 || x > W - w / 2 - (small ? 6 : 130);
        if (!gone && !tight) shown.push({ x, y, w });
        s.tag.classList.toggle('off', gone && s !== hot);
        s.tag.classList.toggle('bare', tight && s !== hot);
      }),
    );
    if (hot && !calm) light(null);
    if (hot) {
      // Картка над горою; якщо вгорі тісно — під нею
      const [x, y] = hot.at2,
        half = card.offsetWidth / 2 + 10,
        tall = card.firstElementChild.offsetHeight;
      card.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      card.style.setProperty('--shift', `${(Math.max(half, Math.min(W - half, x)) - x).toFixed(1)}px`);
      card.style.setProperty('--up', y - tall - 56 > 88 ? `${-tall - 54}px` : '1.4rem');
    }
    renderer.render(scene, camera);
    canvas.classList.add('on');
    ready = true;
  }
  await renderer.compileAsync(scene, camera);
  aim(stopAt());
  renderer.setAnimationLoop(frame);
  // Для браузерних тестів: де ми зараз і чи закінчився рух
  section.regionsMap = {
    go,
    view,
    get goal() {
      return goal;
    },
    get busy() {
      return loading || Boolean(tween);
    },
  };
  // Решту масивів готуємо по одному, поки людина дивиться на всю карту
  (async () => {
    for (const r of list) {
      await load(r.id).catch((error) => console.warn('Детальна карта масиву не завантажилася:', error));
      await new Promise((done) => {
        setTimeout(done, 120);
      });
    }
    loaded = performance.now() + 2500;
    slow = 16.7;
  })();
}
