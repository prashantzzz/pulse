/* eslint-disable react-hooks/refs --
 * Drag reordering intentionally keeps Animated values, row measurements and
 * PanResponder handlers in refs: they are imperative gesture state that must
 * not trigger re-renders, and the React Compiler lint rules do not model them.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ScrollView,
} from 'react-native';

import { hapticsMedium } from '../lib/haptics';
import {
  autoScrollStep,
  computeAutoScrollZone,
  contentDragDy,
  type AutoScrollDirection,
} from '../lib/auto-scroll';
import { computePlanDragGeometry, type PlanDragGeometry } from '../lib/plan-order';
import { colors, radius, shadows } from '../theme';

/**
 * Generic vertical drag-and-drop list used by the workout builder's draft
 * exercise list. Mirrors the My Plans gesture model: press-and-hold a row to
 * lift it, drag up/down to reorder, release to commit. Normal taps on nested
 * controls continue to work because the PanResponder only claims the gesture
 * after a long-press armed a drag and the finger moves.
 */

const SETTLE_DURATION_MS = 180;
const SHIFT_SPRING = { speed: 20, bounciness: 0 } as const;
/** Must match the flex `gap` used by the list container. */
const ROW_GAP = 8;
const AUTO_SCROLL_STAGNANT_FRAMES = 4;

interface DragSession {
  id: string;
  index: number;
  active: boolean;
  targetOrder: string[];
  snap: number;
  hoverIndex: number;
  scrollOffsetAtStart: number;
  lastScreenDy: number;
  startPointerY: number;
}

interface DragMoveInfo {
  dy: number;
  moveY: number;
}

export interface DraftDragHandleProps {
  dragEnabled: boolean;
  dragging: boolean;
  /** Attach to pressable content in the row to arm press-and-hold reordering. */
  onLongPress?: () => void;
  onPressOut?: () => void;
  /** Accessibility / keyboard move by one slot. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function DraggableDraftList<T extends { exerciseId: string }>({
  items,
  onReorder,
  renderItem,
  onDragStateChange,
  scrollRef,
  scrollOffsetRef,
  scrollLimitRef,
}: {
  items: T[];
  /** Called on drop / accessibility move with the full desired exercise id order */
  onReorder: (orderedIds: string[]) => void;
  renderItem: (item: T, index: number, drag: DraftDragHandleProps) => ReactNode;
  onDragStateChange?: (dragging: boolean) => void;
  scrollRef?: { current: ScrollView | null };
  scrollOffsetRef?: { current: number };
  scrollLimitRef?: { current: number };
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // Bumped after each committed/cancelled drag so row Pressables and their
  // gesture responders remount fresh. Some Android Pressable instances stay
  // stuck in their long-press state after a PanResponder takeover, which made
  // reordering only work once per screen visit.
  const [rowGeneration, setRowGeneration] = useState(0);

  const itemsRef = useRef(items);
  const onReorderRef = useRef(onReorder);
  const onDragStateChangeRef = useRef(onDragStateChange);
  const rowHeightsRef = useRef(new Map<string, number>());
  const translatesRef = useRef(new Map<string, Animated.Value>());
  const shiftsRef = useRef(new Map<string, number>());
  const dragRef = useRef<DragSession | null>(null);

