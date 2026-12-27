import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('../../lib/haptics', () => ({
  hapticsLight: jest.fn(),
  hapticsMedium: jest.fn(),
}));

import React, { useState } from 'react';
import { Animated, PanResponder, Pressable, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { DraggableDraftList } from '../../components/draggable-draft-list';

type PanConfig = {
  onPanResponderGrant: (_e?: unknown, g?: { y0?: number }) => void;
  onPanResponderMove: (_e: unknown, g: { dy: number; moveY: number }) => void;
  onPanResponderRelease: () => void;
  onPanResponderTerminate: () => void;
};

const ITEMS = [{ exerciseId: 'a' }, { exerciseId: 'b' }, { exerciseId: 'c' }];

function makeConfigs() {
  const configs: PanConfig[] = [];
  const originalCreate = PanResponder.create.bind(PanResponder);
  jest.spyOn(PanResponder, 'create').mockImplementation((config: any) => {
    configs.push(config as PanConfig);
    return originalCreate(config);
  });
  return configs;
}

describe('DraggableDraftList handle gesture wiring', () => {
  let timingSpy: jest.SpyInstance;
  let springSpy: jest.SpyInstance;
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.useFakeTimers();
    const completeImmediately = (value: any, config: any) => ({
      start: (cb?: (result: { finished: boolean }) => void) => {
        value.setValue(config.toValue);
        cb?.({ finished: true });
      },
      stop: jest.fn(),
      reset: jest.fn(),
    });
    timingSpy = jest.spyOn(Animated, 'timing').mockImplementation(completeImmediately as any);
    springSpy = jest.spyOn(Animated, 'spring').mockImplementation(completeImmediately as any);
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer!.unmount());
      renderer = null;
    }
    timingSpy.mockRestore();
    springSpy.mockRestore();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('lifts after holding the handle and commits the projected order on release', () => {
    const onReorder = jest.fn();
    const configs = makeConfigs();

    act(() => {
      renderer = create(
        <DraggableDraftList
          items={ITEMS}
          onReorder={onReorder}
          renderItem={(item, _index, drag) => (
            <Pressable
              accessibilityLabel={`Drag ${item.exerciseId}`}
              {...(drag.panHandlers as any)}>
              <Text>{item.exerciseId}</Text>
            </Pressable>
          )}
        />,
      );
    });

    const rows = renderer!.root.findAll(
      (node) => typeof node.type === 'string' && Boolean(node.props?.onLayout),
    );
    act(() => {
      rows.forEach((row) => {
        row.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 64 } } });
      });
    });

    act(() => {
      configs[0].onPanResponderGrant(undefined, { y0: 100 });
      jest.advanceTimersByTime(320);
      configs[0].onPanResponderMove(undefined, { dy: 100, moveY: 600 });
      configs[0].onPanResponderRelease();
    });

    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(['b', 'a', 'c']);
  });

  it('supports a second drag after the list has been reordered', () => {
    const onReorder = jest.fn();
    const configs = makeConfigs();

    function Harness() {
      const [items, setItems] = useState(ITEMS);
      return (
        <DraggableDraftList
          items={items}
          onReorder={(ids) => {
            onReorder(ids);
            setItems(ids.map((id) => ITEMS.find((it) => it.exerciseId === id)!));
          }}
          renderItem={(item, _index, drag) => (
            <Pressable
              accessibilityLabel={`Drag ${item.exerciseId}`}
              {...(drag.panHandlers as any)}>
              <Text>{item.exerciseId}</Text>
            </Pressable>
          )}
        />
      );
    }

    act(() => {
      renderer = create(<Harness />);
    });
    const measureRows = () => {
      const rows = renderer!.root.findAll(
        (node) => typeof node.type === 'string' && Boolean(node.props?.onLayout),
      );
      act(() => {
        rows.forEach((row) => {
          row.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 64 } } });
        });
      });
    };

    measureRows();

    act(() => {
      configs[0].onPanResponderGrant(undefined, { y0: 100 });
      jest.advanceTimersByTime(320);
      configs[0].onPanResponderMove(undefined, { dy: 100, moveY: 600 });
      configs[0].onPanResponderRelease();
    });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'a', 'c']);

    // Second drag: configs[2] is still row 'c'. Move it up one slot.
    act(() => {
      configs[2].onPanResponderGrant(undefined, { y0: 200 });
      jest.advanceTimersByTime(320);
      configs[2].onPanResponderMove(undefined, { dy: -100, moveY: 300 });
      configs[2].onPanResponderRelease();
    });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'c', 'a']);
  });

  it('cancels a pending hold if the finger moves too soon', () => {
    const onReorder = jest.fn();
    const configs = makeConfigs();

    act(() => {
      renderer = create(
        <DraggableDraftList
          items={ITEMS}
          onReorder={onReorder}
          renderItem={(item, _index, drag) => (
            <Pressable
              accessibilityLabel={`Drag ${item.exerciseId}`}
              {...(drag.panHandlers as any)}>
              <Text>{item.exerciseId}</Text>
            </Pressable>
          )}
        />,
      );
    });
    const rows = renderer!.root.findAll(
      (node) => typeof node.type === 'string' && Boolean(node.props?.onLayout),
    );
    act(() => {
      rows.forEach((row) => {
        row.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 64 } } });
      });
    });

    act(() => {
      configs[0].onPanResponderGrant(undefined, { y0: 100 });
      configs[0].onPanResponderMove(undefined, { dy: 24, moveY: 124 });
      jest.advanceTimersByTime(360);
      configs[0].onPanResponderMove(undefined, { dy: 100, moveY: 200 });
      configs[0].onPanResponderRelease();
    });

    expect(onReorder).not.toHaveBeenCalled();
  });
});
