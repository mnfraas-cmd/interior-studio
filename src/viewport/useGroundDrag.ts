import { useRef } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { Vec2 } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';

const DRAG_THRESHOLD_PX = 4;

interface Options {
  /** Mag dit object nu worden versleept? Selecteren gebeurt altijd. */
  enabled: boolean;
  floorElevation: number;
  onSelect: () => void;
  /** start = punt waar de muis begon, current = huidige muispositie (beide op het vloervlak). */
  onMove: (start: Vec2, current: Vec2) => void;
  label: string;
}

/**
 * Selecteren en slepen op het vloervlak. Werkt in 2D en 3D: de muis wordt
 * geprojecteerd op de vloer van de actieve verdieping. Eén sleepbeweging is
 * één undo-stap. Alleen actief met het selectiegereedschap.
 */
export function useGroundDrag({ enabled, floorElevation, onSelect, onMove, label }: Options) {
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const state = useRef<{ pointerId: number; start: Vec2; client: { x: number; y: number }; moved: boolean } | null>(null);
  const plane = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const hit = useRef(new THREE.Vector3());
  plane.current.constant = -floorElevation;

  const project = (event: ThreeEvent<PointerEvent>): Vec2 | null =>
    event.ray.intersectPlane(plane.current, hit.current) ? { x: hit.current.x, z: hit.current.z } : null;

  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0 || useUiStore.getState().tool !== 'select') return;
    event.stopPropagation();
    onSelect();
    if (!enabled) return;
    const start = project(event);
    if (!start) return;
    (event.target as Element).setPointerCapture(event.pointerId);
    state.current = { pointerId: event.pointerId, start, client: { x: event.clientX, y: event.clientY }, moved: false };
    if (controls) controls.enabled = false;
  };

  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    const s = state.current;
    if (!s || s.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (!s.moved) {
      if (Math.hypot(event.clientX - s.client.x, event.clientY - s.client.y) < DRAG_THRESHOLD_PX) return;
      s.moved = true;
      useProjectStore.getState().beginTransient();
      useUiStore.getState().setDragging(true);
    }
    const current = project(event);
    if (current) onMove(s.start, current);
  };

  const finish = (event: ThreeEvent<PointerEvent>) => {
    const s = state.current;
    if (!s || s.pointerId !== event.pointerId) return;
    event.stopPropagation();
    (event.target as Element).releasePointerCapture?.(event.pointerId);
    state.current = null;
    if (controls) controls.enabled = true;
    if (s.moved) {
      useProjectStore.getState().endTransient(label);
      useUiStore.getState().setDragging(false);
    }
  };

  return { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish };
}
