"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { clamp } from "@/lib/game-utils";
import { KeyboardRegion } from "@/components/ui/KeyboardRegion";
import { ToggleButton, ToggleGroup } from "@/components/ui/ToggleGroup";
import type * as THREE from "three";
import {
  AnatomicalParcel,
  HemisphereFilter,
  RawGeometryBuffer,
  SurfaceMode,
  VoxelCoord,
} from "@/lib/neuro/types";
import {
  createCorticalSurfaceMeshBuffersAsync,
  extractVolumeIsosurfaceBuffersAsync,
  getAnatomicalParcelAtCoordinate,
  voxelToWorld3D,
  world3DToVoxel,
} from "@/lib/neuro/mesh-generator";
import type { SyntheticVolume } from "@/lib/neuro/volume-generator";
import {
  hasCachedExternalBrainBuffers,
  loadExternalBrainBuffers,
} from "@/lib/neuro/asset-loader";
import {
  createMeshGroupFromBuffers,
  loadGraphicsEngine,
} from "@/lib/neuro/engine-loader";
import { useWebGLContextLoss } from "@/hooks/useWebGLContextLoss";
import { useAnimationFrame } from "@/hooks/useAnimationFrame";
import { usePrefersReducedMotion } from "@/hooks/useMediaQuery";
import { ProgressHUD } from "./ProgressHUD";
import {
  Icon3dCubeSphere,
  IconAlertTriangle,
  IconCheck,
  IconLayersSubtract,
  IconRefresh,
} from "@tabler/icons-react";
import { TooltipButton } from "@/components/ui/Tooltip";
import { DirectionalControlPad } from "@/components/ui/DirectionalControlPad";
import { useDirectionalKeyboard } from "@/hooks/useDirectionalKeyboard";

const DEFAULT_ORBIT_ROTATION = { x: 0.2, y: -0.4 };
const ORBIT_STEP_RAD = Math.PI / 12;

interface Brain3DViewerProps {
  surfaceMode: SurfaceMode;
  crosshair: VoxelCoord;
  modelUrl?: string;
  wireframe?: boolean;
  uploadedVolume?: SyntheticVolume | null;
  volumeRevision?: number;
  isosurfaceThreshold?: number;
  onIsosurfaceThresholdChange?: (threshold: number) => void;
  onSurfaceChange?: (mode: SurfaceMode) => void;
  onCrosshairChange?: (coord: VoxelCoord) => void;
}

function cloneGeometryBuffers(
  buffers: RawGeometryBuffer[]
): RawGeometryBuffer[] {
  return buffers.map((buf) => ({
    ...buf,
    positions: buf.positions.slice(),
    normals: buf.normals ? buf.normals.slice() : undefined,
    colors: buf.colors ? buf.colors.slice() : undefined,
    indices: buf.indices.slice(),
  }));
}