  const { height: windowHeight } = useWindowDimensions();
  const windowHeightRef = useRef(windowHeight);
  const autoScrollDirectionRef = useRef<AutoScrollDirection>(0);
  const autoScrollIntensityRef = useRef(0);
  const autoScrollFrameRef = useRef<number | null>(null);
  const lastConfirmedOffsetRef = useRef(-1);
  const stagnantFramesRef = useRef(0);
  const moveFrameRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<{ id: string; move: DragMoveInfo } | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    onReorderRef.current = onReorder;
  }, [onReorder]);
  useEffect(() => {
    onDragStateChangeRef.current = onDragStateChange;
  }, [onDragStateChange]);
  useEffect(() => {
    windowHeightRef.current = windowHeight;
  }, [windowHeight]);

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

  const stopAutoScroll = useCallback(() => {
    autoScrollDirectionRef.current = 0;
    autoScrollIntensityRef.current = 0;
    lastConfirmedOffsetRef.current = -1;
    stagnantFramesRef.current = 0;
    if (autoScrollFrameRef.current != null) {
      cancelAnimationFrame(autoScrollFrameRef.current);
      autoScrollFrameRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      stopAutoScroll();
      if (moveFrameRef.current != null) {
        cancelAnimationFrame(moveFrameRef.current);
        moveFrameRef.current = null;
      }
      pendingMoveRef.current = null;
    },
    [stopAutoScroll],
  );

  const measureRow = useCallback((id: string, e: LayoutChangeEvent) => {
    rowHeightsRef.current.set(id, e.nativeEvent.layout.height);
  }, []);

  const computeGeometry = useCallback(
    (dragId: string, dy: number): PlanDragGeometry | null =>
      computePlanDragGeometry(
        itemsRef.current.map((it) => it.exerciseId),
        rowHeightsRef.current,
        dragId,
        dy,
        ROW_GAP,
      ),
    [],
  );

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

  const applyDragOffset = useCallback(
    (session: DragSession) => {
      const offset = scrollOffsetRef?.current ?? 0;
      const contentDy = contentDragDy(session.lastScreenDy, offset, session.scrollOffsetAtStart);
      getTranslate(session.id).setValue(contentDy);

      const geometry = computeGeometry(session.id, contentDy);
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
    [animateTranslate, computeGeometry, getTranslate, scrollOffsetRef],
  );

  const runAutoScrollFrameRef = useRef<() => void>(() => {});

  const runAutoScrollFrame = useCallback(() => {
    autoScrollFrameRef.current = null;
    const direction = autoScrollDirectionRef.current;
    const session = dragRef.current;
    const view = scrollRef?.current;
    if (direction === 0 || !session?.active || !view || !scrollOffsetRef) return;

    const limit = Math.max(0, scrollLimitRef?.current ?? 0);
    const before = scrollOffsetRef.current;
    const step = autoScrollStep(autoScrollIntensityRef.current);
    const target = Math.min(limit, Math.max(0, before + direction * step));

    if (target === before) {
      stopAutoScroll();
      return;
    }

    if (before === lastConfirmedOffsetRef.current) {
      stagnantFramesRef.current += 1;
    } else {
      lastConfirmedOffsetRef.current = before;
      stagnantFramesRef.current = 0;
    }
    if (stagnantFramesRef.current >= AUTO_SCROLL_STAGNANT_FRAMES) {
      stopAutoScroll();
      return;
    }

    view.scrollTo({ y: target, animated: false });
    applyDragOffset(session);
    autoScrollFrameRef.current = requestAnimationFrame(runAutoScrollFrameRef.current);
  }, [applyDragOffset, scrollLimitRef, scrollOffsetRef, scrollRef, stopAutoScroll]);

  useEffect(() => {
    runAutoScrollFrameRef.current = runAutoScrollFrame;
  }, [runAutoScrollFrame]);

  const refreshAutoScroll = useCallback(
    (moveY: number) => {
      if (!scrollRef || !scrollOffsetRef || !scrollLimitRef) return;
      const zone = computeAutoScrollZone(moveY, windowHeightRef.current);
      if (zone.direction !== autoScrollDirectionRef.current) {
        lastConfirmedOffsetRef.current = -1;
        stagnantFramesRef.current = 0;
      }
      autoScrollDirectionRef.current = zone.direction;
      autoScrollIntensityRef.current = zone.intensity;
      if (zone.direction === 0) {
        stopAutoScroll();
        return;
      }
      if (autoScrollFrameRef.current == null) {
        autoScrollFrameRef.current = requestAnimationFrame(runAutoScrollFrame);
      }
    },
    [runAutoScrollFrame, scrollLimitRef, scrollOffsetRef, scrollRef, stopAutoScroll],
  );

  const cancelPendingMoveFrame = useCallback(() => {
    if (moveFrameRef.current != null) {
      cancelAnimationFrame(moveFrameRef.current);
      moveFrameRef.current = null;
    }
  }, []);

  const processPendingMove = useCallback(() => {
    moveFrameRef.current = null;
    const pending = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (!pending) return;

    const session = dragRef.current;
    if (!session || session.id !== pending.id || !session.active) return;

    session.lastScreenDy = pending.move.dy;
    applyDragOffset(session);
  }, [applyDragOffset]);

  const flushPendingMove = useCallback(() => {
    cancelPendingMoveFrame();
    processPendingMove();
  }, [cancelPendingMoveFrame, processPendingMove]);

  const resetRows = useCallback(() => {
    for (const value of translatesRef.current.values()) {
      value.stopAnimation();
      value.setValue(0);
    }
    shiftsRef.current.clear();
    dragRef.current = null;
  }, []);

  const commitOrder = useCallback(
    (order: string[]) => {
      resetRows();
      setDragging(null);
      const currentIds = itemsRef.current.map((it) => it.exerciseId);
      const changed =
        order.length !== currentIds.length || order.some((id, i) => id !== currentIds[i]);
      if (changed) {
        onReorderRef.current(order);
        setRowGeneration((g) => g + 1);
      }
    },
    [resetRows, setDragging],
  );

  const handleDragBegin = useCallback(
    (id: string): boolean => {
      const existing = dragRef.current;
      if (existing && !existing.active) dragRef.current = null;
      if (dragRef.current) return false;

      const currentItems = itemsRef.current;
      if (currentItems.length < 2) return false;
      const index = currentItems.findIndex((it) => it.exerciseId === id);
      if (index < 0) return false;
      if (!currentItems.every((it) => rowHeightsRef.current.has(it.exerciseId))) return false;

      dragRef.current = {
        id,
        index,
        active: false,
        targetOrder: currentItems.map((it) => it.exerciseId),
        snap: 0,
        hoverIndex: index,
        scrollOffsetAtStart: scrollOffsetRef?.current ?? 0,
        lastScreenDy: 0,
        startPointerY: 0,
      };
      stopAutoScroll();
      hapticsMedium();
      setDragging(id);
      return true;
    },
    [scrollOffsetRef, setDragging, stopAutoScroll],
  );

  const handleDragBeginEnd = useCallback(
    (id: string) => {
      const session = dragRef.current;
      if (!session || session.id !== id || session.active) return;
      setDragging(null);
      setTimeout(() => {
        const current = dragRef.current;
        if (current && current.id === id && !current.active) dragRef.current = null;
      }, 0);
    },
    [setDragging],
  );

  const handleDragActivate = useCallback(
    (id: string, startPointerY: number) => {
      const session = dragRef.current;
      if (!session || session.id !== id) return;
      session.active = true;
      session.scrollOffsetAtStart = scrollOffsetRef?.current ?? 0;
      session.startPointerY = Number.isFinite(startPointerY) ? startPointerY : 0;
      getTranslate(id).stopAnimation();
      setDragging(id);
    },
    [getTranslate, scrollOffsetRef, setDragging],
  );

  const handleDragMove = useCallback(
    (id: string, move: DragMoveInfo) => {
      const session = dragRef.current;
      if (!session || session.id !== id || !session.active) return;

      const pointerY =
        Number.isFinite(move.moveY) && move.moveY > 0
          ? move.moveY
          : session.startPointerY + move.dy;
      refreshAutoScroll(pointerY);

      pendingMoveRef.current = { id, move };
      if (moveFrameRef.current == null) {
        moveFrameRef.current = requestAnimationFrame(processPendingMove);
      }
    },
    [processPendingMove, refreshAutoScroll],
  );

  const handleDragEnd = useCallback(
    (id: string) => {
      flushPendingMove();
      stopAutoScroll();
      const session = dragRef.current;
      if (!session || session.id !== id) {
        getTranslate(id).setValue(0);
        return;
      }
      if (!session.active) {
        dragRef.current = null;
        setDragging(null);
        return;
      }
      const settle = getTranslate(id);
      settle.stopAnimation();
      Animated.timing(settle, {
        toValue: session.snap,
        duration: SETTLE_DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        commitOrder(session.targetOrder);
      });
    },
    [commitOrder, flushPendingMove, getTranslate, setDragging, stopAutoScroll],
  );

  const handleDragCancel = useCallback(
    (id: string) => {
      cancelPendingMoveFrame();
      pendingMoveRef.current = null;
      stopAutoScroll();
      const session = dragRef.current;
      if (!session || session.id !== id) return;
      animateTranslate(id, 0);
      for (const [rowId, shift] of shiftsRef.current) {
        if (shift !== 0) animateTranslate(rowId, 0);
      }
      shiftsRef.current.clear();
      dragRef.current = null;
      setDragging(null);
      setRowGeneration((g) => g + 1);
    },
    [animateTranslate, cancelPendingMoveFrame, setDragging, stopAutoScroll],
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
          key={`${item.exerciseId}:${rowGeneration}`}
          item={item}
          index={index}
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
          onDragBegin={handleDragBegin}
          onDragBeginEnd={handleDragBeginEnd}
          onDragActivate={handleDragActivate}
          onDragMove={handleDragMove}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        />
      ))}
    </View>
  );
}

