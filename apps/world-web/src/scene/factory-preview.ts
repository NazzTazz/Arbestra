import '@babylonjs/core/Shaders/default.vertex';
import '@babylonjs/core/Shaders/default.fragment';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TimberThatch } from './timber-thatch';
import {
  buildingPlan,
  HALL_RECIPE,
  HOUSE_RECIPE,
  LOG_HOUSE_RECIPE,
  BEAM_HOUSE_RECIPE,
  withBuildingAccesses,
  type BuildingRecipe,
} from './building-plan';
import { buildTownHallMarket } from './town-hall-market-factory';
import { buildPresentation } from './building-presentation';
import { buildCommonHouse } from './town-hall-common-house';
import { buildBarracks } from './barracks-factory';
import { buildStonemason } from './stonemason-factory';
import { SAWMILL_LEVELS, buildSawmill } from './sawmill-factory';
import { buildWorkerPresentation } from './worker-figure';
import { CAMPUS_SUBDIVISIONS, MATHEMATICS_CROWN_WIDTH } from './mathematics-factory';
import { buildUniversity } from './university-factory';
import { CELL_UNITS } from './world-space';
import { buildFootprintGrid } from './footprint-grid';
import { addressedWorld, worldPage } from '../api/world-address';
import { buildInfrastructurePresentation, type InfrastructureRecipe } from './infrastructure-factory';
import { RESOURCE_RECIPES, buildResourcePresentation, isResourceRecipe } from './resource-factory';