export const Brain3DViewer: React.FC<Brain3DViewerProps> = ({
  surfaceMode,
  crosshair,
  modelUrl,
  wireframe = false,
  uploadedVolume = null,
  volumeRevision = 0,
  isosurfaceThreshold = 65,
  onIsosurfaceThresholdChange,
  onSurfaceChange,
  onCrosshairChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const meshGroupRef = useRef<THREE.Group | null>(null);
  const crosshairMarkerRef = useRef<THREE.Mesh | null>(null);
  const meshRequestIdRef = useRef(0);
  const threeRef = useRef<typeof THREE | null>(null);
  const uploadedVolumeRef = useRef<SyntheticVolume | null>(uploadedVolume);
  const cachedVolumeMeshRef = useRef<{
    key: string;
    buffers: RawGeometryBuffer[];
  } | null>(null);
  const [isScrubbingThreshold, setIsScrubbingThreshold] = useState(false);

  useEffect(() => {
    uploadedVolumeRef.current = uploadedVolume;
  }, [uploadedVolume]);

  const [contextKey, setContextKey] = useState(0);
  const [webglError, setWebglError] = useState(false);
  const isContextLostRef = useRef(false);

  const {
    status: contextStatus,
    triggerSimulation,
    bindCanvas,
  } = useWebGLContextLoss({
    label: "NeuroRecon 3D",
    onContextLost: () => {
      isContextLostRef.current = true;
    },
    onContextRestored: () => {
      isContextLostRef.current = false;
      setContextKey((k) => k + 1);
    },
  });

  const [isNearViewport, setIsNearViewport] = useState<boolean>(() => {
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined"
    ) {
      return true;
    }
    return false;
  });

  // IntersectionObserver Guard to pause rendering loops when scrolled offscreen and defer external model fetches
  const isIntersectingRef = useRef<boolean>(
    typeof window === "undefined" || typeof IntersectionObserver === "undefined"
  );
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          isIntersectingRef.current = entry.isIntersecting;
          if (entry.isIntersecting) {
            setIsNearViewport(true);
          }
        });
      },
      { rootMargin: "200px" }
    );

    observer.observe(container);

    return () => {
      observer.disconnect();
    };
  }, []);

  const prefersReducedMotion = usePrefersReducedMotion();
  const [isRotating, setIsRotating] = useState(() => !prefersReducedMotion);
  const isRotatingRef = useRef(isRotating);
  useEffect(() => {
    isRotatingRef.current = isRotating;
  }, [isRotating]);
  useEffect(() => {
    if (prefersReducedMotion) {
      isRotatingRef.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsRotating(false);
    }
  }, [prefersReducedMotion]);

  const [hemiFilter, setHemiFilter] = useState<HemisphereFilter>("both");
  const [wireframeActive, setWireframeActive] = useState<boolean>(wireframe);
  const [hoveredParcel, setHoveredParcel] = useState<AnatomicalParcel | null>(
    null
  );
  const [hoveredPos, setHoveredPos] = useState<{
    x: number;
    y: number;
    z: number;
  } | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(
    null
  );

  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const prevMouseRef = useRef({ x: 0, y: 0 });
  const rotationRef = useRef({ ...DEFAULT_ORBIT_ROTATION });

  const orbitBy = useCallback((dx: number, dy: number) => {
    setIsRotating(false);
    rotationRef.current.y += dx;
    rotationRef.current.x += dy;
  }, []);

  const resetOrbit = useCallback(() => {
    rotationRef.current = { ...DEFAULT_ORBIT_ROTATION };
  }, []);

  const { onKeyDown: handleOrbitKeyDown, announcePolite } =
    useDirectionalKeyboard({
      step: ORBIT_STEP_RAD,
      shiftMultiplier: 3,
      onStep: (dx, dy) => {
        orbitBy(dx, dy);
        const dir = dx > 0 ? "right" : dx < 0 ? "left" : dy > 0 ? "down" : "up";
        return `Rotated 3D brain view ${dir}`;
      },
      onReset: () => {
        resetOrbit();
        return "Reset 3D brain view";
      },
    });

  // Frame Throttling Refs for 3D Mesh Hover Raycasting
  const hoverRafIdRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<{ clientX: number; clientY: number } | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (hoverRafIdRef.current !== null) {
        cancelAnimationFrame(hoverRafIdRef.current);
        hoverRafIdRef.current = null;
      }
    };
  }, []);

  // The renderer, scene and camera the render loop draws, set once the scene
  // effect below has built them and cleared by that effect's cleanup, so a
  // frame can never draw with a disposed renderer.
  const renderTargetRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
  } | null>(null);
  // The contextKey whose renderer the loop is drawing. The loop runs only
  // while it matches the current contextKey: a context restore stops the old
  // loop in the same commit that disposes its renderer, and a fresh loop
  // starts once the rebuilt renderer exists. A renderer that fails to build
  // never starts one.
  const [loopContextKey, setLoopContextKey] = useState<number | null>(null);

  // One frame of the render loop. Rotation advances per frame, not per unit
  // of time, so the frame delta is deliberately unused. Frames are skipped,
  // not cancelled, while the context is lost or the viewer is offscreen.
  const renderFrame = useCallback(() => {
    const target = renderTargetRef.current;
    if (!target || isContextLostRef.current || !isIntersectingRef.current) {
      return;
    }

    if (meshGroupRef.current) {
      if (isRotatingRef.current && !isDraggingRef.current) {
        rotationRef.current.y += 0.004;
      }
      meshGroupRef.current.rotation.x = rotationRef.current.x;
      meshGroupRef.current.rotation.y = rotationRef.current.y;
    }

    target.renderer.render(target.scene, target.camera);
  }, []);

  useAnimationFrame(renderFrame, {
    isActive: loopContextKey === contextKey,
    restartKey: contextKey,
    // The loop never used the delta, so nothing was ever clamped.
    maxDeltaMs: Infinity,
  });

  // Initialize Three.js Scene, Camera, and Renderer Asynchronously on Demand
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let isCancelled = false;
    let handleResize: (() => void) | null = null;

    loadGraphicsEngine().then((THREE) => {
      if (isCancelled || !containerRef.current) return;
      threeRef.current = THREE;

      const width = container.clientWidth || 400;
      const height = container.clientHeight || 400;

      // Scene
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x09090b); // Zinc-950
      sceneRef.current = scene;

      // Camera
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
      camera.position.set(0, 0, 4.8);
      cameraRef.current = camera;

      // Lights
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.75);
      scene.add(ambientLight);

      const dirLight1 = new THREE.DirectionalLight(0x38bdf8, 1.25); // Sky blue key light
      dirLight1.position.set(5, 8, 6);
      scene.add(dirLight1);

      const dirLight2 = new THREE.DirectionalLight(0x818cf8, 0.85); // Indigo fill light
      dirLight2.position.set(-5, -4, -4);
      scene.add(dirLight2);

      const rimLight = new THREE.DirectionalLight(0x06b6d4, 0.5); // Cyan rim light
      rimLight.position.set(0, 6, -5);
      scene.add(rimLight);

      // 3D Crosshair Indicator
      const crossGeo = new THREE.SphereGeometry(0.06, 16, 16);
      const crossMat = new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        wireframe: true,
      });
      const crosshairMarker = new THREE.Mesh(crossGeo, crossMat);
      scene.add(crosshairMarker);
      crosshairMarkerRef.current = crosshairMarker;

      // WebGL Renderer
      let renderer: THREE.WebGLRenderer | null = null;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.replaceChildren();
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;
        bindCanvas(renderer.domElement);
        setWebglError(false);
      } catch {
        setWebglError(true);
        return;
      }

      renderTargetRef.current = { renderer, scene, camera };
      // Draw the first frame now, as the loop did before it moved onto
      // useAnimationFrame, then hand later frames to the hook.
      renderFrame();
      setLoopContextKey(contextKey);

      handleResize = () => {
        if (!container || !renderer || !camera) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };

      window.addEventListener("resize", handleResize);
    });

    return () => {
      isCancelled = true;
      renderTargetRef.current = null;
      if (handleResize) window.removeEventListener("resize", handleResize);
      bindCanvas(null);
      if (rendererRef.current) {
        rendererRef.current.dispose();
      }
      if (
        container &&
        rendererRef.current &&
        rendererRef.current.domElement.parentNode === container
      ) {
        container.removeChild(rendererRef.current.domElement);
      }
    };
  }, [contextKey, bindCanvas, renderFrame]);

  // Update Cortical Mesh on surfaceMode, modelUrl, wireframeActive, hemiFilter, contextKey, or isNearViewport change
  useEffect(() => {
    let isMounted = true;
    const reqId = ++meshRequestIdRef.current;

    const disposeGroup = (group: THREE.Group, scene: THREE.Scene) => {
      scene.remove(group);
      group.traverse((obj) => {
        // Mesh/Line/Points all carry disposable geometry+material, but plain
        // Object3D/Group nodes don't — duck-type via a partial Mesh shape.
        const renderable = obj as THREE.Object3D & Partial<THREE.Mesh>;
        if (renderable.geometry) {
          renderable.geometry.dispose();
        }
        if (renderable.material) {
          if (Array.isArray(renderable.material)) {
            renderable.material.forEach((m) => m.dispose());
          } else {
            renderable.material.dispose();
          }
        }
      });
    };

    loadGraphicsEngine().then((THREE) => {
      if (!isMounted || reqId !== meshRequestIdRef.current || !sceneRef.current)
        return;
      const scene = sceneRef.current;

      if (meshGroupRef.current) {
        disposeGroup(meshGroupRef.current, scene);
        meshGroupRef.current = null;
      }

      if (uploadedVolume) {
        const cacheKey = `${uploadedVolume.fileName ?? uploadedVolume.scenarioId}:${uploadedVolume.dimensions.width}x${uploadedVolume.dimensions.height}x${uploadedVolume.dimensions.depth}:${volumeRevision}:${surfaceMode}:${hemiFilter}:${isosurfaceThreshold}:${isScrubbingThreshold ? "preview" : "full"}`;
        if (
          cachedVolumeMeshRef.current &&
          cachedVolumeMeshRef.current.key === cacheKey
        ) {
          const restoredGroup = createMeshGroupFromBuffers(
            cachedVolumeMeshRef.current.buffers,
            THREE,
            {
              wireframe: wireframeActive,
              mode: surfaceMode,
            }
          );
          scene.add(restoredGroup);
          meshGroupRef.current = restoredGroup;
          return;
        }

        extractVolumeIsosurfaceBuffersAsync({
          volumeData: uploadedVolume.rawT1,
          maskData: uploadedVolume.brainmask,
          dimensions: uploadedVolume.dimensions,
          spacing: uploadedVolume.spacing,
          isovalue: isosurfaceThreshold,
          mode: surfaceMode,
          hemiFilter,
          preview: isScrubbingThreshold,
        }).then((mcBuffers) => {
          if (
            !isMounted ||
            reqId !== meshRequestIdRef.current ||
            !sceneRef.current
          )
            return;
          cachedVolumeMeshRef.current = {
            key: cacheKey,
            buffers: cloneGeometryBuffers(mcBuffers),
          };
          if (meshGroupRef.current) {
            disposeGroup(meshGroupRef.current, sceneRef.current);
          }
          const mcGroup = createMeshGroupFromBuffers(mcBuffers, THREE, {
            wireframe: wireframeActive,
            mode: surfaceMode,
          });
          sceneRef.current.add(mcGroup);
          meshGroupRef.current = mcGroup;
        });
      } else if (
        isNearViewport &&
        modelUrl &&
        surfaceMode === "pial" &&
        hemiFilter === "both"
      ) {
        let externalResolved = false;
        const isBufferCached = hasCachedExternalBrainBuffers(
          modelUrl,
          surfaceMode,
          hemiFilter
        );

        if (!isBufferCached) {
          // Offload procedural surface generation to background Web Worker thread
          // only while the external brain asset is not yet cached in memory.
          createCorticalSurfaceMeshBuffersAsync(
            surfaceMode,
            wireframeActive,
            hemiFilter
          ).then((proceduralBuffers) => {
            if (
              externalResolved ||
              !isMounted ||
              reqId !== meshRequestIdRef.current ||
              !sceneRef.current
            )
              return;
            if (meshGroupRef.current) {
              disposeGroup(meshGroupRef.current, sceneRef.current);
            }
            const fallbackGroup = createMeshGroupFromBuffers(
              proceduralBuffers,
              THREE,
              {
                wireframe: wireframeActive,
                mode: surfaceMode,
              }
            );
            sceneRef.current.add(fallbackGroup);
            meshGroupRef.current = fallbackGroup;
          });
        }

        loadExternalBrainBuffers(modelUrl, surfaceMode, hemiFilter).then(
          (externalBuffers) => {
            externalResolved = true;
            if (
              !isMounted ||
              reqId !== meshRequestIdRef.current ||
              !sceneRef.current
            )
              return;
            if (meshGroupRef.current) {
              disposeGroup(meshGroupRef.current, sceneRef.current);
            }
            const externalGroup = createMeshGroupFromBuffers(
              externalBuffers,
              THREE,
              {
                wireframe: wireframeActive,
                mode: surfaceMode,
              }
            );
            sceneRef.current.add(externalGroup);
            meshGroupRef.current = externalGroup;
          }
        );
      } else {
        createCorticalSurfaceMeshBuffersAsync(
          surfaceMode,
          wireframeActive,
          hemiFilter
        ).then((rawBuffers) => {
          if (
            !isMounted ||
            reqId !== meshRequestIdRef.current ||
            !sceneRef.current
          )
            return;
          if (meshGroupRef.current) {
            disposeGroup(meshGroupRef.current, sceneRef.current);
          }
          const newGroup = createMeshGroupFromBuffers(rawBuffers, THREE, {
            wireframe: wireframeActive,
            mode: surfaceMode,
          });
          sceneRef.current.add(newGroup);
          meshGroupRef.current = newGroup;
        });
      }
    });

    return () => {
      isMounted = false;
    };
  }, [
    surfaceMode,
    modelUrl,
    wireframeActive,
    hemiFilter,
    contextKey,
    isNearViewport,
    uploadedVolume,
    volumeRevision,
    isosurfaceThreshold,
    isScrubbingThreshold,
  ]);

  // Update Crosshair Marker Position in 3D Space
  useEffect(() => {
    if (!crosshairMarkerRef.current) return;
    if (uploadedVolume) {
      const worldPos = voxelToWorld3D(
        crosshair,
        uploadedVolume.dimensions,
        uploadedVolume.spacing
      );
      crosshairMarkerRef.current.position.set(
        worldPos.x,
        worldPos.y,
        worldPos.z
      );
      return;
    }
    // Map voxel coords (0..96) to 3D space (-1.5..1.5)
    const normX = ((crosshair.x - 48) / 48) * 1.35;
    const normY = ((crosshair.y - 48) / 48) * 1.85;
    const normZ = ((crosshair.z - 48) / 48) * 1.45;
    crosshairMarkerRef.current.position.set(normX, normY, normZ);
  }, [crosshair, uploadedVolume]);

  // Raycaster for 3D clicks and hover parcel detection
  const performRaycast = (clientX: number, clientY: number) => {
    const container = containerRef.current;
    const camera = cameraRef.current;
    const meshGroup = meshGroupRef.current;
    const THREE =
      threeRef.current ||
      (typeof window !== "undefined"
        ? (window as unknown as { THREE?: typeof import("three") }).THREE
        : null);
    if (!container || !camera || !meshGroup || !THREE) return null;

    const rect = container.getBoundingClientRect();
    const mouseX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const mouseY = -((clientY - rect.top) / rect.height) * 2 + 1;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(mouseX, mouseY), camera);

    const intersects = raycaster.intersectObjects(meshGroup.children, true);
    if (intersects.length === 0) return null;

    const hit = intersects[0];
    // Convert world hit point to meshGroup local coordinate space
    const localPoint = hit.point.clone();
    meshGroup.worldToLocal(localPoint);

    return {
      hit,
      localPoint,
      clientPos: { x: clientX - rect.left, y: clientY - rect.top },
    };
  };

  const processHover = React.useCallback((clientX: number, clientY: number) => {
    const result = performRaycast(clientX, clientY);
    if (result) {
      const isLeft = result.localPoint.x < 0;
      const parcel = getAnatomicalParcelAtCoordinate(result.localPoint, isLeft);
      setHoveredParcel(parcel);
      const activeUploaded = uploadedVolumeRef.current;
      if (activeUploaded) {
        setHoveredPos(
          world3DToVoxel(
            result.localPoint,
            activeUploaded.dimensions,
            activeUploaded.spacing
          )
        );
      } else {
        setHoveredPos({
          x: Math.round(48 + (result.localPoint.x / 1.35) * 48),
          y: Math.round(48 + (result.localPoint.y / 1.85) * 48),
          z: Math.round(48 + (result.localPoint.z / 1.45) * 48),
        });
      }
      setTooltipPos(result.clientPos);
    } else {
      setHoveredParcel(null);
      setTooltipPos(null);
    }
  }, []);

  // Mouse & Touch Orbit Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    isDraggingRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    prevMouseRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDraggingRef.current) {
      if (hoverRafIdRef.current !== null) {
        cancelAnimationFrame(hoverRafIdRef.current);
        hoverRafIdRef.current = null;
      }
      pendingHoverRef.current = null;
      const deltaX = e.clientX - prevMouseRef.current.x;
      const deltaY = e.clientY - prevMouseRef.current.y;
      rotationRef.current.y += deltaX * 0.008;
      rotationRef.current.x += deltaY * 0.008;
      prevMouseRef.current = { x: e.clientX, y: e.clientY };
      setHoveredParcel(null);
      setTooltipPos(null);
      return;
    }

    // Hover parcel detection throttled to frame refresh boundary
    pendingHoverRef.current = { clientX: e.clientX, clientY: e.clientY };

    if (hoverRafIdRef.current === null) {
      hoverRafIdRef.current = requestAnimationFrame(() => {
        hoverRafIdRef.current = null;
        if (pendingHoverRef.current) {
          const { clientX, clientY } = pendingHoverRef.current;
          pendingHoverRef.current = null;
          processHover(clientX, clientY);
        }
      });
    }
  };

  const handleMouseLeave = (e: React.MouseEvent) => {
    if (hoverRafIdRef.current !== null) {
      cancelAnimationFrame(hoverRafIdRef.current);
      hoverRafIdRef.current = null;
    }
    pendingHoverRef.current = null;
    handleMouseUp(e);
    setHoveredParcel(null);
    setTooltipPos(null);
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    const dragDist = Math.hypot(
      e.clientX - dragStartRef.current.x,
      e.clientY - dragStartRef.current.y
    );
    isDraggingRef.current = false;

    // If mouse was clicked without significant dragging, trigger 3D raycast voxel navigation
    if (dragDist < 6 && onCrosshairChange) {
      const result = performRaycast(e.clientX, e.clientY);
      if (result) {
        const activeUploaded = uploadedVolumeRef.current;
        if (activeUploaded) {
          onCrosshairChange(
            world3DToVoxel(
              result.localPoint,
              activeUploaded.dimensions,
              activeUploaded.spacing
            )
          );
        } else {
          const vx = Math.round(48 + (result.localPoint.x / 1.35) * 48);
          const vy = Math.round(48 + (result.localPoint.y / 1.85) * 48);
          const vz = Math.round(48 + (result.localPoint.z / 1.45) * 48);
          onCrosshairChange({
            x: clamp(vx, 0, 95),
            y: clamp(vy, 0, 95),
            z: clamp(vz, 0, 95),
          });
        }
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0] || e.changedTouches[0];
    isDraggingRef.current = true;
    dragStartRef.current = { x: touch.clientX, y: touch.clientY };
    prevMouseRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDraggingRef.current) return;
    const touch = e.touches[0] || e.changedTouches[0];
    const deltaX = touch.clientX - prevMouseRef.current.x;
    const deltaY = touch.clientY - prevMouseRef.current.y;
    rotationRef.current.y += deltaX * 0.008;
    rotationRef.current.x += deltaY * 0.008;
    prevMouseRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const touch = e.changedTouches[0];
    if (touch && onCrosshairChange) {
      const dragDist = Math.hypot(
        touch.clientX - dragStartRef.current.x,
        touch.clientY - dragStartRef.current.y
      );
      if (dragDist < 8) {
        const result = performRaycast(touch.clientX, touch.clientY);
        if (result) {
          const activeUploaded = uploadedVolumeRef.current;
          if (activeUploaded) {
            onCrosshairChange(
              world3DToVoxel(
                result.localPoint,
                activeUploaded.dimensions,
                activeUploaded.spacing
              )
            );
          } else {
            const vx = Math.round(48 + (result.localPoint.x / 1.35) * 48);
            const vy = Math.round(48 + (result.localPoint.y / 1.85) * 48);
            const vz = Math.round(48 + (result.localPoint.z / 1.45) * 48);
            onCrosshairChange({
              x: clamp(vx, 0, 95),
              y: clamp(vy, 0, 95),
              z: clamp(vz, 0, 95),
            });
          }
        }
      }
    }
    isDraggingRef.current = false;
  };

  return (
    <div className="relative w-full h-full flex-1 min-h-[380px] bg-zinc-950 rounded-2xl border border-zinc-800/80 overflow-hidden flex flex-col select-none">
      {/* 3D Viewport Top Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 p-2 sm:p-2.5 bg-zinc-900/90 backdrop-blur-md border-b border-zinc-800/80">
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs font-mono min-w-0">
          <Icon3dCubeSphere className="w-4 h-4 text-brand-cyan shrink-0" />
          <span className="font-bold text-white uppercase tracking-wider text-[11px] sm:text-xs truncate max-w-[180px] xs:max-w-[240px] sm:max-w-xs">
            {surfaceMode === "pial"
              ? "Pial Surface (lh.pial / rh.pial)"
              : surfaceMode === "white"
                ? "White Matter (lh.white / rh.white)"
                : surfaceMode === "inflated"
                  ? "Inflated Cortex (lh.inflated)"
                  : surfaceMode === "aparc"
                    ? "Desikan-Killiany Atlas (aparc)"
                    : "Subcortical ASEG"}
          </span>
        </div>

        {/* Surface Mode Toggle Bar */}
        <ToggleGroup
          aria-label="3D surface mode"
          className="flex min-w-0 flex-wrap items-center gap-1 bg-zinc-950/90 p-0.5 rounded-lg border border-zinc-800 text-xs font-mono"
        >
          {(
            ["pial", "white", "inflated", "aparc", "aseg"] as SurfaceMode[]
          ).map((mode) => (
            <ToggleButton
              key={mode}
              pressed={surfaceMode === mode}
              onClick={() => onSurfaceChange?.(mode)}
              className={`px-2 py-0.5 pointer-coarse:min-h-11 pointer-coarse:px-3 rounded-md transition-all text-[11px] font-mono capitalize whitespace-nowrap ${
                surfaceMode === mode
                  ? "bg-brand-cyan text-zinc-950 font-bold shadow-xs"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800"
              }`}
            >
              {mode === "aparc" ? "Atlas" : mode}
            </ToggleButton>
          ))}
        </ToggleGroup>
        {/* Hemisphere and Wireframe Secondary Controls: anchored under the
            header so they follow it when it wraps on a phone (#3464). */}
        <div className="absolute top-full left-2.5 right-2.5 sm:right-auto mt-2.5 flex flex-wrap items-center gap-1.5 bg-zinc-900/85 backdrop-blur-md p-1 rounded-lg border border-zinc-800 text-[10px] font-mono text-zinc-400 shadow-sm">
          <ToggleGroup
            aria-label="Hemisphere filter"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="px-1.5 text-zinc-400 font-semibold">HEMI:</span>
            <ToggleButton
              pressed={hemiFilter === "both"}
              onClick={() => setHemiFilter("both")}
              className={`px-2 py-0.5 pointer-coarse:min-h-11 pointer-coarse:px-2.5 rounded transition ${
                hemiFilter === "both"
                  ? "bg-zinc-700 text-white font-bold"
                  : "hover:text-zinc-200"
              }`}
            >
              Both
            </ToggleButton>
            <ToggleButton
              pressed={hemiFilter === "lh"}
              onClick={() => setHemiFilter("lh")}
              className={`px-2 py-0.5 pointer-coarse:min-h-11 pointer-coarse:px-2.5 rounded transition ${
                hemiFilter === "lh"
                  ? "bg-zinc-700 text-white font-bold"
                  : "hover:text-zinc-200"
              }`}
            >
              Left (lh)
            </ToggleButton>
            <ToggleButton
              pressed={hemiFilter === "rh"}
              onClick={() => setHemiFilter("rh")}
              className={`px-2 py-0.5 pointer-coarse:min-h-11 pointer-coarse:px-2.5 rounded transition ${
                hemiFilter === "rh"
                  ? "bg-zinc-700 text-white font-bold"
                  : "hover:text-zinc-200"
              }`}
            >
              Right (rh)
            </ToggleButton>
          </ToggleGroup>
          <span className="text-zinc-700 mx-0.5">|</span>
          <ToggleButton
            pressed={wireframeActive}
            onClick={() => setWireframeActive((prev) => !prev)}
            className={`flex items-center gap-1 px-2 py-0.5 pointer-coarse:min-h-11 pointer-coarse:px-2.5 rounded transition ${
              wireframeActive
                ? "bg-brand-cyan/20 text-brand-cyan font-bold"
                : "hover:text-zinc-200"
            }`}
          >
            <IconLayersSubtract className="w-3 h-3" />
            <span>Wireframe</span>
            {wireframeActive && <IconCheck className="w-2.5 h-2.5" />}
          </ToggleButton>
          <span className="text-zinc-700 mx-0.5">|</span>
          <TooltipButton
            onClick={() => triggerSimulation(800)}
            tooltip="Simulate WebGL Context Loss & Recovery (GPU Resilience Test)"
            aria-label="GPU Test: simulate WebGL context loss and recovery"
            className="flex items-center gap-1 px-2 py-0.5 pointer-coarse:min-h-11 pointer-coarse:px-2.5 rounded text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 transition"
          >
            <IconRefresh className="w-2.5 h-2.5 text-amber-400" />
            <span>GPU Test</span>
          </TooltipButton>
          {uploadedVolume && (
            <>
              <span className="text-zinc-700 mx-0.5">|</span>
              <label className="flex items-center gap-1.5 px-1 text-zinc-300">
                <span className="text-brand-cyan font-bold">ISO:</span>
                <input
                  type="range"
                  min={10}
                  max={240}
                  value={isosurfaceThreshold}
                  aria-label="Isosurface threshold"
                  onPointerDown={() => setIsScrubbingThreshold(true)}
                  onPointerUp={() => setIsScrubbingThreshold(false)}
                  onPointerCancel={() => setIsScrubbingThreshold(false)}
                  onBlur={() => setIsScrubbingThreshold(false)}
                  onChange={(e) =>
                    onIsosurfaceThresholdChange?.(parseInt(e.target.value, 10))
                  }
                  className="w-16 sm:w-20 accent-brand-cyan h-1 bg-zinc-700 pointer-coarse:h-11 pointer-coarse:bg-transparent rounded cursor-pointer"
                />
                <span className="tabular-nums text-white font-bold">
                  {isosurfaceThreshold}
                </span>
                <span
                  data-testid="marching-cubes-resolution-badge"
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                    isScrubbingThreshold
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                      : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  }`}
                >
                  {isScrubbingThreshold ? "PREVIEW" : "FULL-RES"}
                </span>
              </label>
            </>
          )}
        </div>
      </div>

      {/* WebGL Context Loss & Recovery HUD Banner */}
      {contextStatus !== "idle" && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono shadow-xl transition-all duration-300 pointer-events-none ${
            contextStatus === "lost" || contextStatus === "restoring"
              ? "bg-amber-950/90 border border-amber-500/60 text-amber-300 motion-safe:animate-pulse"
              : "bg-emerald-950/90 border border-emerald-500/60 text-emerald-300"
          }`}
        >
          {contextStatus === "lost" || contextStatus === "restoring" ? (
            <>
              <IconRefresh className="w-3.5 h-3.5 animate-spin text-amber-400" />
              <span>GPU Context Interrupted: Re-instantiating buffers...</span>
            </>
          ) : (
            <>
              <IconCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>GPU Context Restored</span>
            </>
          )}
        </div>
      )}

      {/* WebGL Fallback Card when graphics capability is unsupported */}
      {webglError && (
        <div
          role="status"
          aria-live="polite"
          data-testid="webgl-fallback-card"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 bg-zinc-950/95 text-center gap-3 border border-amber-500/30 rounded-2xl"
        >
          <div className="p-3 bg-amber-500/10 rounded-2xl border border-amber-500/20 text-amber-400">
            <IconAlertTriangle className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h4 className="text-sm font-bold font-mono text-white">
              3D WebGL Surface Renderer Unavailable
            </h4>
            <p className="text-xs text-zinc-400 max-w-sm">
              Your device or browser graphics context does not support WebGL
              hardware acceleration. 2D multi-planar orthoview slice inspection
              remains fully operational below.
            </p>
          </div>
        </div>
      )}

      {/* 3D Canvas Container */}
      <KeyboardRegion
        ref={containerRef}
        role="img"
        tabIndex={0}
        aria-label="Interactive 3D Cortical Surface Visualizer. Touch or drag to orbit brain mesh, use Arrow keys or the orbit control pad to rotate, press Home to reset view, and click surface to synchronize 2D slice crosshairs."
        onKeyDown={handleOrbitKeyDown}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ touchAction: "none" }}
        className="w-full flex-1 cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-cyan"
      />

      {/* Single-pointer & keyboard 3D orbit controls (WCAG 2.5.7) */}
      {!webglError && (
        <div className="absolute bottom-16 right-3 z-20">
          <DirectionalControlPad
            compact
            data-testid="brain-3d-orbit-pad"
            label="3D brain orbit controls"
            upLabel="Orbit brain up"
            downLabel="Orbit brain down"
            leftLabel="Orbit brain left"
            rightLabel="Orbit brain right"
            onUp={() => {
              orbitBy(0, -ORBIT_STEP_RAD);
              announcePolite("Rotated 3D brain view up");
            }}
            onDown={() => {
              orbitBy(0, ORBIT_STEP_RAD);
              announcePolite("Rotated 3D brain view down");
            }}
            onLeft={() => {
              orbitBy(-ORBIT_STEP_RAD, 0);
              announcePolite("Rotated 3D brain view left");
            }}
            onRight={() => {
              orbitBy(ORBIT_STEP_RAD, 0);
              announcePolite("Rotated 3D brain view right");
            }}
            centerAction={{
              label: "Reset 3D view",
              tooltip: "Reset 3D view (Home)",
              icon: <IconRefresh className="w-3.5 h-3.5" aria-hidden="true" />,
              onClick: () => {
                resetOrbit();
                announcePolite("Reset 3D brain view");
              },
            }}
          />
        </div>
      )}

      {/* Floating Visual Progress HUD Overlay */}
      <ProgressHUD />

      {/* Interactive Anatomical Parcel Tooltip HUD */}
      {hoveredParcel && tooltipPos && (
        <div
          style={{
            transform: `translate3d(min(${tooltipPos.x + 16}px, calc(100% - 240px)), max(16px, ${tooltipPos.y - 65}px), 0)`,
            left: 0,
            top: 0,
          }}
          className="pointer-events-none absolute z-20 bg-zinc-950/90 backdrop-blur-md border border-zinc-700 p-2.5 rounded-xl shadow-2xl text-xs font-mono max-w-[230px]"
        >
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: `rgb(${hoveredParcel.rgb.join(",")})` }}
            />
            <span className="font-bold text-white leading-tight">
              {hoveredParcel.name}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-400">
            <span className="text-brand-cyan font-semibold">
              Lobe: {hoveredParcel.lobe}
            </span>
            {hoveredPos && (
              <span>
                ({hoveredPos.x}, {hoveredPos.y}, {hoveredPos.z})
              </span>
            )}
          </div>
          <p className="mt-1 text-[10px] text-zinc-400 leading-snug line-clamp-2">
            {hoveredParcel.description}
          </p>
        </div>
      )}

      {/* Bottom Controls Bar */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex items-center justify-between text-xs font-mono text-zinc-400 bg-zinc-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-zinc-800">
        <div className="flex items-center gap-3">
          <span>
            VOXEL: ({crosshair.x}, {crosshair.y}, {crosshair.z})
          </span>
          <span className="hidden sm:inline text-zinc-600">|</span>
          <span className="hidden sm:inline text-zinc-400">
            CLICK 3D TO SYNC 2D SLICES
          </span>
        </div>
        <button
          type="button"
          aria-pressed={isRotating}
          onClick={() => setIsRotating((prev) => !prev)}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-md border transition-colors ${
            isRotating
              ? "bg-brand-cyan/10 border-brand-cyan/30 text-brand-cyan"
              : "bg-zinc-800 border-zinc-700 text-zinc-400"
          }`}
        >
          <IconRefresh
            className={`w-3 h-3 ${isRotating ? "animate-spin" : ""}`}
          />
          <span>{isRotating ? "AUTOROTATE ON" : "AUTOROTATE OFF"}</span>
        </button>
      </div>
    </div>
  );
};
