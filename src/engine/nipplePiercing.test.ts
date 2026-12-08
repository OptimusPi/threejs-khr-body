import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { buildBarbellGeometry, pushGarmentOffJewelryBvh } from './nipplePiercing';

describe('piercing geometry', () => {
  it('builds a 12-gon barbell as non-indexed triangles', () => {
    const geo = buildBarbellGeometry(12);
    const pos = geo.getAttribute('position');
    assert.equal(geo.index, null);
    assert.ok(pos.count >= 3);
    assert.equal(pos.count % 3, 0);
    geo.dispose();
  });
});

describe('pushGarmentOffJewelryBvh', () => {
  it('pushes a vertex inside one triangle out along that normal and leaves a far vertex', () => {
    const jewelry = new THREE.BufferGeometry();
    jewelry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)
    );
    const garment = new THREE.BufferGeometry();
    garment.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0.2, 0.2, -0.001, 0, 0, 1], 3)
    );

    const pushed = pushGarmentOffJewelryBvh(garment, jewelry, 0.0015);
    const pos = garment.getAttribute('position');

    assert.equal(pushed, 1);
    assert.ok(Math.abs(pos.getZ(0) - 0.0015) < 1e-5);
    assert.equal(pos.getZ(1), 1);

    jewelry.dispose();
    garment.dispose();
  });
});
