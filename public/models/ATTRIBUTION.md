# NeuroRecon 3D Mesh Attribution and Provenance

This record documents the provenance, generator source, and repository license scope for every 3D cortical and subcortical mesh path used by NeuroRecon Studio (`/neuro`). It implements the synthetic-fallback attribution scope recorded in #3596 and #3597, and coordinates naming and loading paths with #3598.

## Active Procedural Geometry (Synthetic)

All generated NeuroRecon 3D cortical, subcortical, and marching-cubes surfaces are synthesized at runtime from deterministic mathematical geometry inside this repository. **No bundled reference scan or real participant dataset is used to generate these meshes**, and synthetic geometry must never be presented as a real human participant scan.

| Surface / Path                                                                        | Generator Entry Point                                                                                       | Internal Implementation                                                         | Parameters / Inputs                                                                                                                            | Static Checksum                                          | License Scope                                   |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------- |
| Cortical & subcortical surfaces (`pial`, `white`, `inflated`, `subcortical`, `aparc`) | `lib/neuro/mesh-generator.ts` (`createCorticalSurfaceMeshBuffers`, `createCorticalSurfaceMeshBuffersAsync`) | `lib/neuro/internal/mesh-geometry.ts`, offloaded via `lib/neuro/mesh-worker.ts` | Deterministic surface mode (`SurfaceMode`), wireframe flag, hemisphere filter (`HemisphereFilter`), Desikan-Killiany parcel coordinate mapping | None (runtime procedural buffers; no static mesh binary) | Apache-2.0 (`LICENSE`, application source code) |
| User-uploaded local volume iso-surfaces (NIfTI / FreeSurfer MGZ)                      | `lib/neuro/mesh-generator.ts` (`extractMarchingCubesBuffers`)                                               | `lib/neuro/internal/marching-cubes.ts`                                          | Client-side local file buffer uploaded by the visitor; processed strictly in browser memory                                                    | None (computed locally per user upload)                  | Apache-2.0 (`LICENSE`, application source code) |

No on-disk generated mesh binary is committed at this time. If an on-disk generated replacement is committed later, this table must be updated with its actual SHA-256 checksum and reproducible generation command.

## Historical Unverified Binaries (Retired)

The two legacy binary files below were previously committed under `public/models/` without verified upstream provenance or redistribution terms. Under the #3597 synthetic fallback, #3598 retires both files from the served tree and routes all affected dataset selections to the procedural generator above.

| File                              | Provenance   | Status                       | Inspected SHA-256                                                  |
| --------------------------------- | ------------ | ---------------------------- | ------------------------------------------------------------------ |
| `public/models/brain-surface.glb` | `unverified` | Historical / retired (#3598) | `075ded5b17a62da68b98e47237dd8fddfb5b0b004802570f2c98fe280a41c00e` |
| `public/models/brain.obj`         | `unverified` | Historical / retired (#3598) | `b8050f596fa7d5124f39051165431cbdacdf50fba0171312bfa848f1e224f60b` |

These SHA-256 checksums identify the exact binaries that were inspected; they do not establish upstream authorship, dataset permission, or redistribution rights. Historical files are not kept served merely to reproduce these hashes.