function DraggableDraftRow<T extends { exerciseId: string }>({
  item,
  index,
  dragEnabled,
  dragging,
  translateY,
  renderItem,
  onRowLayout,
  onMoveUp,
  onMoveDown,
  onDragBegin,
  onDragBeginEnd,
  onDragActivate,
  onDragMove,
  onDragEnd,
  onDragCancel,
}: {
  item: T;
  index: number;
  dragEnabled: boolean;
  dragging: boolean;
  translateY: Animated.Value;
  renderItem: (item: T, index: number, drag: DraftDragHandleProps) => ReactNode;
  onRowLayout: (id: string, e: LayoutChangeEvent) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDragBegin: (id: string) => boolean;
  onDragBeginEnd: (id: string) => void;
  onDragActivate: (id: string, startPointerY: number) => void;
  onDragMove: (id: string, move: DragMoveInfo) => void;
  onDragEnd: (id: string) => void;
  onDragCancel: (id: string) => void;
}) {
  const armedRef = useRef(false);
  const id = item.exerciseId;

  const callbacksRef = useRef({
    onDragBegin,
    onDragBeginEnd,
    onDragActivate,
    onDragMove,
    onDragEnd,
    onDragCancel,
  });
  useEffect(() => {
    callbacksRef.current = {
      onDragBegin,
      onDragBeginEnd,
      onDragActivate,
      onDragMove,
      onDragEnd,
      onDragCancel,
    };
  }, [onDragBegin, onDragBeginEnd, onDragActivate, onDragMove, onDragEnd, onDragCancel]);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: () => armedRef.current,
      onPanResponderGrant: (_e, g) => {
        callbacksRef.current.onDragActivate(id, g?.y0 ?? 0);
      },
      onPanResponderMove: (_e, g) => {
        callbacksRef.current.onDragMove(id, { dy: g.dy, moveY: g.moveY });
      },
      onPanResponderRelease: () => {
        armedRef.current = false;
        callbacksRef.current.onDragEnd(id);
      },
      onPanResponderTerminate: () => {
        armedRef.current = false;
        callbacksRef.current.onDragCancel(id);
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;

  const handleLongPress = useCallback(() => {
    armedRef.current = callbacksRef.current.onDragBegin(id);
  }, [id]);

  const handlePressOut = useCallback(() => {
    if (!armedRef.current) return;
    armedRef.current = false;
    callbacksRef.current.onDragBeginEnd(id);
  }, [id]);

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
      ]}
      {...responder.panHandlers}>
      {renderItem(item, index, {
        dragEnabled,
        dragging,
        onLongPress: dragEnabled ? handleLongPress : undefined,
        onPressOut: dragEnabled ? handlePressOut : undefined,
        onMoveUp,
        onMoveDown,
      })}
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
