/* eslint-disable react-hooks/refs --
 * Drag reordering intentionally keeps Animated values, row measurements and
 * PanResponder handlers in refs: they are imperative gesture state that must
 * not trigger re-renders, and the React Compiler lint rules do not model them.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';

import { hapticsMedium } from '../lib/haptics';
import { computePlanDragGeometry, type PlanDragGeometry } from '../lib/plan-order';
import { colors, radius, shadows } from '../theme';

/**
 * Vertical drag-and-drop list used by the workout builder's draft exercise
 * list. Each row exposes a dedicated drag handle that owns the gesture from
 * touch-down: press and hold the handle for 300ms, then drag up/down. Releasing
 * commits the new order immediately.
 *
 * Owning the whole gesture on the handle avoids the Android Pressable ↔
 * PanResponder handoff that made press-and-hold drags flaky (sometimes not
 * starting, or leaving a row translated/stuck after an interrupted drag).
 */

const HOLD_MS = 300;
const MOVE_CANCEL_SLOP = 10;
const ROW_GAP = 8;
const SHIFT_SPRING = { speed: 20, bounciness: 0 } as const;

interface DragSession {
  id: string;
  targetOrder: string[];
  snap: number;
  hoverIndex: number;
}

export interface DraftDragHandleProps {
  dragEnabled: boolean;
  dragging: boolean;
  /** Spread onto the dedicated drag-handle view. */
  panHandlers: GestureResponderHandlers;
  /** Accessibility / keyboard move by one slot. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function DraggableDraftList<T extends { exerciseId: string }>({
  items,
  onReorder,
  renderItem,
  onDragStateChange,
}: {
  items: T[];
  /** Called on drop / accessibility move with the full desired exercise id order */
  onReorder: (orderedIds: string[]) => void;
  renderItem: (item: T, index: number, drag: DraftDragHandleProps) => ReactNode;
  onDragStateChange?: (dragging: boolean) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const itemsRef = useRef(items);
  const onReorderRef = useRef(onReorder);
  const onDragStateChangeRef = useRef(onDragStateChange);
  const rowHeightsRef = useRef(new Map<string, number>());
  const translatesRef = useRef(new Map<string, Animated.Value>());
  const shiftsRef = useRef(new Map<string, number>());
  const dragRef = useRef<DragSession | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    onReorderRef.current = onReorder;
  }, [onReorder]);
  useEffect(() => {
    onDragStateChangeRef.current = onDragStateChange;
  }, [onDragStateChange]);

  const getTranslate = useCallback((id: string): Animated.Value => {
    let value = translatesRef.current.get(id);
    if (!value) {
      value = new Animated.Value(0);
      translatesRef.current.set(id, value);
    }
    return value;
  }, []);

  const setDragging = useCallback((id: string | null) => {
    setDraggingId(id);
    onDragStateChangeRef.current?.(id != null);
  }, []);

  const measureRow = useCallback((id: string, e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0) rowHeightsRef.current.set(id, h);
  }, []);

  const animateTranslate = useCallback(
    (id: string, toValue: number) => {
      const value = getTranslate(id);
      value.stopAnimation();
      Animated.spring(value, {
        toValue,
        ...SHIFT_SPRING,
        useNativeDriver: true,
      }).start();
    },
    [getTranslate],
  );

  const resetRows = useCallback(() => {
    for (const value of translatesRef.current.values()) {
      value.stopAnimation();
      value.setValue(0);
    }
    shiftsRef.current.clear();
    dragRef.current = null;
  }, []);

  useEffect(
    () => () => {
      resetRows();
    },
    [resetRows],
  );

  const applyDragOffset = useCallback(
    (session: DragSession, dy: number) => {
      getTranslate(session.id).setValue(dy);
      const geometry: PlanDragGeometry | null = computePlanDragGeometry(
        itemsRef.current.map((it) => it.exerciseId),
        rowHeightsRef.current,
        session.id,
        dy,
        ROW_GAP,
      );
      if (!geometry) return;
      session.targetOrder = geometry.targetOrder;
      session.snap = geometry.snap;
      session.hoverIndex = geometry.hoverIndex;

      for (const [rowId, shift] of geometry.shifts) {
        if (shiftsRef.current.get(rowId) === shift) continue;
        shiftsRef.current.set(rowId, shift);
        animateTranslate(rowId, shift);
      }
    },
    [animateTranslate, getTranslate],
  );

  /** Hold timer elapsed on a row handle: lift the row and start a drag session. */
  const handleDragStart = useCallback(
    (id: string): boolean => {
      if (dragRef.current) {
        // Recover from any stale session instead of permanently blocking drags.
        resetRows();
        setDragging(null);
      }
      const currentItems = itemsRef.current;
      if (currentItems.length < 2) return false;
      if (!currentItems.some((it) => it.exerciseId === id)) return false;
      // Seed any not-yet-measured rows with a sensible fallback so the very
      // first hold never silently fails.
      for (const it of currentItems) {
        if (!rowHeightsRef.current.has(it.exerciseId)) {
          rowHeightsRef.current.set(it.exerciseId, 68);
        }
      }
      dragRef.current = {
        id,
        targetOrder: currentItems.map((it) => it.exerciseId),
        snap: 0,
        hoverIndex: currentItems.findIndex((it) => it.exerciseId === id),
      };
      shiftsRef.current.clear();
      getTranslate(id).stopAnimation();
      getTranslate(id).setValue(0);
      hapticsMedium();
      setDragging(id);
      return true;
    },
    [getTranslate, resetRows, setDragging],
  );

  const handleDragMove = useCallback(
    (id: string, dy: number) => {
      const session = dragRef.current;
      if (!session || session.id !== id) return;
      applyDragOffset(session, dy);
    },
    [applyDragOffset],
  );

  /** Release: commit the projected order immediately and reset every row. */
  const handleDragEnd = useCallback(
    (id: string) => {
      const session = dragRef.current;
      if (!session || session.id !== id) {
        resetRows();
        setDragging(null);
        return;
      }
      const order = session.targetOrder;
      const currentIds = itemsRef.current.map((it) => it.exerciseId);
      const changed =
        order.length !== currentIds.length || order.some((cid, i) => cid !== currentIds[i]);
      resetRows();
      setDragging(null);
      if (changed) onReorderRef.current(order);
    },
    [resetRows, setDragging],
  );

  const handleDragCancel = useCallback(
    (id: string) => {
      const session = dragRef.current;
      if (session && session.id !== id) return;
      resetRows();
      setDragging(null);
    },
    [resetRows, setDragging],
  );

  const handleMoveBy = useCallback((id: string, offset: number) => {
    if (dragRef.current) return;
    const ids = itemsRef.current.map((it) => it.exerciseId);
    const index = ids.indexOf(id);
    if (index < 0) return;
    const target = index + offset;
    if (target < 0 || target >= ids.length) return;
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    onReorderRef.current(ids);
  }, []);

  return (
    <View style={styles.list}>
      {items.map((item, index) => (
        <DraggableDraftRow
          key={item.exerciseId}
          index={index}
          item={item}
          dragEnabled={items.length > 1}
          dragging={draggingId === item.exerciseId}
          translateY={getTranslate(item.exerciseId)}
          renderItem={renderItem}
          onRowLayout={measureRow}
          onMoveUp={
            index > 0 && !draggingId ? () => handleMoveBy(item.exerciseId, -1) : undefined
          }
          onMoveDown={
            index < items.length - 1 && !draggingId
              ? () => handleMoveBy(item.exerciseId, 1)
              : undefined
          }
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        />
      ))}
    </View>
  );
}

