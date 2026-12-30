import type { ICanvasRenderingContext } from '@babylonjs/core/Engines/ICanvas';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { TimberThatch } from './timber-thatch';

/** The blues tried for the town hall: a paint gone pale on the boards every other roof is made of. */
export const HALL_PAINTS = {
  faded: { label: 'Bleu passé', colour: '#74899a' },
  slate: { label: 'Bleu ardoise', colour: '#50708f' },
  woad: { label: 'Bleu de pastel', colour: '#3c6a9c' },
} as const;
export type HallPaint = keyof typeof HALL_PAINTS;

/** Paint over the grain: a tint cannot turn the brown of the bare boards into a blue. */
function paintedGrain(context: ICanvasRenderingContext, colour: string) {
  let seed = 171;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  context.fillStyle = colour;
  context.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 260; i++) {
    const x = random() * 256;
    context.strokeStyle = random() > 0.5 ? 'rgba(214,226,234,.16)' : 'rgba(22,32,44,.17)';
    context.lineWidth = 0.4 + random() * 1.3;
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x + 3 * (random() - 0.5), 512);
    context.stroke();
  }
  // Worn through to the wood, along the grain.
  for (let i = 0; i < 34; i++) {
    const x = random() * 256,
      y = random() * 512;
    context.strokeStyle = `rgba(150,121,88,${0.2 + random() * 0.3})`;
    context.lineWidth = 0.6 + random() * 1.8;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 2 * (random() - 0.5), y + 20 + random() * 90);
    context.stroke();
  }
}

/** The same kit, its roof boards painted. The kit itself, shared by the village, keeps bare boards. */
export function paintedKit(kit: TimberThatch, paint: HallPaint): TimberThatch {
  const name = `hall-painted-boards-${paint}`;
  let boards = kit.scene.getMaterialByName(name) as StandardMaterial | null;
  if (!boards) {
    boards = new StandardMaterial(name, kit.scene);
    boards.diffuseColor = Color3.White();
    boards.specularColor = Color3.Black();
    const grain = new DynamicTexture(`${name}-grain`, { width: 256, height: 512 }, kit.scene, true);
    paintedGrain(grain.getContext(), HALL_PAINTS[paint].colour);
    grain.update(false);
    // As for bare boards: the grain runs down the slope.
    grain.wAng = Math.PI;
    boards.diffuseTexture = grain;
  }
  return Object.create(kit, { boards: { value: boards } }) as TimberThatch;
}
