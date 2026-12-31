import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { VillageCell } from '@arbestra/contracts';
import { bakedContainer, loadBakedBuilding } from './building-assets';
import type { ConstructionSiteData } from './construction-format';
import { ConstructionSites } from './construction-sites';
import { clampSeconds, clockLabel, phaseAt, phaseName, WORKS } from './construction-timeline';
import { WORKER_COLOURS } from './worker-figure';

const SITE = 'preview',
  SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 30];

/**
 * The works of every building, second by second (`?domain=construction`).
 * `ConstructionSites` is the village's own: what is seen here is what a player sees,
 * on flat empty ground, at the pace of ten minutes' works.
 */
export function openConstructionPreview(scene: Scene, camera: ArcRotateCamera, panel: HTMLElement): void {
  const query = new URLSearchParams(location.search),
    canvas = scene.getEngine().getRenderingCanvas()!;
  const sun = new DirectionalLight('workshop-sun', new Vector3(-0.62, -1, 0.42), scene);
  sun.diffuse = new Color3(1, 0.9, 0.74);
  sun.intensity = 0.7;
  const paint = (name: string, colour: string) => {
    const material = new StandardMaterial(name, scene);
    material.diffuseColor = Color3.FromHexString(colour);
    material.specularColor = Color3.Black();
    return material;
  };
  const sites = new ConstructionSites(
    scene,
    {
      skin: WORKER_COLOURS.skin.map((colour, i) => paint(`worker-skin-${i}`, colour)),
      clothes: WORKER_COLOURS.clothes.map((colour, i) => paint(`worker-clothes-${i}`, colour)),
      hair: WORKER_COLOURS.hair.map((colour, i) => paint(`worker-hair-${i}`, colour)),
      pants: paint('worker-pants', WORKER_COLOURS.pants),
      white: paint('worker-white', '#ffffff'),
      timber: paint('worker-timber', '#523620'),
      stone: paint('worker-stone', '#aaa99f'),
    },
    { free: () => true, path: () => false, height: () => 0, surroundings: () => '' },
  );

  panel.innerHTML =
    '<h2 style="margin-top:0">Atelier des chantiers</h2><p><label>Chantier <select id="works"></select></label></p>' +
    '<p>Étapes</p><ol id="phases" style="list-style:none;margin:0;padding:0;display:grid;gap:3px"></ol>' +
    '<p>Vue<br><button type="button" data-turn="-1">◀ Tourner</button> <button type="button" data-turn="1">Tourner ▶</button><br><button type="button" id="low">Ras du sol</button> <button type="button" id="high">De haut</button></p>' +
    '<p><label><input type="checkbox" id="crew" checked> Bâtisseurs</label><br><label><input type="checkbox" id="finished"> Bâtiment achevé</label></p>' +
    '<small>Espace : lecture ou pause.<br>Flèches : une seconde ; avec Maj, un dixième.<br>Glisser pour tourner, clic droit pour déplacer, molette pour zoomer.</small>';
  const bar = document.createElement('div');
  bar.style.cssText =
    'position:fixed;left:16px;right:16px;bottom:16px;background:#13221ee8;border:1px solid #b6a787;border-radius:8px;padding:12px 18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap';
  bar.innerHTML =
    '<button type="button" id="play" style="min-width:84px">Lecture</button>' +
    '<input type="range" id="seconds" min="0" step="0.05" value="0" aria-label="Instant du chantier" style="flex:1 1 320px">' +
    '<output id="clock" style="font:15px monospace;min-width:110px;text-align:right"></output>' +
    `<label>Vitesse <select id="speed">${SPEEDS.map((speed) => `<option value="${speed}"${speed === 1 ? ' selected' : ''}>× ${String(speed).replace('.', ',')}</option>`).join('')}</select></label>`;
  document.body.append(bar);
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T,
    works = byId<HTMLSelectElement>('works'),
    slider = byId<HTMLInputElement>('seconds'),
    clock = byId<HTMLOutputElement>('clock'),
    play = byId<HTMLButtonElement>('play'),
    speed = byId<HTMLSelectElement>('speed'),
    crew = byId<HTMLInputElement>('crew'),
    finished = byId<HTMLInputElement>('finished'),
    steps = byId<HTMLOListElement>('phases');
  for (const { key, label } of WORKS) works.add(new Option(label, key));
  if (WORKS.some(({ key }) => key === query.get('works'))) works.value = query.get('works')!;

  let data: ConstructionSiteData | null = null,
    root: Mesh | null = null,
    done: Mesh | null = null,
    at = Number(query.get('t')) || 0,
    playing = false,
    /** The hands of the crew follow it smoothly: after a jump they start again from its place. */
    jumped = true,
    revision = 0;

  const show = () => {
    if (!data) return;
    slider.value = String(at);
    clock.textContent = `${clockLabel(at)} / ${clockLabel(data.seconds)}`;
    const current = phaseAt(data.phases, at);
    for (const [i, item] of [...steps.children].entries())
      (item.firstElementChild as HTMLElement).setAttribute('aria-current', String(i === current));
    canvas.dataset.seconds = String(at);
  };
  const remember = () => {
    const url = new URL(location.href);
    url.searchParams.set('domain', 'construction');
    url.searchParams.set('works', works.value);
    url.searchParams.set('t', String(Math.round(at * 100) / 100));
    history.replaceState(null, '', url);
  };
  const setPlaying = (value: boolean) => {
    playing = value;
    play.textContent = value ? 'Pause' : 'Lecture';
    if (!value) remember();
  };
  const seek = (seconds: number) => {
    if (!data) return;
    at = clampSeconds(seconds, data.seconds);
    jumped = true;
    show();
    if (!playing) remember();
  };

  async function open() {
    const mine = ++revision,
      key = works.value;
    setPlaying(false);
    canvas.dataset.ready = 'false';
    clock.textContent = 'Chargement…';
    steps.replaceChildren();
    root?.dispose(false, false);
    done?.dispose(false, false);
    root = done = data = null;
    try {
      const container = await bakedContainer(scene, `${key}-chantier`);
      if (mine !== revision) return;
      data = container.meshes.find((mesh) => mesh.metadata?.constructionSite)!.metadata
        .constructionSite as ConstructionSiteData;
      root = new Mesh('workshop-works', scene);
      sites.add(root, `${key}-chantier`, SITE);
      sites.publish([
        {
          building: {
            id: SITE,
            status: 'under-construction',
            constructionStartedAt: new Date(0).toISOString(),
            constructionCompletesAt: new Date(data.seconds * 1000).toISOString(),
          },
        } as unknown as VillageCell,
      ]);
      done = new Mesh('workshop-finished', scene);
      done.setEnabled(false);
      await loadBakedBuilding(done, `${key}-finished`);
      if (mine !== revision) return;
      slider.max = String(data.seconds);
      steps.append(
        ...data.phases.map((phase) => {
          const item = document.createElement('li'),
            button = document.createElement('button');
          button.type = 'button';
          button.textContent = `${clockLabel(phase.at)} · ${phaseName(phase.label)}`;
          button.style.cssText = 'width:100%;text-align:left';
          button.addEventListener('click', () => seek(phase.at));
          item.append(button);
          return item;
        }),
      );
      const { x0, x1, z0, z1 } = data.apron;
      camera.setTarget(new Vector3((x0 + x1) / 2, 1.3, (z0 + z1) / 2), false, false, true);
      camera.radius = 6 + 1.4 * Math.max(x1 - x0, z1 - z0);
      camera.upperRadiusLimit = 60;
      swap();
      seek(at);
      canvas.dataset.ready = 'true';
    } catch (error) {
      if (mine !== revision) return;
      console.error('Works unavailable', key, error);
      clock.textContent = 'Chantier indisponible';
    }
  }
  const swap = () => {
    // The works keep their stocks and crew outside their root: the finished building stands alone.
    root?.setEnabled(!finished.checked);
    done?.setEnabled(finished.checked);
  };
  const style = document.createElement('style');
  style.textContent = '#phases button[aria-current=true]{background:#d8b45a;font-weight:bold}';
  document.head.append(style);

  works.addEventListener('change', () => {
    at = 0;
    void open();
  });
  slider.addEventListener('input', () => {
    setPlaying(false);
    seek(Number(slider.value));
  });
  play.addEventListener('click', () => {
    if (data && at >= data.seconds) seek(0);
    setPlaying(!playing);
  });
  finished.addEventListener('change', swap);
  for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-turn]'))
    button.addEventListener('click', () => (camera.alpha += (Number(button.dataset.turn) * Math.PI) / 4));
  byId('low').addEventListener('click', () => (camera.beta = 1.52));
  byId('high').addEventListener('click', () => (camera.beta = 0.5));
  window.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLSelectElement) return;
    if (event.code === 'Space') {
      // A focused button would also take the space bar.
      event.preventDefault();
      if (!event.repeat) play.click();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      setPlaying(false);
      seek(at + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 0.1 : 1));
    }
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') event.preventDefault();
  });
  // Never under the ground, whose far side is not drawn.
  camera.upperBetaLimit = 1.55;
  camera.keysLeft = camera.keysRight = camera.keysUp = camera.keysDown = [];

  scene.onBeforeRenderObservable.add(() => {
    if (!data) return;
    if (playing) {
      at = clampSeconds(at + (scene.getEngine().getDeltaTime() / 1000) * Number(speed.value), data.seconds);
      if (at >= data.seconds) setPlaying(false);
      show();
    }
    const figures = crew.checked && !finished.checked,
      now = at * 1000;
    if (jumped) sites.animate(now, false, 1, camera.target);
    jumped = false;
    sites.animate(now, figures, 1, camera.target);
  });
  void open();
}
