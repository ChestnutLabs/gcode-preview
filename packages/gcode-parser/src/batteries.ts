/**
 * The batteries-included parse composition (#612a): every built-in dialect adapter plus the
 * `.gcode.3mf` and `.bgcode` container adapters. It is the ONE list behind both the Web Worker entry
 * (`worker.ts`) and the in-thread helpers (`in-thread.ts`), so the two paths cannot drift: same
 * adapters, same order, same handler, therefore the same limits, metadata, warnings and cancellation.
 */
import {
  createDialectRunner,
  cura,
  grblLaser,
  grblMill,
  ideaMaker,
  klipper,
  linuxCnc,
  marlin,
  orcaBambu,
  prusaSlicer,
  repRap,
  simplify3d
} from '@chestnutlabs/gcode-dialects';
import { openGcode3mf, sniffGcode3mf } from '@chestnutlabs/gcode-containers';
import { openBgcodeContainer, sniffBgcode } from '@chestnutlabs/gcode-bgcode';
import type { ContainerAdapterLike, WorkerHandlerOptions } from './worker-core.js';

/**
 * Handler options for {@link createWorkerHandler} with the full built-in adapter set. Each call returns a
 * fresh dialect runner and container list (no state is shared between handlers).
 */
export function createBatteriesHandlerOptions(): WorkerHandlerOptions {
  const containers: ContainerAdapterLike[] = [
    { id: 'gcode-3mf', sniff: sniffGcode3mf, open: (bytes) => openGcode3mf(bytes) },
    { id: 'bgcode', sniff: (prefix) => sniffBgcode(prefix), open: (bytes) => openBgcodeContainer(bytes) }
  ];
  return {
    // DD-005 phases 3–4; the non-extrusion controllers (DD-012 phase 3, #189) are EXPERIMENTAL tier.
    dialects: createDialectRunner([
      prusaSlicer(),
      orcaBambu(),
      cura(),
      ideaMaker(),
      simplify3d(),
      klipper(),
      marlin(),
      repRap(),
      grblLaser(),
      grblMill(),
      linuxCnc()
    ]),
    containers
  };
}
