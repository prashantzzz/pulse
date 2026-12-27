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
  onMoveShouldSetPanResponderCapture: () => boolean;
  onPanResponderGrant: (_e?: unknown, g?: { y0?: number }) => void;
  onPanResponderMove: (_e: unknown, g: { dy: number; moveY: number }) => void;
  onPanResponderRelease: () => void;
};

const ITEMS = [{ exerciseId: 'a' }, { exerciseId: 'b' }, { exerciseId: 'c' }];

describe('DraggableDraftList gesture wiring', () => {
  let timingSpy: jest.SpyInstance;
  let springSpy: jest.SpyInstance;
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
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
    jest.restoreAllMocks();
  });

  it('lifts on long press and commits the projected order on drop', () => {
    const onReorder = jest.fn();
    const configs: PanConfig[] = [];
    const originalCreate = PanResponder.create.bind(PanResponder);
    jest.spyOn(PanResponder, 'create').mockImplementation((config: any) => {
      configs.push(config as PanConfig);
      return originalCreate(config);
    });

    act(() => {
      renderer = create(
        <DraggableDraftList
          items={ITEMS}
          onReorder={onReorder}
          renderItem={(item, _index, drag) => (
            <Pressable
              accessibilityLabel={`Drag ${item.exerciseId}`}
              onLongPress={drag.onLongPress}
              onPressOut={drag.onPressOut}>
              <Text>{item.exerciseId}</Text>
            </Pressable>
          )}
        />,
      );
    });

    const rows = renderer!.root.findAll(
      (node) =>
        typeof node.type === 'string' &&
        Boolean(node.props?.onLayout) &&
        Boolean(node.props?.onResponderTerminationRequest),
    );
    act(() => {
      rows.forEach((row, index) => {
        row.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 64 } } });
        expect(index).toBeLessThan(3);
      });
    });

    const firstPressable = renderer!.root
      .findAll(
        (node) =>
          node.props?.accessibilityLabel === 'Drag a' &&
          typeof node.props?.onLongPress === 'function',
      )
      .at(0);
    expect(firstPressable).toBeDefined();
    act(() => {
      firstPressable!.props.onLongPress();
    });
    expect(configs[0].onMoveShouldSetPanResponderCapture()).toBe(true);

    act(() => {
      configs[0].onPanResponderGrant(undefined, { y0: 100 });
      configs[0].onPanResponderMove(undefined, { dy: 140, moveY: 600 });
      configs[0].onPanResponderRelease();
    });

    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(['b', 'a', 'c']);
  });

  it('supports a second drag after the list has been reordered', () => {
    const onReorder = jest.fn();
    const configs: PanConfig[] = [];
    const originalCreate = PanResponder.create.bind(PanResponder);
    jest.spyOn(PanResponder, 'create').mockImplementation((config: any) => {
      const created = originalCreate(config);
      configs.push({ ...(config as PanConfig), __pan: created.panHandlers } as any);
      return created;
    });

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
              onLongPress={drag.onLongPress}
              onPressOut={drag.onPressOut}>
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
        (node) =>
          typeof node.type === 'string' &&
          Boolean(node.props?.onLayout) &&
          Boolean(node.props?.onResponderTerminationRequest),
      );
      act(() => {
        rows.forEach((row) => {
          row.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 64 } } });
        });
      });
    };
    const longPress = (id: string) => {
      const node = renderer!.root
        .findAll(
          (n) =>
            n.props?.accessibilityLabel === `Drag ${id}` &&
            typeof n.props?.onLongPress === 'function',
        )
        .at(0);
      expect(node).toBeDefined();
      act(() => node!.props.onLongPress());
      return node!;
    };
    const pressOut = (node: any) => {
      act(() => node.props.onPressOut?.());
    };
    const armedConfig = () => configs.find((c) => c.onMoveShouldSetPanResponderCapture());

    measureRows();

    let pressNode = longPress('a');
    let config = armedConfig();
    expect(config).toBeDefined();
    act(() => {
      config!.onPanResponderGrant(undefined, { y0: 100 });
      pressNode.props.onPressOut?.();
      config!.onPanResponderMove(undefined, { dy: 100, moveY: 600 });
      config!.onPanResponderRelease();
    });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'a', 'c']);

    // Second drag: move 'c' up above 'b'.
    pressNode = longPress('c');
    config = armedConfig();
    expect(config).toBeDefined();
    act(() => {
      config!.onPanResponderGrant(undefined, { y0: 200 });
      pressNode.props.onPressOut?.();
      config!.onPanResponderMove(undefined, { dy: -100, moveY: 300 });
      config!.onPanResponderRelease();
    });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'c', 'a']);
  });
});