async function openWorkshop() {
  const query = new URLSearchParams(location.search),
    world = addressedWorld ?? 'aube';
  const capability = await fetch(`/api/worlds/${encodeURIComponent(world)}/factory-access`, {
    credentials: 'same-origin',
  });
  if (!capability.ok || !((await capability.json()) as { enabled: boolean }).enabled) {
    document.body.textContent = 'Ateliers indisponibles pour ce monde.';
    return;
  }
  document.body.style.cssText = 'margin:0;background:#24372d;color:#f4eedb;font:15px Georgia,serif';
  document.body.innerHTML =
    '<canvas style="width:100vw;height:100vh;display:block"></canvas><aside style="position:fixed;top:16px;left:16px;background:#13221ee8;padding:18px;border:1px solid #b6a787;border-radius:8px;max-width:280px"><h2 style="margin-top:0">Atelier des bâtiments</h2><label>Recette <select id="recipe"><option value="hall">Hôtel de ville</option><option value="house">Maison · deux niveaux</option><option value="logs">Maison · troncs</option><option value="beams">Maison · madriers</option><option value="logs-2">Maison · troncs, deux niveaux</option><option value="beams-2">Maison · madriers, deux niveaux</option><option value="wall">Maison · muret</option></select></label><p><label>État <select id="phase"><option value="finished">Achevé</option><option value="works">Travaux</option></select></label></p><p><label>Orientation <select id="turn"><option value="0">0°</option><option value="1">90°</option><option value="2">180°</option><option value="3">270°</option></select></label></p><p id="budget"></p><small>Vue isolée : aucune donnée du village modifiée.<br>Glisser pour tourner ; molette pour zoomer.</small></aside>';
  const canvas = document.querySelector('canvas')!,
    engine = new Engine(canvas, true),
    scene = new Scene(engine);
  scene.clearColor = new Color4(0.14, 0.2, 0.17, 1);
  const camera = new ArcRotateCamera('workshop-camera', -Math.PI / 3, 1.05, 11, new Vector3(0, 1, 0), scene);
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 3;
  camera.upperRadiusLimit = 30;
  camera.minZ = 0.05;
  camera.wheelPrecision = 35;
  new HemisphericLight('workshop-day', new Vector3(-0.5, 1, -0.3), scene).intensity = 1.1;
  const ground = MeshBuilder.CreateGround('workshop-ground', { width: 25, height: 25 }, scene),
    material = new StandardMaterial('workshop-grass', scene);
  material.diffuseColor = Color3.FromHexString('#526d40');
  material.specularColor = Color3.Black();
  ground.material = material;
  const kit = new TimberThatch(scene);
  let root: Mesh | null = null;
  const domains = document.createElement('nav');
  domains.style.cssText = 'display:flex;gap:12px;margin-bottom:16px;font:13px sans-serif';
  for (const [domain, label] of [
    ['buildings', 'Bâtiments'],
    ['infrastructure', 'Infrastructure'],
    ['resources', 'Matières'],
  ] as const) {
    const link = document.createElement('a');
    link.textContent = label;
    link.style.color = '#f4eedb';
    link.href = worldPage('/factory-preview.html', world, domain === 'buildings' ? {} : { domain });
    if ((query.get('domain') ?? 'buildings') === domain) link.setAttribute('aria-current', 'page');
    domains.append(link);
  }
  document.querySelector('h2')!.before(domains);
  document.querySelector('aside')!.style.cssText += ';max-height:calc(100vh - 70px);overflow:auto';
  let resourcePreviewRevision = 0;
  let resourceCapturePending = false;
  const resourceIcon = document.createElement('div');
  resourceIcon.hidden = true;
  resourceIcon.innerHTML =
    '<p><button type="button" id="resource-capture">Préparer l’icône PNG</button></p><p id="resource-icon-status" aria-live="polite"></p><div id="resource-icon-background" hidden style="background:repeating-conic-gradient(#d6d6d6 0% 25%,#f3f3f3 0% 50%) 0/16px 16px;border-radius:4px"><img id="resource-icon" alt="" style="display:block;width:100%;height:auto"></div><p><a id="resource-download" hidden style="color:#f4eedb">Télécharger le PNG</a></p>';
  document.querySelector('aside')!.append(resourceIcon);
  document.getElementById('resource-capture')!.addEventListener('click', () => {
    void captureResourceIcon();
  });
  async function captureResourceIcon() {
    if (resourceCapturePending) return;
    const code = choice('recipe').slice(9);
    if (!isResourceRecipe(code)) return;
    const revision = ++resourcePreviewRevision;
    resourceCapturePending = true;
    const palette = {
      stoneColour: kit.stone.diffuseColor.toHexString(),
      woodColour: kit.wood.diffuseColor.toHexString(),
      quarterTurns: Number(choice('turn')),
    };
    const status = document.getElementById('resource-icon-status')!;
    status.textContent = 'Préparation…';
    const button = document.getElementById('resource-capture') as HTMLButtonElement;
    button.disabled = true;
    try {
      const { renderBuildingThumbnail } = await import('./building-thumbnail-renderer');
      const image = await renderBuildingThumbnail(`resource:${code}`, 1, palette);
      if (revision !== resourcePreviewRevision) return;
      const icon = document.getElementById('resource-icon') as HTMLImageElement;
      icon.src = image;
      icon.alt = RESOURCE_RECIPES.find((recipe) => recipe.code === code)!.label;
      document.getElementById('resource-icon-background')!.hidden = false;
      const download = document.getElementById('resource-download') as HTMLAnchorElement;
      download.href = image;
      download.download = `${code}.png`;
      download.hidden = false;
      status.textContent = '384 × 240 · fond transparent';
    } catch {
      if (revision === resourcePreviewRevision) status.textContent = 'Impossible de préparer l’icône. Réessayez.';
    } finally {
      resourceCapturePending = false;
      button.disabled = false;
    }
  }
  function resetResourceIcon() {
    resourcePreviewRevision++;
    document.getElementById('resource-icon-background')!.hidden = true;
    document.getElementById('resource-download')!.hidden = true;
    document.getElementById('resource-icon-status')!.textContent = '';
    (document.getElementById('resource-capture') as HTMLButtonElement).disabled = resourceCapturePending;
  }
  const accessControls = document.createElement('div');
  accessControls.innerHTML =
    '<p><label>Accès principal <select id="access-face"><option value="default">Recette</option><option value="-x">Gauche</option><option value="+x">Droite</option><option value="-z">Avant</option><option value="+z">Arrière</option></select></label></p><p><label><input id="access-secondary" type="checkbox"> Accès secondaire opposé</label></p>';
  document.getElementById('budget')!.before(accessControls);
  accessControls.addEventListener('change', () => render());
  const woodOptions = [
    ['brown', 'Bois brun'],
    ['light', 'Bois clair'],
    ['natural', 'Bois naturel'],
  ];
  const stoneOptions = [
    ['light', 'Pierre claire'],
    ['red', query.get('domain') === 'resources' ? 'Pierre ocre' : 'Briques rouges'],
    ['dark', 'Pierre sombre'],
  ];
  const woodColours: Record<string, string> = { brown: '#927059', light: '#fff4de', natural: '#ded5c8' };
  const stoneColours: Record<string, string> = { light: '#fafbfc', red: '#b65f49', dark: '#606977' };
  function paletteSelector(
    id: string,
    title: string,
    options: string[][],
    initial: string,
    material: StandardMaterial,
    colours: Record<string, string>,
  ) {
    const row = document.createElement('p'),
      label = document.createElement('label'),
      select = document.createElement('select');
    label.append(`${title} `);
    select.id = id;
    for (const [value, text] of options) {
      const option = document.createElement('option');
      option.value = value!;
      option.textContent = text!;
      select.append(option);
    }
    select.value = initial;
    label.append(select);
    row.append(label);
    document.getElementById('budget')!.before(row);
    select.addEventListener('change', () => {
      material.diffuseColor = Color3.FromHexString(colours[select.value]!);
      resetResourceIcon();
    });
  }
  paletteSelector('roof-colour', 'Toit', woodOptions, 'natural', kit.boards, { ...woodColours, natural: '#d7cbb9' });
  paletteSelector(
    'stone-colour',
    query.get('domain') === 'resources' ? 'Pierre' : 'Maçonnerie',
    stoneOptions,
    'light',
    kit.stone,
    stoneColours,
  );
  paletteSelector(
    'frame-colour',
    query.get('domain') === 'resources' ? 'Bois scié' : 'Charpente',
    woodOptions,
    'natural',
    kit.wood,
    woodColours,
  );
  let footprint: Mesh | null = null;
  const footprintMaterial = new StandardMaterial('workshop-footprint-fill', scene);
  scene.setRenderingAutoClearDepthStencil(1, false);
  footprintMaterial.diffuseColor = Color3.FromHexString('#b6d4e5');
  footprintMaterial.emissiveColor = new Color3(0.12, 0.18, 0.22);
  footprintMaterial.specularColor = Color3.Black();
  footprintMaterial.alpha = 0.12;
  footprintMaterial.zOffset = -1;
  function showFootprint(columns: number, rows: number, turn: number, subdivisions = 8) {
    footprint?.dispose(false, false);
    footprint = new Mesh('workshop-footprint', scene);
    footprint.rotation.y = (turn * Math.PI) / 2;
    const width = columns * CELL_UNITS,
      depth = rows * CELL_UNITS;
    buildFootprintGrid(scene, footprint, columns, rows, subdivisions);
    const fill = MeshBuilder.CreateGround('workshop-footprint-fill', { width, height: depth }, scene);
    fill.position.y = 0.01;
    fill.material = footprintMaterial;
    fill.parent = footprint;
    fill.isPickable = false;
    canvas.dataset.footprint = `${columns}x${rows}`;
    canvas.dataset.subdivisions = String(subdivisions);
  }
  let villager: Mesh | null = null;
  /** The sawmill's three levels side by side, a villager next to each for the scale. */
  function showSawmills(turn: number) {
    footprint?.dispose(false, false);
    footprint = null;
    canvas.dataset.footprint = '1x1';
    if (!villager) {
      villager = buildWorkerPresentation(scene, 1);
      villager.setEnabled(false);
    }
    const group = new Mesh('workshop-sawmills', scene);
    for (const level of [1, 2, 3]) {
      const lot = new Mesh(`workshop-sawmill-${level}`, scene),
        // Lined up across the default view, so that no level looks larger for being nearer.
        across = (level - 2) * 3.7;
      lot.parent = group;
      lot.position.set(across * Math.cos(Math.PI / 6), 0, across / 2);
      buildFootprintGrid(scene, lot, 1, 1, 1);
      const building = new Mesh('sawmill', scene);
      building.parent = lot;
      building.rotation.y = (turn * Math.PI) / 2;
      buildSawmill(building, kit, level);
      const figure = villager.clone(`villager-${level}`, lot);
      figure.position.set(1.6, 0, -1.3);
      figure.setEnabled(true);
    }
    return group;
  }
  /** The proposed town hall of one level, beside the one of the game. */
  function showCommonHouse(level: 1 | 2, turn: number) {
    footprint?.dispose(false, false);
    footprint = null;
    canvas.dataset.footprint = '1x2';
    const group = new Mesh('workshop-common-house', scene);
    (['today', 'proposal'] as const).forEach((model, index) => {
      const lot = new Mesh(`workshop-hall-${model}`, scene),
        across = (index - 0.5) * 6;
      lot.parent = group;
      lot.position.set(across * Math.cos(Math.PI / 6), 0, across / 2);
      buildFootprintGrid(scene, lot, 1, 2, 1);
      const building =
        model === 'today'
          ? buildPresentation(kit, 'town-hall', level)
          : buildCommonHouse(new Mesh('common-house', scene), kit, level);
      building.parent = lot;
      // Each shows its best side: the storefront on +x, the front of the proposal on -x.
      building.rotation.y = (turn * Math.PI) / 2 + (model === 'today' ? 0 : Math.PI);
    });
    return group;
  }
  const choice = (id: string) => (document.getElementById(id) as HTMLSelectElement).value;
  function render() {
    canvas.dataset.ready = 'false';
    canvas.dataset.generation = String(Number(canvas.dataset.generation ?? 0) + 1);
    root?.dispose(false, false);
    const name = choice('recipe'),
      works = choice('phase') === 'works',
      turn = Number(choice('turn'));
    // A sawmill has no still picture of its works: they are animated, in the village.
    (document.getElementById('phase') as HTMLSelectElement).disabled =
      name === 'sawmill' || name.startsWith('proposal-');
    resetResourceIcon();
    accessControls.hidden =
      name.startsWith('resource:') ||
      name.startsWith('infra-') ||
      name.startsWith('university-') ||
      name === 'barracks' ||
      name === 'stonemason' ||
      name === 'sawmill' ||
      name.startsWith('proposal-');
    (document.getElementById('access-secondary') as HTMLInputElement).disabled = name === 'wall';
    if (name.startsWith('resource:')) {
      const code = name.slice(9);
      if (!isResourceRecipe(code)) throw new Error(`Unknown resource recipe: ${code}`);
      document.getElementById('stone-colour')!.closest('p')!.hidden = code !== 'stone' && code !== 'cut-stone';
      document.getElementById('frame-colour')!.closest('p')!.hidden = code !== 'timber';
      footprint?.dispose(false, false);
      footprint = null;
      delete canvas.dataset.footprint;
      delete canvas.dataset.subdivisions;
      root = buildResourcePresentation(kit, code);
      root.rotation.y = (turn * Math.PI) / 2;
      const meshes = root.getChildMeshes().filter((mesh) => mesh.getTotalVertices() > 0);
      canvas.dataset.vertices = String(meshes.reduce((count, mesh) => count + mesh.getTotalVertices(), 0));
      canvas.dataset.meshes = String(meshes.length);
      canvas.dataset.resource = code;
      document.getElementById('budget')!.textContent = {
        stone: 'Fragments irréguliers de pierre.',
        'cut-stone': 'Blocs taillés, arêtes légèrement biseautées.',
        wood: 'Troncs avec écorce et départs de branches.',
        logs: 'Rondins avec écorce, coupés et ébranchés.',
        timber: 'Planches et madrier sciés, grain et bois de bout visibles.',
        carrot: 'Carottes et fanes en bouquet.',
      }[code];
      const bounds = root.getHierarchyBoundingVectors(true),
        extent = bounds.max.subtract(bounds.min);
      camera.lowerRadiusLimit = 1.5;
      camera.radius = Math.max(3, Math.max(extent.x, extent.y, extent.z) * 1.7);
      camera.setTarget(bounds.min.add(bounds.max).scale(0.5), false, false, true);
      return;
    }
    delete canvas.dataset.resource;
    camera.lowerRadiusLimit = 3;
    if (name.startsWith('infra-')) {
      const fixture = name.slice(6) as InfrastructureRecipe['fixture'];
      const span = Math.ceil(2 * (Number(choice('infra-length')) + Number(choice('infra-width')) / 16 + 0.0625));
      showFootprint(span, span, turn);
      root = buildInfrastructurePresentation(scene, {
        fixture,
        width: Number(choice('infra-width')),
        length: Number(choice('infra-length')),
        material: choice('infra-material'),
        border: (document.getElementById('infra-border') as HTMLInputElement).checked,
        quarterTurns: turn,
        pavementHeight: Number(choice('infra-pavement-height')),
        curbHeight: Number(choice('infra-curb-height')),
        brazierScale: Number(choice('infra-brazier-scale')),
      });
      const extent = Number(choice('infra-length')) * CELL_UNITS;
      const left = new Vector3(-extent, 0.04, 0),
        right = new Vector3(extent, 0.04, 0),
        back = new Vector3(0, 0.04, extent),
        front = new Vector3(0, 0.04, -extent);
      const points =
        fixture === 'brazier'
          ? []
          : fixture === 'door'
            ? [left, new Vector3(0, 0.04, 0)]
            : fixture === 'straight'
              ? [left, right]
              : fixture === 'elbow'
                ? [left, back]
                : fixture === 't'
                  ? [left, right, back]
                  : [left, right, front, back];
      const access = MeshBuilder.CreateLineSystem(
        'infrastructure-accesses',
        { lines: points.map((p) => [p, p.add(new Vector3(0, 0.5, 0))]) },
        scene,
      );
      access.color = Color3.FromHexString('#64cbe6');
      access.parent = root;
      document.getElementById('budget')!.textContent =
        `Pivot central · accès aux extrémités · ${Number(choice('infra-width'))} / 8 case utile · trottoirs continus`;
      const meshes = root.getChildMeshes().filter((m) => m.getTotalVertices() > 0);
      canvas.dataset.vertices = String(meshes.reduce((n, m) => n + m.getTotalVertices(), 0));
      canvas.dataset.meshes = String(meshes.length);
      camera.radius = 13;
      camera.target.y = 0.1;
      return;
    }
    if (name.startsWith('university-')) {
      const level = Number(name.slice(-1));
      showFootprint(5, 6, turn, CAMPUS_SUBDIVISIONS);
      const start = performance.now();
      root = new Mesh('workshop-university', scene);
      root.rotation.y = (turn * Math.PI) / 2;
      buildUniversity(
        root,
        kit,
        level,
        works ? 'works' : 'finished',
        level - 1,
        { mathematics: false, astronomy: false },
        true,
      );
      const meshes = root.getChildMeshes().filter((m) => m.getTotalVertices() > 0),
        vertices = meshes.reduce((n, m) => n + m.getTotalVertices(), 0);
      document.getElementById('budget')!.textContent =
        `Campus ${level} · 40 × 48 sous-cases · Maths : ${level === 3 ? '38 × 6 au sol, 22 × 6 aux deux niveaux supérieurs' : '22 × 6, ' + level + ' niveau(x)'} + pavillon central ${MATHEMATICS_CROWN_WIDTH} × 6 · socle ${level === 3 ? 5 : 3} × 1 cases / ${level * 2} marches · Médecine : ${level === 1 ? '8 × 22' : level === 2 ? 'C : 8 × 22 + deux ailes 8 × 6' : 'C + étage 8 × 22'} · toit plat · Géographie : 3 × 1 cases, ${level === 1 ? 'plain-pied' : level === 2 ? 'chapeau central' : 'podium 2 / 3 / 1'} · ${vertices.toLocaleString('fr')} sommets · ${meshes.length} meshes · ${(performance.now() - start).toFixed(0)} ms`;
      canvas.dataset.vertices = String(vertices);
      canvas.dataset.meshes = String(meshes.length);
      camera.radius = 24;
      camera.target.y = 1.4;
      return;
    }
    if (name === 'sawmill') {
      root = showSawmills(turn);
      const meshes = root.getChildMeshes().filter((m) => m.name.startsWith('sawmill-')),
        vertices = meshes.reduce((n, m) => n + m.getTotalVertices(), 0);
      document.getElementById('budget')!.textContent =
        `Scierie · 1 × 1 case · ${SAWMILL_LEVELS.map((text, i) => `${i + 1}. ${text}`).join(' · ')} · ${vertices.toLocaleString('fr')} sommets · ${meshes.length} meshes`;
      canvas.dataset.vertices = String(vertices);
      canvas.dataset.meshes = String(meshes.length);
      camera.radius = 10.5;
      camera.setTarget(new Vector3(-0.9, 0.9, -0.5), false, false, true);
      return;
    }
    if (name.startsWith('proposal-')) {
      const level = name === 'proposal-1' ? 1 : 2;
      root = showCommonHouse(level, turn);
      const meshes = root.getChildMeshes().filter((m) => m.getTotalVertices() > 0),
        count = (list: readonly { getTotalVertices(): number }[]) => list.reduce((n, m) => n + m.getTotalVertices(), 0),
        vertices = count(meshes),
        [today, proposed] = root.getChildren().map((lot) => count(lot.getChildMeshes()).toLocaleString('fr'));
      document.getElementById('budget')!.textContent = `En jeu : ${today} sommets · Proposition : ${proposed} sommets`;
      canvas.dataset.vertices = String(vertices);
      canvas.dataset.meshes = String(meshes.length);
      camera.radius = level === 1 ? 14 : 17;
      camera.setTarget(new Vector3(0, level === 1 ? 1.4 : 2.2, 0), false, false, true);
      return;
    }
    if (name === 'stonemason') {
      showFootprint(2, 2, turn);
      root = new Mesh('workshop-stonemason', scene);
      root.rotation.y = (turn * Math.PI) / 2;
      buildStonemason(root, kit, works ? 'works' : 'finished');
      const meshes = root.getChildMeshes(),
        vertices = meshes.reduce((n, m) => n + m.getTotalVertices(), 0);
      document.getElementById('budget')!.textContent =
        `Tailleur de pierres · 2 × 2 cases · ${works ? 'charpente en montage, mur et piliers, matériaux en attente' : 'mur de fond, deux piliers pierre, pignon ouvert, trois postes de taille'} · ${vertices.toLocaleString('fr')} sommets · ${meshes.length} meshes`;
      canvas.dataset.vertices = String(vertices);
      canvas.dataset.meshes = String(meshes.length);
      camera.radius = 10;
      camera.target.y = 0.8;
      return;
    }
    if (name === 'barracks') {
      showFootprint(2, 5, turn);
      const start = performance.now();
      root = new Mesh('workshop-barracks', scene);
      root.rotation.y = (turn * Math.PI) / 2;
      buildBarracks(root, kit, works ? 'works' : 'finished');
      const meshes = root.getChildMeshes().filter((m) => m.getTotalVertices() > 0),
        vertices = meshes.reduce((n, m) => n + m.getTotalVertices(), 0);
      document.getElementById('budget')!.textContent =
        `Caserne · 2 × 5 cases · cour 2 × 3 · ${vertices.toLocaleString('fr')} sommets · ${meshes.length} meshes · ${(performance.now() - start).toFixed(0)} ms`;
      canvas.dataset.vertices = String(vertices);
      canvas.dataset.meshes = String(meshes.length);
      camera.radius = 20;
      camera.target.y = 1;
      return;
    }
    if (name === 'hall-2') {
      showFootprint(1, 2, turn);
      accessControls.hidden = true;
      root = new Mesh('workshop-hall-market', scene);
      root.rotation.y = (turn * Math.PI) / 2;
      buildTownHallMarket(root, kit, works ? 'works' : 'finished');
      document.getElementById('budget')!.textContent =
        'Hôtel de ville · 2 niveaux · séparation longitudinale : petites pierres et long balcon couvert en bois';
      camera.radius = 11;
      camera.target.y = 1.5;
      return;
    }
    camera.radius = 11;
    const hall = name === 'hall';
    showFootprint(1, hall ? 2 : 1, turn);
    let recipe: BuildingRecipe = hall
      ? HALL_RECIPE
      : name.startsWith('logs')
        ? { ...LOG_HOUSE_RECIPE, levels: name.endsWith('-2') ? 2 : 1 }
        : name.startsWith('beams')
          ? { ...BEAM_HOUSE_RECIPE, levels: name.endsWith('-2') ? 2 : 1 }
          : name === 'house'
            ? { ...HOUSE_RECIPE, levels: 2 }
            : { ...HOUSE_RECIPE, modules: [4, 4], walls: { courses: 3, gateWidth: 0.7 } };
    const face = (
      choice('access-face') === 'default' ? recipe.entrance.face : choice('access-face')
    ) as BuildingRecipe['entrance']['face'];
    recipe = withBuildingAccesses(
      recipe,
      face,
      (document.getElementById('access-secondary') as HTMLInputElement).checked && name !== 'wall',
    );
    const cells = hall
      ? turn % 2
        ? [
            { cellX: 4, cellY: 4 },
            { cellX: 5, cellY: 4 },
          ]
        : [
            { cellX: 4, cellY: 4 },
            { cellX: 4, cellY: 5 },
          ]
      : [{ cellX: 4, cellY: 4 }];
    const start = performance.now(),
      plan = buildingPlan({
        id: 'preview',
        anchor: cells[0]!,
        cells,
        world: { widthCells: 32, heightCells: 32 },
        recipe,
        quarterTurns: turn,
        phase: works ? 'works' : 'finished',
        sourceLevels: name === 'house' || name.endsWith('-2') ? 1 : 0,
      });
    root = new Mesh('workshop-building', scene);
    root.position.y = plan.origin.y;
    root.rotation.y = plan.rotation;
    kit.build(root, plan);
    const markers = MeshBuilder.CreateLineSystem(
      'building-accesses',
      {
        lines: plan.accesses.map((a) => [
          new Vector3(a.entry.threshold.x, 0.03, a.entry.threshold.z),
          new Vector3(a.entry.gate.x, 0.03, a.entry.gate.z),
          new Vector3(a.entry.gate.x, 0.6, a.entry.gate.z),
        ]),
      },
      scene,
    );
    markers.color = Color3.FromHexString('#64cbe6');
    markers.parent = root;
    markers.isPickable = false;
    const meshes = root.getChildMeshes(),
      vertices = meshes.reduce((n, m) => n + m.getTotalVertices(), 0);
    document.getElementById('budget')!.textContent =
      `${plan.width.toFixed(2)} × ${plan.depth.toFixed(2)} · ${recipe.levels} niveau(x) · ${vertices.toLocaleString('fr')} sommets · ${meshes.length} meshes · ${(performance.now() - start).toFixed(0)} ms`;
    canvas.dataset.vertices = String(vertices);
    canvas.dataset.meshes = String(meshes.length);
  }
  for (const id of ['recipe', 'phase', 'turn']) document.getElementById(id)!.addEventListener('change', render);
  const hall2Option = document.createElement('option');
  hall2Option.value = 'hall-2';
  hall2Option.textContent = 'Hôtel de ville · niveau 2 · marché';
  document.querySelector('#recipe option')!.after(hall2Option);
  for (const level of [2, 1]) {
    const option = document.createElement('option');
    option.value = `proposal-${level}`;
    option.textContent = `Hôtel de ville · niveau ${level} · proposition, maison commune`;
    hall2Option.after(option);
  }
  const barracksOption = document.createElement('option');
  barracksOption.value = 'barracks';
  barracksOption.textContent = 'Caserne · cour d’entraînement';
  document.getElementById('recipe')!.append(barracksOption);
  const stonemasonOption = document.createElement('option');
  stonemasonOption.value = 'stonemason';
  stonemasonOption.textContent = 'Tailleur de pierres · atelier ouvert';
  document.getElementById('recipe')!.append(stonemasonOption);
  const sawmillOption = document.createElement('option');
  sawmillOption.value = 'sawmill';
  sawmillOption.textContent = 'Scierie · les trois niveaux';
  document.getElementById('recipe')!.append(sawmillOption);
  for (let level = 1; level <= 3; level++) {
    const option = document.createElement('option');
    option.value = `university-${level}`;
    option.textContent = `Université · niveau ${level}`;
    document.getElementById('recipe')!.append(option);
  }
  (document.getElementById('recipe') as HTMLSelectElement).value = 'university-1';
  if (['stonemason', 'sawmill', 'hall', 'hall-2', 'proposal-1', 'proposal-2'].includes(query.get('recipe') ?? ''))
    (document.getElementById('recipe') as HTMLSelectElement).value = query.get('recipe')!;
  if (query.get('domain') === 'infrastructure') {
    accessControls.hidden = true;
    for (const id of ['phase', 'roof-colour', 'stone-colour', 'frame-colour'])
      document.getElementById(id)!.closest('p')!.hidden = true;
    document.querySelector('h2')!.textContent = 'Factory : Infrastructure';
    document.getElementById('recipe')!.innerHTML = ['straight', 'elbow', 't', 'crossing', 'door', 'brazier']
      .map(
        (v, i) =>
          `<option value="infra-${v}">${['Droit', 'Angle', 'T', 'Croisement', 'Jonction à une porte', 'Brasero'][i]}</option>`,
      )
      .join('');
    const controls = document.createElement('div');
    controls.innerHTML =
      '<p><label>Largeur <select id="infra-width"><option>2</option><option selected>4</option><option>8</option></select> / 8 case</label></p><p><label>Longueur <select id="infra-length"><option>1</option><option selected>2</option></select> cases</label></p><p><label>Revêtement <select id="infra-material"><option value="none">Pas de route</option><option value="earth">Terre battue</option><option value="rubble">Gravats</option><option selected value="stone-1">Pierre 1 · 3 × 1</option><option value="stone-2">Pierre 2 · 4 × 2</option></select></label></p><p><label><input id="infra-border" type="checkbox" checked> Trottoirs pierre</label></p><p><label>Épaisseur du pavage <select id="infra-pavement-height"><option value=".02">Fine</option><option selected value=".04">Carte actuelle</option><option value=".08">Épaisse</option></select></label></p><p><label>Épaisseur des trottoirs <select id="infra-curb-height"><option value=".06">Basse</option><option selected value=".04">Carte actuelle</option><option value=".18">Haute</option></select></label></p><p><label>Échelle du brasero <select id="infra-brazier-scale"><option value=".75">75 %</option><option selected value="1">100 %</option><option value="1.25">125 %</option></select></label></p>';
    document.getElementById('budget')!.before(controls);
    controls.addEventListener('change', render);
  }
  if (query.get('domain') === 'resources') {
    document.querySelector('h2')!.textContent = 'Atelier des matières';
    document.title = 'Arbestra — atelier des matières';
    const recipes = document.getElementById('recipe') as HTMLSelectElement;
    recipes.replaceChildren();
    for (const recipe of RESOURCE_RECIPES) {
      const option = document.createElement('option');
      option.value = `resource:${recipe.code}`;
      option.textContent = recipe.label;
      recipes.append(option);
    }
    const requested = query.get('recipe') ?? '';
    if (isResourceRecipe(requested)) recipes.value = `resource:${requested}`;
    for (const id of ['phase', 'roof-colour']) document.getElementById(id)!.closest('p')!.hidden = true;
    accessControls.hidden = true;
    resourceIcon.hidden = false;
    material.diffuseColor = Color3.FromHexString('#41483f');
  }
  render();
  engine.runRenderLoop(() => {
    scene.render();
    if (root?.getChildMeshes().every((m) => m.isReady())) {
      canvas.dataset.ready = 'true';
      canvas.dataset.renderedGeneration = canvas.dataset.generation;
    }
  });
  window.addEventListener('resize', () => engine.resize());
  window.addEventListener(
    'pagehide',
    () => {
      scene.dispose();
      engine.dispose();
    },
    { once: true },
  );
  const revoke = window.setInterval(() => {
    void fetch(`/api/worlds/${encodeURIComponent(world)}/factory-access`, { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok || !((await r.json()) as { enabled: boolean }).enabled) {
          clearInterval(revoke);
          scene.dispose();
          engine.dispose();
          document.body.textContent = 'Accès aux ateliers désactivé. Retournez au village.';
        }
      })
      .catch(() => {});
  }, 5000);
  window.addEventListener('pagehide', () => clearInterval(revoke), { once: true });
}
void openWorkshop().catch(() => {
  document.body.textContent = 'Impossible de vérifier l’accès à l’atelier.';
});
