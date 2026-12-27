import { beforeAll, describe, expect, it } from 'vitest';
import { carDistance, meshCar } from '../../src/enhanced/core/carShape';
import type { FieldMesh } from '../../src/enhanced/core/surfaceNets';

let mesh: FieldMesh;
beforeAll(() => {
  mesh = meshCar();
}, 60_000);

describe('carShape / surfaceNets', () => {
  it('メッシュは左右対称', () => {
    const { position: p, normal: n } = mesh;
    const half = p.length / 2;
    expect(half).toBeGreaterThan(0);
    let bad = 0;
    for (let i = 0; i < half; i += 3) {
      for (let a = 0; a < 3; a++) {
        const m = a === 2 ? -1 : 1;
        if (p[half + i + a] !== p[i + a]! * m || n[half + i + a] !== n[i + a]! * m) bad++;
      }
    }
    expect(bad).toBe(0);
    expect(carDistance(0.3, 0.6, 0.4)).toBe(carDistance(0.3, 0.6, -0.4));
  });

  it('法線は単位長', () => {
    const n = mesh.normal;
    let worst = 0;
    for (let i = 0; i < n.length; i += 3) worst = Math.max(worst, Math.abs(Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) - 1));
    expect(worst).toBeLessThan(1e-4);
  });

  it('index は頂点の範囲内で、頂点は有限値', () => {
    expect(mesh.index.length % 3).toBe(0);
    expect(mesh.index.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(mesh.position.length / 3);
    expect(mesh.position.every(Number.isFinite)).toBe(true);
  });
});