function DraggableDraftRow<T extends { exerciseId: string }>({
  index,
  item,
  dragEnabled,
  dragging,
  translateY,
  renderItem,
  onRowLayout,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
}: {
  index: number;
  item: T;
  dragEnabled: boolean;
  dragging: boolean;
  translateY: Animated.Value;
  renderItem: (item: T, index: number, drag: DraftDragHandleProps) => ReactNode;
  onRowLayout: (id: string, e: LayoutChangeEvent) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDragStart: (id: string) => boolean;
  onDragMove: (id: string, dy: number) => void;
  onDragEnd: (id: string) => void;
  onDragCancel: (id: string) => void;
}) {
  const id = item.exerciseId;
  const activeRef = useRef(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enabledRef = useRef(dragEnabled);
  const callbacksRef = useRef({ onDragStart, onDragMove, onDragEnd, onDragCancel });

  useEffect(() => {
    enabledRef.current = dragEnabled;
  }, [dragEnabled]);
  useEffect(() => {
    callbacksRef.current = { onDragStart, onDragMove, onDragEnd, onDragCancel };
  }, [onDragStart, onDragMove, onDragEnd, onDragCancel]);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      clearHoldTimer();
      if (activeRef.current) {
        activeRef.current = false;
        callbacksRef.current.onDragCancel(id);
      }
    },
    [clearHoldTimer, id],
  );

  const responder = useRef(
    PanResponder.create({
      // The drag handle owns the touch from the moment it is pressed, so the
      // ScrollView never steals the gesture and no Pressable handoff is needed.
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: () => false,
      onPanResponderGrant: () => {
        clearHoldTimer();
        activeRef.current = false;
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          if (!enabledRef.current) return;
          activeRef.current = callbacksRef.current.onDragStart(id);
        }, HOLD_MS);
      },
      onPanResponderMove: (_e, g) => {
        if (!activeRef.current) {
          // Moving noticeably before the hold completes aborts the pending drag.
          if (Math.abs(g.dy) > MOVE_CANCEL_SLOP) clearHoldTimer();
          return;
        }
        callbacksRef.current.onDragMove(id, g.dy);
      },
      onPanResponderRelease: () => {
        clearHoldTimer();
        if (!activeRef.current) return;
        activeRef.current = false;
        callbacksRef.current.onDragEnd(id);
      },
      onPanResponderTerminate: () => {
        clearHoldTimer();
        if (!activeRef.current) return;
        activeRef.current = false;
        callbacksRef.current.onDragCancel(id);
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;

  return (
    <Animated.View
      onLayout={(e) => onRowLayout(id, e)}
      renderToHardwareTextureAndroid={dragging}
      style={[
        styles.row,
        dragging && styles.rowDragging,
        {
          zIndex: dragging ? 20 : 0,
          transform: [{ translateY }, ...(dragging ? [{ scale: 1.02 }] : [])],
        },
      ]}>
      {renderItem(
        item,
        index,
        {
          dragEnabled,
          dragging,
          panHandlers: responder.panHandlers,
          onMoveUp,
          onMoveDown,
        },
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: ROW_GAP,
  },
  row: {
    position: 'relative',
  },
  rowDragging: {
    zIndex: 20,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    userSelect: 'none' as const,
    ...shadows.float,
  },
});
